-- ============================================================
-- PeTa Human-Readable Task ID (task_code)
--
-- Keeps internal UUID primary key (`tasks.id`) and Straight order
-- primary key (`reddit_upvote_orders.id`) intact, while assigning a
-- distinct, predictable PeTa Task ID (`tasks.task_code`):
--   - Straight-originated tasks (`source_order_id IS NOT NULL`):
--       TSK#<source_order_id>   (e.g., Order #288 -> TSK#288)
--   - Manual / internal PeTa tasks (`source_order_id IS NULL`):
--       TSK-M#<seq>             (from `peta_manual_task_seq`)
--
-- Exposes `task_code` across PeTa task-listing & approval RPCs so
-- admin and workers can reference and search tasks unambiguously.
-- ============================================================

BEGIN;

-- 1. Add task_code column + manual sequence
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS task_code text;

CREATE SEQUENCE IF NOT EXISTS public.peta_manual_task_seq
  START WITH 1
  INCREMENT BY 1;

-- 2. Trigger function to keep task_code populated and consistent
CREATE OR REPLACE FUNCTION public.fn_assign_task_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_candidate text;
BEGIN
  IF NEW.source_order_id IS NOT NULL THEN
    v_candidate := 'TSK#' || NEW.source_order_id::text;
    IF EXISTS (
      SELECT 1
      FROM public.tasks t
      WHERE t.task_code = v_candidate
        AND t.id IS DISTINCT FROM NEW.id
    ) THEN
      v_candidate := v_candidate || '-' || substr(replace(COALESCE(NEW.id, gen_random_uuid())::text, '-', ''), 1, 4);
    END IF;
    NEW.task_code := v_candidate;
  ELSE
    IF NEW.task_code IS NULL
       OR btrim(NEW.task_code) = ''
       OR (TG_OP = 'UPDATE' AND OLD.source_order_id IS NOT NULL AND NEW.source_order_id IS NULL) THEN
      NEW.task_code := 'TSK-M#' || nextval('public.peta_manual_task_seq')::text;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Backfill existing tasks safely before creating unique index
DO $backfill$
DECLARE
  r RECORD;
  v_code text;
BEGIN
  -- 3a. Tasks linked to Straight orders -> TSK#<source_order_id>
  FOR r IN
    SELECT
      t.id,
      t.source_order_id,
      ROW_NUMBER() OVER (PARTITION BY t.source_order_id ORDER BY t.created_at ASC, t.id ASC) AS rn
    FROM public.tasks t
    WHERE t.source_order_id IS NOT NULL
    ORDER BY t.created_at ASC, t.id ASC
  LOOP
    v_code := CASE
      WHEN r.rn = 1 THEN 'TSK#' || r.source_order_id::text
      ELSE 'TSK#' || r.source_order_id::text || '-' || r.rn::text
    END;
    UPDATE public.tasks
    SET task_code = v_code
    WHERE id = r.id
      AND task_code IS DISTINCT FROM v_code;
  END LOOP;

  -- 3b. Manual / non-Straight tasks -> TSK-M#<seq>
  FOR r IN
    SELECT t.id
    FROM public.tasks t
    WHERE t.source_order_id IS NULL
      AND (t.task_code IS NULL OR btrim(t.task_code) = '' OR t.task_code ~ '^TSK#[0-9]+$')
    ORDER BY t.created_at ASC, t.id ASC
  LOOP
    v_code := 'TSK-M#' || nextval('public.peta_manual_task_seq')::text;
    WHILE EXISTS (SELECT 1 FROM public.tasks t2 WHERE t2.task_code = v_code AND t2.id <> r.id) LOOP
      v_code := 'TSK-M#' || nextval('public.peta_manual_task_seq')::text;
    END LOOP;
    UPDATE public.tasks
    SET task_code = v_code
    WHERE id = r.id;
  END LOOP;
END
$backfill$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_task_code
  ON public.tasks(task_code)
  WHERE task_code IS NOT NULL;

DROP TRIGGER IF EXISTS trg_assign_task_code ON public.tasks;
CREATE TRIGGER trg_assign_task_code
  BEFORE INSERT OR UPDATE OF source_order_id, task_code ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_assign_task_code();

