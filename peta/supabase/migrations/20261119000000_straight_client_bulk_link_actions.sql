-- ============================================================
-- Migration: 20261119000000_straight_client_bulk_link_actions.sql
--
-- Bulk companion to 20261110020000 (per-order broken-URL resubmit):
-- lets a client replace many broken/410/search-page links in one call
-- and cancel every flagged order (with automatic pro-rata credit
-- refund via trg_reddit_order_cancel_refund) in one call instead of
-- clicking orders one by one.
-- ============================================================

-- 1. Bulk URL replacement: p_updates = [{"order_id": 231, "new_url": "https://..."}, ...]
--    Reuses fn_client_update_broken_order_url per row (ownership, broken-flag,
--    locked-submission and service url_pattern validation all apply) inside a
--    subtransaction so one bad URL does not block the rest. Partial success.
CREATE OR REPLACE FUNCTION public.fn_client_bulk_update_broken_urls(p_updates jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_idx int;
  v_n int;
  v_order_id bigint;
  v_new_url text;
  v_ok boolean;
  v_err text;
  v_results jsonb := '[]'::jsonb;
  v_succeeded int := 0;
  v_failed int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = 'P0001';
  END IF;

  IF p_updates IS NULL OR jsonb_typeof(p_updates) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_updates must be a JSON array of {order_id, new_url} objects.' USING ERRCODE = 'P0001';
  END IF;

  v_n := jsonb_array_length(p_updates);
  IF v_n = 0 THEN
    RAISE EXCEPTION 'No URL updates supplied.' USING ERRCODE = 'P0001';
  END IF;
  IF v_n > 200 THEN
    RAISE EXCEPTION 'Bulk replacement is limited to 200 orders per call.' USING ERRCODE = 'P0001';
  END IF;

  FOR v_idx IN 0 .. v_n - 1 LOOP
    v_item := p_updates -> v_idx;
    v_order_id := NULL;
    v_new_url := NULL;
    v_ok := false;
    v_err := NULL;

    BEGIN
      v_order_id := (v_item ->> 'order_id')::bigint;
      v_new_url := btrim(COALESCE(v_item ->> 'new_url', ''));
    EXCEPTION WHEN OTHERS THEN
      v_err := 'Invalid payload: each entry needs an order_id and a new_url.';
    END;

    IF v_err IS NULL THEN
      BEGIN
        PERFORM public.fn_client_update_broken_order_url(v_order_id, v_new_url);
        v_ok := true;
        v_succeeded := v_succeeded + 1;
      EXCEPTION WHEN OTHERS THEN
        v_err := SQLERRM;
        v_failed := v_failed + 1;
      END;
    ELSE
      v_failed := v_failed + 1;
    END IF;

    v_results := v_results || jsonb_build_object(
      'order_id', v_order_id,
      'ok', v_ok,
      'error', v_err,
      'new_url', v_new_url
    );
  END LOOP;

  RETURN jsonb_build_object(
    'ok', v_failed = 0,
    'processed', v_n,
    'succeeded', v_succeeded,
    'failed', v_failed,
    'results', v_results
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fn_client_bulk_update_broken_urls(jsonb) TO authenticated;

-- 2. Bulk cancel of every flagged broken-URL order owned by the caller.
--    p_order_ids NULL = all currently flagged orders; a JSON array of ids
--    restricts the batch. Non-flagged / completed ids are silently skipped.
--    Credit refund happens automatically per order via the cancel trigger
--    (pro-rata on undelivered units). refund_credits_total mirrors that math.
CREATE OR REPLACE FUNCTION public.fn_client_bulk_cancel_broken_orders(p_order_ids jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ids bigint[];
  v_rec RECORD;
  v_ok boolean;
  v_err text;
  v_refund int;
  v_results jsonb := '[]'::jsonb;
  v_cancelled int := 0;
  v_failed int := 0;
  v_refund_total bigint := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = 'P0001';
  END IF;

  IF p_order_ids IS NOT NULL
     AND jsonb_typeof(p_order_ids) = 'array'
     AND jsonb_array_length(p_order_ids) > 0 THEN
    SELECT array_agg(btrim(x)::bigint)
    INTO v_ids
    FROM jsonb_array_elements_text(p_order_ids) AS x
    WHERE btrim(x) ~ '^[0-9]+$';
  END IF;

  FOR v_rec IN
    SELECT o.id,
           GREATEST(COALESCE(o.requested_upvotes, 1), 1) AS requested,
           COALESCE(o.delivered_upvotes, 0) AS delivered,
           COALESCE(o.cost_credits, 0) AS cost
    FROM public.reddit_upvote_orders o
    WHERE o.user_id = v_uid
      AND o.status IN ('pending', 'processing', 'paused')
      AND COALESCE(o.delivered_upvotes, 0) < COALESCE(o.requested_upvotes, 1)
      AND (v_ids IS NULL OR o.id = ANY(v_ids))
      AND (
        EXISTS (
          SELECT 1 FROM public.tasks t
          WHERE t.source_order_id = o.id
            AND COALESCE(t.url_status, 'ok') IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
        )
        OR (
          COALESCE(
            (SELECT t.task_category FROM public.tasks t WHERE t.source_order_id = o.id LIMIT 1),
            ''
          ) <> 'reddit_challenge'
          AND public.fn_is_invalid_task_url(o.thread_url)
        )
      )
    ORDER BY o.id
  LOOP
    v_ok := false;
    v_err := NULL;
    v_refund := NULL;

    BEGIN
      PERFORM public.fn_client_cancel_order(
        v_rec.id,
        'Bulk cancelled by client - flagged broken/410/search-page target URL'
      );
      v_ok := true;
      v_cancelled := v_cancelled + 1;
      v_refund := (v_rec.requested - v_rec.delivered) * v_rec.cost / v_rec.requested;
      v_refund_total := v_refund_total + v_refund;
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
      v_failed := v_failed + 1;
    END;

    v_results := v_results || jsonb_build_object(
      'order_id', v_rec.id,
      'ok', v_ok,
      'error', v_err,
      'refund_credits', v_refund
    );
  END LOOP;

  RETURN jsonb_build_object(
    'ok', v_failed = 0,
    'processed', v_cancelled + v_failed,
    'succeeded', v_cancelled,
    'failed', v_failed,
    'refund_credits_total', v_refund_total,
    'results', v_results
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fn_client_bulk_cancel_broken_orders(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
