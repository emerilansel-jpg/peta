-- ============================================================
-- Migration: 20261203120000_google_maps_per_review_images.sql
--
-- Extends Google Maps Review photo attachments so bulk orders can:
--   1. Attach up to 20 unique photos per order (matching maxQty = 20)
--   2. Pin each photo to a specific custom review slot (draft_index 0..N-1)
--      or pool unpinned photos (draft_index IS NULL) for brief-mode bulk orders
--   3. Deduplicate uploaded files via file_hash (unique per order)
--   4. Bind exact draft_index -> matching review photo inside claim_task_assignment
--      with FOR UPDATE OF i SKIP LOCKED so two PeTa workers NEVER get the same photo.
-- ============================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.reddit_order_review_images') IS NOT NULL THEN
    ALTER TABLE public.reddit_order_review_images
      ADD COLUMN IF NOT EXISTS draft_index integer;

    ALTER TABLE public.reddit_order_review_images
      ADD COLUMN IF NOT EXISTS file_hash text;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_gm_review_images_order_draft
      ON public.reddit_order_review_images (order_id, draft_index)
      WHERE draft_index IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_gm_review_images_order_hash
      ON public.reddit_order_review_images (order_id, file_hash)
      WHERE file_hash IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_gm_review_images_assignment
      ON public.reddit_order_review_images (assignment_id)
      WHERE assignment_id IS NOT NULL;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.fn_attach_review_images(bigint, text[]);
DROP FUNCTION IF EXISTS public.fn_attach_review_images(bigint, text[], jsonb);

