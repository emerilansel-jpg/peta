-- Rename the client-facing Facebook Page review service label.

BEGIN;

UPDATE public.straight_services
SET name = 'Facebook Review (Fb page customer feedback)',
    updated_at = NOW()
WHERE slug = 'facebook_page_review';

COMMIT;
NOTIFY pgrst, 'reload schema';
