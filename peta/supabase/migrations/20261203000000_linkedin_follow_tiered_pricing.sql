-- ============================================================
-- LinkedIn Company Followers — Tiered Pricing & Quantity Limits
--
-- Fixes mismatch between catalog base ($1.50) and live checkout ($0.25)
-- and introduces volume-tiered unit pricing for linkedin_follow:
--   - 1–24 followers:   $1.00 / follower (100 cents)
--   - 25–49 followers:  $0.90 / follower (90 cents)
--   - 50–99 followers:  $0.80 / follower (80 cents)
--   - 100+ followers:   $0.70 / follower (70 cents)
--
-- Expands linkedin_follow per-order range to 1–500 followers so
-- clients can order 25, 50, 100+ follower packages directly.
-- Keeps linkedin_like (10–25) and linkedin_comment (5–10) unchanged.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.fn_linkedin_follow_unit_price(
  p_base_price INT,
  p_quantity INT
)
RETURNS INT
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN p_quantity >= 100 THEN ROUND(GREATEST(1, p_base_price) * 0.70)::INT
    WHEN p_quantity >= 50  THEN ROUND(GREATEST(1, p_base_price) * 0.80)::INT
    WHEN p_quantity >= 25  THEN ROUND(GREATEST(1, p_base_price) * 0.90)::INT
    ELSE GREATEST(1, p_base_price)
  END;
$$;

