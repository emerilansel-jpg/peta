-- User-scoped Personal Access Tokens (PAT) & Remote MCP Bridge for Straight.ltd
-- Enables Straight.ltd users to connect AI agents safely via revocable scoped tokens (str_live_...)
-- stored strictly as SHA-256 hashes, without sharing account passwords or anon keys.

CREATE TABLE IF NOT EXISTS public.straight_mcp_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  token_prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  scope text NOT NULL DEFAULT 'read_only' CHECK (scope IN ('read_only', 'full_access')),
  is_revoked boolean NOT NULL DEFAULT false,
  revoked_at timestamptz,
  expires_at timestamptz,
  last_used_at timestamptz,
  use_count bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_straight_mcp_tokens_user_created
  ON public.straight_mcp_tokens (user_id, created_at DESC);

ALTER TABLE public.straight_mcp_tokens ENABLE ROW LEVEL SECURITY;

-- Keep token hashes invisible to direct PostgREST SELECTs; client UI reads via RPC list_my_straight_mcp_tokens().
DROP POLICY IF EXISTS "Admins inspect straight_mcp_tokens" ON public.straight_mcp_tokens;
CREATE POLICY "Admins inspect straight_mcp_tokens"
  ON public.straight_mcp_tokens FOR SELECT
  USING (public.is_admin());

-- =====================================================================
-- Client-facing PAT lifecycle RPCs (authenticated users only)
-- =====================================================================

