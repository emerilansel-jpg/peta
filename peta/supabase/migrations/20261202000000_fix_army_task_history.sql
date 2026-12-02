-- ============================================================
-- Migration: 20261202000000_fix_army_task_history.sql
--
-- Fixes why Army members cannot see their approved/rejected work
-- in /task-history ("Riwayat Task") despite receiving notifications:
--
--   1. Root cause in record_task_assignment_history():
--      The trigger used `SELECT COALESCE(NEW.user_id, ra.user_id) INTO v_user_id
--      FROM public.reddit_accounts ra WHERE ra.id = NEW.reddit_account_id`.
--      For ALL non-Reddit tasks (Forum, YouTube, Google Maps, Facebook, Avvo,
--      Yelp, Clutch, Quora, LinkedIn, Trustpilot, Preferred Source),
--      reddit_account_id IS NULL, so the WHERE clause matched 0 rows and
--      PL/pgSQL overwrote v_user_id to NULL — silently skipping every insert
--      into task_assignment_history!
--
--   2. Overwritten July 23 migration file:
--      Commit c6199c6 replaced 20260723_peta_task_assignment_history.sql with
--      a copy of admin_approval_history, removing table/trigger/RPC creation
--      from migration history. Ensure everything exists idempotently here.
--
--   3. Rich proof snapshots + safe backfill + UNION ALL fallback:
--      Store and return proof_image_url, proof_media, submitted_url,
--      submitted_username, and user_note so Army can inspect their own work.
--      Backfill all historical approved/rejected task_assignments and exclude
--      superseded reverted approvals from get_my_task_history().
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.task_assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.task_assignments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('approved', 'rejected', 'reverted')),
  admin_notes text,
  can_retry boolean NOT NULL DEFAULT false,
  proof_url text,
  draft_comment text,
  submitted_url text,
  submitted_username text,
  proof_image_url text,
  proof_media jsonb,
  user_note text,
  event_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.task_assignment_history
  ADD COLUMN IF NOT EXISTS submitted_url text,
  ADD COLUMN IF NOT EXISTS submitted_username text,
  ADD COLUMN IF NOT EXISTS proof_image_url text,
  ADD COLUMN IF NOT EXISTS proof_media jsonb,
  ADD COLUMN IF NOT EXISTS user_note text;

ALTER TABLE public.task_assignment_history
  DROP CONSTRAINT IF EXISTS task_assignment_history_status_check;

ALTER TABLE public.task_assignment_history
  ADD CONSTRAINT task_assignment_history_status_check
  CHECK (status IN ('approved', 'rejected', 'reverted'));

CREATE INDEX IF NOT EXISTS idx_task_assignment_history_user_event
  ON public.task_assignment_history(user_id, event_at DESC);

CREATE INDEX IF NOT EXISTS idx_task_assignment_history_assignment_event
  ON public.task_assignment_history(assignment_id, event_at DESC);