-- 4. Update list_eligible_tasks_for_user() (0-arg) to return task_code
DO $mig$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL
     AND to_regclass('public.task_assignments') IS NOT NULL
     AND to_regclass('public.reddit_accounts') IS NOT NULL
     AND to_regclass('public.youtube_accounts') IS NOT NULL
     AND to_regclass('public.reddit_army_profiles') IS NOT NULL THEN
    EXECUTE $stmt$
      DROP FUNCTION IF EXISTS public.list_eligible_tasks_for_user();
      CREATE FUNCTION public.list_eligible_tasks_for_user()
       RETURNS TABLE(
         id uuid,
         title text,
         description text,
         brief text,
         target_url text,
         task_type text,
         task_category text,
         reward_amount integer,
         max_assignments integer,
         current_assignments integer,
         min_karma integer,
         min_account_age_days integer,
         per_account_limit integer,
         status text,
         start_at timestamp with time zone,
         end_at timestamp with time zone,
         created_at timestamp with time zone,
         can_do_with_account_id uuid,
         task_code text
       )
       LANGUAGE plpgsql
       STABLE SECURITY DEFINER
       SET search_path TO 'public', 'auth'
      AS $function$
      DECLARE
        v_user uuid;
        v_is_admin boolean;
        v_invited boolean;
        v_yt_verified boolean;
      BEGIN
        v_user := auth.uid();
        IF v_user IS NULL THEN RETURN; END IF;

        IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_user AND u.is_active = true) THEN
          RETURN;
        END IF;

        v_is_admin := public.is_admin();

        SELECT (
          v_is_admin
          OR EXISTS (SELECT 1 FROM public.reddit_army_profiles rap WHERE rap.user_id = v_user)
          OR COALESCE(u.role, '') IN ('admin', 'army', 'worker')
        ) INTO v_invited
        FROM public.users u
        WHERE u.id = v_user;

        SELECT EXISTS (
          SELECT 1 FROM public.youtube_accounts ya
          WHERE ya.user_id = v_user
            AND ya.verified_at IS NOT NULL
            AND ya.verification_status = 'approved'
            AND COALESCE(ya.is_active, true) = true
        ) INTO v_yt_verified;

        RETURN QUERY
        SELECT DISTINCT ON (t.id)
          t.id, t.title, t.description, t.brief, t.target_url, t.task_type,
          t.task_category, t.reward_amount, t.max_assignments,
          t.current_assignments, t.min_karma, t.min_account_age_days,
          t.per_account_limit, t.status, t.start_at, t.end_at,
          t.created_at, NULL::uuid AS can_do_with_account_id,
          t.task_code::text
        FROM public.tasks t
        WHERE t.status = 'active'
          AND t.is_hidden = false
          AND NOT (COALESCE(t.task_category, '') LIKE 'reddit_%')
          AND NOT public.fn_is_invalid_task_url(t.target_url)
          AND COALESCE(t.url_status, 'ok') NOT IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
          AND (COALESCE(t.task_category, '') <> 'youtube_upload' OR v_yt_verified)
          AND (t.start_at IS NULL OR now() >= t.start_at)
          AND (t.end_at IS NULL OR now() < t.end_at)
          AND t.current_assignments < t.max_assignments
          AND (
            SELECT count(*)
            FROM public.task_assignments ta
            WHERE ta.task_id = t.id
              AND ta.user_id = v_user
              AND (
                ta.status IN ('in_progress','submitted','approved')
                OR (ta.status = 'rejected' AND COALESCE(ta.can_retry, false) = false)
              )
          ) < COALESCE(t.per_account_limit, 1)
          AND (
            COALESCE(t.task_category, '') NOT IN (
              'linkedin_like', 'linkedin_follow', 'linkedin_comment',
              'trustpilot_review', 'google_maps_review', 'quora_upvote',
              'yelp_review', 'clutch_review', 'clutch_review_english',
              'facebook_page_review', 'avvo_comment', 'facebook_group_comment'
            )
            OR NOT EXISTS (
              SELECT 1
              FROM public.task_assignments ta_dedup
              JOIN public.tasks t_dedup ON t_dedup.id = ta_dedup.task_id
              WHERE ta_dedup.user_id = v_user
                AND (
                  t_dedup.task_category = t.task_category
                  OR (
                    COALESCE(t.task_category, '') IN ('clutch_review', 'clutch_review_english')
                    AND COALESCE(t_dedup.task_category, '') IN ('clutch_review', 'clutch_review_english')
                  )
                )
                AND ta_dedup.status IN ('in_progress', 'submitted', 'approved')
                AND regexp_replace(lower(btrim(COALESCE(t_dedup.target_url, ''))), '[/?#]+$', '') =
                    regexp_replace(lower(btrim(COALESCE(t.target_url, ''))), '[/?#]+$', '')
            )
          )
        ORDER BY t.id, t.created_at DESC;

        IF v_invited THEN
          RETURN QUERY
          SELECT DISTINCT ON (t.id)
            t.id, t.title, t.description, t.brief, t.target_url, t.task_type,
            t.task_category, t.reward_amount, t.max_assignments,
            t.current_assignments, t.min_karma, t.min_account_age_days,
            t.per_account_limit, t.status, t.start_at, t.end_at,
            t.created_at, ra.id AS can_do_with_account_id,
            t.task_code::text
          FROM public.tasks t
          JOIN public.reddit_accounts ra ON ra.user_id = v_user
          WHERE t.status = 'active'
            AND t.is_hidden = false
            AND (COALESCE(t.task_category, '') LIKE 'reddit_%')
            AND COALESCE(t.task_category, '') <> 'reddit_challenge'
            AND NOT public.fn_is_invalid_task_url(t.target_url)
            AND COALESCE(t.url_status, 'ok') NOT IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
            AND (t.start_at IS NULL OR now() >= t.start_at)
            AND (t.end_at IS NULL OR now() < t.end_at)
            AND t.current_assignments < t.max_assignments
            AND (v_is_admin OR ra.karma >= COALESCE(t.min_karma, 0))
            AND (v_is_admin OR ra.account_age_days >= COALESCE(t.min_account_age_days, 0))
            AND (v_is_admin OR ra.status_flag NOT IN ('suspended','not_found'))
            AND (
              SELECT count(*)
              FROM public.task_assignments ta
              WHERE ta.task_id = t.id
                AND ta.reddit_account_id = ra.id
                AND ta.status IN ('in_progress','submitted','approved')
            ) < COALESCE(t.per_account_limit, 1)
          ORDER BY t.id, t.created_at DESC;
        END IF;
      END;
      $function$;

      REVOKE ALL ON FUNCTION public.list_eligible_tasks_for_user() FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.list_eligible_tasks_for_user() TO authenticated;
    $stmt$;
  END IF;