CREATE OR REPLACE FUNCTION public.create_straight_mcp_token(
  p_name text,
  p_scope text DEFAULT 'read_only',
  p_expires_days integer DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  name text,
  scope text,
  token_prefix text,
  expires_at timestamptz,
  created_at timestamptz,
  raw_token text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'extensions', 'auth'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user public.users;
  v_clean_name text := btrim(COALESCE(p_name, ''));
  v_scope text := lower(btrim(COALESCE(p_scope, 'read_only')));
  v_active_count integer := 0;
  v_raw_token text;
  v_prefix text;
  v_hash text;
  v_expires_at timestamptz := NULL;
  v_inserted public.straight_mcp_tokens;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE public.users.id = v_uid;
  IF v_user.id IS NULL OR NOT v_user.is_active THEN
    RAISE EXCEPTION 'Account is inactive or not found' USING ERRCODE = '42501';
  END IF;

  IF v_user.role IN ('army', 'hero_army') THEN
    RAISE EXCEPTION 'Only Straight.ltd client accounts may generate MCP tokens' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'Token name must be 1 to 80 characters' USING ERRCODE = 'P0001';
  END IF;

  IF v_scope NOT IN ('read_only', 'full_access') THEN
    RAISE EXCEPTION 'Token scope must be read_only or full_access' USING ERRCODE = 'P0001';
  END IF;

  IF p_expires_days IS NOT NULL THEN
    IF p_expires_days < 1 OR p_expires_days > 365 THEN
      RAISE EXCEPTION 'Expiration days must be between 1 and 365 (or omitted for no expiration)' USING ERRCODE = 'P0001';
    END IF;
    v_expires_at := now() + make_interval(days => p_expires_days);
  END IF;

  SELECT count(*) INTO v_active_count
  FROM public.straight_mcp_tokens t
  WHERE t.user_id = v_uid
    AND NOT t.is_revoked
    AND (t.expires_at IS NULL OR t.expires_at > now());

  IF v_active_count >= 10 THEN
    RAISE EXCEPTION 'Maximum of 10 active MCP tokens reached. Revoke an unused token first.' USING ERRCODE = 'P0001';
  END IF;

  v_raw_token := 'str_live_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_prefix := substr(v_raw_token, 1, 15) || '...';
  v_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

  INSERT INTO public.straight_mcp_tokens (
    user_id, name, token_prefix, token_hash, scope, expires_at
  ) VALUES (
    v_uid, v_clean_name, v_prefix, v_hash, v_scope, v_expires_at
  )
  RETURNING * INTO v_inserted;

  RETURN QUERY SELECT
    v_inserted.id,
    v_inserted.name,
    v_inserted.scope,
    v_inserted.token_prefix,
    v_inserted.expires_at,
    v_inserted.created_at,
    v_raw_token;
END;
$$;

REVOKE ALL ON FUNCTION public.create_straight_mcp_token(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_straight_mcp_token(text, text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_my_straight_mcp_tokens()
RETURNS TABLE (
  id uuid,
  name text,
  token_prefix text,
  scope text,
  is_revoked boolean,
  revoked_at timestamptz,
  expires_at timestamptz,
  last_used_at timestamptz,
  use_count bigint,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    t.id,
    t.name,
    t.token_prefix,
    t.scope,
    t.is_revoked,
    t.revoked_at,
    t.expires_at,
    t.last_used_at,
    t.use_count,
    t.created_at
  FROM public.straight_mcp_tokens t
  WHERE t.user_id = v_uid
  ORDER BY t.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_my_straight_mcp_tokens() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_my_straight_mcp_tokens() TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_my_straight_mcp_token(p_token_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.straight_mcp_tokens;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  UPDATE public.straight_mcp_tokens
  SET is_revoked = true,
      revoked_at = COALESCE(revoked_at, now())
  WHERE id = p_token_id
    AND user_id = v_uid
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Token not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'is_revoked', v_row.is_revoked,
    'revoked_at', v_row.revoked_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_my_straight_mcp_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_my_straight_mcp_token(uuid) TO authenticated;

-- =====================================================================
-- Service-role ONLY Remote MCP Execution Bridge (strictly user-scoped)
-- =====================================================================

CREATE OR REPLACE FUNCTION public.mcp_resolve_token(p_token_hash text)
RETURNS TABLE (
  token_id uuid,
  user_id uuid,
  email text,
  full_name text,
  role text,
  scope text,
  credit_balance integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_clean_hash text := lower(btrim(COALESCE(p_token_hash, '')));
  v_token public.straight_mcp_tokens;
  v_user public.users;
BEGIN
  IF char_length(v_clean_hash) <> 64 THEN
    RETURN;
  END IF;

  SELECT * INTO v_token
  FROM public.straight_mcp_tokens t
  WHERE t.token_hash = v_clean_hash
  FOR UPDATE;

  IF v_token.id IS NULL OR v_token.is_revoked THEN
    RETURN;
  END IF;

  IF v_token.expires_at IS NOT NULL AND v_token.expires_at <= now() THEN
    RETURN;
  END IF;

  SELECT * INTO v_user FROM public.users u WHERE u.id = v_token.user_id;
  IF v_user.id IS NULL OR NOT v_user.is_active OR v_user.role IN ('army', 'hero_army') THEN
    RETURN;
  END IF;

  UPDATE public.straight_mcp_tokens
  SET last_used_at = now(),
      use_count = use_count + 1
  WHERE id = v_token.id;

  RETURN QUERY SELECT
    v_token.id,
    v_user.id,
    v_user.email,
    v_user.full_name,
    v_user.role,
    v_token.scope,
    v_user.credit_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_resolve_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_resolve_token(text) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_get_orders_health_for_user(
  p_user_id uuid,
  p_order_id bigint DEFAULT NULL
)
RETURNS TABLE (
  order_id bigint,
  task_status text,
  url_status text,
  url_check_error text,
  locked_active_units bigint,
  is_broken_url boolean,
  can_update_url boolean,
  can_refund_broken boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  RETURN QUERY
  SELECT h.*
  FROM public.fn_get_client_orders_health(p_order_id) h
  JOIN public.reddit_upvote_orders o ON o.id = h.order_id
  WHERE o.user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_get_orders_health_for_user(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_get_orders_health_for_user(uuid, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_get_order_cancellation_preview_for_user(
  p_user_id uuid,
  p_order_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.reddit_upvote_orders o
    WHERE o.id = p_order_id AND o.user_id = p_user_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Order not found');
  END IF;

  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  RETURN public.get_order_cancellation_preview(p_order_id);
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_get_order_cancellation_preview_for_user(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_get_order_cancellation_preview_for_user(uuid, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_get_order_delivery_proofs_for_user(
  p_user_id uuid,
  p_order_id bigint
)
RETURNS TABLE (
  assignment_id uuid,
  status text,
  proof_url text,
  proof_image_url text,
  submitted_username text,
  submitted_at timestamptz,
  approved_at timestamptz,
  item_index integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_task_id uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.reddit_upvote_orders o
    WHERE o.id = p_order_id AND o.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Order not found for your account' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (SELECT 1 FROM public.order_deliverables d WHERE d.order_id = p_order_id) THEN
    RETURN QUERY
    SELECT
      d.task_assignment_id AS assignment_id,
      d.status,
      d.proof_url,
      d.screenshot_url AS proof_image_url,
      d.reviewer_name AS submitted_username,
      d.created_at AS submitted_at,
      d.delivered_at AS approved_at,
      d.item_index
    FROM public.order_deliverables d
    WHERE d.order_id = p_order_id
    ORDER BY d.item_index ASC;
    RETURN;
  END IF;

  SELECT t.id INTO v_task_id FROM public.tasks t WHERE t.source_order_id = p_order_id;
  IF v_task_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ta.id AS assignment_id,
    ta.status,
    COALESCE(ta.proof_url, '') AS proof_url,
    COALESCE(ta.proof_image_url, '') AS proof_image_url,
    COALESCE(ta.submitted_username, 'Verified User') AS submitted_username,
    ta.submitted_at,
    ta.updated_at AS approved_at,
    NULL::integer AS item_index
  FROM public.task_assignments ta
  WHERE ta.task_id = v_task_id
    AND ta.status IN ('approved', 'submitted')
  ORDER BY ta.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_get_order_delivery_proofs_for_user(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_get_order_delivery_proofs_for_user(uuid, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_place_generic_service_order(
  p_user_id uuid,
  p_service_slug text,
  p_target_url text,
  p_quantity integer DEFAULT 1,
  p_location text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_review_mode text DEFAULT 'ai',
  p_review_brief text DEFAULT NULL,
  p_review_drafts jsonb DEFAULT NULL,
  p_drip_interval_hours integer DEFAULT 0,
  p_request_id text DEFAULT NULL
)
RETURNS public.reddit_upvote_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  RETURN public.fn_create_generic_service_order(
    p_service_slug,
    p_target_url,
    p_quantity,
    p_location,
    p_notes,
    p_review_mode,
    p_review_brief,
    p_review_drafts,
    p_drip_interval_hours,
    p_request_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_place_generic_service_order(uuid, text, text, integer, text, text, text, text, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_place_generic_service_order(uuid, text, text, integer, text, text, text, text, jsonb, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_place_forum_comment_order(
  p_user_id uuid,
  p_target_url text,
  p_platform text DEFAULT NULL,
  p_comment_text text DEFAULT '',
  p_use_suggested_comment boolean DEFAULT false,
  p_brand_name text DEFAULT NULL,
  p_brand_domain text DEFAULT NULL,
  p_brand_mention_mode text DEFAULT NULL,
  p_source_keyword text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_quantity integer DEFAULT 1,
  p_comment_drafts jsonb DEFAULT '[]'::jsonb,
  p_is_reply boolean DEFAULT false,
  p_reply_to text DEFAULT NULL
)
RETURNS public.reddit_upvote_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  RETURN public.fn_create_forum_comment_order(
    p_target_url,
    p_platform,
    p_comment_text,
    p_use_suggested_comment,
    p_brand_name,
    p_brand_domain,
    p_brand_mention_mode,
    p_source_keyword,
    p_notes,
    p_quantity,
    p_comment_drafts,
    p_is_reply,
    p_reply_to
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_place_forum_comment_order(uuid, text, text, text, boolean, text, text, text, text, text, integer, jsonb, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_place_forum_comment_order(uuid, text, text, text, boolean, text, text, text, text, text, integer, jsonb, boolean, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_place_upvote_order(
  p_user_id uuid,
  p_thread_url text,
  p_subreddit text,
  p_requested_upvotes integer,
  p_notes text DEFAULT NULL
)
RETURNS public.reddit_upvote_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  RETURN public.fn_create_reddit_upvote_order(
    p_thread_url,
    p_subreddit,
    p_requested_upvotes,
    p_notes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_place_upvote_order(uuid, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_place_upvote_order(uuid, text, text, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_place_reseller_order(
  p_user_id uuid,
  p_service_key text,
  p_package_key text,
  p_target_url text,
  p_platform text DEFAULT 'Social',
  p_notes text DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS public.reddit_upvote_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  RETURN public.fn_create_reseller_order(
    p_service_key,
    p_package_key,
    p_target_url,
    p_platform,
    p_notes,
    p_request_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_place_reseller_order(uuid, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_place_reseller_order(uuid, text, text, text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_manage_order_for_user(
  p_user_id uuid,
  p_order_id bigint,
  p_action text,
  p_reason text DEFAULT NULL,
  p_new_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
DECLARE
  v_order public.reddit_upvote_orders;
BEGIN
  SELECT * INTO v_order
  FROM public.reddit_upvote_orders o
  WHERE o.id = p_order_id AND o.user_id = p_user_id;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order #% not found for your account', p_order_id USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  IF p_action = 'pause' THEN
    RETURN to_jsonb(public.fn_client_pause_order(p_order_id::integer, p_reason));
  ELSIF p_action = 'resume' THEN
    RETURN to_jsonb(public.fn_client_resume_order(p_order_id::integer));
  ELSIF p_action = 'cancel' THEN
    RETURN public.fn_client_cancel_order(p_order_id, p_reason);
  ELSIF p_action = 'update_broken_url' THEN
    RETURN public.fn_client_update_broken_order_url(p_order_id, p_new_url);
  ELSE
    RAISE EXCEPTION 'Unsupported action "%"', p_action USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_manage_order_for_user(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_manage_order_for_user(uuid, bigint, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mcp_mark_ticket_read_for_user(
  p_user_id uuid,
  p_ticket_id bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.order_tickets t
    WHERE t.id = p_ticket_id AND t.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Ticket not found for your account' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', p_user_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);

  PERFORM public.fn_mark_ticket_read(p_ticket_id, 'user');
END;
$$;

REVOKE ALL ON FUNCTION public.mcp_mark_ticket_read_for_user(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_mark_ticket_read_for_user(uuid, bigint) TO service_role;