CREATE OR REPLACE FUNCTION public.fn_attach_review_images(
  p_order_id bigint,
  p_storage_paths text[] DEFAULT NULL,
  p_items jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.reddit_upvote_orders;
  v_category text;
  v_existing int := 0;
  v_batch_count int := 0;
  v_added int := 0;
  v_next_idx int;
  v_path text;
  v_draft_idx integer;
  v_file_hash text;
  v_elem jsonb;
  v_max_photos int := 20;
  i int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_order
  FROM public.reddit_upvote_orders
  WHERE id = p_order_id;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order tidak ditemukan.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT public.is_admin() AND v_order.user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Order sudah dibatalkan.' USING ERRCODE = 'P0001';
  END IF;

  v_category := COALESCE(
    (
      SELECT t.task_category FROM public.tasks t
      WHERE t.source_order_id = p_order_id
      LIMIT 1
    ),
    NULLIF(btrim(COALESCE(v_order.target_type, '')), ''),
    'google_maps_review'
  );

  IF v_category NOT IN ('google_maps_review', 'google_maps_review_targeted') THEN
    RAISE EXCEPTION 'Foto review hanya tersedia untuk order Google Maps Review.' USING ERRCODE = 'P0001';
  END IF;

  v_max_photos := LEAST(GREATEST(COALESCE(v_order.requested_upvotes, 20), 1), 50);

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) > 0 THEN
    v_batch_count := jsonb_array_length(p_items);
  ELSIF p_storage_paths IS NOT NULL AND array_length(p_storage_paths, 1) IS NOT NULL THEN
    v_batch_count := array_length(p_storage_paths, 1);
  ELSE
    RAISE EXCEPTION 'Tidak ada foto yang dikirim.' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*) INTO v_existing
  FROM public.reddit_order_review_images
  WHERE order_id = p_order_id;

  IF v_existing + v_batch_count > v_max_photos THEN
    RAISE EXCEPTION 'Maksimal % foto per order (sudah ada %).', v_max_photos, v_existing USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(MAX(image_index), 0) INTO v_next_idx
  FROM public.reddit_order_review_images
  WHERE order_id = p_order_id;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) > 0 THEN
    FOR i IN 0 .. jsonb_array_length(p_items) - 1 LOOP
      v_elem := p_items->i;
      v_path := NULLIF(btrim(COALESCE(v_elem->>'storage_path', '')), '');
      CONTINUE WHEN v_path IS NULL;

      IF v_path !~ ('^' || p_order_id::text || '/[A-Za-z0-9._-]+(/?([A-Za-z0-9._-]+)?)*$') THEN
        RAISE EXCEPTION 'Path storage tidak valid: %', v_path USING ERRCODE = 'P0001';
      END IF;

      v_draft_idx := CASE
        WHEN (v_elem ? 'draft_index') AND NULLIF(btrim(COALESCE(v_elem->>'draft_index', '')), '') IS NOT NULL
          THEN (v_elem->>'draft_index')::integer
        ELSE NULL
      END;

      IF v_draft_idx IS NOT NULL AND (v_draft_idx < 0 OR v_draft_idx >= GREATEST(1, COALESCE(v_order.requested_upvotes, v_max_photos))) THEN
        RAISE EXCEPTION 'Indeks review tidak valid untuk foto: %', v_draft_idx USING ERRCODE = 'P0001';
      END IF;

      v_file_hash := NULLIF(lower(btrim(COALESCE(v_elem->>'file_hash', ''))), '');

      IF v_file_hash IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.reddit_order_review_images
        WHERE order_id = p_order_id AND file_hash = v_file_hash
      ) THEN
        RAISE EXCEPTION 'Foto duplikat terdeteksi — setiap worker harus memakai foto yang berbeda.' USING ERRCODE = 'P0001';
      END IF;

      IF v_draft_idx IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.reddit_order_review_images
        WHERE order_id = p_order_id AND draft_index = v_draft_idx
      ) THEN
        RAISE EXCEPTION 'Review #% sudah memiliki foto terlampir.', v_draft_idx + 1 USING ERRCODE = 'P0001';
      END IF;

      v_next_idx := v_next_idx + 1;
      INSERT INTO public.reddit_order_review_images (order_id, image_index, storage_path, draft_index, file_hash)
      VALUES (p_order_id, v_next_idx, v_path, v_draft_idx, v_file_hash);
      v_added := v_added + 1;
    END LOOP;
  ELSE
    FOREACH v_path IN ARRAY p_storage_paths LOOP
      CONTINUE WHEN v_path IS NULL OR btrim(v_path) = '';
      IF btrim(v_path) !~ ('^' || p_order_id::text || '/[A-Za-z0-9._-]+(/?([A-Za-z0-9._-]+)?)*$') THEN
        RAISE EXCEPTION 'Path storage tidak valid: %', btrim(v_path) USING ERRCODE = 'P0001';
      END IF;
      v_next_idx := v_next_idx + 1;
      INSERT INTO public.reddit_order_review_images (order_id, image_index, storage_path)
      VALUES (p_order_id, v_next_idx, btrim(v_path));
      v_added := v_added + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('ok', true, 'added', v_added, 'total', v_existing + v_added);
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_attach_review_images(bigint, text[], jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_attach_review_images(bigint, text[], jsonb) TO authenticated;

-- Update claim_task_assignment where dynamic review drafts + review images tables exist (production)
DO $outer$
BEGIN
  IF to_regclass('public.reddit_order_review_images') IS NOT NULL
     AND to_regclass('public.reddit_order_comment_drafts') IS NOT NULL THEN
    EXECUTE $claim$
      CREATE OR REPLACE FUNCTION public.claim_task_assignment(
        p_task_id uuid,
        p_reddit_account_id uuid DEFAULT NULL::uuid
      )
      RETURNS public.task_assignments
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path TO 'public', 'auth'
      AS $function$
      DECLARE
        v_uid uuid := auth.uid();
        v_task public.tasks;
        v_assignment public.task_assignments;
        v_reddit_acc public.reddit_accounts;
        v_is_admin boolean := false;
        v_active_claims_count int;
        v_active_total int;
        v_norm_target text;
        v_timeout_interval interval;
        v_is_reddit_task boolean := false;
        v_draft_id uuid := NULL;
        v_draft_index int := NULL;
        v_draft_text text := NULL;
        v_order_notes jsonb := '{}'::jsonb;
        v_image_id uuid := NULL;
      BEGIN
        IF v_uid IS NULL THEN
          RAISE EXCEPTION 'unauthenticated' USING ERRCODE = 'P0001';
        END IF;

        INSERT INTO public.assignment_write_capabilities (transaction_id, backend_id, operation, task_id)
        VALUES (txid_current(), pg_backend_pid(), 'claim', p_task_id);

        -- Purge an expired claim before checking quota. The authorization trigger
        -- permits this exact transition only while the claim capability is present.
        UPDATE public.task_assignments
        SET status = 'rejected',
            admin_notes = 'Auto-cancelled: batas waktu pengerjaan habis (tidak disubmit)',
            can_retry = true,
            updated_at = NOW()
        WHERE task_id = p_task_id
          AND status = 'in_progress'
          AND expires_at IS NOT NULL
          AND expires_at < NOW();

        PERFORM public.sync_task_slot_count(p_task_id);

        SELECT COUNT(*) INTO v_active_total
        FROM public.task_assignments ta
        JOIN public.tasks t ON t.id = ta.task_id
        WHERE ta.user_id = v_uid
          AND ta.status = 'in_progress'
          AND (ta.expires_at IS NULL OR ta.expires_at > NOW())
          AND COALESCE(t.task_category, '') <> 'reddit_challenge';

        IF v_active_total >= 2 THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Kamu sedang mengerjakan % tugas lain. Selesaikan dan submit bukti terlebih dahulu sebelum mengambil tugas baru.', v_active_total
            USING ERRCODE = 'P0001';
        END IF;

        SELECT * INTO v_task
        FROM public.tasks
        WHERE id = p_task_id
        FOR UPDATE;

        IF v_task.id IS NULL THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Task tidak ditemukan atau sudah tidak tersedia.' USING ERRCODE = 'P0001';
        END IF;

        v_is_admin := public.is_admin();

        IF v_task.status <> 'active' OR COALESCE(v_task.is_hidden, false) THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Task sudah tidak aktif.' USING ERRCODE = 'P0001';
        END IF;

        IF COALESCE(v_task.task_category, '') <> 'reddit_challenge'
           AND (
             public.fn_is_invalid_task_url(v_task.target_url)
             OR COALESCE(v_task.url_status, 'ok') IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
           ) THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Link task ini tidak valid atau thread sudah ditutup (410/Closed). Silakan pilih task lain.' USING ERRCODE = 'P0001';
        END IF;

        IF v_task.current_assignments >= v_task.max_assignments THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Quota task sudah penuh. Ambil task lain.' USING ERRCODE = 'P0001';
        END IF;

        IF COALESCE(v_task.task_category, '') = 'youtube_upload' THEN
          v_timeout_interval := INTERVAL '4 hours';
        ELSE
          v_timeout_interval := INTERVAL '3 hours';
        END IF;

        v_is_reddit_task := (COALESCE(v_task.task_category, '') LIKE 'reddit_%');

        -- Select the lowest available client draft (plus draft_index for matched photo binding).
        IF v_task.source_order_id IS NOT NULL
           AND NOT v_is_reddit_task
           AND (
             COALESCE(v_task.task_type, '') = 'comment'
             OR COALESCE(v_task.task_category, '') IN (
               'forum_comment', 'comment', 'linkedin_comment', 'trustpilot_review',
               'google_maps_review', 'google_maps_review_targeted', 'yelp_review', 'clutch_review',
               'facebook_group_comment', 'avvo_comment', 'avvo_review',
               'facebook_page_review'
             )
           ) THEN
          SELECT cd.id, cd.draft_index, cd.comment_text
          INTO v_draft_id, v_draft_index, v_draft_text
          FROM public.reddit_order_comment_drafts cd
          WHERE cd.order_id = v_task.source_order_id
            AND (
              cd.assignment_id IS NULL
              OR NOT EXISTS (
                SELECT 1
                FROM public.task_assignments ta_bound
                WHERE ta_bound.id = cd.assignment_id
                  AND ta_bound.status IN ('in_progress', 'submitted', 'approved')
              )
            )
            AND NOT EXISTS (
              SELECT 1
              FROM public.task_assignments ta_d
              WHERE ta_d.task_id = v_task.id
                AND ta_d.status IN ('in_progress', 'submitted', 'approved')
                AND public.normalize_forum_comment(ta_d.draft_comment) = public.normalize_forum_comment(cd.comment_text)
            )
          ORDER BY cd.draft_index ASC, cd.created_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED;

          IF v_draft_text IS NULL AND COALESCE(v_task.max_assignments, 1) = 1 THEN
            BEGIN
              SELECT COALESCE(o.notes, '{}')::jsonb INTO v_order_notes
              FROM public.reddit_upvote_orders o
              WHERE o.id = v_task.source_order_id;
              v_draft_text := NULLIF(btrim(v_order_notes->>'comment_text'), '');
            EXCEPTION WHEN others THEN
              v_draft_text := NULL;
            END;
          END IF;
        END IF;

        IF COALESCE(v_task.task_category, '') = 'youtube_upload' THEN
          IF NOT EXISTS (
            SELECT 1 FROM public.youtube_accounts ya
            WHERE ya.user_id = v_uid
              AND ya.verified_at IS NOT NULL
              AND ya.verification_status = 'approved'
              AND COALESCE(ya.is_active, true) = true
          ) THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Wajib verifikasi akun YouTube (Advanced Features) dan disetujui admin sebelum mengambil task YouTube.' USING ERRCODE = 'P0001';
          END IF;

          INSERT INTO public.task_assignments (task_id, user_id, reddit_account_id, status, expires_at)
          VALUES (p_task_id, v_uid, NULL, 'in_progress', NOW() + v_timeout_interval)
          RETURNING * INTO v_assignment;

        ELSIF NOT v_is_reddit_task THEN
          IF COALESCE(v_task.task_category, '') IN (
            'linkedin_like', 'linkedin_follow', 'linkedin_comment',
            'trustpilot_review', 'google_maps_review', 'google_maps_review_targeted', 'quora_upvote',
            'yelp_review', 'clutch_review', 'facebook_group_comment',
            'avvo_comment', 'avvo_review', 'facebook_page_review'
          ) THEN
            v_norm_target := regexp_replace(lower(btrim(COALESCE(v_task.target_url, ''))), '[/?#]+$', '');
            IF EXISTS (
              SELECT 1
              FROM public.task_assignments ta2
              JOIN public.tasks t2 ON t2.id = ta2.task_id
              WHERE ta2.user_id = v_uid
                AND t2.task_category = v_task.task_category
                AND ta2.status IN ('in_progress', 'submitted', 'approved')
                AND regexp_replace(lower(btrim(COALESCE(t2.target_url, ''))), '[/?#]+$', '') = v_norm_target
            ) THEN
              DELETE FROM public.assignment_write_capabilities
              WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
              RAISE EXCEPTION 'Kamu sudah pernah mengerjakan task untuk URL ini.' USING ERRCODE = 'P0001';
            END IF;
          END IF;

          SELECT COUNT(*) INTO v_active_claims_count
          FROM public.task_assignments
          WHERE task_id = p_task_id
            AND user_id = v_uid
            AND (
              status IN ('in_progress', 'submitted', 'approved')
              OR (status = 'rejected' AND COALESCE(can_retry, false) = false)
            );

          IF v_active_claims_count >= COALESCE(v_task.per_account_limit, 1) THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Kamu sudah mencapai batas pengerjaan untuk task ini.' USING ERRCODE = 'P0001';
          END IF;

          INSERT INTO public.task_assignments (task_id, user_id, reddit_account_id, status, expires_at, draft_comment)
          VALUES (p_task_id, v_uid, NULL, 'in_progress', NOW() + v_timeout_interval, v_draft_text)
          RETURNING * INTO v_assignment;

          IF v_draft_id IS NOT NULL THEN
            UPDATE public.reddit_order_comment_drafts
            SET assignment_id = v_assignment.id
            WHERE id = v_draft_id;
          END IF;

          -- Bind unique Google Maps review photo:
          -- 1) If review has a dedicated draft_index photo, bind exact matching draft_index.
          -- 2) Otherwise bind next unassigned unpinned pool photo (draft_index IS NULL),
          --    never stealing another custom review's pinned photo.
          IF COALESCE(v_task.task_category, '') IN ('google_maps_review', 'google_maps_review_targeted')
             AND v_task.source_order_id IS NOT NULL THEN
            IF v_draft_index IS NOT NULL THEN
              SELECT i.id
              INTO v_image_id
              FROM public.reddit_order_review_images i
              WHERE i.order_id = v_task.source_order_id
                AND i.draft_index = v_draft_index
                AND (
                  i.assignment_id IS NULL
                  OR NOT EXISTS (
                    SELECT 1 FROM public.task_assignments ta_img
                    WHERE ta_img.id = i.assignment_id
                      AND ta_img.status IN ('in_progress', 'submitted', 'approved')
                  )
                )
              ORDER BY i.image_index
              LIMIT 1
              FOR UPDATE OF i SKIP LOCKED;
            END IF;

            IF v_image_id IS NULL THEN
              SELECT i.id
              INTO v_image_id
              FROM public.reddit_order_review_images i
              WHERE i.order_id = v_task.source_order_id
                AND i.draft_index IS NULL
                AND (
                  i.assignment_id IS NULL
                  OR NOT EXISTS (
                    SELECT 1 FROM public.task_assignments ta_img
                    WHERE ta_img.id = i.assignment_id
                      AND ta_img.status IN ('in_progress', 'submitted', 'approved')
                  )
                )
              ORDER BY i.image_index
              LIMIT 1
              FOR UPDATE OF i SKIP LOCKED;
            END IF;

            IF v_image_id IS NOT NULL THEN
              UPDATE public.reddit_order_review_images
              SET assignment_id = v_assignment.id
              WHERE id = v_image_id;
            END IF;
          END IF;

        ELSE
          IF p_reddit_account_id IS NULL THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit harus dipilih untuk task Reddit ini.' USING ERRCODE = 'P0001';
          END IF;

          SELECT * INTO v_reddit_acc
          FROM public.reddit_accounts
          WHERE id = p_reddit_account_id;

          IF v_reddit_acc.id IS NULL THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit tidak ditemukan.' USING ERRCODE = 'P0001';
          END IF;

          IF v_reddit_acc.user_id <> v_uid AND NOT v_is_admin THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit bukan milik kamu.' USING ERRCODE = 'P0001';
          END IF;

          IF v_reddit_acc.status <> 'active' OR v_reddit_acc.is_active = FALSE THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit kamu sedang tidak aktif.' USING ERRCODE = 'P0001';
          END IF;

          IF v_reddit_acc.status_flag IS NOT NULL AND v_reddit_acc.status_flag <> '' THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit kamu sedang bermasalah (%s). Gunakan akun lain.', v_reddit_acc.status_flag USING ERRCODE = 'P0001';
          END IF;

          IF COALESCE(v_task.min_karma, 0) > 0 AND v_reddit_acc.karma < v_task.min_karma THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Karma akun Reddit belum cukup (minimal % karma).', v_task.min_karma USING ERRCODE = 'P0001';
          END IF;

          IF COALESCE(v_task.min_account_age_days, 0) > 0 AND v_reddit_acc.account_age_days < v_task.min_account_age_days THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Umur akun Reddit belum cukup (minimal % hari).', v_task.min_account_age_days USING ERRCODE = 'P0001';
          END IF;

          SELECT COUNT(*) INTO v_active_claims_count
          FROM public.task_assignments
          WHERE task_id = p_task_id
            AND reddit_account_id = p_reddit_account_id
            AND status IN ('in_progress', 'submitted', 'approved');

          IF v_active_claims_count >= COALESCE(v_task.per_account_limit, 1) THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit ini sudah mencapai batas pengerjaan untuk task ini.' USING ERRCODE = 'P0001';
          END IF;

          INSERT INTO public.task_assignments (task_id, user_id, reddit_account_id, status, expires_at, draft_comment)
          VALUES (p_task_id, v_uid, p_reddit_account_id, 'in_progress', NOW() + v_timeout_interval, v_draft_text)
          RETURNING * INTO v_assignment;
        END IF;

        DELETE FROM public.assignment_write_capabilities
        WHERE transaction_id = txid_current()
          AND backend_id = pg_backend_pid()
          AND operation = 'claim';

        PERFORM public.sync_task_slot_count(p_task_id);
        RETURN v_assignment;
      END;
      $function$;
    $claim$;
  END IF;
END $outer$;

COMMIT;
NOTIFY pgrst, 'reload schema';
