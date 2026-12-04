-- Migration: 20260928010000_hero_army_badge_not_role.sql
-- Description:
--   Unify Hero Army as a badge/title (role_title) instead of a mutating users.role.
--   All workers remain role = 'army', preventing fragmentation across admin queries,
--   stats, and RLS policies.

BEGIN;

-- 1. Revert any hero_army role back to army, and set role_title = 'Hero Army'
UPDATE public.users
   SET role = 'army',
       role_title = 'Hero Army'
 WHERE role = 'hero_army';

-- 2. Set role_title = 'Hero Army' for all other active reddit army members
UPDATE public.users u
   SET role_title = 'Hero Army'
  FROM public.reddit_army_profiles rap
 WHERE rap.user_id = u.id
   AND rap.program_status IN ('phase1_active', 'phase2_active', 'phase1_complete')
   AND u.role = 'army';

-- 3. Update promote_to_hero_army() so it sets role_title instead of mutating role
CREATE OR REPLACE FUNCTION public.promote_to_hero_army()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  -- Hero Army is a title/badge, NOT an auth role.
  -- Users stay role = 'army', with role_title = 'Hero Army'.
  IF (TG_OP = 'INSERT' AND NEW.program_status IN ('phase1_active', 'phase2_active', 'phase1_complete'))
     OR (TG_OP = 'UPDATE' AND NEW.program_status IN ('phase1_active', 'phase2_active', 'phase1_complete'))
  THEN
    UPDATE public.users
       SET role_title = 'Hero Army'
     WHERE id = NEW.user_id
       AND role = 'army';
  END IF;
  RETURN NEW;
END;
$function$;

-- 4. Update guard_users_column_protection: prevent role changes for non-admin
CREATE OR REPLACE FUNCTION public.guard_users_column_protection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF public.is_admin() OR auth.role() = 'service_role' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'unauthorized: role cannot be modified directly' USING ERRCODE = '42501';
  END IF;

  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'unauthorized: is_active cannot be modified directly' USING ERRCODE = '42501';
  END IF;

  IF NEW.credit_balance IS DISTINCT FROM OLD.credit_balance THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.credit_transactions ct
      WHERE ct.user_id = NEW.id AND ct.balance_after = NEW.credit_balance
        AND ct.created_at >= NOW() - INTERVAL '1 minute'
    ) THEN
      RAISE EXCEPTION 'unauthorized: credit_balance cannot be modified directly' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

COMMIT;