REVOKE ALL ON FUNCTION public.fn_linkedin_follow_unit_price(INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_linkedin_follow_unit_price(INT, INT) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('public.straight_pricing') IS NOT NULL THEN
    INSERT INTO public.straight_pricing (
      key, platform, service, mention_mode, label, price_cents, enabled, sort_order
    ) VALUES (
      'linkedin_follow', 'linkedin', 'follow', 'none', 'LinkedIn — Company Page Followers', 100, true, 21
    )
    ON CONFLICT (key) DO UPDATE SET
      price_cents = EXCLUDED.price_cents,
      updated_at = NOW();
  END IF;

  IF to_regclass('public.straight_services') IS NOT NULL THEN
    UPDATE public.straight_services
    SET unit_price_cents = 100,
        min_quantity = 1,
        max_quantity = 500,
        updated_at = NOW()
    WHERE slug = 'linkedin_follow';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fn_create_linkedin_order(
  p_service TEXT,
  p_target_url TEXT,
  p_quantity INT,
  p_notes TEXT DEFAULT NULL,
  p_comment_mode TEXT DEFAULT NULL,
  p_comment_brief TEXT DEFAULT NULL,
  p_comment_drafts JSONB DEFAULT NULL,
  p_request_id TEXT DEFAULT NULL
)
RETURNS public.reddit_upvote_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_base_price INTEGER;
  v_unit_price INTEGER;
  v_cost INTEGER;
  v_user_balance INTEGER;
  v_order public.reddit_upvote_orders;
  v_quantity INT;
  v_url TEXT;
  v_notes JSONB;
  v_fallback INT;
  v_draft JSONB;
  v_draft_text TEXT;
  i INT;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  IF p_service NOT IN ('linkedin_like', 'linkedin_follow', 'linkedin_comment') THEN
    RAISE EXCEPTION 'invalid_service';
  END IF;

  -- Idempotency check if client supplied request_id
  IF p_request_id IS NOT NULL AND length(trim(p_request_id)) > 0 THEN
    SELECT o.* INTO v_order
    FROM public.reddit_upvote_orders o
    JOIN public.credit_transactions ct
      ON ct.metadata->>'reddit_upvote_order_id' = o.id::text
     AND ct.metadata->>'request_id' = trim(p_request_id)
    WHERE o.user_id = v_user_id
      AND o.created_at >= NOW() - INTERVAL '15 minutes'
    LIMIT 1;
    IF v_order.id IS NOT NULL THEN
      RETURN v_order;
    END IF;
  END IF;

  -- Target URL validation
  v_url := btrim(COALESCE(p_target_url, ''));
  IF v_url IS NULL OR length(v_url) < 10 OR v_url !~* '^https?://(?:[a-z0-9-]+\.)*linkedin\.com/[^\s]+' THEN
    RAISE EXCEPTION 'valid_linkedin_url_required';
  END IF;

  v_quantity := COALESCE(p_quantity, 0);
  IF p_service = 'linkedin_comment' THEN
    IF v_quantity < 5 OR v_quantity > 10 THEN
      RAISE EXCEPTION 'quantity must be between 5 and 10';
    END IF;
  ELSIF p_service = 'linkedin_follow' THEN
    IF v_quantity < 1 OR v_quantity > 500 THEN
      RAISE EXCEPTION 'quantity must be between 1 and 500';
    END IF;
  ELSE
    IF v_quantity < 10 OR v_quantity > 25 THEN
      RAISE EXCEPTION 'quantity must be between 10 and 25';
    END IF;
  END IF;

  v_fallback := CASE
    WHEN p_service = 'linkedin_like' THEN 20
    WHEN p_service = 'linkedin_follow' THEN 100
    ELSE 75
  END;

  v_base_price := public.fn_straight_unit_price(p_service, v_fallback);
  v_unit_price := CASE
    WHEN p_service = 'linkedin_follow' THEN public.fn_linkedin_follow_unit_price(v_base_price, v_quantity)
    ELSE v_base_price
  END;
  v_cost := v_unit_price * v_quantity;

  SELECT credit_balance INTO v_user_balance
  FROM public.users
  WHERE id = v_user_id
  FOR UPDATE;
  IF v_user_balance IS NULL THEN RAISE EXCEPTION 'user not found'; END IF;

  IF v_user_balance < v_cost THEN
    RAISE EXCEPTION 'insufficient_credits';
  END IF;

  v_notes := jsonb_build_object(
    'service', p_service,
    'platform', 'linkedin',
    'target_url', v_url,
    'quantity', v_quantity,
    'base_unit_price_cents', v_base_price,
    'unit_price_cents', v_unit_price,
    'comment_mode', COALESCE(p_comment_mode, 'brief'),
    'comment_brief', COALESCE(NULLIF(btrim(COALESCE(p_comment_brief, '')), ''), ''),
    'client_notes', COALESCE(NULLIF(btrim(COALESCE(p_notes, '')), ''), '')
  );

  INSERT INTO public.reddit_upvote_orders (
    user_id, thread_url, subreddit, target_type,
    requested_upvotes, cost_credits, notes
  ) VALUES (
    v_user_id,
    v_url,
    'LinkedIn',
    p_service,
    v_quantity,
    v_cost,
    v_notes::text
  )
  RETURNING * INTO v_order;

  -- Store drafts if custom comments provided
  IF p_service = 'linkedin_comment' AND p_comment_drafts IS NOT NULL AND jsonb_array_length(p_comment_drafts) > 0 THEN
    FOR i IN 0 .. jsonb_array_length(p_comment_drafts) - 1 LOOP
      v_draft := p_comment_drafts->i;
      v_draft_text := NULLIF(btrim(COALESCE(v_draft->>'comment_text', '')), '');
      IF v_draft_text IS NOT NULL THEN
        INSERT INTO public.reddit_order_comment_drafts (order_id, draft_index, comment_text)
        VALUES (v_order.id, i, v_draft_text);
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.credit_transactions (
    user_id, type, amount, balance_after, metadata
  ) VALUES (
    v_user_id,
    'spend',
    -v_cost,
    v_user_balance - v_cost,
    jsonb_build_object(
      'reddit_upvote_order_id', v_order.id,
      'service', p_service,
      'price_key', p_service,
      'quantity', v_quantity,
      'base_unit_price_cents', v_base_price,
      'unit_price_cents', v_unit_price,
      'request_id', p_request_id
    )
  );

  RETURN v_order;
END
$function$;

REVOKE ALL ON FUNCTION public.fn_create_linkedin_order(TEXT, TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_linkedin_order(TEXT, TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT) TO authenticated;

-- Keep fn_create_generic_service_order tiered pricing aligned for linkedin_follow when dynamic catalog exists
DO $outer$
BEGIN
  IF to_regclass('public.straight_services') IS NOT NULL AND to_regclass('public.reddit_order_comment_drafts') IS NOT NULL THEN
    EXECUTE $dyn$
      CREATE OR REPLACE FUNCTION public.fn_create_generic_service_order(
        p_service_slug text,
        p_target_url text,
        p_quantity integer DEFAULT 1,
        p_location text DEFAULT NULL::text,
        p_notes text DEFAULT NULL::text,
        p_review_mode text DEFAULT 'ai'::text,
        p_review_brief text DEFAULT NULL::text,
        p_review_drafts jsonb DEFAULT NULL::jsonb,
        p_drip_interval_hours integer DEFAULT 0,
        p_request_id text DEFAULT NULL::text
      )
      RETURNS public.reddit_upvote_orders
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path TO 'public'
      AS $function$
      DECLARE
        v_user_id UUID;
        v_user_balance INT;
        v_service public.straight_services;
        v_unit_price INT;
        v_cost INT;
        v_url TEXT;
        v_quantity INT;
        v_drip_hours INT;
        v_order public.reddit_upvote_orders;
        v_notes JSONB;
        v_draft JSONB;
        v_draft_text TEXT;
        v_min_draft_length INT;
        i INT;
        j INT;
      BEGIN
        v_user_id := auth.uid();
        IF v_user_id IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;

        IF p_request_id IS NOT NULL AND length(btrim(p_request_id)) > 0 THEN
          SELECT o.* INTO v_order
          FROM public.reddit_upvote_orders o
          JOIN public.credit_transactions ct
            ON ct.metadata->>'reddit_upvote_order_id' = o.id::text
           AND ct.metadata->>'request_id' = btrim(p_request_id)
          WHERE o.user_id = v_user_id AND o.created_at >= NOW() - INTERVAL '15 minutes'
          ORDER BY o.id DESC LIMIT 1;
          IF v_order.id IS NOT NULL THEN RETURN v_order; END IF;
        END IF;

        SELECT * INTO v_service FROM public.straight_services WHERE slug = lower(btrim(p_service_slug));
        IF v_service.id IS NULL THEN RAISE EXCEPTION 'Service "%" does not exist', p_service_slug USING ERRCODE = 'P0002'; END IF;
        IF NOT v_service.enabled THEN RAISE EXCEPTION 'This service is paused right now. Please check back soon.' USING ERRCODE = 'P0001'; END IF;

        v_quantity := COALESCE(p_quantity, 0);
        IF v_quantity < v_service.min_quantity OR v_quantity > v_service.max_quantity THEN
          RAISE EXCEPTION 'Quantity must be between % and % for %', v_service.min_quantity, v_service.max_quantity, v_service.name USING ERRCODE = 'P0001';
        END IF;

        v_min_draft_length := COALESCE(NULLIF((v_service.form_config->>'min_draft_length')::text, '')::int, 10);
        IF (v_service.form_config->>'requires_custom_drafts')::boolean IS TRUE THEN
          IF p_review_drafts IS NULL OR jsonb_typeof(p_review_drafts) <> 'array' OR jsonb_array_length(p_review_drafts) < v_quantity THEN
            RAISE EXCEPTION 'Please provide % unique review texts before checkout.', v_quantity USING ERRCODE = 'P0001';
          END IF;
          FOR i IN 0 .. v_quantity - 1 LOOP
            v_draft_text := NULLIF(btrim(COALESCE(p_review_drafts->i->>'comment_text', '')), '');
            IF v_draft_text IS NULL OR length(v_draft_text) < v_min_draft_length THEN
              RAISE EXCEPTION 'Review text #% must be at least % characters.', i + 1, v_min_draft_length USING ERRCODE = 'P0001';
            END IF;
            FOR j IN 0 .. i - 1 LOOP
              IF lower(regexp_replace(v_draft_text, '\s+', ' ', 'g')) =
                 lower(regexp_replace(btrim(COALESCE(p_review_drafts->j->>'comment_text', '')), '\s+', ' ', 'g')) THEN
                RAISE EXCEPTION 'Each review text must be unique. Text #% duplicates an earlier one.', i + 1 USING ERRCODE = 'P0001';
              END IF;
            END LOOP;
          END LOOP;
        END IF;

        v_url := btrim(COALESCE(p_target_url, ''));
        IF (v_service.form_config->>'requires_url')::boolean IS NOT FALSE THEN
          IF length(v_url) < 5 OR public.fn_is_invalid_task_url(v_url) OR v_url !~* COALESCE(v_service.url_pattern, '^https?://[^\s]+') THEN
            RAISE EXCEPTION 'Please provide a valid direct target URL (search result pages are not allowed).' USING ERRCODE = 'P0001';
          END IF;
        END IF;

        IF v_service.slug = 'facebook_page_review'
           AND COALESCE(p_notes, '') !~ E'(^|\n)customer_attestation=true(\n|$)' THEN
          RAISE EXCEPTION 'Facebook Page feedback requires genuine-customer attestation.' USING ERRCODE = 'P0001';
        END IF;

        IF v_service.slug = 'yelp_review' THEN
          IF NULLIF(btrim(COALESCE(p_location, '')), '') IS NOT NULL THEN
            v_url := btrim(p_location);
          END IF;
          IF length(v_url) < 3 OR v_url ~* '^https?://' THEN
            RAISE EXCEPTION 'Yelp orders require the full business name, not a direct review link.' USING ERRCODE = 'P0001';
          END IF;
        END IF;

        v_drip_hours := COALESCE(p_drip_interval_hours, 0);
        IF (v_service.form_config->>'allows_drip_feed')::boolean IS NOT TRUE OR v_drip_hours < 0 OR v_drip_hours > 168 THEN v_drip_hours := 0; END IF;

        v_unit_price := CASE
          WHEN v_service.slug = 'linkedin_follow' THEN public.fn_linkedin_follow_unit_price(v_service.unit_price_cents, v_quantity)
          ELSE v_service.unit_price_cents
        END;
        v_cost := v_unit_price * v_quantity;

        SELECT credit_balance INTO v_user_balance FROM public.users WHERE id = v_user_id FOR UPDATE;
        IF v_user_balance IS NULL THEN RAISE EXCEPTION 'user not found'; END IF;
        IF v_user_balance < v_cost THEN RAISE EXCEPTION 'insufficient_credits'; END IF;

        v_notes := jsonb_build_object(
          'service', v_service.slug,
          'platform', v_service.platform,
          'quantity', v_quantity,
          'unit_price_cents', v_unit_price,
          'target_location', NULLIF(btrim(COALESCE(p_location, '')), ''),
          'business_name', CASE WHEN v_service.slug = 'yelp_review' THEN NULLIF(btrim(v_url), '') ELSE NULL END,
          'review_mode', COALESCE(NULLIF(btrim(p_review_mode), ''), 'brief'),
          'review_brief', NULLIF(btrim(COALESCE(p_review_brief, '')), ''),
          'client_notes', NULLIF(CONCAT_WS(' · ', NULLIF(regexp_replace(COALESCE(p_notes, ''), E'(^|\n)customer_attestation=true(\n|$)', ' ', 'g'), ''), CASE WHEN v_service.slug = 'yelp_review' THEN CONCAT('Nama bisnis: ', NULLIF(btrim(v_url), '')) ELSE NULL END), ''),
          'customer_attestation', v_service.slug = 'facebook_page_review',
          'drip_interval_hours', v_drip_hours
        );

        INSERT INTO public.reddit_upvote_orders (
          user_id, target_type, subreddit, thread_url, requested_upvotes, cost_credits, notes, drip_interval_hours
        ) VALUES (
          v_user_id, v_service.slug, initcap(v_service.platform), v_url, v_quantity, v_cost, v_notes::text, v_drip_hours
        ) RETURNING * INTO v_order;

        IF (v_service.form_config->>'allows_custom_drafts')::boolean IS TRUE
           AND p_review_drafts IS NOT NULL AND jsonb_typeof(p_review_drafts) = 'array' AND jsonb_array_length(p_review_drafts) > 0 THEN
          FOR i IN 0 .. jsonb_array_length(p_review_drafts) - 1 LOOP
            v_draft := p_review_drafts->i;
            v_draft_text := NULLIF(btrim(COALESCE(v_draft->>'comment_text', '')), '');
            IF v_draft_text IS NOT NULL THEN
              INSERT INTO public.reddit_order_comment_drafts (order_id, draft_index, comment_text) VALUES (v_order.id, i, v_draft_text);
            END IF;
          END LOOP;
        END IF;

        INSERT INTO public.credit_transactions (user_id, type, amount, balance_after, metadata)
        VALUES (v_user_id, 'spend', -v_cost, v_user_balance - v_cost,
                jsonb_build_object('reddit_upvote_order_id', v_order.id, 'service', v_service.slug, 'quantity', v_quantity, 'unit_price_cents', v_unit_price, 'request_id', p_request_id));

        RETURN v_order;
      END;
      $function$;
    $dyn$;
  END IF;
END $outer$;

COMMIT;
NOTIFY pgrst, 'reload schema';