END
$mig$;

-- 5. Update list_eligible_tasks_for_user(p_user_id uuid) (1-arg) to return task_code
DO $mig$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL
     AND to_regclass('public.task_assignments') IS NOT NULL
     AND to_regclass('public.reddit_accounts') IS NOT NULL
     AND to_regclass('public.youtube_accounts') IS NOT NULL THEN
    EXECUTE $stmt$
      DROP FUNCTION IF EXISTS public.list_eligible_tasks_for_user(uuid);
      CREATE FUNCTION public.list_eligible_tasks_for_user(p_user_id uuid)
       RETURNS TABLE(
         id uuid,
         title text,
         description text,
         brief text,
         target_url text,
         task_type text,
         task_category text,
         reward_amount integer,
         max_assignments integer,
         current_assignments integer,
         min_karma integer,
         min_account_age_days integer,
         per_account_limit integer,
         status text,
         created_at timestamp with time zone,
         platform text,
         eligible_account_count integer,
         brand_domain text,
         task_code text
       )
       LANGUAGE plpgsql
       STABLE SECURITY DEFINER
       SET search_path TO 'public', 'pg_temp'
      AS $function$
      DECLARE
        v_user uuid := p_user_id;
        v_yt_verified boolean := false;
      BEGIN
        IF v_user IS NULL THEN v_user := auth.uid(); END IF;
        IF v_user IS NULL THEN RETURN; END IF;

        SELECT EXISTS (
          SELECT 1 FROM public.youtube_accounts ya
          WHERE ya.user_id = v_user
            AND ya.verified_at IS NOT NULL
            AND ya.verification_status = 'approved'
            AND COALESCE(ya.is_active, true) = true
        ) INTO v_yt_verified;

        RETURN QUERY
        SELECT DISTINCT ON (t.id)
          t.id, t.title, t.description, t.brief, t.target_url, t.task_type,
          t.task_category, t.reward_amount, t.max_assignments,
          t.current_assignments, t.min_karma, t.min_account_age_days,
          t.per_account_limit, t.status, t.created_at,
          COALESCE(public.forum_platform_label(t.target_url, NULL), 'Forum') AS platform,
          1 AS eligible_account_count,
          NULL::text AS brand_domain,
          t.task_code::text
        FROM public.tasks t
        WHERE t.status = 'active'
          AND t.is_hidden = false
          AND NOT (COALESCE(t.task_category, '') LIKE 'reddit_%')
          AND NOT public.fn_is_invalid_task_url(t.target_url)
          AND COALESCE(t.url_status, 'ok') NOT IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
          AND (COALESCE(t.task_category, '') <> 'youtube_upload' OR v_yt_verified)
          AND (t.start_at IS NULL OR now() >= t.start_at)
          AND (t.end_at IS NULL OR now() < t.end_at)
          AND t.current_assignments < t.max_assignments
          AND (
            SELECT count(*)
            FROM public.task_assignments ta
            WHERE ta.task_id = t.id
              AND ta.user_id = v_user
              AND (
                ta.status IN ('claimed', 'submitted', 'approved', 'in_progress')
                OR (ta.status = 'rejected' AND COALESCE(ta.can_retry, false) = false)
              )
          ) < COALESCE(t.per_account_limit, 1)
          AND (
            COALESCE(t.task_category, '') NOT IN (
              'linkedin_like', 'linkedin_follow', 'linkedin_comment',
              'trustpilot_review', 'google_maps_review', 'quora_upvote',
              'yelp_review', 'clutch_review', 'clutch_review_english',
              'facebook_page_review', 'avvo_comment', 'facebook_group_comment'
            )
            OR NOT EXISTS (
              SELECT 1
              FROM public.task_assignments ta_dedup
              JOIN public.tasks t_dedup ON t_dedup.id = ta_dedup.task_id
              WHERE ta_dedup.user_id = v_user
                AND (
                  t_dedup.task_category = t.task_category
                  OR (
                    COALESCE(t.task_category, '') IN ('clutch_review', 'clutch_review_english')
                    AND COALESCE(t_dedup.task_category, '') IN ('clutch_review', 'clutch_review_english')
                  )
                )
                AND regexp_replace(lower(btrim(COALESCE(t_dedup.target_url, ''))), '[/?#]+$', '') =
                    regexp_replace(lower(btrim(COALESCE(t.target_url, ''))), '[/?#]+$', '')
                AND ta_dedup.status IN ('claimed', 'submitted', 'approved', 'in_progress')
            )
          )
        ORDER BY t.id, t.created_at DESC;

        RETURN QUERY
        SELECT
          t.id, t.title, t.description, t.brief, t.target_url, t.task_type,
          t.task_category, t.reward_amount, t.max_assignments,
          t.current_assignments, t.min_karma, t.min_account_age_days,
          t.per_account_limit, t.status, t.created_at,
          'Reddit'::text AS platform,
          count(ra.id)::int AS eligible_account_count,
          NULL::text AS brand_domain,
          t.task_code::text
        FROM public.tasks t
        JOIN public.reddit_accounts ra
          ON ra.user_id = v_user
         AND ra.status = 'active'
         AND ra.is_active = true
         AND ra.karma >= COALESCE(t.min_karma, 0)
         AND ra.account_age_days >= COALESCE(t.min_account_age_days, 0)
        WHERE t.status = 'active'
          AND t.is_hidden = false
          AND (COALESCE(t.task_category, '') LIKE 'reddit_%')
          AND COALESCE(t.task_category, '') <> 'reddit_challenge'
          AND NOT public.fn_is_invalid_task_url(t.target_url)
          AND COALESCE(t.url_status, 'ok') NOT IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
          AND (t.start_at IS NULL OR now() >= t.start_at)
          AND (t.end_at IS NULL OR now() < t.end_at)
          AND t.current_assignments < t.max_assignments
          AND NOT EXISTS (
            SELECT 1
            FROM public.task_assignments ta
            WHERE ta.task_id = t.id
              AND ta.reddit_account_id = ra.id
              AND (
                ta.status IN ('claimed', 'submitted', 'approved', 'in_progress')
                OR (ta.status = 'rejected' AND COALESCE(ta.can_retry, false) = false)
              )
          )
        GROUP BY t.id, t.title, t.description, t.brief, t.target_url, t.task_type,
                 t.task_category, t.reward_amount, t.max_assignments,
                 t.current_assignments, t.min_karma, t.min_account_age_days,
                 t.per_account_limit, t.status, t.created_at, t.task_code
        HAVING count(ra.id) > 0
        ORDER BY t.created_at DESC;
      END;
      $function$;

      REVOKE ALL ON FUNCTION public.list_eligible_tasks_for_user(uuid) FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.list_eligible_tasks_for_user(uuid) TO authenticated, service_role;
    $stmt$;
  END IF;
