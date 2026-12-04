-- ============================================================
-- Migration: 20261205000000_fix_cancel_expired_assignments_capability.sql
--
-- Fixes cron job `cancel-expired-assignments` failing with:
--   ERROR: assignment_server_fields (guard_assignment_authorization)
--
-- Root cause:
--   1. Migrations 20261024000000 & 20261103010000 overwrote
--      cancel_expired_assignments() with a direct UPDATE omitting
--      public.assignment_write_capabilities ('expire'), and changed
--      can_retry=true / admin_notes, which guard_assignment_authorization()
--      explicitly rejects for scheduler expiry.
--   2. Production cancel_expired_assignments_internal() also held the
--      can_retry=true / mismatched admin_notes shape.
--   3. Because the UPDATE aborted in the trigger, process_drip_feed_tasks()
--      at the end of cancel_expired_assignments() also rolled back.
--
-- Fix:
--   - Restore cancel_expired_assignments_internal() with guard-compliant
--     fields (can_retry = false, admin_notes = 'Auto-cancelled: tidak submit dalam 24 jam',
--     proof/credit NULL guards) and slot-count sync.
--   - Restore cancel_expired_assignments() as the capability-scoped wrapper
--     (inserts & cleans up operation = 'expire', calls internal expiry,
--     then runs process_drip_feed_tasks()).
--   - Keep EXECUTE restricted to service_role (revoked from PUBLIC/anon/authenticated).
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.cancel_expired_assignments_internal()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result integer := 0;
  v_affected uuid[];
BEGIN
  WITH expired AS (
    UPDATE public.task_assignments
    SET status = 'rejected',
        admin_notes = 'Auto-cancelled: tidak submit dalam 24 jam',
        can_retry = false,
        updated_at = now()
    WHERE status = 'in_progress'
      AND expires_at IS NOT NULL
      AND expires_at < now()
      AND first_proof_submitted_at IS NULL
      AND balance_credited_at IS NULL
      AND (admin_notes IS NULL OR admin_notes NOT LIKE 'Auto-cancelled:%')
    RETURNING task_id
  )
  SELECT count(*)::integer, array_agg(DISTINCT task_id)
  INTO v_result, v_affected
  FROM expired;

  IF v_affected IS NOT NULL THEN
    PERFORM public.sync_task_slot_count(id)
    FROM unnest(v_affected) AS id;
  END IF;

  RETURN COALESCE(v_result, 0);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_expired_assignments_internal()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cancel_expired_assignments()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result integer := 0;
BEGIN
  INSERT INTO public.assignment_write_capabilities (transaction_id, backend_id, operation, task_id)
  VALUES (txid_current(), pg_backend_pid(), 'expire', NULL)
  ON CONFLICT (transaction_id, backend_id, operation) DO NOTHING;

  BEGIN
    v_result := public.cancel_expired_assignments_internal();
  EXCEPTION WHEN others THEN
    DELETE FROM public.assignment_write_capabilities
    WHERE transaction_id = txid_current()
      AND backend_id = pg_backend_pid()
      AND operation = 'expire';
    RAISE;
  END;

  DELETE FROM public.assignment_write_capabilities
  WHERE transaction_id = txid_current()
    AND backend_id = pg_backend_pid()
    AND operation = 'expire';

  PERFORM public.process_drip_feed_tasks();

  RETURN COALESCE(v_result, 0);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_expired_assignments() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_expired_assignments() TO service_role;

COMMIT;
