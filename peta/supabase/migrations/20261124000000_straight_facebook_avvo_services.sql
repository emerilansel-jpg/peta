-- Straight Ltd: Facebook Group Comment + Avvo Comment services.
-- Yelp stays in the catalog for historical orders, but new checkout is paused.

BEGIN;

-- New services use the dynamic catalog and generic order/task pipeline.
INSERT INTO public.straight_services (
  slug, name, badge_text, platform, category, task_type,
  unit_price_cents, worker_reward_idr, min_quantity, max_quantity,
  url_pattern, url_placeholder, form_config,
  worker_sop, worker_brief_template, icon, theme_color, enabled, sort_order
) VALUES
(
  'facebook_group_comment', 'Facebook Group Comments', 'Direct Group Posts', 'facebook', 'comment', 'comment',
  500, 5000, 1, 20,
  '^https?://(?:www\.)?facebook\.com/groups/[^/?#]+/(?:posts|permalink)/[^\s?#]+',
  'https://www.facebook.com/groups/group-name/posts/123456789...',
  '{"requires_url": true, "url_label": "Facebook Group Post URL", "allows_brief": true, "allows_custom_drafts": true, "min_draft_length": 20, "allows_location": false, "allows_drip_feed": true, "default_drip_hours": 24}'::jsonb,
  'Buka link post langsung di Facebook Group. Pastikan kamu sudah join group dan boleh berkomentar. Baca konteks, tulis komentar yang relevan dan natural sesuai brief, jangan copy-paste spam, lalu upload screenshot komentar yang sudah tayang beserta URL komentar jika tersedia.',
  'Tulis komentar yang relevan dengan percakapan di Facebook Group. Jangan hard sell, jangan mengaku pengalaman yang tidak kamu alami, dan ikuti aturan group.',
  'MessageSquare', 'blue', true, 14
),
(
  'avvo_comment', 'Avvo Legal Question Comments', 'Helpful Answers', 'avvo', 'comment', 'comment',
  500, 5000, 1, 20,
  '^https?://(?:(?:www\.)?avvo\.com|answers\.avvo\.com)/(?:legal-answers|questions)/[^\s?#]+',
  'https://www.avvo.com/legal-answers/question-slug-123456.html',
  '{"requires_url": true, "url_label": "Avvo Question URL", "allows_brief": true, "allows_custom_drafts": true, "min_draft_length": 30, "allows_location": false, "allows_drip_feed": true, "default_drip_hours": 24}'::jsonb,
  'Buka halaman pertanyaan Avvo langsung. Baca seluruh konteks sebelum menjawab. Tulis respons informatif dan hati-hati sesuai brief, jangan mengaku sebagai pengacara atau memberi kepastian hukum, jangan menyalin jawaban orang lain, lalu upload screenshot respons yang sudah tayang dan URL publiknya.',
  'Tulis respons informatif yang menjawab konteks pertanyaan secara hati-hati. Gunakan bahasa yang jelas, hindari klaim sebagai pengacara, diagnosis hukum, atau janji hasil.',
  'Layers', 'indigo', true, 15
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
  enabled = EXCLUDED.enabled,
  sort_order = EXCLUDED.sort_order,
  updated_at = NOW();

-- Pause Yelp without deleting its row, RPCs, orders, tasks, or proofs.
UPDATE public.straight_services
SET enabled = FALSE, updated_at = NOW()
WHERE slug = 'yelp_review';

UPDATE public.straight_pricing
SET enabled = FALSE, updated_at = NOW()
WHERE key = 'yelp_review';

-- Block both legacy Yelp RPC signatures. Historical rows remain fully readable.
REVOKE ALL ON FUNCTION public.fn_create_yelp_review_order(TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_create_yelp_review_order(TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT, INT) FROM PUBLIC, anon, authenticated;

-- Keep direct legacy calls safe even if an older client still holds the RPC.
CREATE OR REPLACE FUNCTION public.fn_create_yelp_review_order(
  p_target_url TEXT,
  p_quantity INT,
  p_notes TEXT DEFAULT NULL,
  p_review_mode TEXT DEFAULT NULL,
  p_review_brief TEXT DEFAULT NULL,
  p_review_drafts JSONB DEFAULT NULL,
  p_request_id TEXT DEFAULT NULL
)
RETURNS public.reddit_upvote_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Yelp Reviews are paused right now.' USING ERRCODE = 'P0001';
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_create_yelp_review_order(
  p_target_url TEXT,
  p_quantity INT,
  p_notes TEXT DEFAULT NULL,
  p_review_mode TEXT DEFAULT NULL,
  p_review_brief TEXT DEFAULT NULL,
  p_review_drafts JSONB DEFAULT NULL,
  p_request_id TEXT DEFAULT NULL,
  p_drip_interval_hours INT DEFAULT 0
)
RETURNS public.reddit_upvote_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Yelp Reviews are paused right now.' USING ERRCODE = 'P0001';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_create_yelp_review_order(TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_create_yelp_review_order(TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_create_yelp_review_order(TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_create_yelp_review_order(TEXT, INT, TEXT, TEXT, TEXT, JSONB, TEXT, INT) TO authenticated;

-- Reassert the single canonical order -> task trigger. The function itself is
-- defined by the task-quality migration and is idempotent by source_order_id.
CREATE OR REPLACE FUNCTION public.auto_import_reddit_order_to_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public.fn_ensure_order_task(NEW);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_import_reddit_order ON public.reddit_upvote_orders;
CREATE TRIGGER trg_auto_import_reddit_order
  AFTER INSERT ON public.reddit_upvote_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_import_reddit_order_to_task();

COMMIT;
NOTIFY pgrst, 'reload schema';
