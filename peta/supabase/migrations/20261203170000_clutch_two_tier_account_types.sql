-- Split Clutch.co Review into two distinct account-type tiers:
--   1. 'clutch_review_english' ($15.00 / review, Rp 15.000 worker reward): English-Speaking Countries Account
--   2. 'clutch_review'         ($5.00  / review, Rp 5.000  worker reward): Anonymous / Random Account (preserved for backward compatibility)

-- 1. Update straight_pricing catalog
DO $mig$
BEGIN
  IF to_regclass('public.straight_pricing') IS NOT NULL THEN
    INSERT INTO public.straight_pricing (key, platform, service, mention_mode, label, price_cents, enabled, sort_order)
    VALUES
      ('clutch_review', 'clutch', 'review', 'none', 'Clutch.co — Anonymous / Random Account ($5)', 500, true, 34),
      ('clutch_review_english', 'clutch', 'review', 'none', 'Clutch.co — English-Speaking Countries Account ($15)', 1500, true, 35)
    ON CONFLICT (key) DO UPDATE SET
      platform   = EXCLUDED.platform,
      service    = EXCLUDED.service,
      label      = EXCLUDED.label,
      sort_order = EXCLUDED.sort_order,
      updated_at = NOW();

    -- Normalize seed pricing values cleanly if untouched or below floor
    UPDATE public.straight_pricing
    SET price_cents = 500, updated_at = NOW()
    WHERE key = 'clutch_review' AND price_cents IS DISTINCT FROM 500;

    UPDATE public.straight_pricing
    SET price_cents = 1500, updated_at = NOW()
    WHERE key = 'clutch_review_english' AND price_cents IS DISTINCT FROM 1500;
  END IF;
END
$mig$;

-- 2. Update straight_services dynamic service catalog
DO $mig$
BEGIN
  IF to_regclass('public.straight_services') IS NOT NULL THEN
    INSERT INTO public.straight_services (
      slug, name, badge_text, platform, category, task_type,
      unit_price_cents, worker_reward_idr, min_quantity, max_quantity,
      url_pattern, url_placeholder, form_config, worker_sop, worker_brief_template,
      icon, theme_color, enabled, sort_order
    )
    VALUES (
      'clutch_review',
      'Clutch.co Reviews (Anonymous / Random Account)',
      'Anonymous / Random',
      'clutch',
      'review',
      'comment',
      500,
      5000,
      1,
      20,
      '^https?://(?:[a-z0-9-]+\.)*(?:clutch\.co|review\.clutch\.co)/[^\s]+',
      'https://clutch.co/profile/...',
      '{"url_label":"Clutch Company Profile URL","allows_brief":true,"requires_url":true,"allows_location":false,"allows_drip_feed":true,"min_draft_length":30,"default_drip_hours":24,"allows_custom_drafts":true}'::jsonb,
      'Gunakan akun LinkedIn atau Google bebas / acak (atau pilih opsi Remain Anonymous di formulir). Buka formulir review Clutch.co profil klien, isi seluruh bagian kuesioner dalam Bahasa Inggris bintang 5, dan upload screenshot bukti submit.',
      'Tulis ulasan B2B bintang 5 komprehensif dalam Bahasa Inggris mencakup background, project solution, dan outcome.',
      'Star',
      'indigo',
      true,
      4
    )
    ON CONFLICT (slug) DO UPDATE SET
      name                  = EXCLUDED.name,
      badge_text            = EXCLUDED.badge_text,
      unit_price_cents      = EXCLUDED.unit_price_cents,
      worker_reward_idr     = EXCLUDED.worker_reward_idr,
      worker_sop            = EXCLUDED.worker_sop,
      worker_brief_template = EXCLUDED.worker_brief_template,
      updated_at            = NOW();

    INSERT INTO public.straight_services (
      slug, name, badge_text, platform, category, task_type,
      unit_price_cents, worker_reward_idr, min_quantity, max_quantity,
      url_pattern, url_placeholder, form_config, worker_sop, worker_brief_template,
      icon, theme_color, enabled, sort_order
    )
    VALUES (
      'clutch_review_english',
      'Clutch.co Reviews (English-Speaking Countries)',
      'English-Speaking Account',
      'clutch',
      'review',
      'comment',
      1500,
      15000,
      1,
      20,
      '^https?://(?:[a-z0-9-]+\.)*(?:clutch\.co|review\.clutch\.co)/[^\s]+',
      'https://clutch.co/profile/...',
      '{"url_label":"Clutch Company Profile URL","allows_brief":true,"requires_url":true,"allows_location":false,"allows_drip_feed":true,"min_draft_length":30,"default_drip_hours":24,"allows_custom_drafts":true}'::jsonb,
      'WAJIB login akun LinkedIn atau Google yang berasal dari negara English-speaking (US, UK, Canada, Australia, New Zealand, Ireland) dan aktifkan VPN negara English-speaking yang sesuai. DILARANG memilih Remain Anonymous kecuali diizinkan brief. Isi seluruh kuesioner review Clutch.co dalam Bahasa Inggris bintang 5 dan upload screenshot bukti submit.',
      'Tulis ulasan B2B bintang 5 secara komprehensif dalam Bahasa Inggris natural (gaya native US/UK/AU/CA) mencakup Background, Solusi proyek, dan Hasil kepuasan kerja sama.',
      'Star',
      'indigo',
      true,
      5
    )
    ON CONFLICT (slug) DO UPDATE SET
      name                  = EXCLUDED.name,
      badge_text            = EXCLUDED.badge_text,
      unit_price_cents      = EXCLUDED.unit_price_cents,
      worker_reward_idr     = EXCLUDED.worker_reward_idr,
      worker_sop            = EXCLUDED.worker_sop,
      worker_brief_template = EXCLUDED.worker_brief_template,
      sort_order            = EXCLUDED.sort_order,
      updated_at            = NOW();
  END IF;
END
$mig$;

