-- Historical task availability helper for monthly guarantee.
-- Reconstructs task state intervals from public.audit_log for public.tasks.
-- Global supply semantics: at least one valid non-Reddit task with an open
-- slot must cover the full evaluated interval for a member to have had an
-- opportunity to earn. Fail closed before audit coverage begins.

BEGIN;

CREATE OR REPLACE FUNCTION public.monthly_guarantee_task_available(
  p_start timestamptz,
  p_end timestamptz
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH raw AS (
    SELECT
      al.id,
      al.created_at AS event_at,
      al.action,
      al.row_pk,
      CASE WHEN al.action = 'DELETE' THEN al.old_row ELSE al.new_row END AS state
    FROM public.audit_log al
    WHERE al.table_name = 'tasks'
      AND al.action IN ('INSERT', 'UPDATE', 'DELETE')
      AND al.created_at < p_end
      AND al.row_pk ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ),
  events AS (
    SELECT
      raw.*,
      lead(raw.event_at) OVER (PARTITION BY raw.row_pk ORDER BY raw.event_at, raw.id) AS next_at
    FROM raw
  ),
  baseline AS (
    SELECT DISTINCT row_pk::uuid AS task_id
    FROM events
    WHERE action = 'INSERT'
      AND event_at <= p_start
  ),
  candidate AS (
    SELECT
      greatest(e.event_at, p_start) AS segment_start,
      least(coalesce(e.next_at, p_end), p_end) AS segment_end
    FROM events e
    JOIN baseline b ON b.task_id = e.row_pk::uuid
    WHERE e.event_at < p_end
      AND coalesce(e.next_at, p_end) > p_start
      AND e.action <> 'DELETE'
      AND e.state->>'status' = 'active'
      AND COALESCE((e.state->>'is_hidden')::boolean, false) = false
      AND COALESCE(e.state->>'task_category', '') NOT LIKE 'reddit_%'
      AND COALESCE((e.state->>'current_assignments')::int, 0) < COALESCE((e.state->>'max_assignments')::int, 0)
      AND (
        e.state->>'start_at' IS NULL
        OR (e.state->>'start_at')::timestamptz <= p_start
      )
      AND (
        e.state->>'end_at' IS NULL
        OR (e.state->>'end_at')::timestamptz >= p_end
      )
      AND NOT public.fn_is_invalid_task_url(e.state->>'target_url')
      AND COALESCE(e.state->>'url_status', 'ok') NOT IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
  ),
  ordered AS (
    SELECT
      candidate.*,
      max(segment_end) OVER (
        ORDER BY segment_start, segment_end
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ) AS previous_end
    FROM candidate
  ),
  islands AS (
    SELECT
      ordered.*,
      sum(CASE WHEN previous_end IS NULL OR segment_start > previous_end THEN 1 ELSE 0 END) OVER (
        ORDER BY segment_start, segment_end
        ROWS UNBOUNDED PRECEDING
      ) AS coverage_group
    FROM ordered
  ),
  coverage AS (
    SELECT
      min(segment_start) AS covers_from,
      max(segment_end) AS covers_to
    FROM islands
    GROUP BY coverage_group
  )
  SELECT COALESCE(
    bool_or(covers_from <= p_start AND covers_to >= p_end),
    false
  )
  FROM coverage;
$$;

REVOKE ALL ON FUNCTION public.monthly_guarantee_task_available(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.monthly_guarantee_task_available(timestamptz, timestamptz) TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