END
$mig$;

-- 6. Update get_my_pending_assignments() to return task_code
DO $mig$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL
     AND to_regclass('public.task_assignments') IS NOT NULL THEN
    EXECUTE $stmt$
      DROP FUNCTION IF EXISTS public.get_my_pending_assignments();
      CREATE FUNCTION public.get_my_pending_assignments()
      RETURNS TABLE(
        id uuid,
        task_id uuid,
        status text,
        admin_notes text,
        can_retry boolean,
        rejection_type text,
        proof_url text,
        draft_comment text,
        created_at timestamp with time zone,
        updated_at timestamp with time zone,
        task_title text,
        task_category text,
        task_reward integer,
        task_target_url text,
        task_code text
      )
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path TO 'public'
      AS $function$
      BEGIN
        RETURN QUERY
        SELECT
          ta.id,
          ta.task_id,
          ta.status::text,
          ta.admin_notes,
          COALESCE(ta.can_retry, true),
          ta.rejection_type,
          ta.proof_url,
          ta.draft_comment,
          ta.created_at,
          ta.updated_at,
          t.title::text,
          t.task_category::text,
          t.reward_amount,
          t.target_url,
          t.task_code::text
        FROM task_assignments ta
        JOIN tasks t ON t.id = ta.task_id
        WHERE ta.user_id = auth.uid()
          AND COALESCE(t.task_category, '') <> 'reddit_challenge'
          AND (
            ta.status IN ('submitted', 'in_progress')
            OR (
              ta.status = 'rejected'
              AND COALESCE(ta.can_retry, false) = true
              AND t.status = 'active'
              AND t.is_hidden = false
              AND NOT public.fn_is_invalid_task_url(t.target_url)
              AND COALESCE(t.url_status, 'ok') NOT IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
            )
          )
        ORDER BY ta.updated_at DESC;
      END;
      $function$;

      REVOKE ALL ON FUNCTION public.get_my_pending_assignments() FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.get_my_pending_assignments() TO authenticated;
    $stmt$;
  END IF;
