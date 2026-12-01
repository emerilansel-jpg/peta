-- Monthly guarantee: compensate only when no valid task was available.
-- A member who ignores an available task is not eligible for the top-up.
-- Existing history/credits are preserved for explicit audit and review.

BEGIN;

DO $patch$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid)
  INTO v_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'process_monthly_guarantee'
    AND oidvectortypes(p.proargtypes) = 'text,boolean';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'process_monthly_guarantee not found' USING ERRCODE = 'P0001';
  END IF;

  v_old := $needle$  v_existing_id uuid;$needle$;
  v_new := $needle$  v_existing_id uuid;
  v_task_was_available boolean := false;$needle$;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'guarantee declaration marker not found' USING ERRCODE = 'P0001';
  END IF;
  v_def := replace(v_def, v_old, v_new);

  v_old := $needle$  -- Query eligible members:$needle$;
  v_new := $needle$  -- A valid task opportunity anywhere in the evaluated period
  -- means the member could earn; no claim means no compensation.
  SELECT EXISTS (
    SELECT 1
    FROM public.tasks t
    WHERE COALESCE(t.is_hidden, false) = false
      AND COALESCE(t.url_status, 'ok') NOT IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
      AND COALESCE(t.max_assignments, 0) > 0
      AND t.created_at < v_end_ts
      AND COALESCE(t.end_at, v_end_ts) >= v_start_ts
      AND (t.start_at IS NULL OR t.start_at < v_end_ts)
      AND (
        t.created_at >= v_start_ts
        OR t.status = 'active'
        OR EXISTS (
          SELECT 1
          FROM public.task_assignments ta_avail
          WHERE ta_avail.task_id = t.id
            AND ta_avail.created_at >= v_start_ts
            AND ta_avail.created_at < v_end_ts
        )
      )
  ) INTO v_task_was_available;

  -- Query eligible members:$needle$;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'guarantee eligibility marker not found' USING ERRCODE = 'P0001';
  END IF;
  v_def := replace(v_def, v_old, v_new);

  v_old := $needle$    -- Calculate total task earnings in previous calendar month from user_credits$needle$;
  v_new := $needle$    IF v_task_was_available THEN
      v_details := v_details || jsonb_build_object(
        'user_id', v_user.id,
        'full_name', v_user.full_name,
        'email', v_user.email,
        'status', 'skipped_task_was_available',
        'top_up_amount', 0
      );
      v_processed := v_processed + 1;
      CONTINUE;
    END IF;

    -- Calculate total task earnings in previous calendar month from user_credits$needle$;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'guarantee earnings marker not found' USING ERRCODE = 'P0001';
  END IF;
  v_def := replace(v_def, v_old, v_new);

  EXECUTE v_def;
END;
$patch$;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- Audit already-issued records before any reversal decision:
-- SELECT h.period, h.user_id, u.full_name, h.top_up_amount
-- FROM public.monthly_guarantee_history h
-- JOIN public.users u ON u.id = h.user_id
-- WHERE h.period = '2026-11' AND h.top_up_amount > 0
-- ORDER BY u.full_name;