-- 3. Consolidate fn_create_clutch_review_order overloads into single 9-param RPC with p_account_type
DO $mig$
BEGIN
  IF to_regclass('public.reddit_upvote_orders') IS NOT NULL
     AND to_regclass('public.credit_transactions') IS NOT NULL
     AND to_regclass('public.reddit_order_comment_drafts') IS NOT NULL THEN

    DROP FUNCTION IF EXISTS public.fn_create_clutch_review_order(text, integer, text, text, text, jsonb, text);
    DROP FUNCTION IF EXISTS public.fn_create_clutch_review_order(text, integer, text, text, text, jsonb, text, integer);

    EXECUTE $stmt$
      CREATE OR REPLACE FUNCTION public.fn_create_clutch_review_order(
        p_target_url text,
        p_quantity integer,
        p_notes text DEFAULT NULL::text,
        p_review_mode text DEFAULT NULL::text,
        p_review_brief text DEFAULT NULL::text,
        p_review_drafts jsonb DEFAULT NULL::jsonb,
        p_request_id text DEFAULT NULL::text,
        p_drip_interval_hours integer DEFAULT 0,
        p_account_type text DEFAULT 'anonymous'::text
      )
      RETURNS reddit_upvote_orders
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path TO 'public', 'pg_temp'
      AS $function$
      DECLARE
        v_user_id UUID;
        v_unit_price INT;
        v_cost INT;
        v_user_balance INT;
        v_order public.reddit_upvote_orders;
        v_quantity INT;
        v_url TEXT;
        v_notes JSONB;
        v_draft JSONB;
        v_draft_text TEXT;
        v_drip_hours INT;
        v_account_type TEXT;
        v_price_key TEXT;
        v_default_price INT;
      BEGIN
        v_user_id := auth.uid();
        IF v_user_id IS NULL THEN
          RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
        END IF;

        IF p_request_id IS NOT NULL AND length(trim(p_request_id)) > 0 THEN
          SELECT o.* INTO v_order
          FROM public.reddit_upvote_orders o
          JOIN public.credit_transactions ct
            ON ct.metadata->>'reddit_upvote_order_id' = o.id::text
           AND ct.metadata->>'request_id' = trim(p_request_id)
          WHERE o.user_id = v_user_id
            AND o.created_at >= NOW() - INTERVAL '15 minutes'
          ORDER BY o.id DESC
          LIMIT 1;

          IF v_order.id IS NOT NULL THEN
            RETURN v_order;
          END IF;
        END IF;

        v_url := btrim(COALESCE(p_target_url, ''));
        IF v_url IS NULL OR length(v_url) < 10 OR v_url !~* '^https?://(?:[a-z0-9-]+\.)*(?:clutch\.co|review\.clutch\.co)/[^\s]+' THEN
          RAISE EXCEPTION 'Please enter a valid Clutch profile or review page URL (https://clutch.co/profile/...)' USING ERRCODE = 'P0001';
        END IF;

        v_quantity := COALESCE(p_quantity, 0);
        IF v_quantity < 1 OR v_quantity > 20 THEN
          RAISE EXCEPTION 'quantity must be between 1 and 20' USING ERRCODE = 'P0001';
        END IF;

        v_drip_hours := COALESCE(p_drip_interval_hours, 0);
        IF v_drip_hours < 0 OR v_drip_hours > 168 THEN
          v_drip_hours := 0;
        END IF;

        v_account_type := lower(btrim(COALESCE(p_account_type, 'anonymous')));
        IF v_account_type IN ('english', 'english_speaking', 'clutch_review_english') THEN
          v_account_type := 'english';
          v_price_key := 'clutch_review_english';
          v_default_price := 1500;
        ELSIF v_account_type IN ('anonymous', 'random', 'anonym', 'clutch_review', '') THEN
          v_account_type := 'anonymous';
          v_price_key := 'clutch_review';
          v_default_price := 500;
        ELSE
          RAISE EXCEPTION 'Invalid Clutch account type (%). Choose english or anonymous.', p_account_type USING ERRCODE = 'P0001';
        END IF;

        IF to_regclass('public.straight_pricing') IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.straight_pricing sp WHERE sp.key = v_price_key AND sp.enabled = false
        ) THEN
          RAISE EXCEPTION 'This Clutch review tier is temporarily paused.' USING ERRCODE = 'P0001';
        END IF;

        v_unit_price := public.fn_straight_unit_price(v_price_key, v_default_price);
        v_cost := v_unit_price * v_quantity;

        SELECT credit_balance INTO v_user_balance
        FROM public.users
        WHERE id = v_user_id
        FOR UPDATE;

        IF v_user_balance IS NULL THEN
          RAISE EXCEPTION 'user not found' USING ERRCODE = 'P0001';
        END IF;
        IF v_user_balance < v_cost THEN
          RAISE EXCEPTION 'insufficient_credits' USING ERRCODE = 'P0001';
        END IF;

        v_notes := jsonb_build_object(
          'service', v_price_key,
          'platform', 'clutch',
          'account_type', v_account_type,
          'target_url', v_url,
          'quantity', v_quantity,
          'review_mode', COALESCE(p_review_mode, 'brief'),
          'review_brief', COALESCE(NULLIF(btrim(COALESCE(p_review_brief, '')), ''), ''),
          'client_notes', COALESCE(NULLIF(btrim(COALESCE(p_notes, '')), ''), ''),
          'drip_interval_hours', v_drip_hours
        );

        INSERT INTO public.reddit_upvote_orders (
          user_id, thread_url, subreddit, target_type,
          requested_upvotes, cost_credits, notes, drip_interval_hours
        ) VALUES (
          v_user_id,
          v_url,
          'Clutch',
          v_price_key,
          v_quantity,
          v_cost,
          v_notes::text,
          v_drip_hours
        )
        RETURNING * INTO v_order;

        IF p_review_drafts IS NOT NULL AND jsonb_array_length(p_review_drafts) > 0 THEN
          FOR i IN 0 .. jsonb_array_length(p_review_drafts) - 1 LOOP
            v_draft := p_review_drafts->i;
            v_draft_text := NULLIF(btrim(COALESCE(v_draft->>'comment_text', '')), '');
            IF v_draft_text IS NOT NULL THEN
              INSERT INTO public.reddit_order_comment_drafts (order_id, draft_index, comment_text)
              VALUES (v_order.id, i, v_draft_text);
            END IF;
          END LOOP;
        END IF;

        INSERT INTO public.credit_transactions (user_id, type, amount, balance_after, metadata)
        VALUES (
          v_user_id,
          'spend',
          -v_cost,
          v_user_balance - v_cost,
          jsonb_build_object(
            'reddit_upvote_order_id', v_order.id,
            'service', v_price_key,
            'price_key', v_price_key,
            'account_type', v_account_type,
            'quantity', v_quantity,
            'drip_interval_hours', v_drip_hours,
            'request_id', p_request_id
          )
        );

        RETURN v_order;
      END
      $function$;
    $stmt$;

    GRANT EXECUTE ON FUNCTION public.fn_create_clutch_review_order(text, integer, text, text, text, jsonb, text, integer, text) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.fn_create_clutch_review_order(text, integer, text, text, text, jsonb, text, integer, text) TO service_role;
  END IF;
END
$mig$;