END
$mig$;

-- 7. Update get_my_task_history() to return task_code
DO $mig$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL
     AND to_regclass('public.task_assignments') IS NOT NULL
     AND to_regclass('public.task_assignment_history') IS NOT NULL THEN
    EXECUTE $stmt$
      DROP FUNCTION IF EXISTS public.get_my_task_history();
      CREATE FUNCTION public.get_my_task_history()
      RETURNS TABLE(
        id uuid,
        assignment_id uuid,
        task_id uuid,
        status text,
        admin_notes text,
        can_retry boolean,
        proof_url text,
        submitted_url text,
        submitted_username text,
        proof_image_url text,
        proof_media jsonb,
        draft_comment text,
        user_note text,
        event_at timestamptz,
        task_title text,
        task_category text,
        task_reward integer,
        task_target_url text,
        task_code text
      )
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $function$
      DECLARE
        v_uid uuid := auth.uid();
      BEGIN
        IF v_uid IS NULL THEN
          RAISE EXCEPTION 'auth required' USING ERRCODE = 'P0001';
        END IF;

        RETURN QUERY
        SELECT
          h.id,
          h.assignment_id,
          h.task_id,
          h.status::text,
          h.admin_notes::text,
          COALESCE(h.can_retry, false)::boolean,
          COALESCE(NULLIF(h.proof_url, ''), ta.proof_url)::text AS proof_url,
          COALESCE(NULLIF(h.submitted_url, ''), ta.submitted_url)::text AS submitted_url,
          COALESCE(
            NULLIF(trim(COALESCE(h.submitted_username, '')), ''),
            NULLIF(trim(COALESCE(ta.submitted_username, '')), ''),
            ra.username
          )::text AS submitted_username,
          COALESCE(NULLIF(h.proof_image_url, ''), ta.proof_image_url)::text AS proof_image_url,
          COALESCE(h.proof_media, ta.proof_media) AS proof_media,
          COALESCE(NULLIF(h.draft_comment, ''), ta.draft_comment)::text AS draft_comment,
          COALESCE(NULLIF(h.user_note, ''), ta.user_note)::text AS user_note,
          h.event_at,
          COALESCE(t.title, 'Task')::text AS task_title,
          COALESCE(t.task_category, '')::text AS task_category,
          COALESCE(t.reward_amount, 0)::integer AS task_reward,
          t.target_url::text AS task_target_url,
          t.task_code::text AS task_code
        FROM public.task_assignment_history h
        LEFT JOIN public.tasks t ON t.id = h.task_id
        LEFT JOIN public.task_assignments ta ON ta.id = h.assignment_id
        LEFT JOIN public.reddit_accounts ra ON ra.id = ta.reddit_account_id
        WHERE (h.user_id = v_uid OR COALESCE(ta.user_id, ra.user_id) = v_uid)
          AND h.status IN ('approved', 'rejected')
          AND NOT EXISTS (
            SELECT 1
            FROM public.task_assignment_history h_rev
            WHERE h_rev.assignment_id = h.assignment_id
              AND h_rev.status = 'reverted'
              AND h_rev.event_at >= h.event_at
          )
          AND (
            h.status <> 'approved'
            OR (
              (ta.id IS NULL OR ta.status = 'approved')
              AND NOT EXISTS (
                SELECT 1
                FROM public.task_assignment_history h_dup
                WHERE h_dup.assignment_id = h.assignment_id
                  AND h_dup.status = 'approved'
                  AND (
                    h_dup.event_at > h.event_at
                    OR (h_dup.event_at = h.event_at AND h_dup.id > h.id)
                  )
              )
            )
          )

        UNION ALL

        SELECT
          ta.id AS id,
          ta.id AS assignment_id,
          ta.task_id,
          ta.status::text,
          ta.admin_notes::text,
          COALESCE(ta.can_retry, false)::boolean,
          ta.proof_url::text,
          ta.submitted_url::text,
          COALESCE(NULLIF(trim(COALESCE(ta.submitted_username, '')), ''), ra.username)::text AS submitted_username,
          ta.proof_image_url::text,
          ta.proof_media,
          ta.draft_comment::text,
          ta.user_note::text,
          COALESCE(ta.updated_at, ta.submitted_at, ta.created_at, now()) AS event_at,
          COALESCE(t.title, 'Task')::text AS task_title,
          COALESCE(t.task_category, '')::text AS task_category,
          COALESCE(t.reward_amount, 0)::integer AS task_reward,
          t.target_url::text AS task_target_url,
          t.task_code::text AS task_code
        FROM public.task_assignments ta
        LEFT JOIN public.tasks t ON t.id = ta.task_id
        LEFT JOIN public.reddit_accounts ra ON ra.id = ta.reddit_account_id
        WHERE COALESCE(ta.user_id, ra.user_id) = v_uid
          AND ta.status IN ('approved', 'rejected')
          AND NOT EXISTS (
            SELECT 1
            FROM public.task_assignment_history h
            WHERE h.assignment_id = ta.id
              AND h.status = ta.status
          )

        ORDER BY event_at DESC
        LIMIT 200;
      END;
      $function$;

      REVOKE ALL ON FUNCTION public.get_my_task_history() FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.get_my_task_history() TO authenticated;
    $stmt$;
  END IF;
