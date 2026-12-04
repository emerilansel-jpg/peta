-- ============================================================
-- Migration: 20261204010000_fix_per_slot_review_drafts_and_images.sql
--
-- Fixes per-slot isolation for multi-draft & photo-attached orders:
--   1. fn_sync_order_drafts_to_task_brief() MUST NOT dump all
--      CLIENT-SUPPLIED TEXTS (TEXT REVIEW #1..#N) into shared tasks.brief
--      for multi-slot / review / photo orders. Each army receives strictly
--      1 draft + 1 unique photo via claim_task_assignment().
--   2. Backfills existing affected tasks (cleans leaked CLIENT-SUPPLIED TEXTS
--      blocks from tasks.brief).
--   3. Upgrades fn_get_my_review_image() to prioritize active in_progress
--      assignments when multiple assignments exist.
--   4. Adds fn_get_task_slot_asset_summary() (safe count/flag summary for
--      PeTa preview) and admin_get_task_slot_assets() (admin-only inspector).
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.fn_sync_order_drafts_to_task_brief(p_order_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.reddit_upvote_orders;
  v_task public.tasks;
  v_service public.straight_services;
  v_notes jsonb := '{}'::jsonb;
  v_stripped_existing text;
  v_base text;
  v_draft text;
  v_draft_count integer := 0;
  v_image_count integer := 0;
  v_total_slots integer := 1;
  v_has_client_texts_leak boolean := false;
  v_is_per_slot_category boolean := false;
BEGIN
  SELECT * INTO v_order
  FROM public.reddit_upvote_orders
  WHERE id = p_order_id;
  IF v_order.id IS NULL THEN RETURN; END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE source_order_id = p_order_id
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_task.id IS NULL THEN RETURN; END IF;

  BEGIN
    v_notes := COALESCE(v_order.notes, '{}')::jsonb;
  EXCEPTION WHEN others THEN
    v_notes := '{}'::jsonb;
  END;

  SELECT COUNT(*) INTO v_draft_count
  FROM public.reddit_order_comment_drafts d
  WHERE d.order_id = p_order_id;

  IF to_regclass('public.reddit_order_review_images') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_image_count
    FROM public.reddit_order_review_images i
    WHERE i.order_id = p_order_id;
  END IF;

  v_has_client_texts_leak := COALESCE(v_task.brief, '') ~* 'CLIENT-SUPPLIED TEXTS?:';

  -- Preserve manual/forum structured briefs when there are no per-slot drafts
  -- and no leaked CLIENT-SUPPLIED TEXTS suffix to clean up.
  IF v_draft_count = 0 AND v_task.task_category = 'forum_comment' AND NOT v_has_client_texts_leak THEN
    RETURN;
  END IF;

  SELECT * INTO v_service
  FROM public.straight_services
  WHERE slug IN (
    NULLIF(btrim(v_notes->>'service'), ''),
    NULLIF(btrim(v_order.target_type), ''),
    NULLIF(btrim(v_task.task_category), '')
  )
  LIMIT 1;

  v_stripped_existing := NULLIF(
    btrim(
      regexp_replace(
        COALESCE(v_task.brief, ''),
        E'\\n*CLIENT-SUPPLIED TEXTS?:[\\s\\S]*$',
        '',
        'i'
      )
    ),
    ''
  );

  v_base := COALESCE(
    NULLIF(btrim(replace(v_notes->>'review_brief', chr(1), '')), ''),
    NULLIF(btrim(replace(v_notes->>'comment_brief', chr(1), '')), ''),
    NULLIF(btrim(replace(v_notes->>'client_notes', chr(1), '')), ''),
    NULLIF(btrim(v_service.worker_brief_template), ''),
    v_stripped_existing,
    NULLIF(btrim(v_service.worker_sop), ''),
    'Kerjakan tugas sesuai instruksi.'
  );

  v_total_slots := GREATEST(
    COALESCE(v_task.drip_total_target, v_task.max_assignments, v_order.requested_upvotes, 1),
    1
  );

  v_is_per_slot_category := COALESCE(v_task.task_category, '') IN (
    'google_maps_review',
    'google_maps_review_targeted',
    'trustpilot_review',
    'yelp_review',
    'clutch_review',
    'clutch_review_english',
    'facebook_page_review',
    'facebook_group_comment',
    'avvo_comment',
    'avvo_review',
    'linkedin_comment'
  );

  -- Multi-slot orders, drip orders, image orders, and per-slot review categories
  -- allocate drafts and photos strictly 1-to-1 inside claim_task_assignment().
  -- Never dump TEXT REVIEW #1..#N into the shared task brief.
  IF v_draft_count > 1
     OR v_total_slots > 1
     OR v_image_count > 0
     OR v_is_per_slot_category THEN
    UPDATE public.tasks
    SET brief = v_base,
        updated_at = now()
    WHERE id = v_task.id;
    RETURN;
  END IF;

  -- Narrow single-slot non-review fallback (e.g., 1-slot forum order with 1 draft)
  SELECT d.comment_text
  INTO v_draft
  FROM public.reddit_order_comment_drafts d
  WHERE d.order_id = p_order_id
  ORDER BY d.draft_index ASC, d.created_at ASC
  LIMIT 1;

  UPDATE public.tasks
  SET brief = CASE
                WHEN v_draft IS NULL OR btrim(v_draft) = '' THEN v_base
                WHEN position(btrim(v_draft) IN v_base) > 0 THEN v_base
                ELSE v_base || E'\n\nCLIENT-SUPPLIED TEXT:\n' || v_draft
              END,
      updated_at = now()
  WHERE id = v_task.id;
END;
$$;

-- Prioritize active in_progress assignment first when resolving the worker's photo.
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

  IF to_regclass('public.reddit_order_review_images') IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT i.storage_path INTO v_path
  FROM public.reddit_order_review_images i
  JOIN public.task_assignments ta ON ta.id = i.assignment_id
  WHERE ta.task_id = p_task_id
    AND ta.user_id = v_uid
    AND ta.status IN ('in_progress', 'submitted', 'approved')
  ORDER BY
    CASE ta.status
      WHEN 'in_progress' THEN 0
      WHEN 'submitted' THEN 1
      ELSE 2
    END,
    ta.created_at DESC,
    i.image_index ASC
  LIMIT 1;

  RETURN v_path;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fn_get_my_review_image(uuid) TO authenticated;

-- Safe summary RPC for PeTa TaskDetail preview: exposes aggregate asset counts
-- and caller's own slot flag WITHOUT leaking drafts or unclaimed image paths.
CREATE OR REPLACE FUNCTION public.fn_get_task_slot_asset_summary(p_task_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_task public.tasks;
  v_total_drafts integer := 0;
  v_available_drafts integer := 0;
  v_total_images integer := 0;
  v_available_images integer := 0;
  v_has_paired_images boolean := false;
  v_my_assignment_has_image boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = p_task_id;

  IF v_task.id IS NULL THEN
    RETURN NULL;
  END IF;

  v_is_admin := COALESCE(public.is_admin(), false);

  IF NOT v_is_admin
     AND NOT (v_task.status = 'active' AND NOT COALESCE(v_task.is_hidden, false))
     AND NOT EXISTS (
       SELECT 1
       FROM public.task_assignments ta
       WHERE ta.task_id = p_task_id
         AND ta.user_id = v_uid
     ) THEN
    RETURN NULL;
  END IF;

  IF v_task.source_order_id IS NOT NULL THEN
    IF to_regclass('public.reddit_order_comment_drafts') IS NOT NULL THEN
      SELECT
        COUNT(*)::int,
        COUNT(*) FILTER (
          WHERE d.assignment_id IS NULL
             OR NOT EXISTS (
               SELECT 1
               FROM public.task_assignments ta
               WHERE ta.id = d.assignment_id
                 AND ta.status IN ('in_progress', 'submitted', 'approved')
             )
        )::int
      INTO v_total_drafts, v_available_drafts
      FROM public.reddit_order_comment_drafts d
      WHERE d.order_id = v_task.source_order_id;
    END IF;

    IF to_regclass('public.reddit_order_review_images') IS NOT NULL THEN
      SELECT
        COUNT(*)::int,
        COUNT(*) FILTER (
          WHERE i.assignment_id IS NULL
             OR NOT EXISTS (
               SELECT 1
               FROM public.task_assignments ta
               WHERE ta.id = i.assignment_id
                 AND ta.status IN ('in_progress', 'submitted', 'approved')
             )
        )::int,
        COALESCE(BOOL_OR(i.draft_index IS NOT NULL), false)
      INTO v_total_images, v_available_images, v_has_paired_images
      FROM public.reddit_order_review_images i
      WHERE i.order_id = v_task.source_order_id;
    END IF;
  END IF;

  IF to_regclass('public.reddit_order_review_images') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.reddit_order_review_images i
      JOIN public.task_assignments ta ON ta.id = i.assignment_id
      WHERE ta.task_id = p_task_id
        AND ta.user_id = v_uid
        AND ta.status IN ('in_progress', 'submitted', 'approved')
    )
    INTO v_my_assignment_has_image;
  END IF;

  RETURN jsonb_build_object(
    'total_drafts', v_total_drafts,
    'available_drafts', v_available_drafts,
    'total_images', v_total_images,
    'available_images', v_available_images,
    'has_paired_images', v_has_paired_images,
    'is_per_slot_allocation', (v_total_drafts > 0 OR v_total_images > 0),
    'my_assignment_has_image', v_my_assignment_has_image
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_get_task_slot_asset_summary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_task_slot_asset_summary(uuid) TO authenticated;

-- Admin-only inspector RPC: returns per-slot drafts + attached client images for
-- PeTa Admin TaskQueue / Admin preview without polluting public tasks.brief.
CREATE OR REPLACE FUNCTION public.admin_get_task_slot_assets(p_order_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_drafts jsonb := '[]'::jsonb;
  v_images jsonb := '[]'::jsonb;
BEGIN
  IF NOT COALESCE(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  IF p_order_id IS NULL THEN
    RETURN jsonb_build_object('drafts', '[]'::jsonb, 'images', '[]'::jsonb);
  END IF;

  IF to_regclass('public.reddit_order_comment_drafts') IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', d.id,
          'draft_index', d.draft_index,
          'comment_text', d.comment_text,
          'assignment_id', d.assignment_id,
          'is_assigned', EXISTS (
            SELECT 1 FROM public.task_assignments ta
            WHERE ta.id = d.assignment_id
              AND ta.status IN ('in_progress', 'submitted', 'approved')
          )
        )
        ORDER BY d.draft_index ASC, d.created_at ASC
      ),
      '[]'::jsonb
    )
    INTO v_drafts
    FROM public.reddit_order_comment_drafts d
    WHERE d.order_id = p_order_id;
  END IF;

  IF to_regclass('public.reddit_order_review_images') IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'image_index', i.image_index,
          'draft_index', i.draft_index,
          'storage_path', i.storage_path,
          'assignment_id', i.assignment_id,
          'is_assigned', EXISTS (
            SELECT 1 FROM public.task_assignments ta
            WHERE ta.id = i.assignment_id
              AND ta.status IN ('in_progress', 'submitted', 'approved')
          )
        )
        ORDER BY i.image_index ASC, i.created_at ASC
      ),
      '[]'::jsonb
    )
    INTO v_images
    FROM public.reddit_order_review_images i
    WHERE i.order_id = p_order_id;
  END IF;

  RETURN jsonb_build_object(
    'drafts', v_drafts,
    'images', v_images
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_task_slot_assets(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_task_slot_assets(bigint) TO authenticated;

-- Backfill existing tasks that had drafts or leaked CLIENT-SUPPLIED TEXTS blocks.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT t.source_order_id
    FROM public.tasks t
    WHERE t.source_order_id IS NOT NULL
      AND (
        EXISTS (
          SELECT 1
          FROM public.reddit_order_comment_drafts d
          WHERE d.order_id = t.source_order_id
        )
        OR COALESCE(t.brief, '') ~* 'CLIENT-SUPPLIED TEXTS?:'
        OR (
          to_regclass('public.reddit_order_review_images') IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.reddit_order_review_images i
            WHERE i.order_id = t.source_order_id
          )
        )
      )
  LOOP
    PERFORM public.fn_sync_order_drafts_to_task_brief(r.source_order_id);
  END LOOP;
END;
$$;

COMMIT;