-- 4. Update fn_ensure_order_task to generate distinct task_category, reward_amount, title & SOP for clutch_review_english vs clutch_review
DO $mig$
BEGIN
  IF to_regclass('public.reddit_upvote_orders') IS NOT NULL
     AND to_regclass('public.straight_services') IS NOT NULL
     AND to_regclass('public.tasks') IS NOT NULL THEN
    EXECUTE $stmt$
      CREATE OR REPLACE FUNCTION public.fn_ensure_order_task(p_order reddit_upvote_orders)
       RETURNS uuid
       LANGUAGE plpgsql
       SECURITY DEFINER
       SET search_path TO 'public'
      AS $function$
      DECLARE
        v_notes            jsonb   := '{}'::jsonb;
        v_service          public.straight_services;
        v_service_slug     text;
        v_is_forum_comment boolean := false;
        v_is_youtube_upload boolean := false;
        v_is_preferred     boolean := false;
        v_is_linkedin_like boolean := false;
        v_is_linkedin_follow boolean := false;
        v_is_linkedin_comment boolean := false;
        v_is_trustpilot    boolean := false;
        v_is_gmaps         boolean := false;
        v_is_yelp          boolean := false;
        v_is_clutch        boolean := false;
        v_is_clutch_english boolean := false;
        v_is_quora_upvote  boolean := false;
        v_task_type        text;
        v_task_category    text;
        v_reward           int;
        v_title            text;
        v_description      text;
        v_brief            text;
        v_platform         text;
        v_brand            text;
        v_comment_text     text;
        v_mention_mode     text;
        v_location         text;
        v_clean_notes      text;
        v_yt_title         text;
        v_yt_description   text;
        v_yt_tags          text;
        v_yt_privacy       text;
        v_domain           text;
        v_creator          uuid;
        v_task_id          uuid;
        v_auto_activate    boolean := true;
        v_initial_status   text;
        v_is_hidden        boolean := false;
        v_url_status       text := NULL;
        v_url_err          text := NULL;
        v_drip_hours       int     := 0;
        v_initial_max      int;
        v_drip_target      int;
        v_drip_next        timestamptz;
      BEGIN
        IF p_order.status NOT IN ('pending', 'processing') THEN RETURN NULL; END IF;

        SELECT id INTO v_task_id FROM tasks WHERE source_order_id = p_order.id;
        IF v_task_id IS NOT NULL THEN RETURN v_task_id; END IF;

        BEGIN
          v_notes := COALESCE(p_order.notes, '{}')::jsonb;
        EXCEPTION WHEN others THEN
          v_notes := '{}'::jsonb;
        END;

        v_domain := lower((regexp_match(p_order.thread_url, 'https?://(?:www\.)?([^/:?#]+)'))[1]);

        v_service_slug := lower(COALESCE(
          NULLIF(btrim(v_notes->>'service'), ''),
          CASE
            WHEN p_order.target_type = 'upvote' THEN 'reddit_upvote'
            WHEN p_order.target_type = 'comment' AND COALESCE(v_notes->>'service', '') = '' THEN 'reddit_comment'
            ELSE NULLIF(btrim(p_order.target_type), '')
          END,
          'reddit_comment'
        ));

        SELECT * INTO v_service
        FROM public.straight_services
        WHERE slug = v_service_slug;

        v_is_youtube_upload   := v_service_slug = 'youtube_upload' OR COALESCE(p_order.target_type, '') = 'youtube_upload';
        v_is_forum_comment    := v_service_slug = 'forum_comment' OR (COALESCE(p_order.target_type, '') = 'comment' AND COALESCE(v_notes->>'service', '') = 'forum_comment');
        v_is_preferred        := v_service_slug = 'preferred_source' OR COALESCE(p_order.target_type, '') = 'preferred_source';
        v_is_linkedin_like    := v_service_slug = 'linkedin_like' OR COALESCE(p_order.target_type, '') = 'linkedin_like';
        v_is_linkedin_follow  := v_service_slug = 'linkedin_follow' OR COALESCE(p_order.target_type, '') = 'linkedin_follow';
        v_is_linkedin_comment := v_service_slug = 'linkedin_comment' OR COALESCE(p_order.target_type, '') = 'linkedin_comment';
        v_is_trustpilot       := v_service_slug = 'trustpilot_review' OR COALESCE(p_order.target_type, '') = 'trustpilot_review';
        v_is_gmaps            := v_service_slug IN ('google_maps_review', 'google_maps_review_targeted') OR COALESCE(p_order.target_type, '') IN ('google_maps_review', 'google_maps_review_targeted');
        v_is_yelp             := v_service_slug = 'yelp_review' OR COALESCE(p_order.target_type, '') = 'yelp_review';
        v_is_clutch_english   := v_service_slug = 'clutch_review_english'
                                 OR COALESCE(p_order.target_type, '') = 'clutch_review_english'
                                 OR lower(COALESCE(v_notes->>'account_type', '')) IN ('english', 'english_speaking');
        v_is_clutch           := v_is_clutch_english OR v_service_slug = 'clutch_review' OR COALESCE(p_order.target_type, '') = 'clutch_review';
        v_is_quora_upvote     := v_service_slug = 'quora_upvote' OR COALESCE(p_order.target_type, '') = 'quora_upvote';

        v_platform     := public.forum_platform_label(p_order.thread_url, COALESCE(v_notes->>'platform', p_order.subreddit));
        v_brand        := COALESCE(NULLIF(btrim(v_notes->>'brand_name'), ''), NULLIF(btrim(v_notes->>'brand_domain'), ''), '');
        v_comment_text := NULLIF(btrim(v_notes->>'comment_text'), '');
        v_mention_mode := COALESCE(NULLIF(btrim(v_notes->>'brand_mention_mode'), ''), 'plain');
        v_location     := NULLIF(btrim(v_notes->>'target_location'), '');
        v_clean_notes  := public.fn_clean_client_brief(v_notes->>'client_notes');

        v_yt_title       := NULLIF(btrim(v_notes->>'title'), '');
        v_yt_description := NULLIF(btrim(v_notes->>'description'), '');
        v_yt_tags        := NULLIF(btrim(v_notes->>'tags'), '');
        v_yt_privacy     := COALESCE(NULLIF(btrim(v_notes->>'privacy'), ''), 'unlisted');

        IF v_is_forum_comment THEN
          v_task_type     := 'comment';
          v_task_category := 'forum_comment';
          v_reward        := COALESCE(v_service.worker_reward_idr, 3000);
          v_title         := CASE
                               WHEN v_brand <> '' THEN format('Post comment di %s (mention %s)', v_platform, v_brand)
                               ELSE format('Post comment di %s', v_platform)
                             END;
          v_description   := format('Buka thread di %s. Baca konteks diskusi dengan cermat, lalu kirimkan komentar yang sudah disediakan atau relevan dengan brief. Pastikan komentar kamu terbit secara publik sebelum submit bukti.', v_platform);
          v_brief         := public.forum_comment_task_brief(
                               p_order.thread_url,
                               v_comment_text,
                               v_brand,
                               v_mention_mode,
                               COALESCE((v_notes->>'is_reply')::boolean, false),
                               v_notes->>'reply_to_comment'
                             );
        ELSIF v_is_youtube_upload THEN
          v_task_type     := 'upload';
          v_task_category := 'youtube_upload';
          v_reward        := COALESCE(v_service.worker_reward_idr, 10000);
          v_title         := format('Upload Video ke Channel YouTube: "%s"', COALESCE(v_yt_title, 'Video Klien'));
          v_description   := format('Upload video dari %s ke YouTube. Judul: %s. Setel privasi jadi %s. Setelah upload, kirim URL video YouTube sebagai bukti.', p_order.thread_url, COALESCE(v_yt_title, 'lihat brief'), v_yt_privacy);
          v_brief         := format(
                               E'📹 Video sumber: %s\n🎬 Judul: %s\n📝 Deskripsi: %s\n🏷️ Tags: %s\n🔒 Privasi: %s\n\nUpload video ke channel YouTube-mu, lalu kirim URL video hasil upload sebagai bukti. Pastikan metadata sesuai di atas.',
                               p_order.thread_url,
                               COALESCE(v_yt_title, '-'),
                               COALESCE(v_yt_description, '-'),
                               COALESCE(v_yt_tags, '-'),
                               v_yt_privacy
                             );
        ELSIF v_is_preferred THEN
          v_task_type     := 'upvote';
          v_task_category := 'preferred_source';
          v_reward        := COALESCE(v_service.worker_reward_idr, 2500);
          v_title         := format('Preferred Source: pilih %s di Google', COALESCE(NULLIF(v_domain, ''), 'domain klien'));
          v_description   := 'Buka link target, klik tombol Preferred Source-nya, konfirmasi di Google, terus screenshot buktinya. 1 akun Google = 1 pilihan.';
          v_brief         := format(
                               E'🎯 Misi: pilih situs %s sebagai Preferred Source di Google.\n\nLangkah:\n1. Buka link di atas (target URL task ini)\n2. Cari dan klik tombol "Prefer us in Google" / Preferred Source di halaman itu\n3. Di halaman Google yang terbuka, klik tombol konfirmasi sampai situs ini benar-benar terpilih\n4. Screenshot tampilan Google yang menunjukkan situsnya sudah terpilih\n\nLink target: %s',
                               COALESCE(NULLIF(v_domain, ''), p_order.thread_url),
                               p_order.thread_url
                             );
        ELSIF v_is_gmaps THEN
          v_task_type     := 'comment';
          v_task_category := 'google_maps_review';
          v_reward        := COALESCE(v_service.worker_reward_idr, CASE WHEN v_location IS NOT NULL THEN 6000 ELSE 5000 END);
          v_title         := CASE
                               WHEN v_location IS NOT NULL THEN format('Tulis review Google Maps (%s): Bisnis Klien', v_location)
                               ELSE 'Tulis review Google Maps bintang 5 untuk Bisnis Klien'
                             END;
          v_description   := CASE
                               WHEN v_location IS NOT NULL THEN format('Buka link Google Maps bisnis klien. Pastikan akun Google kamu aktif dan berada di/sekitar %s. Tulis ulasan bintang 5 yang jujur dan relevan minimal 2-3 kalimat. Upload screenshot bukti ulasan publik yang sudah terbit.', v_location)
                               ELSE 'Buka link Google Maps bisnis klien. Berikan rating bintang 5 dan tulis ulasan otentik minimal 2-3 kalimat yang menceritakan pengalaman positif. Upload screenshot bukti ulasan publik yang sudah terbit.'
                             END;
          v_brief         := COALESCE(NULLIF(btrim(v_notes->>'review_brief'), ''), v_clean_notes, v_service.worker_brief_template, 'Tulis ulasan bintang 5 yang mencerminkan pengalaman positif terhadap pelayanan atau produk bisnis ini.');
        ELSIF v_is_yelp THEN
          v_task_type     := 'comment';
          v_task_category := 'yelp_review';
          v_reward        := COALESCE(v_service.worker_reward_idr, 5000);
          v_title         := format('Tulis review Yelp bintang 5: %s', COALESCE(NULLIF(v_domain, ''), 'Bisnis Klien'));
          v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Wajib aktifkan VPN US / UK (Windscribe) sebelum klik link. Buka halaman bisnis Yelp klien, berikan rating bintang 5, dan tulis review otentik dalam Bahasa Inggris minimal 3-4 kalimat. Akun Yelp wajib menggunakan nama Western/English dan memiliki foto profil avatar. Upload screenshot bukti review publik terbit.');
          v_brief         := COALESCE(NULLIF(btrim(v_notes->>'review_brief'), ''), v_clean_notes, v_service.worker_brief_template, 'Tulis ulasan bintang 5 positif dalam Bahasa Inggris yang menceritakan pengalaman menggunakan jasa/layanan bisnis klien secara natural.');
        ELSIF v_is_clutch THEN
          v_task_type     := 'comment';
          IF v_is_clutch_english THEN
            IF v_service.slug IS DISTINCT FROM 'clutch_review_english' THEN
              SELECT * INTO v_service FROM public.straight_services WHERE slug = 'clutch_review_english';
            END IF;
            v_task_category := 'clutch_review_english';
            v_reward        := COALESCE(v_service.worker_reward_idr, 15000);
            v_title         := format('Tulis review Clutch B2B bintang 5 (Akun Negara English-Speaking): %s', COALESCE(NULLIF(v_domain, ''), 'Perusahaan Klien'));
            v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'WAJIB login akun LinkedIn atau Google yang berasal dari negara English-speaking (US, UK, Canada, Australia, New Zealand, Ireland) dan aktifkan VPN negara English-speaking yang sesuai. DILARANG memilih Remain Anonymous kecuali diizinkan brief. Isi seluruh kuesioner review Clutch.co dalam Bahasa Inggris bintang 5 dan upload screenshot bukti submit.');
            v_brief         := COALESCE(NULLIF(btrim(v_notes->>'review_brief'), ''), v_clean_notes, v_service.worker_brief_template, 'Tulis ulasan B2B bintang 5 secara komprehensif dalam Bahasa Inggris natural (gaya native US/UK/AU/CA) mencakup Background, Solusi proyek, dan Hasil kepuasan kerja sama.');
          ELSE
            v_task_category := 'clutch_review';
            v_reward        := COALESCE(v_service.worker_reward_idr, 5000);
            v_title         := format('Tulis review Clutch B2B bintang 5 (Akun Anonym / Random): %s', COALESCE(NULLIF(v_domain, ''), 'Perusahaan Klien'));
            v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Gunakan akun LinkedIn atau Google bebas / acak (atau pilih opsi Remain Anonymous di formulir). Buka formulir review Clutch.co profil klien, isi seluruh bagian kuesioner dalam Bahasa Inggris bintang 5, dan upload screenshot bukti submit.');
            v_brief         := COALESCE(NULLIF(btrim(v_notes->>'review_brief'), ''), v_clean_notes, v_service.worker_brief_template, 'Tulis ulasan B2B bintang 5 secara komprehensif dalam Bahasa Inggris mencakup Background, Solusi proyek, dan Hasil kepuasan kerja sama.');
          END IF;
        ELSIF v_is_trustpilot THEN
          v_task_type     := 'comment';
          v_task_category := 'trustpilot_review';
          v_reward        := COALESCE(v_service.worker_reward_idr, 5000);
          v_title         := format('Tulis review di Trustpilot: %s', COALESCE(NULLIF(v_domain, ''), 'Bisnis Klien'));
          v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Wajib aktifkan VPN US/UK (Windscribe) sebelum membuka link. Buka halaman profil Trustpilot klien, berikan rating bintang 5, dan tulis review otentik dalam Bahasa Inggris minimal 3 kalimat dengan nama Western/English. Upload screenshot bukti review terbit.');
          v_brief         := COALESCE(NULLIF(btrim(v_notes->>'review_brief'), ''), v_clean_notes, v_service.worker_brief_template, 'Tulis ulasan positif dalam Bahasa Inggris yang menceritakan pengalaman memuaskan terhadap bisnis klien.');
        ELSIF v_is_linkedin_like THEN
          v_task_type     := 'upvote';
          v_task_category := 'linkedin_like';
          v_reward        := COALESCE(v_service.worker_reward_idr, 1000);
          v_title         := 'Beri Like postingan di LinkedIn';
          v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Buka tautan postingan LinkedIn berikut menggunakan akun LinkedIn aktif kamu. Berikan Like dan upload screenshot bukti.');
          v_brief         := v_clean_notes;
        ELSIF v_is_linkedin_follow THEN
          v_task_type     := 'upvote';
          v_task_category := 'linkedin_follow';
          v_reward        := COALESCE(v_service.worker_reward_idr, 1500);
          v_title         := 'Follow Company Page di LinkedIn';
          v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Buka tautan LinkedIn Company Page berikut, klik Follow, dan upload screenshot bukti status Following.');
          v_brief         := v_clean_notes;
        ELSIF v_is_linkedin_comment THEN
          v_task_type     := 'comment';
          v_task_category := 'linkedin_comment';
          v_reward        := COALESCE(v_service.worker_reward_idr, 3000);
          v_title         := 'Tulis komentar di post LinkedIn';
          v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Buka tautan postingan LinkedIn berikut. Tulis komentar profesional relevan (minimal 1-2 kalimat) dan upload screenshot bukti komentar terbit.');
          v_brief         := COALESCE(v_comment_text, NULLIF(btrim(v_notes->>'comment_brief'), ''), v_clean_notes, v_service.worker_brief_template, 'Berikan komentar apresiatif dan berbobot yang relevan dengan isi postingan LinkedIn tersebut.');
        ELSIF v_is_quora_upvote THEN
          v_task_type     := 'upvote';
          v_task_category := 'quora_upvote';
          v_reward        := COALESCE(v_service.worker_reward_idr, 1000);
          v_title         := format('Quora Upvote: %s', COALESCE(NULLIF(v_domain, ''), 'quora.com'));
          v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Buka jawaban Quora pada tautan berikut, klik tombol Upvote (panah atas), dan upload screenshot bukti.');
          v_brief         := v_clean_notes;
        ELSIF v_service.id IS NOT NULL THEN
          v_task_type     := v_service.task_type;
          v_task_category := v_service.slug;
          v_reward        := v_service.worker_reward_idr;
          v_title         := format('%s: %s', v_service.name, COALESCE(NULLIF(v_domain, ''), 'Klien'));
          v_description   := COALESCE(NULLIF(v_service.worker_sop, ''), 'Kerjakan tugas sesuai instruksi dan upload bukti screenshot.');
          v_brief         := COALESCE(v_comment_text, NULLIF(btrim(v_notes->>'review_brief'), ''), NULLIF(btrim(v_notes->>'comment_brief'), ''), v_clean_notes, v_service.worker_brief_template, 'Kerjakan dengan teliti.');
        ELSE
          v_task_type     := CASE WHEN p_order.target_type = 'upvote' THEN 'upvote' WHEN p_order.target_type = 'youtube_upload' THEN 'upload' ELSE 'comment' END;
          v_task_category := CASE WHEN p_order.target_type = 'upvote' THEN 'reddit_upvote' WHEN p_order.target_type = 'thread' THEN 'reddit_post_thread' ELSE 'reddit_comment' END;
          v_reward        := CASE WHEN v_task_type = 'upvote' THEN 500 ELSE 3000 END;
          v_title         := CASE WHEN v_task_type = 'upvote' THEN format('Upvote post di r/%s', COALESCE(p_order.subreddit, 'reddit')) ELSE format('Komentar di r/%s', COALESCE(p_order.subreddit, 'reddit')) END;
          v_description   := CASE WHEN v_task_type = 'upvote' THEN 'Buka postingan Reddit berikut dan berikan upvote. Jangan downvote atau batalkan upvote.' ELSE 'Tulis komentar yang relevan dan bernilai tambah pada postingan Reddit ini sesuai brief.' END;
          v_brief         := COALESCE(v_comment_text, v_clean_notes);
          v_auto_activate := false;
        END IF;

        IF public.fn_is_invalid_task_url(p_order.thread_url) THEN
          v_initial_status := 'paused';
          v_is_hidden      := true;
          v_url_status     := 'invalid_url';
          v_url_err        := 'Target URL tidak valid atau berupa halaman pencarian (bukan link diskusi/target langsung).';
        ELSE
          v_initial_status := CASE WHEN v_auto_activate THEN 'active' ELSE 'paused' END;
          v_is_hidden      := false;
        END IF;

        SELECT id INTO v_creator FROM users WHERE role IN ('admin', 'lead') ORDER BY created_at ASC LIMIT 1;

        v_drip_hours := COALESCE(p_order.drip_interval_hours, NULLIF((v_notes->>'drip_interval_hours')::text, '')::int, 0);
        IF v_drip_hours > 0 AND p_order.requested_upvotes > 1 THEN
          v_initial_max := 1;
          v_drip_target := p_order.requested_upvotes;
          v_drip_next   := NOW() + (v_drip_hours || ' hours')::interval;
        ELSE
          v_initial_max := p_order.requested_upvotes;
          v_drip_target := p_order.requested_upvotes;
          v_drip_next   := NULL;
        END IF;

        INSERT INTO tasks (
          title, description, brief, target_url, task_type, task_category,
          reward_amount, max_assignments, current_assignments,
          min_karma, min_account_age_days, per_account_limit,
          status, is_hidden, created_by, source_order_id,
          drip_interval_hours, drip_total_target, drip_next_release_at,
          url_status, url_check_error
        ) VALUES (
          v_title, v_description, v_brief, p_order.thread_url, v_task_type, v_task_category,
          v_reward, v_initial_max, 0,
          0, 0, 1,
          v_initial_status, v_is_hidden, v_creator, p_order.id,
          v_drip_hours, v_drip_target, v_drip_next,
          v_url_status, v_url_err
        )
        RETURNING id INTO v_task_id;

        RETURN v_task_id;
      END;
      $function$;
    $stmt$;
  END IF;