END
$mig$;

-- 8. Update admin_pending_approvals() to return task_code
DO $mig$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL
     AND to_regclass('public.task_assignments') IS NOT NULL THEN
    EXECUTE $stmt$
      DROP FUNCTION IF EXISTS public.admin_pending_approvals();
      CREATE FUNCTION public.admin_pending_approvals()
      RETURNS TABLE(
        assignment_id   uuid,
        status          text,
        proof_url       text,
        draft_comment   text,
        user_note       text,
        admin_notes     text,
        created_at      timestamptz,
        updated_at      timestamptz,
        submitted_at    timestamptz,
        task_id         uuid,
        task_title      text,
        task_target_url text,
        task_category   text,
        task_type       text,
        task_reward     int,
        submitted_url   text,
        submitted_username text,
        proof_image_url text,
        proof_media     jsonb,
        reddit_account_id uuid,
        reddit_username text,
        army_user_id    uuid,
        army_email      text,
        army_name       text,
        contributor_workflow boolean,
        first_proof_submitted_at timestamptz,
        visibility_check_after timestamptz,
        visibility_status text,
        visibility_reason text,
        proof_urls jsonb,
        task_code text
      )
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $body$
      BEGIN
        IF NOT public.is_admin() THEN RAISE EXCEPTION 'forbidden'; END IF;

        RETURN QUERY
        SELECT
          ta.id,
          ta.status::text,
          ta.proof_url::text,
          ta.draft_comment::text,
          ta.user_note::text,
          ta.admin_notes::text,
          ta.created_at,
          ta.updated_at,
          COALESCE(ta.submitted_at, ta.updated_at, ta.created_at) AS submitted_at,
          t.id AS task_id,
          t.title::text AS task_title,
          t.target_url::text AS task_target_url,
          t.task_category::text,
          t.task_type::text,
          t.reward_amount AS task_reward,
          ta.submitted_url::text,
          ta.submitted_username::text,
          ta.proof_image_url::text,
          ta.proof_media,
          ra.id AS reddit_account_id,
          ra.username::text AS reddit_username,
          u.id AS army_user_id,
          au.email::text AS army_email,
          u.full_name::text AS army_name,
          ta.contributor_workflow, ta.first_proof_submitted_at, ta.visibility_check_after,
          ta.visibility_status, ta.visibility_reason, ta.proof_urls,
          t.task_code::text AS task_code
        FROM public.task_assignments ta
        LEFT JOIN public.tasks t ON t.id = ta.task_id
        LEFT JOIN public.reddit_accounts ra ON ra.id = ta.reddit_account_id
        LEFT JOIN public.users u ON u.id = COALESCE(ta.user_id, ra.user_id)
        LEFT JOIN auth.users au ON au.id = u.id
        WHERE ta.status = 'submitted'
        ORDER BY COALESCE(ta.submitted_at, ta.updated_at, ta.created_at) DESC;
      END;
      $body$;

      REVOKE ALL ON FUNCTION public.admin_pending_approvals() FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.admin_pending_approvals() TO authenticated;
    $stmt$;
  END IF;