ALTER TABLE public.task_assignment_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "task_assignment_history_select_own" ON public.task_assignment_history;
CREATE POLICY "task_assignment_history_select_own" ON public.task_assignment_history
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "task_assignment_history_admin_all" ON public.task_assignment_history;
CREATE POLICY "task_assignment_history_admin_all" ON public.task_assignment_history
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Fix trigger function: never drop assignments where reddit_account_id IS NULL.
CREATE OR REPLACE FUNCTION public.record_task_assignment_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_submitted_username text;
BEGIN
  IF NEW.status IN ('approved', 'rejected')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    v_user_id := NEW.user_id;
    IF v_user_id IS NULL AND NEW.reddit_account_id IS NOT NULL THEN
      SELECT ra.user_id
        INTO v_user_id
      FROM public.reddit_accounts ra
      WHERE ra.id = NEW.reddit_account_id;
    END IF;

    v_submitted_username := NULLIF(trim(COALESCE(NEW.submitted_username, '')), '');
    IF v_submitted_username IS NULL AND NEW.reddit_account_id IS NOT NULL THEN
      SELECT ra.username
        INTO v_submitted_username
      FROM public.reddit_accounts ra
      WHERE ra.id = NEW.reddit_account_id;
    END IF;

    IF v_user_id IS NOT NULL THEN
      INSERT INTO public.task_assignment_history (
        assignment_id, user_id, task_id, status, admin_notes,
        can_retry, proof_url, draft_comment,
        submitted_url, submitted_username, proof_image_url, proof_media, user_note,
        event_at
      ) VALUES (
        NEW.id, v_user_id, NEW.task_id, NEW.status, NEW.admin_notes,
        COALESCE(NEW.can_retry, false), NEW.proof_url, NEW.draft_comment,
        NEW.submitted_url, v_submitted_username, NEW.proof_image_url, NEW.proof_media, NEW.user_note,
        now()
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_task_assignment_history ON public.task_assignments;
CREATE TRIGGER trg_record_task_assignment_history
  AFTER INSERT OR UPDATE OF status ON public.task_assignments
  FOR EACH ROW EXECUTE FUNCTION public.record_task_assignment_history();

-- Backfill any approved/rejected assignments missed while reddit_account_id was NULL.
INSERT INTO public.task_assignment_history (
  assignment_id, user_id, task_id, status, admin_notes,
  can_retry, proof_url, draft_comment,
  submitted_url, submitted_username, proof_image_url, proof_media, user_note,
  event_at
)
SELECT
  ta.id,
  COALESCE(ta.user_id, ra.user_id),
  ta.task_id,
  ta.status,
  ta.admin_notes,
  COALESCE(ta.can_retry, false),
  ta.proof_url,
  ta.draft_comment,
  ta.submitted_url,
  COALESCE(NULLIF(trim(COALESCE(ta.submitted_username, '')), ''), ra.username),
  ta.proof_image_url,
  ta.proof_media,
  ta.user_note,
  COALESCE(ta.updated_at, ta.submitted_at, ta.created_at, now())
FROM public.task_assignments ta
LEFT JOIN public.reddit_accounts ra ON ra.id = ta.reddit_account_id
WHERE ta.status IN ('approved', 'rejected')
  AND COALESCE(ta.user_id, ra.user_id) IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = COALESCE(ta.user_id, ra.user_id))
  AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = ta.task_id)
  AND NOT EXISTS (
    SELECT 1
    FROM public.task_assignment_history h
    WHERE h.assignment_id = ta.id
      AND h.status = ta.status
  );

-- Enrich older history rows that lacked snapshot proof fields while live assignment still holds them.
UPDATE public.task_assignment_history h
SET
  submitted_url = COALESCE(h.submitted_url, ta.submitted_url),
  submitted_username = COALESCE(
    h.submitted_username,
    NULLIF(trim(COALESCE(ta.submitted_username, '')), ''),
    ra.username
  ),
  proof_image_url = COALESCE(h.proof_image_url, ta.proof_image_url),
  proof_media = COALESCE(h.proof_media, ta.proof_media),
  user_note = COALESCE(h.user_note, ta.user_note)
FROM public.task_assignments ta
LEFT JOIN public.reddit_accounts ra ON ra.id = ta.reddit_account_id
WHERE h.assignment_id = ta.id
  AND ta.status = h.status
  AND (
    h.submitted_url IS NULL
    OR h.submitted_username IS NULL
    OR h.proof_image_url IS NULL
    OR h.proof_media IS NULL
    OR h.user_note IS NULL
  );

-- Recreate get_my_task_history() with extended proof columns, strict ::text casts,
-- reverted-approval filtering, and a live task_assignments UNION ALL fallback.
DROP FUNCTION IF EXISTS public.get_my_task_history();

CREATE OR REPLACE FUNCTION public.get_my_task_history()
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
  task_target_url text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
    t.target_url::text AS task_target_url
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
    t.target_url::text AS task_target_url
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
$$;

REVOKE ALL ON FUNCTION public.get_my_task_history() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_task_history() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
