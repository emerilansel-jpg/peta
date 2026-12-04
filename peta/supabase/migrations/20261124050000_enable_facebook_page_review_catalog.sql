-- Enable Facebook Page customer feedback after the genuine-customer workflow gates are in place.

BEGIN;

UPDATE public.straight_services
SET enabled = TRUE,
    updated_at = NOW()
WHERE slug = 'facebook_page_review';

COMMIT;
NOTIFY pgrst, 'reload schema';
