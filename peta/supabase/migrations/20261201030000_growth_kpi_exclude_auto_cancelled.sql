-- Exclude abandoned/expired claims from activity KPI.
-- In-progress still counts while active. Submitted, approved, and manual
-- rejected count. A rejected row marked Auto-cancelled means the member did
-- not complete the task and must not inflate the KPI.

BEGIN;

DO $patch$
DECLARE
  v_def text;
  v_old text := $needle$AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')$needle$;
  v_new text := $needle$AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
      AND NOT (
        ta.status = 'rejected'
        AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%'
      )$needle$;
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

DO $patch$
DECLARE
  v_def text;
  v_old text := $needle$AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')$needle$;
  v_new text := $needle$AND ta.status IN ('in_progress', 'submitted', 'approved', 'rejected')
     AND NOT (
       ta.status = 'rejected'
       AND COALESCE(ta.admin_notes, '') LIKE 'Auto-cancelled:%'
     )$needle$;
BEGIN
  SELECT pg_get_functiondef(p.oid)
  INTO v_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_growth_rolling_kpi_summary'
    AND oidvectortypes(p.proargtypes) = '';

  IF v_def IS NULL OR position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'get_growth_rolling_kpi_summary source marker not found' USING ERRCODE = 'P0001';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;

COMMIT;
NOTIFY pgrst, 'reload schema';