END
$mig$;

-- 9. Update admin_approval_history() to return task_code
DO $mig$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL
     AND to_regclass('public.task_assignments') IS NOT NULL
     AND to_regclass('public.task_assignment_history') IS NOT NULL THEN
    EXECUTE $stmt$
      DROP FUNCTION IF EXISTS public.admin_approval_history(text, date, date);
      CREATE FUNCTION public.admin_approval_history(
        p_status text DEFAULT NULL,
        p_from date DEFAULT NULL,
        p_to date DEFAULT NULL
      )
      RETURNS TABLE (
        id              uuid,
        status          text,
        proof_url       text,
        draft_comment   text,
        admin_notes     text,
        created_at      timestamptz,
        updated_at      timestamptz,
        resolved_at     timestamptz,
        can_retry       boolean,
        task_id         uuid,
        task_title      text,
        task_target_url text,
        task_category   text,
        task_type       text,
        task_reward     int,
        submitted_url   text,
        submitted_username text,
        proof_image_url text,
        proof_media     jsonb,
        reddit_account_id uuid,
        reddit_username text,
        army_user_id    uuid,
        army_email      text,
        army_name       text,
        user_note       text,
        task_code       text
      )
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $body$
      DECLARE
        v_filter text := lower(trim(coalesce(p_status, '')));
        v_from timestamptz := p_from::timestamptz;
        v_to timestamptz := (p_to::timestamp + interval '1 day')::timestamptz;
      BEGIN
        IF NOT public.is_admin() THEN RAISE EXCEPTION 'forbidden'; END IF;

        RETURN QUERY
        SELECT
          ta.id,
          ta.status::text,
          ta.proof_url::text,
          ta.draft_comment::text,
          ta.admin_notes::text,
          ta.created_at,
          ta.updated_at,
          COALESCE(ta.updated_at, ta.created_at) AS resolved_at,
          ta.can_retry,
          t.id AS task_id,
          t.title::text AS task_title,
          t.target_url::text AS task_target_url,
          t.task_category::text,
          t.task_type::text,
          t.reward_amount AS task_reward,
          ta.submitted_url::text,
          ta.submitted_username::text,
          ta.proof_image_url::text,
          ta.proof_media,
          ra.id AS reddit_account_id,
          ra.username::text AS reddit_username,
          COALESCE(ta.user_id, ra.user_id) AS army_user_id,
          au.email::text AS army_email,
          COALESCE(army_u.full_name, u.full_name)::text AS army_name,
          ta.user_note::text,
          t.task_code::text AS task_code
        FROM public.task_assignments ta
        LEFT JOIN public.tasks t ON t.id = ta.task_id
        LEFT JOIN public.reddit_accounts ra ON ra.id = ta.reddit_account_id
        LEFT JOIN public.users u ON u.id = ra.user_id
        LEFT JOIN public.users army_u ON army_u.id = ta.user_id
        LEFT JOIN auth.users au ON au.id = COALESCE(ta.user_id, ra.user_id)
        WHERE ta.status IN ('approved', 'rejected')
          AND (v_filter = '' OR v_filter IS NULL OR v_filter != 'reverted')
          AND (v_from IS NULL OR COALESCE(ta.updated_at, ta.created_at) >= v_from)
          AND (v_to IS NULL OR COALESCE(ta.updated_at, ta.created_at) < v_to)

        UNION ALL

        SELECT
          tah.assignment_id AS id,
          'reverted'::text AS status,
          tah.proof_url::text,
          tah.draft_comment::text,
          tah.admin_notes::text,
          tah.created_at,
          tah.created_at AS updated_at,
          tah.event_at AS resolved_at,
          COALESCE(tah.can_retry, false) AS can_retry,
          t2.id AS task_id,
          t2.title::text AS task_title,
          t2.target_url::text AS task_target_url,
          t2.task_category::text,
          t2.task_type::text,
          t2.reward_amount AS task_reward,
          NULL::text AS submitted_url,
          NULL::text AS submitted_username,
          NULL::text AS proof_image_url,
          NULL::jsonb AS proof_media,
          NULL::uuid AS reddit_account_id,
          NULL::text AS reddit_username,
          tah.user_id AS army_user_id,
          au2.email::text AS army_email,
          COALESCE(u2.full_name, u2.full_name)::text AS army_name,
          NULL::text AS user_note,
          t2.task_code::text AS task_code
        FROM public.task_assignment_history tah
        LEFT JOIN public.tasks t2 ON t2.id = tah.task_id
        LEFT JOIN public.users u2 ON u2.id = tah.user_id
        LEFT JOIN auth.users au2 ON au2.id = tah.user_id
        WHERE tah.status = 'reverted'
          AND (v_filter = '' OR v_filter IS NULL OR v_filter = 'reverted')
          AND (v_from IS NULL OR tah.event_at >= v_from)
          AND (v_to IS NULL OR tah.event_at < v_to)

        ORDER BY resolved_at DESC
        LIMIT 200;
      END
      $body$;

      REVOKE ALL ON FUNCTION public.admin_approval_history(text, date, date) FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.admin_approval_history(text, date, date) TO authenticated;
    $stmt$;
  END IF;
END
$mig$;

COMMIT;

NOTIFY pgrst, 'reload schema';
