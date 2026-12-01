-- Rolling activity KPI windows for Growth & User Performance.
-- Windows include today: 7, 14, and 30 calendar days.
-- Denominator is elapsed Mon-Fri in each window, clamped to registration date.
-- Any claimed assignment status counts as activity.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_growth_rolling_kpi_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_result jsonb;
BEGIN
  IF NOT public.is_admin_or_recruiter() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  WITH windows(period_days, label, period_start, period_end) AS (
    VALUES
      (7, '7 hari', v_today - 6, v_today),
      (14, '14 hari', v_today - 13, v_today),
      (30, '30 hari', v_today - 29, v_today)
  ),
  user_windows AS (
    SELECT
      u.id AS user_id,
      u.full_name,
      u.email,
      u.is_active,
      w.period_days,
      w.label,
      w.period_start,
      w.period_end,
      GREATEST(w.period_start, (u.created_at AT TIME ZONE 'Asia/Jakarta')::date) AS effective_start,
      (
        SELECT count(*)::integer
        FROM generate_series(
          GREATEST(w.period_start, (u.created_at AT TIME ZONE 'Asia/Jakarta')::date),
          w.period_end,
          interval '1 day'
        ) AS days(day)
        WHERE extract(isodow FROM days.day) BETWEEN 1 AND 5
      ) AS target_weekdays
    FROM public.users u
    CROSS JOIN windows w
    WHERE u.role IN ('army', 'hero_army')
  ),
  activity AS (
    SELECT
      uw.user_id,
      uw.period_days,
      count(ta.id)::integer AS counted_tasks,
      count(ta.id) FILTER (WHERE ta.status = 'in_progress')::integer AS in_progress_tasks,
      count(ta.id) FILTER (WHERE ta.status = 'submitted')::integer AS submitted_tasks,
      count(ta.id) FILTER (WHERE ta.status = 'approved')::integer AS approved_tasks,
      count(ta.id) FILTER (WHERE ta.status = 'rejected')::integer AS rejected_tasks,
      count(DISTINCT (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date)::integer AS active_days,
      count(DISTINCT (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date) FILTER (
        WHERE extract(isodow FROM (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date) BETWEEN 1 AND 5
      )::integer AS weekday_active_days,
      count(DISTINCT (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date) FILTER (
        WHERE extract(isodow FROM (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date) IN (6, 7)
      )::integer AS weekend_active_days,
      count(ta.id) FILTER (
        WHERE extract(isodow FROM (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date) IN (6, 7)
      )::integer AS weekend_tasks
    FROM user_windows uw
    LEFT JOIN public.task_assignments ta
      ON COALESCE(ta.user_id, (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)) = uw.user_id
     AND (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN uw.period_start AND uw.period_end
     AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
    GROUP BY uw.user_id, uw.period_days
  ),
  rows AS (
    SELECT
      uw.*,
      COALESCE(a.counted_tasks, 0) AS counted_tasks,
      COALESCE(a.in_progress_tasks, 0) AS in_progress_tasks,
      COALESCE(a.submitted_tasks, 0) AS submitted_tasks,
      COALESCE(a.approved_tasks, 0) AS approved_tasks,
      COALESCE(a.rejected_tasks, 0) AS rejected_tasks,
      COALESCE(a.active_days, 0) AS active_days,
      COALESCE(a.weekday_active_days, 0) AS weekday_active_days,
      COALESCE(a.weekend_active_days, 0) AS weekend_active_days,
      COALESCE(a.weekend_tasks, 0) AS weekend_tasks,
      CASE
        WHEN uw.target_weekdays = 0 THEN 0::numeric
        ELSE round(LEAST(100::numeric, (COALESCE(a.weekday_active_days, 0)::numeric / uw.target_weekdays) * 100), 1)
      END AS kpi_percentage,
      (
        uw.target_weekdays > 0
        AND COALESCE(a.weekday_active_days, 0)::numeric / uw.target_weekdays >= 0.9
      ) AS meets_kpi
    FROM user_windows uw
    LEFT JOIN activity a ON a.user_id = uw.user_id AND a.period_days = uw.period_days
  ),
  period_rows AS (
    SELECT
      period_days,
      max(label) AS label,
      min(period_start) AS period_start,
      max(period_end) AS period_end,
      max(target_weekdays)::integer AS target_weekdays,
      count(*)::integer AS total_members,
      count(*) FILTER (WHERE counted_tasks > 0)::integer AS members_with_activity,
      count(*) FILTER (WHERE meets_kpi)::integer AS members_meeting_kpi,
      COALESCE(round(avg(kpi_percentage), 1), 0) AS average_kpi_percentage,
      COALESCE(sum(counted_tasks), 0)::integer AS total_counted_tasks,
      COALESCE(sum(in_progress_tasks), 0)::integer AS total_in_progress_tasks,
      COALESCE(sum(approved_tasks), 0)::integer AS total_approved_tasks,
      COALESCE(sum(rejected_tasks), 0)::integer AS total_rejected_tasks,
      jsonb_agg(
        jsonb_build_object(
          'user_id', user_id,
          'full_name', full_name,
          'email', email,
          'is_active', is_active,
          'counted_tasks', counted_tasks,
          'in_progress_tasks', in_progress_tasks,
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
        ) ORDER BY kpi_percentage DESC, counted_tasks DESC, full_name ASC
      ) AS users
    FROM rows
    GROUP BY period_days
  )
  SELECT jsonb_build_object(
    'as_of', v_today,
    'kpi_target_percentage', 90,
    'periods', COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'days', period_days,
          'label', label,
          'period_start', period_start,
          'period_end', period_end,
          'target_weekdays', target_weekdays,
          'total_members', total_members,
          'members_with_activity', members_with_activity,
          'members_meeting_kpi', members_meeting_kpi,
          'average_kpi_percentage', average_kpi_percentage,
          'total_counted_tasks', total_counted_tasks,
          'total_in_progress_tasks', total_in_progress_tasks,
          'total_approved_tasks', total_approved_tasks,
          'total_rejected_tasks', total_rejected_tasks,
          'users', users
        ) ORDER BY period_days
      ),
      '[]'::jsonb
    )
  )
  INTO v_result
  FROM period_rows;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_growth_rolling_kpi_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_growth_rolling_kpi_summary() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
