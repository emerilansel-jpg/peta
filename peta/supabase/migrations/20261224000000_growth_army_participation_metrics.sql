-- Add accurate Army participation rates and per-acquisition breakdowns
-- to get_growth_overview() so /admin/growth shows Total Army and
-- real participation across 7d, 14d, 30d, current month, and lifetime.

CREATE OR REPLACE FUNCTION public.get_growth_overview(
  p_start_date timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_end_date timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_campaign_id uuid DEFAULT NULL::uuid,
  p_recruiter_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_month_start date := date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_res jsonb;
  v_total_users int;
  v_legacy_users int;
  v_invitation_users int;
  v_organic_users int;
  v_active_users int;
  v_at_risk_users int;
  v_inactive_users int;
  v_never_logged_in int;
  v_never_submitted_task int;
  v_inv_created int;
  v_inv_sent int;
  v_inv_clicked int;
  v_inv_registered int;
  v_inv_first_task int;
  v_inv_active int;
  v_inv_inactive int;
  v_participation jsonb;
BEGIN
  IF NOT public.is_admin_or_recruiter() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  -- Global user stats (PeTa Army / Hero Army only)
  SELECT
    count(*),
    count(*) FILTER (WHERE acquisition_type = 'legacy'),
    count(*) FILTER (WHERE acquisition_type = 'invitation'),
    count(*) FILTER (WHERE acquisition_type = 'organic'),
    count(*) FILTER (WHERE last_task_activity_at >= (v_now - interval '3 days')),
    count(*) FILTER (WHERE last_task_activity_at < (v_now - interval '3 days') AND last_task_activity_at >= (v_now - interval '7 days')),
    count(*) FILTER (WHERE last_task_activity_at < (v_now - interval '7 days') OR (last_task_activity_at IS NULL AND first_login_at IS NOT NULL)),
    count(*) FILTER (WHERE first_login_at IS NULL AND last_login_at IS NULL),
    count(*) FILTER (WHERE first_task_submitted_at IS NULL)
  INTO
    v_total_users,
    v_legacy_users,
    v_invitation_users,
    v_organic_users,
    v_active_users,
    v_at_risk_users,
    v_inactive_users,
    v_never_logged_in,
    v_never_submitted_task
  FROM public.users
  WHERE role IN ('army', 'hero_army')
    AND (p_campaign_id IS NULL OR campaign_id = p_campaign_id)
    AND (p_recruiter_id IS NULL OR recruiter_id = p_recruiter_id)
    AND (p_start_date IS NULL OR created_at >= p_start_date)
    AND (p_end_date IS NULL OR created_at <= p_end_date);

  -- Real participation & per-acquisition breakdown backed by task_assignments (Asia/Jakarta windows)
  WITH scoped_army AS (
    SELECT
      u.id,
      u.is_active,
      CASE
        WHEN u.acquisition_type IN ('legacy', 'invitation', 'organic') THEN u.acquisition_type
        ELSE 'organic'
      END AS acq_bucket
    FROM public.users u
    WHERE u.role IN ('army', 'hero_army')
      AND (p_campaign_id IS NULL OR u.campaign_id = p_campaign_id)
      AND (p_recruiter_id IS NULL OR u.recruiter_id = p_recruiter_id)
      AND (p_start_date IS NULL OR u.created_at >= p_start_date)
      AND (p_end_date IS NULL OR u.created_at <= p_end_date)
  ),
  army_activity AS (
    SELECT
      sa.id AS user_id,
      bool_or(
        ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS has_attempt,
      bool_or(ta.status IN ('submitted', 'approved')) AS has_submitted,
      bool_or(ta.status = 'approved') AS has_approved,
      bool_or(
        (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 6)
        AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS active_7d,
      bool_or(
        (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 13)
        AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS active_14d,
      bool_or(
        (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 29)
        AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS active_30d,
      bool_or(
        (ta.created_at AT TIME ZONE 'Asia/Jakarta')::date >= v_month_start
        AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS active_this_month
    FROM scoped_army sa
    LEFT JOIN public.task_assignments ta
      ON COALESCE(
        ta.user_id,
        (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)
      ) = sa.id
    GROUP BY sa.id
  ),
  joined AS (
    SELECT
      sa.id,
      sa.is_active,
      sa.acq_bucket,
      COALESCE(aa.has_attempt, false) AS has_attempt,
      COALESCE(aa.has_submitted, false) AS has_submitted,
      COALESCE(aa.has_approved, false) AS has_approved,
      COALESCE(aa.active_7d, false) AS active_7d,
      COALESCE(aa.active_14d, false) AS active_14d,
      COALESCE(aa.active_30d, false) AS active_30d,
      COALESCE(aa.active_this_month, false) AS active_this_month
    FROM scoped_army sa
    LEFT JOIN army_activity aa ON aa.user_id = sa.id
  ),
  overall AS (
    SELECT
      count(*)::int AS total_army,
      count(*) FILTER (WHERE is_active)::int AS active_accounts,
      count(*) FILTER (WHERE has_attempt)::int AS ever_attempted,
      count(*) FILTER (WHERE has_submitted)::int AS ever_submitted,
      count(*) FILTER (WHERE has_approved)::int AS ever_approved,
      count(*) FILTER (WHERE active_7d)::int AS active_7d,
      count(*) FILTER (WHERE active_14d)::int AS active_14d,
      count(*) FILTER (WHERE active_30d)::int AS active_30d,
      count(*) FILTER (WHERE active_this_month)::int AS active_this_month
    FROM joined
  ),
  acq_buckets(acq) AS (
    VALUES ('legacy'), ('invitation'), ('organic')
  ),
  acq_rows AS (
    SELECT
      b.acq,
      count(j.id)::int AS total,
      count(j.id) FILTER (WHERE j.has_attempt)::int AS ever_attempted,
      count(j.id) FILTER (WHERE j.has_submitted)::int AS ever_submitted,
      count(j.id) FILTER (WHERE j.has_approved)::int AS ever_approved,
      count(j.id) FILTER (WHERE j.active_7d)::int AS active_7d,
      count(j.id) FILTER (WHERE j.active_30d)::int AS active_30d
    FROM acq_buckets b
    LEFT JOIN joined j ON j.acq_bucket = b.acq
    GROUP BY b.acq
  ),
  acq_json AS (
    SELECT jsonb_object_agg(
      acq,
      jsonb_build_object(
        'total', total,
        'ever_attempted', ever_attempted,
        'ever_attempted_rate', COALESCE(round((ever_attempted::numeric / NULLIF(total, 0)) * 100, 1), 0),
        'ever_submitted', ever_submitted,
        'ever_submitted_rate', COALESCE(round((ever_submitted::numeric / NULLIF(total, 0)) * 100, 1), 0),
        'ever_approved', ever_approved,
        'ever_approved_rate', COALESCE(round((ever_approved::numeric / NULLIF(total, 0)) * 100, 1), 0),
        'active_7d', active_7d,
        'active_7d_rate', COALESCE(round((active_7d::numeric / NULLIF(total, 0)) * 100, 1), 0),
        'active_30d', active_30d,
        'active_30d_rate', COALESCE(round((active_30d::numeric / NULLIF(total, 0)) * 100, 1), 0)
      )
    ) AS data
    FROM acq_rows
  )
  SELECT jsonb_build_object(
    'total_army', o.total_army,
    'active_accounts', o.active_accounts,
    'ever_attempted', o.ever_attempted,
    'ever_attempted_rate', COALESCE(round((o.ever_attempted::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
    'ever_submitted', o.ever_submitted,
    'ever_submitted_rate', COALESCE(round((o.ever_submitted::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
    'ever_approved', o.ever_approved,
    'ever_approved_rate', COALESCE(round((o.ever_approved::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
    'active_7d', o.active_7d,
    'active_7d_rate', COALESCE(round((o.active_7d::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
    'active_14d', o.active_14d,
    'active_14d_rate', COALESCE(round((o.active_14d::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
    'active_30d', o.active_30d,
    'active_30d_rate', COALESCE(round((o.active_30d::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
    'active_this_month', o.active_this_month,
    'active_this_month_rate', COALESCE(round((o.active_this_month::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
    'by_acquisition', COALESCE(aj.data, '{}'::jsonb)
  )
  INTO v_participation
  FROM overall o
  CROSS JOIN acq_json aj;

  -- Recruitment stats
  SELECT
    count(*),
    count(*) FILTER (WHERE status <> 'created'),
    count(*) FILTER (WHERE click_count > 0 OR status IN ('clicked', 'registered', 'first_login', 'first_task_submitted', 'active')),
    count(*) FILTER (WHERE registered_at IS NOT NULL OR status IN ('registered', 'first_login', 'first_task_submitted', 'active')),
    count(*) FILTER (WHERE first_task_submitted_at IS NOT NULL OR status = 'first_task_submitted'),
    count(*) FILTER (WHERE status = 'active'),
    count(*) FILTER (WHERE status = 'inactive')
  INTO
    v_inv_created,
    v_inv_sent,
    v_inv_clicked,
    v_inv_registered,
    v_inv_first_task,
    v_inv_active,
    v_inv_inactive
  FROM public.invitations
  WHERE (p_campaign_id IS NULL OR campaign_id = p_campaign_id)
    AND (p_recruiter_id IS NULL OR recruiter_id = p_recruiter_id)
    AND (p_start_date IS NULL OR created_at >= p_start_date)
    AND (p_end_date IS NULL OR created_at <= p_end_date);

  v_res := jsonb_build_object(
    'users', jsonb_build_object(
      'total', v_total_users,
      'legacy', v_legacy_users,
      'invitation', v_invitation_users,
      'organic', v_organic_users,
      'active', v_active_users,
      'at_risk', v_at_risk_users,
      'inactive', v_inactive_users,
      'never_logged_in', v_never_logged_in,
      'never_submitted_task', v_never_submitted_task
    ),
    'participation', v_participation,
    'recruitment', jsonb_build_object(
      'created', v_inv_created,
      'sent', v_inv_sent,
      'clicked', v_inv_clicked,
      'registered', v_inv_registered,
      'first_task', v_inv_first_task,
      'active', v_inv_active,
      'inactive', v_inv_inactive
    ),
    'funnel', jsonb_build_array(
      jsonb_build_object('step', 'Invitation Created', 'count', v_inv_created),
      jsonb_build_object('step', 'Invitation Sent', 'count', v_inv_sent),
      jsonb_build_object('step', 'Link Clicked', 'count', v_inv_clicked),
      jsonb_build_object('step', 'Registered', 'count', v_inv_registered),
      jsonb_build_object('step', 'First Task Submitted', 'count', v_inv_first_task),
      jsonb_build_object('step', 'Active Member', 'count', v_inv_active)
    )
  );

  RETURN v_res;
END;
$function$;
