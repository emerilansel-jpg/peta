-- Migration: 20261006000000_wa_group_bonus_gimmick_exempt_from_cap.sql
-- Description:
--   Allow 'wa_group' onboarding bonus claim for all users regardless of founding cap.
--   Used as a growth gimmick to incentivize all members to join the WhatsApp group,
--   even when the 100 founding member slots are full.

CREATE OR REPLACE FUNCTION public.claim_onboarding_bonus(p_step text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user UUID;
  v_amount INTEGER;
  v_description TEXT;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Founding cap: hanya 100 pendaftar pertama (berdasarkan created_at) yang berhak mendapat bonus founding.
  -- Pengecualian: 'wa_group' tetap diizinkan untuk SEMUA member sebagai gimmick agar join grup WA.
  IF p_step <> 'wa_group' AND NOT EXISTS (
    SELECT 1 FROM (
      SELECT id FROM public.users WHERE role = 'army' ORDER BY created_at ASC LIMIT 100
    ) u WHERE u.id = v_user
  ) THEN
    RAISE EXCEPTION 'Founding bonus sudah penuh (hanya untuk 100 member pertama)';
  END IF;

  CASE p_step
    WHEN 'signup'   THEN v_amount := 25000; v_description := 'Bonus pendaftaran';
    WHEN 'wa_group' THEN v_amount := 10000; v_description := 'Bonus gabung grup WhatsApp';
    WHEN 'warp'     THEN v_amount := 15000; v_description := 'Bonus setup WARP';
    ELSE RAISE EXCEPTION 'Unknown or disabled onboarding step: %', p_step;
  END CASE;

  INSERT INTO public.user_credits (user_id, amount, source, description)
  VALUES (v_user, v_amount, 'signup_bonus', v_description)
  ON CONFLICT (user_id, description) WHERE source = 'signup_bonus'
  DO NOTHING;

  -- Catat durabilitas onboarding completed saat step terakhir diklaim
  IF p_step = 'warp' THEN
    UPDATE public.users
    SET onboarding_completed_at = COALESCE(onboarding_completed_at, NOW())
    WHERE id = v_user;
  END IF;

  RETURN v_amount;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.claim_onboarding_bonus(text) TO authenticated;
