-- Rolling KPI target is the full window's weekday quota for every joined user.
-- A user joining today is still evaluated against 5/10/22 weekday task quota;
-- this keeps 7/14/30 comparisons consistent across legacy, invite, and organic users.

BEGIN;

DO $patch$
DECLARE
  v_def text;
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

  v_def := replace(
    v_def,
    $needle$GREATEST(w.period_start, (u.created_at AT TIME ZONE 'Asia/Jakarta')::date) AS effective_start,
      (
        SELECT count(*)::integer
        FROM generate_series(
          GREATEST(w.period_start, (u.created_at AT TIME ZONE 'Asia/Jakarta')::date),
          w.period_end,$needle$,
    $needle$w.period_start AS effective_start,
      (
        SELECT count(*)::integer
        FROM generate_series(
          w.period_start,
          w.period_end,$needle$
  );

  IF position($needle$GREATEST(w.period_start, (u.created_at AT TIME ZONE 'Asia/Jakarta')::date)$needle$ IN v_def) > 0 THEN
    RAISE EXCEPTION 'rolling target clamp marker still present' USING ERRCODE = 'P0001';
  END IF;

  EXECUTE v_def;
END;
$patch$;

DO $patch$
DECLARE
  v_def text;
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

  IF position($needle$u.email,
      u.is_active,$needle$ IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      $needle$u.email,
      u.is_active,$needle$,
      $needle$u.email,
      u.acquisition_type,
      u.is_active,$needle$
    );
  END IF;

  IF position($needle$'email', email,
          'is_active', is_active,$needle$ IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      $needle$'email', email,
          'is_active', is_active,$needle$,
      $needle$'email', email,
          'acquisition_type', acquisition_type,
          'is_active', is_active,$needle$
    );
  END IF;

  EXECUTE v_def;
END;
$patch$;

COMMIT;
NOTIFY pgrst, 'reload schema';
