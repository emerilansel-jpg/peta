-- Enforce true 14-day task-based Active Army rule across Growth & Monitoring:
-- 1. Active Army = Army who actually worked on a non-auto-cancelled task within
--    the last 14 days (Asia/Jakarta calendar days >= v_today - 13).
-- 2. Inactive >14d = anyone without valid task work in the last 14 days
--    (split into Lapsed >14d vs Never Attempted).
-- 3. Stop tg_record_task_activity_and_sync_user() from letting auto-cancelled
--    claims or late admin reviews bump last_task_activity_at, and backfill
--    users.last_task_activity_at cleanly.

BEGIN;

-- 1. Fix activity trigger so only genuine Army task work updates last_task_activity_at
CREATE OR REPLACE FUNCTION public.tg_record_task_activity_and_sync_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_user_id uuid;
  v_event text;
  v_recomputed_last timestamptz;
BEGIN
  v_user_id := COALESCE(NEW.user_id, (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = NEW.reddit_account_id));
  IF v_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_event := 'task_started';
  ELSIF NEW.status = 'submitted' AND (OLD.status IS DISTINCT FROM 'submitted') THEN
    v_event := 'task_submitted';
  ELSIF NEW.status = 'approved' AND (OLD.status IS DISTINCT FROM 'approved') THEN
    v_event := 'task_approved';
  ELSIF NEW.status = 'rejected' AND (OLD.status IS DISTINCT FROM 'rejected') THEN
    IF COALESCE(NEW.admin_notes, '') ILIKE 'Auto-cancelled:%' THEN
      v_event := 'task_expired';
    ELSE
      v_event := 'task_rejected';
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.task_activity_logs (user_id, task_id, assignment_id, event_type, metadata)
  VALUES (
    v_user_id,
    NEW.task_id,
    NEW.id,
    v_event,
    jsonb_build_object('status', NEW.status, 'notes', NEW.admin_notes)
  );

  -- Only genuine worker actions (claim / submit) advance last_task_activity_at.
  -- When a claim expires (Auto-cancelled), roll back to previous valid task timestamp.
  IF v_event IN ('task_started', 'task_submitted') THEN
    UPDATE public.users
    SET last_task_activity_at = GREATEST(COALESCE(last_task_activity_at, '-infinity'::timestamptz), now()),
        first_task_submitted_at = CASE
          WHEN v_event = 'task_submitted' AND first_task_submitted_at IS NULL THEN now()
          ELSE first_task_submitted_at
        END
    WHERE id = v_user_id;
  ELSIF v_event = 'task_expired' THEN
    SELECT MAX(GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at)))
    INTO v_recomputed_last
    FROM public.task_assignments ta
    WHERE COALESCE(
        ta.user_id,
        (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)
      ) = v_user_id
      AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
      AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%');

    UPDATE public.users
    SET last_task_activity_at = v_recomputed_last
    WHERE id = v_user_id;
  END IF;

  IF v_event = 'task_submitted' THEN
    UPDATE public.invitations
    SET first_task_submitted_at = COALESCE(first_task_submitted_at, now()),
        status = CASE
          WHEN status IN ('registered', 'first_login') THEN 'first_task_submitted'
          ELSE status
        END,
        updated_at = now()
    WHERE registered_user_id = v_user_id;
  END IF;

  RETURN NEW;
END;
$function$;

-- Backfill last_task_activity_at across all Army accounts from genuine non-auto-cancelled task work
WITH real_work AS (
  SELECT
    u.id AS user_id,
    MAX(GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at))) FILTER (
      WHERE ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
    ) AS last_work_at
  FROM public.users u
  LEFT JOIN public.task_assignments ta
    ON COALESCE(
      ta.user_id,
      (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)
    ) = u.id
  WHERE u.role IN ('army', 'hero_army')
  GROUP BY u.id
)
UPDATE public.users u
SET last_task_activity_at = rw.last_work_at
FROM real_work rw
WHERE u.id = rw.user_id
  AND u.last_task_activity_at IS DISTINCT FROM rw.last_work_at;

