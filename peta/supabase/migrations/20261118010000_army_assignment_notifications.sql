-- ============================================================
-- Migration: 20261118010000_army_assignment_notifications.sql
--
-- WHY (audit 2026-11-18): the notifications table exists and Straight
-- clients read it, but NOTHING wrote army notifications — so the army
-- had no in-app retention loop. This adds a dedicated, ADDITIVE trigger
-- (it does NOT replace any existing trigger) that notifies the worker
-- when their assignment is approved (credit landed), rejected by admin,
-- or auto-cancelled on timeout (can_retry, so they can redo it).
--
-- Safe by construction:
--   * New function + new trigger only; touches nothing existing.
--   * SECURITY DEFINER so inserts bypass RLS regardless of prod policy.
--   * Deduped via metadata->>'assignment_id' so replays never double-notify.
--   * Types 'credit' and 'general' pass notifications_type_check.
--   * target_role='user' matches the army bell query (ArmyNotifications).
-- ============================================================

CREATE OR REPLACE FUNCTION public.fn_notify_assignment_result()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_title text;
  v_body text;
  v_link text;
  v_type text := 'general';
BEGIN
  -- Only react to real transitions into approved/rejected.
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'approved' AND OLD.status <> 'approved' THEN
    -- Skip double-notify: admin_approve may re-fire on same row state.
    IF EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.metadata->>'assignment_id' = NEW.id::text
    ) THEN
      RETURN NEW;
    END IF;
    v_type := 'credit';
    v_title := 'Task Approved! 🎉';
    v_body := 'Saldo kamu nambah dari task yang di-approve. Cek di halaman Saldo ya.';
    v_link := '/earnings';
  ELSIF NEW.status = 'rejected' AND OLD.status <> 'rejected' THEN
    IF EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.metadata->>'assignment_id' = NEW.id::text
    ) THEN
      RETURN NEW;
    END IF;
    IF COALESCE(NEW.admin_notes, '') LIKE 'Auto-cancelled%' THEN
      -- Timeout: slot released, worker can retry (can_retry=true on these).
      v_title := 'Waktu pengerjaan habis ⏰';
      v_body := 'Slot task dilepas karena belum disubmit sebelum batas waktu. Task-nya masih bisa diambil ulang — coba lagi ya!';
      v_link := '/tasks';
    ELSE
      v_title := 'Task belum lolos verifikasi';
      v_body := COALESCE(
        NULLIF(NEW.admin_notes, ''),
        'Bukti belum memenuhi brief. Cek catatan admin lalu coba lagi ya.'
      );
      v_link := '/task-history?tab=rejected';
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (user_id, type, title, body, link, target_role, is_read, metadata)
  VALUES (
    NEW.user_id,
    v_type,
    v_title,
    v_body,
    v_link,
    'user',
    false,
    jsonb_build_object('assignment_id', NEW.id::text, 'task_id', NEW.task_id::text)
  );

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS tg_notify_assignment_result ON public.task_assignments;

CREATE TRIGGER tg_notify_assignment_result
  AFTER UPDATE OF status ON public.task_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_notify_assignment_result();

NOTIFY pgrst, 'reload schema';
