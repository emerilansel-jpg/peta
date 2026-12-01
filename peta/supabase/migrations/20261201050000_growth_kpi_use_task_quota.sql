-- KPI denominator is one task per weekday, not one active day.
-- Example: 5 tasks on one weekday cover a 5-weekday window at 100%.
-- Keep active-day fields for reporting, but calculate KPI from counted_tasks.

BEGIN;

DO $patch$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid)
  INTO v_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_growth_kpi_summary'
    AND oidvectortypes(p.proargtypes) = 'text';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'get_growth_kpi_summary not found' USING ERRCODE = 'P0001';
  END IF;

  v_old := $needle$COALESCE(am.weekday_active_days, 0)::numeric / target.target_weekdays$needle$;
  v_new := $needle$COALESCE(am.counted_tasks, 0)::numeric / target.target_weekdays$needle$;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'monthly KPI marker not found' USING ERRCODE = 'P0001';
  END IF;
  -- The same expression appears in the percentage and >=90% threshold.
  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;

DO $patch$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid)
  INTO v_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_growth_rolling_kpi_summary'
    AND oidvectortypes(p.proargtypes) = '';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'get_growth_rolling_kpi_summary not found' USING ERRCODE = 'P0001';
  END IF;

  v_old := $needle$COALESCE(a.weekday_active_days, 0)::numeric / uw.target_weekdays$needle$;
  v_new := $needle$COALESCE(a.counted_tasks, 0)::numeric / uw.target_weekdays$needle$;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'rolling KPI marker not found' USING ERRCODE = 'P0001';
  END IF;
  -- The same expression appears in the percentage and >=90% threshold.
  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;

COMMIT;
NOTIFY pgrst, 'reload schema';