-- 2. Update get_growth_overview() so users.active / inactive strictly follow the 14-day task-work cutoff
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

  WITH scoped_army AS (
    SELECT
      u.id,
      u.is_active,
      u.first_login_at,
      u.last_login_at,
      u.first_task_submitted_at,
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
        (GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at)) AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 6)
        AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS active_7d,
      bool_or(
        (GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at)) AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 13)
        AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS active_14d,
      bool_or(
        (GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at)) AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 29)
        AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
        AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS active_30d,
      bool_or(
        (GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at)) AT TIME ZONE 'Asia/Jakarta')::date >= v_month_start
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
      sa.first_login_at,
      sa.last_login_at,
      sa.first_task_submitted_at,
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
      count(*) FILTER (WHERE acq_bucket = 'legacy')::int AS legacy_users,
      count(*) FILTER (WHERE acq_bucket = 'invitation')::int AS invitation_users,
      count(*) FILTER (WHERE acq_bucket = 'organic')::int AS organic_users,
      count(*) FILTER (WHERE is_active)::int AS active_accounts,
      count(*) FILTER (WHERE first_login_at IS NULL AND last_login_at IS NULL)::int AS never_logged_in,
      count(*) FILTER (WHERE NOT has_attempt)::int AS never_attempted,
      count(*) FILTER (WHERE has_attempt AND NOT active_14d)::int AS lapsed_14d,
      count(*) FILTER (WHERE NOT active_14d)::int AS inactive_14d,
      count(*) FILTER (WHERE active_14d AND NOT active_7d)::int AS at_risk_8_14d,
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
      count(j.id) FILTER (WHERE j.active_14d)::int AS active_14d,
      count(j.id) FILTER (WHERE NOT j.active_14d)::int AS inactive_14d,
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
        'active_14d', active_14d,
        'active_14d_rate', COALESCE(round((active_14d::numeric / NULLIF(total, 0)) * 100, 1), 0),
        'inactive_14d', inactive_14d,
        'active_30d', active_30d,
        'active_30d_rate', COALESCE(round((active_30d::numeric / NULLIF(total, 0)) * 100, 1), 0)
      )
    ) AS data
    FROM acq_rows
  )
  SELECT
    o.total_army,
    o.legacy_users,
    o.invitation_users,
    o.organic_users,
    o.active_14d,
    o.at_risk_8_14d,
    o.inactive_14d,
    o.never_logged_in,
    o.never_attempted,
    jsonb_build_object(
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
      'inactive_14d', o.inactive_14d,
      'inactive_14d_rate', COALESCE(round((o.inactive_14d::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
      'lapsed_14d', o.lapsed_14d,
      'lapsed_14d_rate', COALESCE(round((o.lapsed_14d::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
      'never_attempted', o.never_attempted,
      'never_attempted_rate', COALESCE(round((o.never_attempted::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
      'at_risk_8_14d', o.at_risk_8_14d,
      'active_30d', o.active_30d,
      'active_30d_rate', COALESCE(round((o.active_30d::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
      'active_this_month', o.active_this_month,
      'active_this_month_rate', COALESCE(round((o.active_this_month::numeric / NULLIF(o.total_army, 0)) * 100, 1), 0),
      'by_acquisition', COALESCE(aj.data, '{}'::jsonb)
    )
  INTO
    v_total_users,
    v_legacy_users,
    v_invitation_users,
    v_organic_users,
    v_active_users,
    v_at_risk_users,
    v_inactive_users,
    v_never_logged_in,
    v_never_submitted_task,
    v_participation
  FROM overall o
  CROSS JOIN acq_json aj;

  -- Recruitment stats (active = invited Army who genuinely worked on tasks within last 14 days)
  WITH inv_scoped AS (
    SELECT
      i.*,
      EXISTS (
        SELECT 1
        FROM public.task_assignments ta
        WHERE i.registered_user_id IS NOT NULL
          AND COALESCE(
            ta.user_id,
            (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)
          ) = i.registered_user_id
          AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
          AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
          AND (GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at)) AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 13)
      ) AS is_active_14d
    FROM public.invitations i
    WHERE (p_campaign_id IS NULL OR i.campaign_id = p_campaign_id)
      AND (p_recruiter_id IS NULL OR i.recruiter_id = p_recruiter_id)
      AND (p_start_date IS NULL OR i.created_at >= p_start_date)
      AND (p_end_date IS NULL OR i.created_at <= p_end_date)
  )
  SELECT
    count(*),
    count(*) FILTER (WHERE status <> 'created'),
    count(*) FILTER (WHERE click_count > 0 OR status IN ('clicked', 'registered', 'first_login', 'first_task_submitted', 'active')),
    count(*) FILTER (WHERE registered_at IS NOT NULL OR status IN ('registered', 'first_login', 'first_task_submitted', 'active')),
    count(*) FILTER (WHERE first_task_submitted_at IS NOT NULL OR status = 'first_task_submitted'),
    count(*) FILTER (WHERE is_active_14d),
    count(*) FILTER (WHERE (registered_at IS NOT NULL OR status IN ('registered', 'first_login', 'first_task_submitted', 'active')) AND NOT is_active_14d)
  INTO
    v_inv_created,
    v_inv_sent,
    v_inv_clicked,
    v_inv_registered,
    v_inv_first_task,
    v_inv_active,
    v_inv_inactive
  FROM inv_scoped;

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
      jsonb_build_object('step', 'Active Member (<=14d)', 'count', v_inv_active)
    )
  );

  RETURN v_res;
END;
$function$;

-- 3. Update get_user_activity_monitoring() to apply the 14-day genuine task work cutoff
CREATE OR REPLACE FUNCTION public.get_user_activity_monitoring(
  p_search text DEFAULT NULL::text,
  p_acquisition_type text DEFAULT NULL::text,
  p_activity_status text DEFAULT NULL::text,
  p_campaign_id uuid DEFAULT NULL::uuid,
  p_recruiter_id uuid DEFAULT NULL::uuid,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_res jsonb;
BEGIN
  IF NOT public.is_admin_or_recruiter() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  WITH real_work AS (
    SELECT
      COALESCE(
        ta.user_id,
        (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)
      ) AS uid,
      MAX(GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at))) FILTER (
        WHERE ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
          AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS real_last_work_at
    FROM public.task_assignments ta
    GROUP BY 1
  ),
  user_base AS (
    SELECT
      u.id,
      u.full_name,
      u.email,
      u.whatsapp,
      u.role,
      u.acquisition_type,
      u.created_at,
      u.first_login_at,
      u.last_login_at,
      u.first_task_submitted_at,
      COALESCE(rw.real_last_work_at, u.last_task_activity_at) AS effective_last_work_at,
      u.invitation_id,
      u.campaign_id,
      u.recruiter_id,
      c.campaign_name,
      rec.full_name AS recruiter_name,
      inv.invitation_code,
      rw.real_last_work_at,
      CASE
        WHEN u.last_login_at IS NULL AND u.first_login_at IS NULL THEN 'not_started'
        WHEN rw.real_last_work_at IS NULL THEN 'logged_in_no_task'
        WHEN (rw.real_last_work_at AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 13) THEN 'active'
        ELSE 'inactive'
      END AS computed_activity_status,
      (
        rw.real_last_work_at IS NOT NULL
        AND (rw.real_last_work_at AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 13)
        AND (rw.real_last_work_at AT TIME ZONE 'Asia/Jakarta')::date < (v_today - 6)
      ) AS is_at_risk_8_14d
    FROM public.users u
    LEFT JOIN real_work rw ON rw.uid = u.id
    LEFT JOIN public.invitation_campaigns c ON c.id = u.campaign_id
    LEFT JOIN public.users rec ON rec.id = u.recruiter_id
    LEFT JOIN public.invitations inv ON inv.id = u.invitation_id
    WHERE u.role IN ('army', 'hero_army')
      AND (p_acquisition_type IS NULL OR p_acquisition_type = 'all' OR u.acquisition_type = p_acquisition_type)
      AND (p_campaign_id IS NULL OR u.campaign_id = p_campaign_id)
      AND (p_recruiter_id IS NULL OR u.recruiter_id = p_recruiter_id)
      AND (
        p_search IS NULL OR trim(p_search) = '' OR
        u.full_name ILIKE '%' || trim(p_search) || '%' OR
        u.email ILIKE '%' || trim(p_search) || '%' OR
        u.whatsapp ILIKE '%' || trim(p_search) || '%' OR
        inv.invitation_code ILIKE '%' || trim(p_search) || '%'
      )
  ),
  filtered_base AS (
    SELECT *, count(*) OVER() AS full_count
    FROM user_base
    WHERE (
      p_activity_status IS NULL
      OR p_activity_status = 'all'
      OR (p_activity_status = 'at_risk' AND is_at_risk_8_14d)
      OR (p_activity_status <> 'at_risk' AND computed_activity_status = p_activity_status)
    )
  ),
  paginated AS (
    SELECT *
    FROM filtered_base
    ORDER BY created_at DESC
    LIMIT p_limit OFFSET p_offset
  ),
  task_metrics AS (
    SELECT
      p.id AS user_id,
      count(ta.id) FILTER (
        WHERE ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
          AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS total_submitted,
      count(ta.id) FILTER (
        WHERE (GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at)) AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 6)
          AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
          AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS tasks_7d,
      count(ta.id) FILTER (WHERE ta.status = 'approved') AS total_approved,
      count(ta.id) FILTER (
        WHERE ta.status = 'rejected'
          AND NOT (COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS total_rejected
    FROM paginated p
    LEFT JOIN public.task_assignments ta
      ON COALESCE(
        ta.user_id,
        (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)
      ) = p.id
    GROUP BY p.id
  ),
  credit_metrics AS (
    SELECT
      user_id,
      COALESCE(sum(amount) FILTER (WHERE source = 'task_reward'), 0) AS total_reward
    FROM public.user_credits
    WHERE user_id IN (SELECT id FROM paginated)
    GROUP BY user_id
  ),
  user_rows AS (
    SELECT jsonb_build_object(
      'id', p.id,
      'full_name', p.full_name,
      'email', p.email,
      'whatsapp', p.whatsapp,
      'role', p.role,
      'acquisition_type', p.acquisition_type,
      'created_at', p.created_at,
      'last_login_at', p.last_login_at,
      'first_login_at', p.first_login_at,
      'last_task_activity_at', p.effective_last_work_at,
      'first_task_submitted_at', p.first_task_submitted_at,
      'invitation_code', p.invitation_code,
      'campaign_name', p.campaign_name,
      'recruiter_name', p.recruiter_name,
      'activity_status', CASE WHEN p.is_at_risk_8_14d AND p_activity_status = 'at_risk' THEN 'at_risk' ELSE p.computed_activity_status END,
      'tasks_7d', COALESCE(tm.tasks_7d, 0),
      'total_tasks_submitted', COALESCE(tm.total_submitted, 0),
      'total_approved', COALESCE(tm.total_approved, 0),
      'total_rejected', COALESCE(tm.total_rejected, 0),
      'total_reward', COALESCE(cm.total_reward, 0)
    ) AS row_data,
    p.full_count
    FROM paginated p
    LEFT JOIN task_metrics tm ON tm.user_id = p.id
    LEFT JOIN credit_metrics cm ON cm.user_id = p.id
  )
  SELECT jsonb_build_object(
    'total', COALESCE((SELECT full_count FROM user_rows LIMIT 1), 0),
    'users', COALESCE((SELECT jsonb_agg(row_data) FROM user_rows), '[]'::jsonb)
  ) INTO v_res;

  RETURN v_res;
END;
$function$;

-- 4. Update get_recruiter_performance() to align active_users with 14-day genuine task work
CREATE OR REPLACE FUNCTION public.get_recruiter_performance()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_res jsonb;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  IF NOT public.is_admin_or_recruiter() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  WITH recruiters AS (
    SELECT id, full_name, email, role, referral_code
    FROM public.users
    WHERE role IN ('admin', 'recruiter')
       OR id IN (SELECT DISTINCT recruiter_id FROM public.invitations WHERE recruiter_id IS NOT NULL)
  ),
  inv_stats AS (
    SELECT
      recruiter_id,
      count(*) AS total_created,
      count(*) FILTER (WHERE status <> 'created') AS total_sent,
      count(*) FILTER (WHERE click_count > 0 OR status IN ('clicked', 'registered', 'first_login', 'first_task_submitted', 'active')) AS total_clicked,
      count(*) FILTER (WHERE registered_at IS NOT NULL) AS total_registered,
      count(*) FILTER (WHERE first_task_submitted_at IS NOT NULL) AS total_first_task
    FROM public.invitations
    GROUP BY recruiter_id
  ),
  real_work AS (
    SELECT
      COALESCE(
        ta.user_id,
        (SELECT ra.user_id FROM public.reddit_accounts ra WHERE ra.id = ta.reddit_account_id)
      ) AS uid,
      MAX(GREATEST(ta.created_at, COALESCE(ta.submitted_at, ta.created_at))) FILTER (
        WHERE ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
          AND NOT (ta.status = 'rejected' AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%')
      ) AS real_last_work_at
    FROM public.task_assignments ta
    GROUP BY 1
  ),
  user_stats AS (
    SELECT
      u.recruiter_id,
      count(*) AS total_recruited,
      count(*) FILTER (WHERE rw.real_last_work_at IS NOT NULL OR u.first_task_submitted_at IS NOT NULL) AS first_task_done,
      count(*) FILTER (WHERE (rw.real_last_work_at AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 13)) AS active_users,
      count(*) FILTER (
        WHERE (rw.real_last_work_at AT TIME ZONE 'Asia/Jakarta')::date >= (v_today - 13)
          AND (rw.real_last_work_at AT TIME ZONE 'Asia/Jakarta')::date < (v_today - 6)
      ) AS at_risk_users,
      count(*) FILTER (
        WHERE rw.real_last_work_at IS NULL
           OR (rw.real_last_work_at AT TIME ZONE 'Asia/Jakarta')::date < (v_today - 13)
      ) AS inactive_users
    FROM public.users u
    LEFT JOIN real_work rw ON rw.uid = u.id
    WHERE u.recruiter_id IS NOT NULL
    GROUP BY u.recruiter_id
  ),
  combined AS (
    SELECT
      r.id AS recruiter_id,
      r.full_name AS recruiter_name,
      r.email,
      r.role,
      r.referral_code AS recruiter_code,
      COALESCE(s.total_created, 0) AS invitations_created,
      COALESCE(s.total_sent, 0) AS invitations_sent,
      COALESCE(s.total_clicked, 0) AS link_clicks,
      GREATEST(COALESCE(s.total_registered, 0), COALESCE(u.total_recruited, 0)) AS registrations,
      GREATEST(COALESCE(s.total_first_task, 0), COALESCE(u.first_task_done, 0)) AS first_task_submissions,
      COALESCE(u.active_users, 0) AS active_users,
      COALESCE(u.at_risk_users, 0) AS at_risk_users,
      COALESCE(u.inactive_users, 0) AS inactive_users,
      CASE WHEN COALESCE(s.total_sent, 0) > 0 THEN round((GREATEST(COALESCE(s.total_registered, 0), COALESCE(u.total_recruited, 0))::numeric / s.total_sent::numeric) * 100, 1) ELSE NULL END AS reg_conversion_rate,
      CASE WHEN GREATEST(COALESCE(s.total_registered, 0), COALESCE(u.total_recruited, 0)) > 0 THEN round((GREATEST(COALESCE(s.total_first_task, 0), COALESCE(u.first_task_done, 0))::numeric / GREATEST(COALESCE(s.total_registered, 0), COALESCE(u.total_recruited, 0))::numeric) * 100, 1) ELSE NULL END AS activation_rate,
      CASE WHEN GREATEST(COALESCE(s.total_registered, 0), COALESCE(u.total_recruited, 0)) > 0 THEN round((COALESCE(u.active_users, 0)::numeric / GREATEST(COALESCE(s.total_registered, 0), COALESCE(u.total_recruited, 0))::numeric) * 100, 1) ELSE NULL END AS active_user_rate
    FROM recruiters r
    LEFT JOIN inv_stats s ON s.recruiter_id = r.id
    LEFT JOIN user_stats u ON u.recruiter_id = r.id
    ORDER BY GREATEST(COALESCE(s.total_registered, 0), COALESCE(u.total_recruited, 0)) DESC, r.full_name ASC
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(c)), '[]'::jsonb) INTO v_res FROM combined c;

  RETURN v_res;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_growth_overview(timestamptz, timestamptz, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_growth_overview(timestamptz, timestamptz, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_user_activity_monitoring(text, text, text, uuid, uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_activity_monitoring(text, text, text, uuid, uuid, integer, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.get_recruiter_performance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_recruiter_performance() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