END
$mig$;

-- 5. Update claim_task_assignment to support clutch_review_english draft lookup & cross-tier Clutch URL dedup
DO $mig$
BEGIN
  IF to_regclass('public.task_assignments') IS NOT NULL
     AND to_regclass('public.youtube_accounts') IS NOT NULL
     AND to_regclass('public.reddit_order_comment_drafts') IS NOT NULL
     AND to_regclass('public.reddit_order_review_images') IS NOT NULL THEN
    EXECUTE $stmt$
      CREATE OR REPLACE FUNCTION public.claim_task_assignment(p_task_id uuid, p_reddit_account_id uuid DEFAULT NULL::uuid)
       RETURNS task_assignments
       LANGUAGE plpgsql
       SECURITY DEFINER
       SET search_path TO 'public', 'auth'
      AS $function$
      DECLARE
        v_uid uuid := auth.uid();
        v_task public.tasks;
        v_assignment public.task_assignments;
        v_reddit_acc public.reddit_accounts;
        v_is_admin boolean := false;
        v_active_claims_count int;
        v_active_total int;
        v_norm_target text;
        v_timeout_interval interval;
        v_is_reddit_task boolean := false;
        v_draft_id uuid := NULL;
        v_draft_index int := NULL;
        v_draft_text text := NULL;
        v_order_notes jsonb := '{}'::jsonb;
        v_image_id uuid := NULL;
      BEGIN
        IF v_uid IS NULL THEN
          RAISE EXCEPTION 'unauthenticated' USING ERRCODE = 'P0001';
        END IF;

        INSERT INTO public.assignment_write_capabilities (transaction_id, backend_id, operation, task_id)
        VALUES (txid_current(), pg_backend_pid(), 'claim', p_task_id);

        UPDATE public.task_assignments
        SET status = 'rejected',
            admin_notes = 'Auto-cancelled: batas waktu pengerjaan habis (tidak disubmit)',
            can_retry = true,
            updated_at = NOW()
        WHERE task_id = p_task_id
          AND status = 'in_progress'
          AND expires_at IS NOT NULL
          AND expires_at < NOW();

        PERFORM public.sync_task_slot_count(p_task_id);

        SELECT COUNT(*) INTO v_active_total
        FROM public.task_assignments ta
        JOIN public.tasks t ON t.id = ta.task_id
        WHERE ta.user_id = v_uid
          AND ta.status = 'in_progress'
          AND (ta.expires_at IS NULL OR ta.expires_at > NOW())
          AND COALESCE(t.task_category, '') <> 'reddit_challenge';

        IF v_active_total >= 2 THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Kamu sedang mengerjakan % tugas lain. Selesaikan dan submit bukti terlebih dahulu sebelum mengambil tugas baru.', v_active_total
            USING ERRCODE = 'P0001';
        END IF;

        SELECT * INTO v_task
        FROM public.tasks
        WHERE id = p_task_id
        FOR UPDATE;

        IF v_task.id IS NULL THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Task tidak ditemukan atau sudah tidak tersedia.' USING ERRCODE = 'P0001';
        END IF;

        v_is_admin := public.is_admin();

        IF v_task.status <> 'active' OR COALESCE(v_task.is_hidden, false) THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Task sudah tidak aktif.' USING ERRCODE = 'P0001';
        END IF;

        IF COALESCE(v_task.task_category, '') <> 'reddit_challenge'
           AND (
             public.fn_is_invalid_task_url(v_task.target_url)
             OR COALESCE(v_task.url_status, 'ok') IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
           ) THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Link task ini tidak valid atau thread sudah ditutup (410/Closed). Silakan pilih task lain.' USING ERRCODE = 'P0001';
        END IF;

        IF v_task.current_assignments >= v_task.max_assignments THEN
          DELETE FROM public.assignment_write_capabilities
          WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
          RAISE EXCEPTION 'Quota task sudah penuh. Ambil task lain.' USING ERRCODE = 'P0001';
        END IF;

        IF COALESCE(v_task.task_category, '') = 'youtube_upload' THEN
          v_timeout_interval := INTERVAL '4 hours';
        ELSE
          v_timeout_interval := INTERVAL '3 hours';
        END IF;

        v_is_reddit_task := (COALESCE(v_task.task_category, '') LIKE 'reddit_%');

        IF v_task.source_order_id IS NOT NULL
           AND NOT v_is_reddit_task
           AND (
             COALESCE(v_task.task_type, '') = 'comment'
             OR COALESCE(v_task.task_category, '') IN (
               'forum_comment', 'comment', 'linkedin_comment', 'trustpilot_review',
               'google_maps_review', 'google_maps_review_targeted', 'yelp_review',
               'clutch_review', 'clutch_review_english',
               'facebook_group_comment', 'avvo_comment', 'avvo_review',
               'facebook_page_review'
             )
           ) THEN
          SELECT cd.id, cd.draft_index, cd.comment_text
          INTO v_draft_id, v_draft_index, v_draft_text
          FROM public.reddit_order_comment_drafts cd
          WHERE cd.order_id = v_task.source_order_id
            AND (
              cd.assignment_id IS NULL
              OR NOT EXISTS (
                SELECT 1
                FROM public.task_assignments ta_bound
                WHERE ta_bound.id = cd.assignment_id
                  AND ta_bound.status IN ('in_progress', 'submitted', 'approved')
              )
            )
            AND NOT EXISTS (
              SELECT 1
              FROM public.task_assignments ta_d
              WHERE ta_d.task_id = v_task.id
                AND ta_d.status IN ('in_progress', 'submitted', 'approved')
                AND public.normalize_forum_comment(ta_d.draft_comment) = public.normalize_forum_comment(cd.comment_text)
            )
          ORDER BY cd.draft_index ASC, cd.created_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED;

          IF v_draft_text IS NULL AND COALESCE(v_task.max_assignments, 1) = 1 THEN
            BEGIN
              SELECT COALESCE(o.notes, '{}')::jsonb INTO v_order_notes
              FROM public.reddit_upvote_orders o
              WHERE o.id = v_task.source_order_id;
              v_draft_text := NULLIF(btrim(v_order_notes->>'comment_text'), '');
            EXCEPTION WHEN others THEN
              v_draft_text := NULL;
            END;
          END IF;
        END IF;

        IF COALESCE(v_task.task_category, '') = 'youtube_upload' THEN
          IF NOT EXISTS (
            SELECT 1 FROM public.youtube_accounts ya
            WHERE ya.user_id = v_uid
              AND ya.verified_at IS NOT NULL
              AND ya.verification_status = 'approved'
              AND COALESCE(ya.is_active, true) = true
          ) THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Wajib verifikasi akun YouTube (Advanced Features) dan disetujui admin sebelum mengambil task YouTube.' USING ERRCODE = 'P0001';
          END IF;

          INSERT INTO public.task_assignments (task_id, user_id, reddit_account_id, status, expires_at)
          VALUES (p_task_id, v_uid, NULL, 'in_progress', NOW() + v_timeout_interval)
          RETURNING * INTO v_assignment;

        ELSIF NOT v_is_reddit_task THEN
          IF COALESCE(v_task.task_category, '') IN (
            'linkedin_like', 'linkedin_follow', 'linkedin_comment',
            'trustpilot_review', 'google_maps_review', 'google_maps_review_targeted', 'quora_upvote',
            'yelp_review', 'clutch_review', 'clutch_review_english', 'facebook_group_comment',
            'avvo_comment', 'avvo_review', 'facebook_page_review'
          ) THEN
            v_norm_target := regexp_replace(lower(btrim(COALESCE(v_task.target_url, ''))), '[/?#]+$', '');
            IF EXISTS (
              SELECT 1
              FROM public.task_assignments ta2
              JOIN public.tasks t2 ON t2.id = ta2.task_id
              WHERE ta2.user_id = v_uid
                AND (
                  t2.task_category = v_task.task_category
                  OR (
                    COALESCE(v_task.task_category, '') IN ('clutch_review', 'clutch_review_english')
                    AND COALESCE(t2.task_category, '') IN ('clutch_review', 'clutch_review_english')
                  )
                )
                AND ta2.status IN ('in_progress', 'submitted', 'approved')
                AND regexp_replace(lower(btrim(COALESCE(t2.target_url, ''))), '[/?#]+$', '') = v_norm_target
            ) THEN
              DELETE FROM public.assignment_write_capabilities
              WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
              RAISE EXCEPTION 'Kamu sudah pernah mengerjakan task untuk URL ini.' USING ERRCODE = 'P0001';
            END IF;
          END IF;

          SELECT COUNT(*) INTO v_active_claims_count
          FROM public.task_assignments
          WHERE task_id = p_task_id
            AND user_id = v_uid
            AND (
              status IN ('in_progress', 'submitted', 'approved')
              OR (status = 'rejected' AND COALESCE(can_retry, false) = false)
            );

          IF v_active_claims_count >= COALESCE(v_task.per_account_limit, 1) THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Kamu sudah mencapai batas pengerjaan untuk task ini.' USING ERRCODE = 'P0001';
          END IF;

          INSERT INTO public.task_assignments (task_id, user_id, reddit_account_id, status, expires_at, draft_comment)
          VALUES (p_task_id, v_uid, NULL, 'in_progress', NOW() + v_timeout_interval, v_draft_text)
          RETURNING * INTO v_assignment;

          IF v_draft_id IS NOT NULL THEN
            UPDATE public.reddit_order_comment_drafts
            SET assignment_id = v_assignment.id
            WHERE id = v_draft_id;
          END IF;

          IF COALESCE(v_task.task_category, '') IN ('google_maps_review', 'google_maps_review_targeted')
             AND v_task.source_order_id IS NOT NULL THEN
            IF v_draft_index IS NOT NULL THEN
              SELECT i.id
              INTO v_image_id
              FROM public.reddit_order_review_images i
              WHERE i.order_id = v_task.source_order_id
                AND i.draft_index = v_draft_index
                AND (
                  i.assignment_id IS NULL
                  OR NOT EXISTS (
                    SELECT 1 FROM public.task_assignments ta_img
                    WHERE ta_img.id = i.assignment_id
                      AND ta_img.status IN ('in_progress', 'submitted', 'approved')
                  )
                )
              ORDER BY i.image_index
              LIMIT 1
              FOR UPDATE OF i SKIP LOCKED;
            END IF;

            IF v_image_id IS NULL THEN
              SELECT i.id
              INTO v_image_id
              FROM public.reddit_order_review_images i
              WHERE i.order_id = v_task.source_order_id
                AND i.draft_index IS NULL
                AND (
                  i.assignment_id IS NULL
                  OR NOT EXISTS (
                    SELECT 1 FROM public.task_assignments ta_img
                    WHERE ta_img.id = i.assignment_id
                      AND ta_img.status IN ('in_progress', 'submitted', 'approved')
                  )
                )
              ORDER BY i.image_index
              LIMIT 1
              FOR UPDATE OF i SKIP LOCKED;
            END IF;

            IF v_image_id IS NOT NULL THEN
              UPDATE public.reddit_order_review_images
              SET assignment_id = v_assignment.id
              WHERE id = v_image_id;
            END IF;
          END IF;

        ELSE
          IF p_reddit_account_id IS NULL THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit harus dipilih untuk task Reddit ini.' USING ERRCODE = 'P0001';
          END IF;

          SELECT * INTO v_reddit_acc
          FROM public.reddit_accounts
          WHERE id = p_reddit_account_id;

          IF v_reddit_acc.id IS NULL THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit tidak ditemukan.' USING ERRCODE = 'P0001';
          END IF;

          IF v_reddit_acc.user_id <> v_uid AND NOT v_is_admin THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit bukan milik kamu.' USING ERRCODE = 'P0001';
          END IF;

          IF v_reddit_acc.status <> 'active' OR v_reddit_acc.is_active = FALSE THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit kamu sedang tidak aktif.' USING ERRCODE = 'P0001';
          END IF;

          IF v_reddit_acc.status_flag IS NOT NULL AND v_reddit_acc.status_flag <> '' THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit kamu sedang bermasalah (%s). Gunakan akun lain.', v_reddit_acc.status_flag USING ERRCODE = 'P0001';
          END IF;

          IF COALESCE(v_task.min_karma, 0) > 0 AND v_reddit_acc.karma < v_task.min_karma THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Karma akun Reddit belum cukup (minimal % karma).', v_task.min_karma USING ERRCODE = 'P0001';
          END IF;

          IF COALESCE(v_task.min_account_age_days, 0) > 0 AND v_reddit_acc.account_age_days < v_task.min_account_age_days THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Umur akun Reddit belum cukup (minimal % hari).', v_task.min_account_age_days USING ERRCODE = 'P0001';
          END IF;

          SELECT COUNT(*) INTO v_active_claims_count
          FROM public.task_assignments
          WHERE task_id = p_task_id
            AND reddit_account_id = p_reddit_account_id
            AND status IN ('in_progress', 'submitted', 'approved');

          IF v_active_claims_count >= COALESCE(v_task.per_account_limit, 1) THEN
            DELETE FROM public.assignment_write_capabilities
            WHERE transaction_id = txid_current() AND backend_id = pg_backend_pid() AND operation = 'claim';
            RAISE EXCEPTION 'Akun Reddit ini sudah mencapai batas pengerjaan untuk task ini.' USING ERRCODE = 'P0001';
          END IF;

          INSERT INTO public.task_assignments (task_id, user_id, reddit_account_id, status, expires_at, draft_comment)
          VALUES (p_task_id, v_uid, p_reddit_account_id, 'in_progress', NOW() + v_timeout_interval, v_draft_text)
          RETURNING * INTO v_assignment;
        END IF;

        DELETE FROM public.assignment_write_capabilities
        WHERE transaction_id = txid_current()
          AND backend_id = pg_backend_pid()
          AND operation = 'claim';

        PERFORM public.sync_task_slot_count(p_task_id);
        RETURN v_assignment;
      END;
      $function$;
    $stmt$;
  END IF;
