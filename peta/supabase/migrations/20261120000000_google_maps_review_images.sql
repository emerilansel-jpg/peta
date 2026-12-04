-- ============================================================
-- Migration: 20261120000000_google_maps_review_images.sql
--
-- Client-supplied photos for Google Maps review orders, distributed
-- one-per-reviewer so two workers can never receive the same image
-- (the "rebutan foto" problem when a client orders >1 review).
--
-- Design mirrors reddit_order_comment_drafts:
--   * pool of images attached to the order (max 10)
--   * claim_task_assignment binds the next FREE image to the new
--     assignment (FOR UPDATE OF i SKIP LOCKED -> atomic under
--     concurrent claims)
--   * an image is "free" when unassigned, or when its bound
--     assignment is no longer active (expired/rejected/hard-deleted
--     via ON DELETE SET NULL), so it silently returns to the pool
--   * pool smaller than quantity -> remaining reviewers post
--     text-only reviews (photo is an enhancement, not a quota)
-- ============================================================

-- 1. Image pool table
CREATE TABLE IF NOT EXISTS public.reddit_order_review_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id bigint NOT NULL REFERENCES public.reddit_upvote_orders(id) ON DELETE CASCADE,
  image_index integer NOT NULL,
  storage_path text NOT NULL,
  assignment_id uuid REFERENCES public.task_assignments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, image_index)
);

CREATE INDEX IF NOT EXISTS idx_gm_review_images_pool
  ON public.reddit_order_review_images (order_id)
  WHERE assignment_id IS NULL;

COMMENT ON TABLE public.reddit_order_review_images IS
  'Client-uploaded photos for Google Maps review orders. One row per photo slot; assignment_id marks the reviewer that received it.';

ALTER TABLE public.reddit_order_review_images ENABLE ROW LEVEL SECURITY;

-- Client (order owner) and admin may read the pool metadata.
-- Workers access their assigned image exclusively via fn_get_my_review_image.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'reddit_order_review_images'
      AND policyname = 'gm_review_images_owner_or_admin_select'
  ) THEN
    CREATE POLICY "gm_review_images_owner_or_admin_select"
    ON public.reddit_order_review_images
    FOR SELECT TO authenticated
    USING (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.reddit_upvote_orders o
        WHERE o.id = order_id AND o.user_id = auth.uid()
      )
    );
  END IF;
END;
$$;

-- No INSERT/UPDATE/DELETE policies: writes go through SECURITY DEFINER RPCs only.

-- 2. Storage bucket (private; workers read via signed URLs)
INSERT INTO storage.buckets (id, name, file_size_limit, allowed_mime_types)
VALUES (
  'review-images',
  'review-images',
  5242880, -- 5 MB
  ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]
)
ON CONFLICT (id) DO NOTHING;

-- Client uploads only inside their own order folder: review-images/<order_id>/...
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'gm_review_images_upload'
  ) THEN
    CREATE POLICY "gm_review_images_upload"
    ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'review-images'
      AND EXISTS (
        SELECT 1 FROM public.reddit_upvote_orders o
        WHERE o.id::text = (storage.foldername(name))[1]
          AND o.user_id = auth.uid()
      )
    );
  END IF;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'gm_review_images_read'
  ) THEN
    CREATE POLICY "gm_review_images_read"
    ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'review-images');
  END IF;
END;
$$;

-- 3. Client/admin attaches uploaded photos to an order
CREATE OR REPLACE FUNCTION public.fn_attach_review_images(
  p_order_id bigint,
  p_storage_paths text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.reddit_upvote_orders;
  v_existing int := 0;
  v_added int := 0;
  v_next_idx int;
  v_path text;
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

  IF COALESCE((
    SELECT t.task_category FROM public.tasks t
    WHERE t.source_order_id = p_order_id
    LIMIT 1
  ), 'google_maps_review') <> 'google_maps_review' THEN
    RAISE EXCEPTION 'Foto review hanya tersedia untuk order Google Maps Review.' USING ERRCODE = 'P0001';
  END IF;

  IF p_storage_paths IS NULL OR array_length(p_storage_paths, 1) IS NULL THEN
    RAISE EXCEPTION 'Tidak ada foto yang dikirim.' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*) INTO v_existing
  FROM public.reddit_order_review_images
  WHERE order_id = p_order_id;

  IF v_existing + array_length(p_storage_paths, 1) > 10 THEN
    RAISE EXCEPTION 'Maksimal 10 foto per order (sudah ada %).', v_existing USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(MAX(image_index), 0) INTO v_next_idx
  FROM public.reddit_order_review_images
  WHERE order_id = p_order_id;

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

  RETURN jsonb_build_object('ok', true, 'added', v_added, 'total', v_existing + v_added);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fn_attach_review_images(bigint, text[]) TO authenticated;

