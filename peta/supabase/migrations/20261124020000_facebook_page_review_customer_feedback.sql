-- Facebook Page customer feedback / review requests.
-- This is not a paid fake-review service: client must attest that reviewers are
-- genuine customers and may submit honest feedback without rating guarantees.

BEGIN;

INSERT INTO public.straight_services (
  slug, name, badge_text, platform, category, task_type,
  unit_price_cents, worker_reward_idr, min_quantity, max_quantity,
  url_pattern, url_placeholder, form_config,
  worker_sop, worker_brief_template, icon, theme_color, enabled, sort_order
) VALUES (
  'facebook_page_review', 'Facebook Review (Fb page customer feedback)', 'Verified Customers Only', 'facebook', 'review', 'comment',
  500, 5000, 1, 20,
  '^https?://(?:www\.)?facebook\.com/(?!groups/|profile\.php|search)(?:pages/[^/?#]+(?:/\d+)?|[^/?#]+)(?:/reviews)?(?:[/?#]|$)',
  'https://www.facebook.com/YourBusinessPage/reviews',
  '{"requires_url": true, "url_label": "Facebook Page / Reviews URL", "allows_brief": true, "allows_custom_drafts": false, "min_draft_length": 20, "allows_location": false, "allows_drip_feed": true, "default_drip_hours": 24, "requires_customer_attestation": true, "requires_public_review_proof": true}'::jsonb,
  'Hanya kerjakan jika kamu benar-benar pernah menjadi pelanggan bisnis ini. Tulis feedback jujur berdasarkan pengalamanmu sendiri. Jangan mengaku pernah memakai layanan jika belum pernah, jangan menjanjikan atau mengikuti rating bintang tertentu, jangan memakai teks testimonial palsu, dan jangan menerima imbalan yang melanggar aturan Facebook. Upload screenshot review/feedback publik dan URL publiknya.',
  'Feedback harus jujur berdasarkan pengalaman pelanggan yang sebenarnya. Jangan membuat klaim pengalaman, hasil, atau rating yang tidak benar.',
  'Star', 'blue', false, 16
)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  badge_text = EXCLUDED.badge_text,
  platform = EXCLUDED.platform,
  category = EXCLUDED.category,
  task_type = EXCLUDED.task_type,
  unit_price_cents = EXCLUDED.unit_price_cents,
  worker_reward_idr = EXCLUDED.worker_reward_idr,
  min_quantity = EXCLUDED.min_quantity,
  max_quantity = EXCLUDED.max_quantity,
  url_pattern = EXCLUDED.url_pattern,
  url_placeholder = EXCLUDED.url_placeholder,
  form_config = EXCLUDED.form_config,
  worker_sop = EXCLUDED.worker_sop,
  worker_brief_template = EXCLUDED.worker_brief_template,
  icon = EXCLUDED.icon,
  theme_color = EXCLUDED.theme_color,
  sort_order = EXCLUDED.sort_order,
  updated_at = NOW();

-- Server-side attestation gate. Marker is internal metadata, never worker copy.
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
RETURNS reddit_upvote_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_user_balance INT;
  v_service public.straight_services;
  v_cost INT;
  v_url TEXT;
  v_quantity INT;
  v_drip_hours INT;
  v_order public.reddit_upvote_orders;
  v_notes JSONB;
  v_draft JSONB;
  v_draft_text TEXT;
  i INT;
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

  v_url := btrim(COALESCE(p_target_url, ''));
  IF (v_service.form_config->>'requires_url')::boolean IS NOT FALSE THEN
    IF length(v_url) < 5 OR public.fn_is_invalid_task_url(v_url) OR v_url !~* COALESCE(v_service.url_pattern, '^https?://[^\\s]+') THEN
      RAISE EXCEPTION 'Please provide a valid direct target URL (search result pages are not allowed).' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_service.slug = 'facebook_page_review'
     AND COALESCE(p_notes, '') !~ '(^|\n)customer_attestation=true(\n|$)' THEN
    RAISE EXCEPTION 'Facebook Page feedback requires genuine-customer attestation.' USING ERRCODE = 'P0001';
  END IF;

  v_drip_hours := COALESCE(p_drip_interval_hours, 0);
  IF (v_service.form_config->>'allows_drip_feed')::boolean IS NOT TRUE OR v_drip_hours < 0 OR v_drip_hours > 168 THEN v_drip_hours := 0; END IF;
  v_cost := v_service.unit_price_cents * v_quantity;

  SELECT credit_balance INTO v_user_balance FROM public.users WHERE id = v_user_id FOR UPDATE;
  IF v_user_balance IS NULL THEN RAISE EXCEPTION 'user not found'; END IF;
  IF v_user_balance < v_cost THEN RAISE EXCEPTION 'insufficient_credits'; END IF;

  v_notes := jsonb_build_object(
    'service', v_service.slug,
    'platform', v_service.platform,
    'quantity', v_quantity,
    'target_location', NULLIF(btrim(COALESCE(p_location, '')), ''),
    'review_mode', COALESCE(NULLIF(btrim(p_review_mode), ''), 'brief'),
    'review_brief', NULLIF(btrim(COALESCE(p_review_brief, '')), ''),
    'client_notes', NULLIF(regexp_replace(COALESCE(p_notes, ''), '(^|\n)customer_attestation=true(\n|$)', '\1', 'g'), ''),
    'customer_attestation', v_service.slug = 'facebook_page_review',
    'drip_interval_hours', v_drip_hours
  );

  INSERT INTO public.reddit_upvote_orders (
    user_id, target_type, subreddit, thread_url, requested_upvotes, cost_credits, notes, drip_interval_hours
  ) VALUES (
    v_user_id, v_service.slug, initcap(v_service.platform), v_url, v_quantity, v_cost, v_notes::text, v_drip_hours
  ) RETURNING * INTO v_order;

  IF p_review_drafts IS NOT NULL AND jsonb_typeof(p_review_drafts) = 'array' AND jsonb_array_length(p_review_drafts) > 0 THEN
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
          jsonb_build_object('reddit_upvote_order_id', v_order.id, 'service', v_service.slug, 'quantity', v_quantity, 'request_id', p_request_id));

  RETURN v_order;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fn_create_generic_service_order(text, text, integer, text, text, text, text, jsonb, integer, text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