END
$mig$;

-- 6. Update both list_eligible_tasks_for_user signatures with cross-tier Clutch URL dedup
DO $mig$
BEGIN
  IF to_regclass('public.tasks') IS NOT NULL
     AND to_regclass('public.youtube_accounts') IS NOT NULL
     AND to_regclass('public.reddit_army_profiles') IS NOT NULL THEN
    EXECUTE $stmt$
      CREATE OR REPLACE FUNCTION public.list_eligible_tasks_for_user()
       RETURNS TABLE(id uuid, title text, description text, brief text, target_url text, task_type text, task_category text, reward_amount integer, max_assignments integer, current_assignments integer, min_karma integer, min_account_age_days integer, per_account_limit integer, status text, start_at timestamp with time zone, end_at timestamp with time zone, created_at timestamp with time zone, can_do_with_account_id uuid)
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
          t.created_at, NULL::uuid AS can_do_with_account_id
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
            t.created_at, ra.id AS can_do_with_account_id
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

      CREATE OR REPLACE FUNCTION public.list_eligible_tasks_for_user(p_user_id uuid)
       RETURNS TABLE(id uuid, title text, description text, brief text, target_url text, task_type text, task_category text, reward_amount integer, max_assignments integer, current_assignments integer, min_karma integer, min_account_age_days integer, per_account_limit integer, status text, created_at timestamp with time zone, platform text, eligible_account_count integer, brand_domain text)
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
          NULL::text AS brand_domain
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
          NULL::text AS brand_domain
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
                 t.per_account_limit, t.status, t.created_at
        HAVING count(ra.id) > 0
        ORDER BY t.created_at DESC;
      END;
      $function$;
    $stmt$;
  END IF;