-- 4. Worker reads the photo assigned to their own active assignment
CREATE OR REPLACE FUNCTION public.fn_get_my_review_image(p_task_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_path text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT i.storage_path INTO v_path
  FROM public.reddit_order_review_images i
  JOIN public.task_assignments ta ON ta.id = i.assignment_id
  WHERE ta.task_id = p_task_id
    AND ta.user_id = v_uid
    AND ta.status IN ('in_progress', 'submitted', 'approved')
  ORDER BY i.image_index
  LIMIT 1;

  RETURN v_path;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fn_get_my_review_image(uuid) TO authenticated;

-- 5. claim_task_assignment: allocate a unique photo at claim time.
--
-- DRIFT CHECK (run in Supabase Dashboard SQL editor BEFORE applying):
--   SELECT length(prosrc) FROM pg_proc
--   WHERE proname = 'claim_task_assignment';
-- Compare against length of the $function$ body below (repo copy of
-- 20261118000000 + image allocation block). If prod differs, reconcile
-- manually instead of blind-replacing.
CREATE OR REPLACE FUNCTION public.claim_task_assignment(
  p_task_id uuid,
  p_reddit_account_id uuid DEFAULT NULL::uuid
)
RETURNS task_assignments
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
  v_draft_text text := NULL;
  v_order_notes jsonb := '{}'::jsonb;
  v_image_id uuid := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = 'P0001';
  END IF;

  -- 1. Purge expired in_progress assignments for this task first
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

  -- 2. Anti-hoarding: Max 2 concurrent in_progress tasks per member (excluding Reddit challenge)
  SELECT COUNT(*) INTO v_active_total
  FROM public.task_assignments ta
  JOIN public.tasks t ON t.id = ta.task_id
  WHERE ta.user_id = v_uid
    AND ta.status = 'in_progress'
    AND (ta.expires_at IS NULL OR ta.expires_at > NOW())
    AND COALESCE(t.task_category, '') <> 'reddit_challenge';

  IF v_active_total >= 2 THEN
    RAISE EXCEPTION 'Kamu sedang mengerjakan % tugas lain. Selesaikan dan submit bukti terlebih dahulu sebelum mengambil tugas baru.', v_active_total
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Lock task
  INSERT INTO public.assignment_write_capabilities (transaction_id, backend_id, operation)
  VALUES (txid_current(), pg_backend_pid(), 'claim');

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

  IF v_task.status <> 'active' THEN
    DELETE FROM public.assignment_write_capabilities
    WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
    RAISE EXCEPTION 'Task sudah tidak aktif.' USING ERRCODE = 'P0001';
  END IF;

  -- Guard against broken / missing / search-page URLs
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

  -- 3 hours for micro-tasks (was 1h: caused 60% auto-cancel flood), 4 hours for YouTube
  IF COALESCE(v_task.task_category, '') = 'youtube_upload' THEN
    v_timeout_interval := INTERVAL '4 hours';
  ELSE
    v_timeout_interval := INTERVAL '3 hours';
  END IF;

  v_is_reddit_task := (COALESCE(v_task.task_category, '') LIKE 'reddit_%');

  -- Fetch available comment/review draft if linked to a Straight order
  IF v_task.source_order_id IS NOT NULL
     AND COALESCE(v_task.task_category, '') IN ('forum_comment', 'comment', 'linkedin_comment', 'trustpilot_review', 'google_maps_review', 'yelp_review', 'clutch_review') THEN
    SELECT cd.comment_text INTO v_draft_text
    FROM public.reddit_order_comment_drafts cd
    WHERE cd.order_id = v_task.source_order_id
      AND NOT EXISTS (
        SELECT 1 FROM public.task_assignments ta_d
        WHERE ta_d.task_id = v_task.id
          AND ta_d.status IN ('in_progress', 'submitted', 'approved')
          AND public.normalize_forum_comment(ta_d.draft_comment) = public.normalize_forum_comment(cd.comment_text)
      )
    ORDER BY cd.draft_index ASC
    LIMIT 1;

    IF v_draft_text IS NULL AND COALESCE(v_task.max_assignments, 1) = 1 THEN
      BEGIN
        SELECT COALESCE(o.notes, '{}')::jsonb INTO v_order_notes
        FROM public.reddit_upvote_orders o WHERE o.id = v_task.source_order_id;
        v_draft_text := NULLIF(btrim(v_order_notes->>'comment_text'), '');
      EXCEPTION WHEN others THEN
        v_draft_text := NULL;
      END;
    END IF;
  END IF;

  -- BRANCH A: YouTube Upload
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

  -- BRANCH B: NON-REDDIT TASKS
  ELSIF NOT v_is_reddit_task THEN
    IF COALESCE(v_task.task_category, '') IN (
      'linkedin_like', 'linkedin_follow', 'linkedin_comment',
      'trustpilot_review', 'google_maps_review', 'quora_upvote',
      'yelp_review', 'clutch_review'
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

    -- Bind a unique client photo for Google Maps review orders.
    -- FOR UPDATE OF i SKIP LOCKED: concurrent claims never receive the
    -- same photo; an image whose bound assignment is expired/rejected
    -- (or hard-deleted via ON DELETE SET NULL) returns to the pool.
    IF COALESCE(v_task.task_category, '') = 'google_maps_review'
       AND v_task.source_order_id IS NOT NULL THEN
      SELECT i.id
      INTO v_image_id
      FROM public.reddit_order_review_images i
      WHERE i.order_id = v_task.source_order_id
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

      IF v_image_id IS NOT NULL THEN
        UPDATE public.reddit_order_review_images
        SET assignment_id = v_assignment.id
        WHERE id = v_image_id;
      END IF;
    END IF;

  -- BRANCH C: REDDIT TASKS ONLY
  ELSE
    IF p_reddit_account_id IS NULL THEN
      DELETE FROM public.assignment_write_capabilities
      WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
      RAISE EXCEPTION 'Akun Reddit harus dipilih untuk task Reddit ini.' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_reddit_acc FROM public.reddit_accounts WHERE id = p_reddit_account_id;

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
  WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';

  PERFORM public.sync_task_slot_count(p_task_id);

  RETURN v_assignment;
END;
$function$;

NOTIFY pgrst, 'reload schema';
