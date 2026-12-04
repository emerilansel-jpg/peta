-- Enforce genuine-customer Facebook Page feedback proof at the server boundary.
-- No screenshot/public URL/identity/live confirmation means no submission.

CREATE OR REPLACE FUNCTION public.submit_assignment_proof(
  p_assignment_id uuid,
  p_proof_url text DEFAULT NULL::text,
  p_submitted_url text DEFAULT NULL::text,
  p_submitted_username text DEFAULT NULL::text,
  p_draft_comment text DEFAULT NULL::text,
  p_proof_urls jsonb DEFAULT '[]'::jsonb,
  p_user_note text DEFAULT NULL::text,
  p_proof_image_url text DEFAULT NULL::text,
  p_proof_image_hash text DEFAULT NULL::text
)
RETURNS task_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_assignment public.task_assignments;
  v_task public.tasks;
  v_contributor boolean;
  v_first_submitted timestamptz;
  v_visibility_check timestamptz;
  v_proof_urls jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND is_active = true) THEN
    RAISE EXCEPTION 'Akun kamu sedang dinonaktifkan.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_assignment
  FROM public.task_assignments
  WHERE id = p_assignment_id
  FOR UPDATE;

  IF v_assignment.id IS NULL THEN
    RAISE EXCEPTION 'Assignment tidak ditemukan' USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(v_assignment.user_id, (SELECT user_id FROM public.reddit_accounts WHERE id = v_assignment.reddit_account_id)) IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
  END IF;

  IF NOT (
    v_assignment.status IN ('in_progress', 'submitted')
    OR (v_assignment.status = 'rejected' AND COALESCE(v_assignment.can_retry, false) = true)
  ) THEN
    RAISE EXCEPTION 'Assignment status tidak valid untuk submit bukti: %', v_assignment.status USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_task FROM public.tasks WHERE id = v_assignment.task_id;

  v_proof_urls := COALESCE(p_proof_urls, '[]'::jsonb);
  IF jsonb_typeof(v_proof_urls) IS DISTINCT FROM 'array' THEN
    v_proof_urls := '[]'::jsonb;
  END IF;

  -- Validasi bukti minimal di server trust boundary
  IF COALESCE(v_task.task_category, '') IN ('preferred_source', 'linkedin_like', 'linkedin_follow') THEN
    IF NULLIF(trim(COALESCE(p_proof_image_url, v_assignment.proof_image_url, '')), '') IS NULL
       AND NULLIF(trim(COALESCE(p_proof_url, v_assignment.proof_url, '')), '') IS NULL
       AND jsonb_array_length(v_proof_urls) = 0 THEN
      RAISE EXCEPTION 'Screenshot bukti wajib disertakan.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF COALESCE(v_task.task_category, '') = 'facebook_page_review' THEN
    IF NULLIF(trim(COALESCE(p_proof_image_url, v_assignment.proof_image_url, '')), '') IS NULL
       OR NULLIF(trim(COALESCE(p_submitted_url, p_proof_url, v_assignment.submitted_url, v_assignment.proof_url, '')), '') IS NULL
       OR NULLIF(trim(COALESCE(p_submitted_username, v_assignment.submitted_username, '')), '') IS NULL
       OR NULLIF(trim(COALESCE(p_draft_comment, v_assignment.draft_comment, '')), '') IS NULL
       OR COALESCE(p_user_note, v_assignment.user_note, '') NOT LIKE '%[LIVE-OK]%' THEN
      RAISE EXCEPTION 'Facebook Page feedback requires screenshot, public review URL, reviewer identity, honest feedback text, and live confirmation.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF COALESCE(v_task.task_category, '') IN ('forum_comment', 'linkedin_comment', 'facebook_group_comment', 'avvo_comment') THEN
    IF NULLIF(trim(COALESCE(p_submitted_url, p_proof_url, v_assignment.submitted_url, v_assignment.proof_url, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Link posting / komentar wajib diisi.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF COALESCE(v_task.task_category, '') = 'youtube_upload' THEN
    IF NULLIF(trim(COALESCE(p_submitted_url, p_proof_url, v_assignment.submitted_url, v_assignment.proof_url, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Link video YouTube wajib diisi.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_first_submitted := v_assignment.first_proof_submitted_at;
  v_visibility_check := v_assignment.visibility_check_after;

  IF v_first_submitted IS NULL THEN
    v_first_submitted := NOW();
    v_visibility_check := v_first_submitted + INTERVAL '72 hours';
  END IF;

  v_contributor := COALESCE(v_assignment.contributor_workflow, false);

  UPDATE public.task_assignments
  SET status = 'submitted',
      proof_url = COALESCE(p_proof_url, proof_url),
      submitted_url = COALESCE(p_submitted_url, submitted_url),
      submitted_username = COALESCE(p_submitted_username, submitted_username),
      draft_comment = COALESCE(p_draft_comment, draft_comment),
      proof_urls = v_proof_urls,
      user_note = COALESCE(p_user_note, user_note),
      proof_image_url = COALESCE(p_proof_image_url, proof_image_url),
      proof_image_hash = COALESCE(p_proof_image_hash, proof_image_hash),
      first_proof_submitted_at = v_first_submitted,
      visibility_check_after = v_visibility_check,
      contributor_workflow = v_contributor,
      submitted_at = NOW(),
      updated_at = NOW()
  WHERE id = p_assignment_id
  RETURNING * INTO v_assignment;

  RETURN v_assignment;
END;
$function$;

NOTIFY pgrst, 'reload schema';
