-- Monthly member activity KPI for Growth & User Performance.
-- One counted task = submitted, approved, or manually rejected assignment.
-- Expired/auto-cancelled in_progress assignments are excluded.
-- KPI denominator = elapsed Mon-Fri in the selected month, Asia/Jakarta.
-- Weekend activity is reported separately as a bonus signal.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_growth_kpi_summary(
  p_period text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period text := COALESCE(NULLIF(btrim(p_period), ''), to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM'));
  v_start date;
  v_end date;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_target_weekdays integer := 0;
  v_result jsonb;
BEGIN
  IF NOT public.is_admin_or_recruiter() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  IF v_period !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'period must use YYYY-MM format' USING ERRCODE = '22023';
  END IF;

  v_start := to_date(v_period || '-01', 'YYYY-MM-DD');
  v_end := LEAST(
    (v_start + interval '1 month - 1 day')::date,
    v_today
  );

  IF v_end >= v_start THEN
    SELECT count(*)::integer
    INTO v_target_weekdays
    FROM generate_series(v_start, v_end, interval '1 day') AS days(day)
    WHERE extract(isodow FROM days.day) BETWEEN 1 AND 5;
  END IF;

  WITH assignment_activity AS (
    SELECT
      COALESCE(ta.user_id, ra.user_id) AS user_id,
      (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date AS work_day,
      ta.status,
      ta.admin_notes
    FROM public.task_assignments ta
    LEFT JOIN public.reddit_accounts ra ON ra.id = ta.reddit_account_id
    WHERE COALESCE(ta.user_id, ra.user_id) IS NOT NULL
      AND v_end >= v_start
      AND ta.created_at >= (v_start::timestamp AT TIME ZONE 'Asia/Jakarta')
      AND ta.created_at < ((v_end + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
      AND (
        ta.status IN ('submitted', 'approved')
        OR (
          ta.status = 'rejected'
          AND COALESCE(ta.admin_notes, '') NOT LIKE 'Auto-cancelled:%'
        )
      )
  ), activity_metrics AS (
    SELECT
      aa.user_id,
      count(*)::integer AS counted_tasks,
      count(*) FILTER (WHERE aa.status = 'submitted')::integer AS submitted_tasks,
      count(*) FILTER (WHERE aa.status = 'approved')::integer AS approved_tasks,
      count(*) FILTER (WHERE aa.status = 'rejected')::integer AS rejected_tasks,
      count(DISTINCT aa.work_day)::integer AS active_days,
      count(DISTINCT aa.work_day) FILTER (
        WHERE extract(isodow FROM aa.work_day) BETWEEN 1 AND 5
      )::integer AS weekday_active_days,
      count(DISTINCT aa.work_day) FILTER (
        WHERE extract(isodow FROM aa.work_day) IN (6, 7)
      )::integer AS weekend_active_days,
      count(*) FILTER (
        WHERE extract(isodow FROM aa.work_day) IN (6, 7)
      )::integer AS weekend_tasks
    FROM assignment_activity aa
    GROUP BY aa.user_id
  ), user_metrics AS (
    SELECT
      u.id AS user_id,
      u.full_name,
      u.email,
      u.is_active,
      COALESCE(am.counted_tasks, 0) AS counted_tasks,
      COALESCE(am.submitted_tasks, 0) AS submitted_tasks,
      COALESCE(am.approved_tasks, 0) AS approved_tasks,
      COALESCE(am.rejected_tasks, 0) AS rejected_tasks,
      COALESCE(am.active_days, 0) AS active_days,
      COALESCE(am.weekday_active_days, 0) AS weekday_active_days,
      COALESCE(am.weekend_active_days, 0) AS weekend_active_days,
      COALESCE(am.weekend_tasks, 0) AS weekend_tasks,
      target.target_weekdays,
      CASE
        WHEN target.target_weekdays = 0 THEN 0::numeric
        ELSE round(
          LEAST(100::numeric, (COALESCE(am.weekday_active_days, 0)::numeric / target.target_weekdays) * 100),
          1
        )
      END AS kpi_percentage,
      (
        target.target_weekdays > 0
        AND COALESCE(am.weekday_active_days, 0)::numeric / target.target_weekdays >= 0.9
      ) AS meets_kpi
    FROM public.users u
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS target_weekdays
      FROM generate_series(
        GREATEST(v_start, (u.created_at AT TIME ZONE 'Asia/Jakarta')::date),
        v_end,
        interval '1 day'
      ) AS member_days(day)
      WHERE extract(isodow FROM member_days.day) BETWEEN 1 AND 5
    ) target
    LEFT JOIN activity_metrics am ON am.user_id = u.id
    WHERE u.role IN ('army', 'hero_army')
  )
  SELECT jsonb_build_object(
    'period', v_period,
    'period_start', v_start,
    'period_end', v_end,
    'target_weekdays', v_target_weekdays,
    'kpi_target_percentage', 90,
    'total_members', count(*)::integer,
    'members_with_activity', count(*) FILTER (WHERE counted_tasks > 0)::integer,
    'members_meeting_kpi', count(*) FILTER (WHERE meets_kpi)::integer,
    'average_kpi_percentage', COALESCE(round(avg(kpi_percentage), 1), 0),
    'total_counted_tasks', COALESCE(sum(counted_tasks), 0)::integer,
    'total_approved_tasks', COALESCE(sum(approved_tasks), 0)::integer,
    'total_rejected_tasks', COALESCE(sum(rejected_tasks), 0)::integer,
    'users', COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'user_id', user_id,
          'full_name', full_name,
          'email', email,
          'is_active', is_active,
          'counted_tasks', counted_tasks,
          'submitted_tasks', submitted_tasks,
          'approved_tasks', approved_tasks,
          'rejected_tasks', rejected_tasks,
          'active_days', active_days,
          'weekday_active_days', weekday_active_days,
          'weekend_active_days', weekend_active_days,
          'weekend_tasks', weekend_tasks,
          'target_weekdays', target_weekdays,
          'kpi_percentage', kpi_percentage,
          'meets_kpi', meets_kpi
        )
        ORDER BY kpi_percentage DESC, counted_tasks DESC, full_name ASC
      ),
      '[]'::jsonb
    )
  )
  INTO v_result
  FROM user_metrics;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_growth_kpi_summary(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_growth_kpi_summary(text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
