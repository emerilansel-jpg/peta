-- Exclude members who had not registered yet from historical monthly KPI.
-- Otherwise selecting an older month adds future users as 0% members.

BEGIN;

DO $patch$
DECLARE
  v_def text;
  v_old text := $needle$WHERE u.role IN ('army', 'hero_army')$needle$;
  v_new text := $needle$WHERE u.role IN ('army', 'hero_army')
      AND (u.created_at AT TIME ZONE 'Asia/Jakarta')::date <= v_end$needle$;
BEGIN
  SELECT pg_get_functiondef(p.oid)
  INTO v_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_growth_kpi_summary'
    AND oidvectortypes(p.proargtypes) = 'text';

  IF v_def IS NULL OR position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'get_growth_kpi_summary source marker not found' USING ERRCODE = 'P0001';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;

COMMIT;
NOTIFY pgrst, 'reload schema';