END
$mig$;

-- 7. Update fn_client_update_broken_order_url and admin_update_task for clutch_review_english
DO $mig$
BEGIN
  IF to_regclass('public.reddit_upvote_orders') IS NOT NULL
     AND to_regclass('public.straight_services') IS NOT NULL
     AND to_regclass('public.tasks') IS NOT NULL THEN
    EXECUTE $stmt$
      CREATE OR REPLACE FUNCTION public.fn_client_update_broken_order_url(p_order_id bigint, p_new_url text)
       RETURNS jsonb
       LANGUAGE plpgsql
       SECURITY DEFINER
       SET search_path TO 'public', 'auth'
      AS $function$
      DECLARE
        v_uid uuid := auth.uid();
        v_is_admin boolean := public.is_admin();
        v_order public.reddit_upvote_orders;
        v_task public.tasks;
        v_service public.straight_services;
        v_notes jsonb := '{}'::jsonb;
        v_new_url text := btrim(COALESCE(p_new_url, ''));
        v_locked_active int := 0;
        v_is_broken boolean := false;
        v_old_is_reddit boolean := false;
        v_new_is_reddit boolean := false;
        v_platform text;
        v_brand text;
        v_comment_text text;
        v_mention_mode text;
        v_service_slug text;
        v_domain text;
      BEGIN
        IF v_uid IS NULL THEN
          RAISE EXCEPTION 'not authenticated' USING ERRCODE = 'P0001';
        END IF;

        SELECT * INTO v_order
        FROM public.reddit_upvote_orders
        WHERE id = p_order_id
        FOR UPDATE;

        IF v_order.id IS NULL THEN
          RAISE EXCEPTION 'Order tidak ditemukan.' USING ERRCODE = 'P0001';
        END IF;

        IF NOT v_is_admin AND v_order.user_id IS DISTINCT FROM v_uid THEN
          RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0001';
        END IF;

        IF v_order.status NOT IN ('pending', 'processing', 'paused') THEN
          RAISE EXCEPTION 'Only pending, processing, or paused orders can update their target URL.' USING ERRCODE = 'P0001';
        END IF;

        IF COALESCE(v_order.delivered_upvotes, 0) >= COALESCE(v_order.requested_upvotes, 1) THEN
          RAISE EXCEPTION 'Order is already fully delivered.' USING ERRCODE = 'P0001';
        END IF;

        IF v_order.screening_id IS NOT NULL THEN
          RAISE EXCEPTION 'Screened Reddit orders cannot edit their URL directly. Please cancel for a full credit refund and place a new order.' USING ERRCODE = 'P0001';
        END IF;

        SELECT * INTO v_task
        FROM public.tasks
        WHERE source_order_id = p_order_id
        FOR UPDATE;

        v_is_broken := (
          COALESCE(v_task.url_status, 'ok') IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url')
          OR public.fn_is_invalid_task_url(v_order.thread_url)
          OR public.fn_is_invalid_task_url(v_task.target_url)
        );

        IF NOT v_is_broken THEN
          RAISE EXCEPTION 'Only orders flagged with an inaccessible, 410/404, closed, or search-page URL can replace their link directly.' USING ERRCODE = 'P0001';
        END IF;

        IF v_task.id IS NOT NULL THEN
          SELECT COUNT(*) INTO v_locked_active
          FROM public.task_assignments ta
          WHERE ta.task_id = v_task.id
            AND ta.status IN ('in_progress', 'submitted');

          IF v_locked_active > 0 THEN
            RAISE EXCEPTION 'This order currently has % pending worker submission(s) under review. Please wait for review or contact support.', v_locked_active USING ERRCODE = 'P0001';
          END IF;
        END IF;

        IF public.fn_is_invalid_task_url(v_new_url) THEN
          RAISE EXCEPTION 'Please provide a valid direct target URL. Search pages (Google, Quora, HubSpot, Indie Hackers search) are not allowed.' USING ERRCODE = 'P0001';
        END IF;

        v_old_is_reddit := lower(COALESCE(v_order.thread_url, '')) ~ '^https?://([a-z0-9-]+\.)?reddit\.com([/:?#]|$)';
        v_new_is_reddit := lower(v_new_url) ~ '^https?://([a-z0-9-]+\.)?reddit\.com([/:?#]|$)';

        IF v_new_is_reddit AND NOT v_old_is_reddit THEN
          RAISE EXCEPTION 'Cannot switch a non-Reddit order to a Reddit URL. Please cancel for a credit refund and place a new Reddit order.' USING ERRCODE = 'P0001';
        END IF;

        BEGIN
          v_notes := COALESCE(v_order.notes, '{}')::jsonb;
        EXCEPTION WHEN others THEN
          v_notes := '{}'::jsonb;
        END;

        v_service_slug := lower(COALESCE(
          NULLIF(btrim(v_notes->>'service'), ''),
          NULLIF(btrim(v_order.target_type), ''),
          ''
        ));

        IF v_service_slug <> '' THEN
          SELECT * INTO v_service FROM public.straight_services WHERE slug = v_service_slug;
          IF v_service.id IS NOT NULL AND v_service.url_pattern IS NOT NULL AND length(v_service.url_pattern) > 0 THEN
            IF v_new_url !~* v_service.url_pattern THEN
              RAISE EXCEPTION 'Target URL format is invalid for %. Example: %', v_service.name, COALESCE(v_service.url_placeholder, '') USING ERRCODE = 'P0001';
            END IF;
          END IF;
        END IF;

        v_platform := CASE
          WHEN v_service_slug = 'forum_comment' OR COALESCE(v_notes->>'service', '') = 'forum_comment'
            THEN public.forum_platform_label(v_new_url, NULL)
          ELSE v_order.subreddit
        END;

        UPDATE public.reddit_upvote_orders
        SET thread_url = v_new_url,
            subreddit = v_platform,
            status = CASE WHEN COALESCE(delivered_upvotes, 0) > 0 THEN 'processing' ELSE 'pending' END,
            updated_at = NOW()
        WHERE id = p_order_id;

        IF v_task.id IS NOT NULL THEN
          v_brand        := COALESCE(NULLIF(btrim(v_notes->>'brand_name'), ''), NULLIF(btrim(v_notes->>'brand_domain'), ''), '');
          v_comment_text := NULLIF(btrim(v_notes->>'comment_text'), '');
          v_mention_mode := COALESCE(NULLIF(btrim(v_notes->>'brand_mention_mode'), ''), 'plain');
          v_domain       := lower((regexp_match(v_new_url, 'https?://(?:www\.)?([^/:?#]+)'))[1]);

          UPDATE public.tasks
          SET target_url = v_new_url,
              title = CASE
                WHEN task_category = 'forum_comment' THEN
                  CASE WHEN v_brand <> '' THEN format('Post comment di %s (mention %s)', v_platform, v_brand) ELSE format('Post comment di %s', v_platform) END
                WHEN task_category = 'preferred_source' THEN
                  format('Preferred Source: pilih %s di Google', COALESCE(NULLIF(v_domain, ''), 'domain klien'))
                WHEN task_category = 'yelp_review' THEN
                  format('Tulis review Yelp bintang 5: %s', COALESCE(NULLIF(v_domain, ''), 'Bisnis Klien'))
                WHEN task_category = 'clutch_review_english' THEN
                  format('Tulis review Clutch B2B bintang 5 (Akun Negara English-Speaking): %s', COALESCE(NULLIF(v_domain, ''), 'Perusahaan Klien'))
                WHEN task_category = 'clutch_review' THEN
                  format('Tulis review Clutch B2B bintang 5 (Akun Anonym / Random): %s', COALESCE(NULLIF(v_domain, ''), 'Perusahaan Klien'))
                WHEN task_category = 'quora_upvote' THEN
                  format('Quora Upvote: %s', COALESCE(NULLIF(v_domain, ''), 'quora.com'))
                ELSE title
              END,
              description = CASE
                WHEN task_category = 'forum_comment' THEN
                  format('Buka thread di %s. Baca konteks diskusi dengan cermat, lalu kirimkan komentar yang sudah disediakan atau relevan dengan brief. Pastikan komentar kamu terbit secara publik sebelum submit bukti.', v_platform)
                ELSE description
              END,
              brief = CASE
                WHEN task_category = 'forum_comment' THEN
                  public.forum_comment_task_brief(
                    v_new_url,
                    v_comment_text,
                    v_brand,
                    v_mention_mode,
                    COALESCE((v_notes->>'is_reply')::boolean, false),
                    v_notes->>'reply_to_comment'
                  )
                ELSE brief
              END,
              url_status = 'ok',
              url_checked_at = NOW(),
              url_check_error = NULL,
              eligibility_reason = NULL,
              status = 'active',
              is_hidden = false,
              updated_at = NOW()
          WHERE id = v_task.id;
        END IF;

        RETURN jsonb_build_object(
          'ok', true,
          'order_id', p_order_id,
          'new_url', v_new_url,
          'task_id', v_task.id
        );
      END;
      $function$;
    $stmt$;
  END IF;

  IF to_regclass('public.tasks') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'fn_is_invalid_task_url') THEN
    EXECUTE $stmt$
      CREATE OR REPLACE FUNCTION public.admin_update_task(
        p_task_id uuid,
        p_title text DEFAULT NULL::text,
        p_description text DEFAULT NULL::text,
        p_brief text DEFAULT NULL::text,
        p_post_to_wa_group boolean DEFAULT NULL::boolean,
        p_wa_group_draft text DEFAULT NULL::text,
        p_target_url text DEFAULT NULL::text,
        p_task_category text DEFAULT NULL::text,
        p_reward_amount integer DEFAULT NULL::integer,
        p_max_assignments integer DEFAULT NULL::integer,
        p_per_account_limit integer DEFAULT NULL::integer,
        p_min_karma integer DEFAULT NULL::integer,
        p_min_account_age_days integer DEFAULT NULL::integer,
        p_start_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
        p_end_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
        p_status text DEFAULT NULL::text
      )
       RETURNS uuid
       LANGUAGE plpgsql
       SECURITY DEFINER
       SET search_path TO 'public'
      AS $function$
      DECLARE
        v_task_type text;
        v_existing public.tasks;
        v_next_url text;
        v_next_cat text;
        v_url_changed boolean := false;
      BEGIN
        IF NOT is_admin() THEN
          RAISE EXCEPTION 'admin only';
        END IF;

        SELECT * INTO v_existing FROM public.tasks WHERE id = p_task_id FOR UPDATE;
        IF v_existing.id IS NULL THEN
          RAISE EXCEPTION 'task not found';
        END IF;

        v_next_cat := COALESCE(p_task_category, v_existing.task_category);
        v_next_url := COALESCE(NULLIF(btrim(p_target_url), ''), v_existing.target_url);
        v_url_changed := (p_target_url IS NOT NULL AND btrim(p_target_url) IS DISTINCT FROM btrim(COALESCE(v_existing.target_url, '')));

        IF COALESCE(v_next_cat, '') <> 'reddit_challenge' THEN
          IF (p_target_url IS NOT NULL OR COALESCE(p_status, v_existing.status) = 'active') AND public.fn_is_invalid_task_url(v_next_url) THEN
            RAISE EXCEPTION 'Target URL wajib berupa link http(s) langsung sebelum task diaktifkan (tidak boleh kosong atau halaman search).' USING ERRCODE = 'P0001';
          END IF;
          IF COALESCE(p_status, v_existing.status) = 'active'
             AND NOT v_url_changed
             AND COALESCE(v_existing.url_status, 'ok') IN ('gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url') THEN
            RAISE EXCEPTION 'Target URL masih berstatus % — ganti Target URL dengan link valid sebelum mengaktifkan task.', v_existing.url_status USING ERRCODE = 'P0001';
          END IF;
        END IF;

        v_task_type := CASE p_task_category
          WHEN 'reddit_upvote'         THEN 'upvote'
          WHEN 'quora_upvote'          THEN 'upvote'
          WHEN 'reddit_comment'        THEN 'comment'
          WHEN 'forum_comment'         THEN 'comment'
          WHEN 'reddit_post_thread'    THEN 'comment'
          WHEN 'youtube_upload'        THEN 'upload'
          WHEN 'preferred_source'      THEN 'upvote'
          WHEN 'linkedin_like'         THEN 'upvote'
          WHEN 'linkedin_follow'       THEN 'upvote'
          WHEN 'linkedin_comment'      THEN 'comment'
          WHEN 'trustpilot_review'     THEN 'comment'
          WHEN 'google_maps_review'    THEN 'comment'
          WHEN 'yelp_review'           THEN 'comment'
          WHEN 'clutch_review'         THEN 'comment'
          WHEN 'clutch_review_english' THEN 'comment'
          ELSE NULL
        END;

        UPDATE public.tasks SET
          title                 = COALESCE(p_title, title),
          description           = COALESCE(p_description, description),
          brief                 = COALESCE(p_brief, brief),
          post_to_wa_group      = COALESCE(p_post_to_wa_group, post_to_wa_group),
          wa_group_draft        = COALESCE(p_wa_group_draft, wa_group_draft),
          target_url            = v_next_url,
          task_category         = COALESCE(p_task_category, task_category),
          task_type             = COALESCE(v_task_type, task_type),
          reward_amount         = COALESCE(p_reward_amount, reward_amount),
          max_assignments       = COALESCE(p_max_assignments, max_assignments),
          per_account_limit     = COALESCE(p_per_account_limit, per_account_limit),
          min_karma             = COALESCE(p_min_karma, min_karma),
          min_account_age_days  = COALESCE(p_min_account_age_days, min_account_age_days),
          start_at              = CASE WHEN p_start_at IS NOT NULL THEN p_start_at ELSE start_at END,
          end_at                = CASE WHEN p_end_at IS NOT NULL THEN p_end_at ELSE end_at END,
          status                = COALESCE(p_status, status),
          url_status            = CASE WHEN v_url_changed AND NOT public.fn_is_invalid_task_url(v_next_url) THEN NULL ELSE url_status END,
          url_check_error       = CASE WHEN v_url_changed AND NOT public.fn_is_invalid_task_url(v_next_url) THEN NULL ELSE url_check_error END,
          updated_at            = NOW()
        WHERE id = p_task_id;

        RETURN p_task_id;
      END
      $function$;
    $stmt$;
  END IF;
END
$mig$;
