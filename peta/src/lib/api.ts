import { supabase } from './supabase';
import { calculateLevel } from './levels';

// Reddit blocks data-center IPs on public endpoints, so the Supabase edge
// function gets 403'd. But the USER's browser IP is residential, so a
// client-side fetch via a CORS proxy succeeds where the edge function fails.
//
// Strategy (cheapest → most reliable):
//   1. corsproxy.io   — fastest free public CORS proxy, returns raw JSON
//   2. allorigins.win — backup free public proxy
//   3. codetabs proxy — second backup
//   4. edge function  — last-resort fallback (OAuth path if REDDIT_CLIENT_ID
//                       secret is set in Supabase; otherwise falls back to 0)
//
// If all four fail we return karma=0 so the user can still proceed; admin
// can manually sync later via /admin/reddit-accounts.
//
// Level is recomputed by a BEFORE INSERT/UPDATE trigger on reddit_accounts,
// so the value here is for optimistic UI only.

type RedditAbout = { link_karma?: number; comment_karma?: number; created_utc?: number; is_suspended?: boolean };

export type RedditStatusFlag = 'ok' | 'suspended' | 'not_found' | 'unknown';

type ProxyResult =
  | { ok: true; karma: number; accountAgeDays: number; statusFlag: RedditStatusFlag }
  | { ok: false; statusFlag: RedditStatusFlag };

function parseAbout(raw: any): ProxyResult {
  // Reddit returns a few distinct shapes:
  //   active user   → { kind: "t2", data: { link_karma, comment_karma, created_utc, ... } }
  //   suspended     → { kind: "t2", data: { is_suspended: true, ... } }   (no karma fields)
  //   not found     → { error: 404, message: "Not Found" } or HTML fragment
  if (!raw) return { ok: false, statusFlag: 'unknown' };

  // Explicit "not found" shapes
  const errCode = raw?.error;
  const errMsg = (raw?.message || '').toString().toLowerCase();
  if (errCode === 404 || errMsg.includes('not found') || errMsg.includes('user not found')) {
    return { ok: false, statusFlag: 'not_found' };
  }

  const d: RedditAbout | undefined = raw?.data ?? raw;
  if (!d) return { ok: false, statusFlag: 'unknown' };

  if (d.is_suspended === true) {
    return { ok: false, statusFlag: 'suspended' };
  }

  if (typeof d.created_utc !== 'number') {
    // Some shadowbanned / private accounts return data shells without
    // created_utc. Treat as not_found for actionability.
    return { ok: false, statusFlag: 'not_found' };
  }

  const karma = (d.link_karma || 0) + (d.comment_karma || 0);
  const accountAgeDays = Math.floor((Date.now() - d.created_utc * 1000) / 86_400_000);
  if (!Number.isFinite(accountAgeDays) || accountAgeDays < 0) {
    return { ok: false, statusFlag: 'unknown' };
  }
  return { ok: true, karma, accountAgeDays, statusFlag: 'ok' };
}

async function fetchViaProxy(proxyUrl: string, timeoutMs = 6000): Promise<ProxyResult | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // cache: 'no-store' is critical — without it, a failed CORS preflight on
    // the first request gets cached as an empty 200, poisoning all retries.
    const r = await fetch(proxyUrl, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!r.ok) return null;
    const text = await r.text();
    if (!text) return null;
    let j: any;
    try { j = JSON.parse(text); } catch { return null; }
    // allorigins.win wraps response in { contents: "<json string>" }
    if (typeof j?.contents === 'string') {
      try { return parseAbout(JSON.parse(j.contents)); } catch { return null; }
    }
    return parseAbout(j);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export type SyncRedditResult = {
  karma: number;
  accountAgeDays: number;
  level: number;
  success: true;
  fallback: boolean;
  statusFlag: RedditStatusFlag;
};

export async function syncRedditKarma(username: string): Promise<SyncRedditResult> {
  // Sanitize: strip URL prefix, slashes, whitespace; keep only username chars.
  const clean = String(username || '')
    .replace(/^.*?(?:reddit\.com\/(?:user|u)\/|u\/|user\/)/i, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 32);
  if (!clean) {
    return { karma: 0, accountAgeDays: 0, level: 0, success: true, fallback: true, statusFlag: 'unknown' };
  }

  const aboutUrl = `https://www.reddit.com/user/${clean}/about.json`;
  const aboutUrlEnc = encodeURIComponent(aboutUrl);

  // QA3 FIX 4 — Tier 1: our own edge function. reddit.com doesn't set CORS
  // headers on its JSON API and every third-party CORS proxy (codetabs 521,
  // allorigins 408, corsproxy paywalled) has been dead or CSP-blocked, so the
  // browser cannot fetch Reddit directly. The edge function fetches
  // server-side (no CORS/CSP) and returns a definitive verdict.
  try {
    const { data, error } = await supabase.functions.invoke('fetch-reddit-profile', {
      body: { username: clean },
    });
    if (!error && data?.ok) {
      if (data.is_suspended) {
        return {
          karma: 0,
          accountAgeDays: 0,
          level: 0,
          success: true,
          fallback: false,
          statusFlag: 'suspended',
        };
      }
      if (data.found) {
        const karma = Number(data.karma) || 0;
        const accountAgeDays = Number(data.account_age_days) || 0;
        return {
          karma,
          accountAgeDays,
          level: calculateLevel(karma, accountAgeDays),
          success: true,
          fallback: false,
          statusFlag: 'ok',
        };
      }
      // Definitive 404 — user doesn't exist or is shadowbanned.
      return { karma: 0, accountAgeDays: 0, level: 0, success: true, fallback: false, statusFlag: 'not_found' };
    }
  } catch (error) {
    console.warn('fetch-reddit-profile edge function failed:', error);
  }

  // Tier 2 — codetabs proxy (kept as a fallback; may work when Reddit
  // unblocks cloud egress or from residential networks).
  const proxyUrls: string[] = [
    `https://api.codetabs.com/v1/proxy/?quest=${aboutUrlEnc}`,
  ];

  let lastFlag: RedditStatusFlag = 'unknown';
  for (const proxyUrl of proxyUrls) {
    // 2 attempts per proxy with light backoff
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
      const result = await fetchViaProxy(proxyUrl);
      if (!result) continue; // network/proxy error — try next attempt or proxy
      if (result.ok) {
        return {
          karma: result.karma,
          accountAgeDays: result.accountAgeDays,
          level: calculateLevel(result.karma, result.accountAgeDays),
          success: true,
          fallback: false,
          statusFlag: result.statusFlag,
        };
      }
      lastFlag = result.statusFlag;
      if (result.statusFlag === 'suspended' || result.statusFlag === 'not_found') {
        // Definitive verdict — no point retrying or trying other proxies
        return { karma: 0, accountAgeDays: 0, level: 0, success: true, fallback: true, statusFlag: lastFlag };
      }
    }
  }

  // Tier 3 — legacy edge function (OAuth path if REDDIT_CLIENT_ID set, else falls back).
  try {
    const { data, error } = await supabase.functions.invoke('sync-reddit-karma', {
      body: { username: clean },
    });
    if (!error && data?.success && !data.fallback) {
      const karma = data.karma ?? 0;
      const accountAgeDays = data.accountAgeDays ?? 0;
      return {
        karma,
        accountAgeDays,
        level: calculateLevel(karma, accountAgeDays),
        success: true,
        fallback: false,
        statusFlag: 'ok',
      };
    }
  } catch (error) {
    console.warn('edge-function fallback also failed:', error);
  }

  // Tier 4 — all paths failed. Return zeros with unknown flag.
  return { karma: 0, accountAgeDays: 0, level: 0, success: true, fallback: true, statusFlag: 'unknown' };
}

export async function getRedditAccounts(userId: string, activeOnly = true) {
  let query = supabase
    .from('reddit_accounts')
    .select('*')
    .eq('user_id', userId);

  if (activeOnly) {
    query = query.or('is_active.eq.true,is_active.is.null');
  }

  const { data, error } = await query.order('created_at', { ascending: false });

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function addRedditAccount(userId: string, username: string) {
  const karmaData = await syncRedditKarma(username);

  if (!karmaData.success) {
    throw new Error('Failed to sync Reddit data');
  }

  const { data, error } = await supabase
    .from('reddit_accounts')
    .insert({
      user_id: userId,
      username,
      karma: karmaData.karma,
      account_age_days: karmaData.accountAgeDays,
      level: karmaData.level,
      status_flag: karmaData.statusFlag,
      flagged_at: karmaData.statusFlag === 'suspended' || karmaData.statusFlag === 'not_found'
        ? new Date().toISOString() : null,
    })
    .select()
    .single();

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function updateRedditAccountKarma(accountId: string, username: string) {
  const karmaData = await syncRedditKarma(username);
  if (!karmaData.success) throw new Error('Failed to sync Reddit data');

  const isBadAccount = karmaData.statusFlag === 'suspended' || karmaData.statusFlag === 'not_found';

  // CRITICAL: When proxy/Reddit returns "unknown" (network flake), we MUST
  // NOT overwrite stored karma with 0 — that would clobber admin-set values.
  // BUT for definitive verdicts (suspended/not_found), we DO want to flag
  // the row so admin + user see it.
  if (karmaData.fallback && !isBadAccount) {
    const { data } = await supabase
      .from('reddit_accounts')
      .select('*')
      .eq('id', accountId)
      .single();
    return { account: data, fallback: true, karma: (data?.karma as number) ?? 0 };
  }

  const updates: Record<string, unknown> = {
    status_flag: karmaData.statusFlag,
    flagged_at: isBadAccount ? new Date().toISOString() : null,
  };
  if (!isBadAccount) {
    // Healthy sync — persist real karma + age. DB trigger recomputes level.
    updates.karma = karmaData.karma;
    updates.account_age_days = karmaData.accountAgeDays;
  }
  // If banned/not_found, intentionally leave karma+age untouched so admin
  // can see last-good values while the flag highlights the issue.

  const { data, error } = await supabase
    .from('reddit_accounts')
    .update(updates)
    .eq('id', accountId)
    .select()
    .single();

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return { account: data, fallback: karmaData.fallback, statusFlag: karmaData.statusFlag, karma: (data?.karma as number) ?? 0 };
}

export async function requestRedditAccountReplacement(input: {
  newUsername: string;
  reason: string;
}): Promise<{ ok: boolean; message: string; request_id?: string; new_username?: string }> {
  const clean = input.newUsername
    .replace(/^.*?(?:reddit\.com\/(?:user|u)\/|u\/|user\/)/i, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .trim();

  if (clean.length < 3) {
    throw new Error('Username Reddit minimal 3 karakter.');
  }

  // Verify the new account status with Reddit API / edge function before submitting
  const karmaData = await syncRedditKarma(clean);

  if (karmaData.statusFlag === 'suspended') {
    throw new Error(`Akun Reddit u/${clean} terdeteksi suspended / banned di Reddit. Masukkan akun yang aktif.`);
  }
  if (karmaData.statusFlag === 'not_found') {
    throw new Error(`Akun Reddit u/${clean} tidak ditemukan atau terkena shadowban di Reddit.`);
  }

  const { data, error } = await supabase.rpc('request_reddit_account_replacement', {
    p_new_username: clean,
    p_reason: input.reason || 'Akun lama bermasalah / kena ban',
  });

  if (error) throw new Error(error.message || 'Gagal mengajukan ganti akun Reddit');
  if (!data?.ok) throw new Error(data?.error || 'Gagal mengajukan ganti akun Reddit');

  return data;
}

export type ReplacementRequest = {
  id: string;
  new_username: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_notes?: string | null;
  created_at: string;
  reviewed_at?: string | null;
  old_username?: string | null;
};

export async function getMyReplacementRequest(): Promise<ReplacementRequest | null> {
  const { data, error } = await supabase.rpc('get_my_replacement_request');
  if (error) {
    console.error('getMyReplacementRequest error:', error);
    return null;
  }
  return data as ReplacementRequest | null;
}

export type AdminReplacementRequestRow = {
  request_id: string;
  user_id: string;
  member_email: string;
  member_name: string;
  member_whatsapp: string;
  old_account_id: string | null;
  old_username: string;
  new_username: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_notes: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export async function adminListReplacementRequests(): Promise<AdminReplacementRequestRow[]> {
  const { data, error } = await supabase.rpc('admin_list_replacement_requests');
  if (error) throw new Error(error.message || 'Gagal memuat antrean penggantian akun');
  return (data || []) as AdminReplacementRequestRow[];
}

export async function adminReviewReplacementRequest(input: {
  requestId: string;
  decision: 'approved' | 'rejected';
  adminNotes?: string;
  initialKarma?: number;
  initialAgeDays?: number;
}): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_review_replacement_request', {
    p_request_id: input.requestId,
    p_decision: input.decision,
    p_admin_notes: input.adminNotes || null,
    p_initial_karma: input.initialKarma || 0,
    p_initial_age_days: input.initialAgeDays || 0,
  });

  if (error) throw new Error(error.message || 'Gagal memproses review pengajuan');
  if (!data?.ok) throw new Error(data?.error || 'Gagal memproses review pengajuan');

  return data;
}

export async function replaceRedditAccount(input: {
  newUsername: string;
  reason: string;
  userId?: string;
}): Promise<{ ok: boolean; message: string; username: string; account_id: string; karma: number }> {
  const clean = input.newUsername
    .replace(/^.*?(?:reddit\.com\/(?:user|u)\/|u\/|user\/)/i, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .trim();

  if (clean.length < 3) {
    throw new Error('Username Reddit minimal 3 karakter.');
  }

  // Verify the new account with Reddit API / edge function
  const karmaData = await syncRedditKarma(clean);

  if (karmaData.statusFlag === 'suspended') {
    throw new Error(`Akun Reddit u/${clean} berstatus suspended/banned di Reddit. Gunakan akun yang aktif.`);
  }
  if (karmaData.statusFlag === 'not_found') {
    throw new Error(`Akun Reddit u/${clean} tidak ditemukan atau terkena shadowban di Reddit.`);
  }

  const { data, error } = await supabase.rpc('admin_replace_user_reddit_account', {
    p_new_username: clean,
    p_reason: input.reason || 'Akun lama bermasalah/banned',
    p_initial_karma: karmaData.karma || 0,
    p_initial_age_days: karmaData.accountAgeDays || 0,
    p_user_id: input.userId || null,
  });

  if (error) throw new Error(error.message || 'Gagal mengganti akun Reddit');
  if (!data?.ok) throw new Error(data?.error || 'Gagal mengganti akun Reddit');

  return data;
}

// User toggle: hide the "Gabung WhatsApp" CTA on the Tasks page forever.
// Stored on `users.wa_group_dismissed` so it persists across devices.
export async function dismissWaGroup() {
  const { error } = await supabase.rpc('dismiss_wa_group');
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

export async function getWaDismissed(userId: string): Promise<boolean> {
  const { data } = await supabase
    .from('users')
    .select('wa_group_dismissed')
    .eq('id', userId)
    .single();
  return !!data?.wa_group_dismissed;
}

// Admin-only: manually set karma + age (level recomputes via DB trigger,
// pending claim cleared at the same time).
export async function adminSetKarma(
  accountId: string,
  karma: number,
  accountAgeDays?: number,
) {
  const { data, error } = await supabase.rpc('admin_set_karma', {
    p_account_id: accountId,
    p_karma: karma,
    p_account_age_days: accountAgeDays ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

// User-callable: submit a karma value the user copied from their Reddit
// profile, queued for admin verification. Used as the fallback path when
// the auto-sync edge function gets blocked by Reddit.
export async function submitKarmaClaim(accountId: string, claimedKarma: number) {
  const { data, error } = await supabase.rpc('submit_karma_claim', {
    p_account_id: accountId,
    p_claimed_karma: claimedKarma,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

// Admin-only: clear a pending claim without awarding it (e.g. user lied).
export async function adminRejectKarmaClaim(accountId: string) {
  const { data, error } = await supabase.rpc('admin_reject_karma_claim', {
    p_account_id: accountId,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function getActiveTasks() {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('status', 'active')
    .neq('task_category', 'reddit_challenge')
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function getTasksForLevel(level: number) {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('status', 'active')
    .neq('task_category', 'reddit_challenge')
    .lte('min_level', level)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function createTaskAssignment(taskId: string, redditAccountId?: string | null) {
  if (!taskId) throw new Error('Task ID tidak valid. Coba kembali ke daftar task.');
  const { data, error } = await supabase.rpc('claim_task_assignment', {
    p_task_id: taskId,
    p_reddit_account_id: redditAccountId || null,
  });

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export type TaskEligibilityStatus = 'legacy' | 'pending' | 'approved' | 'revision' | 'rejected';
export type AssignmentVisibilityStatus = 'visible' | 'not_visible' | 'unknown';

export interface TaskAssignment {
  id: string;
  task_id: string;
  user_id: string;
  reddit_account_id?: string | null;
  status: 'in_progress' | 'submitted' | 'approved' | 'rejected';
  draft_comment?: string | null;
  proof_url?: string | null;
  proof_image_url?: string | null;
  proof_image_hash?: string | null;
  submitted_url?: string | null;
  submitted_username?: string | null;
  proof_urls?: string[] | null;
  admin_notes?: string | null;
  can_retry?: boolean;
  contributor_workflow?: boolean;
  first_proof_submitted_at?: string | null;
  submitted_at?: string | null;
  visibility_check_after?: string | null;
  visibility_status?: AssignmentVisibilityStatus | null;
  visibility_reason?: string | null;
  balance_credited_at?: string | null;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export type TaskAssignmentUpdate = {
  draft_comment?: string | null;
  user_note?: string | null;
  proof_url?: string | null;
  proof_image_url?: string | null;
  proof_image_hash?: string | null;
  submitted_url?: string | null;
  submitted_username?: string | null;
  status?: 'in_progress' | 'submitted' | 'approved' | 'rejected';
  proof_urls?: string[] | null;
  contributor_workflow?: boolean;
  first_proof_submitted_at?: string | null;
  submitted_at?: string | null;
  visibility_check_after?: string | null;
  visibility_status?: AssignmentVisibilityStatus | null;
  visibility_reason?: string | null;
};

export async function calculateFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function submitAssignmentProof(
  assignmentId: string,
  data: {
    proof_url: string;
    submitted_url?: string;
    submitted_username?: string;
    draft_comment?: string;
    proof_urls?: string[];
    user_note?: string | null;
    proof_image_url?: string | null;
    proof_image_hash?: string | null;
  }
): Promise<TaskAssignment> {
  const { data: assignment, error } = await supabase.rpc('submit_assignment_proof', {
    p_assignment_id: assignmentId,
    p_proof_url: data.proof_url,
    p_submitted_url: data.submitted_url ?? null,
    p_submitted_username: data.submitted_username ?? null,
    p_draft_comment: data.draft_comment ?? null,
    p_proof_urls: data.proof_urls ?? [],
    p_user_note: data.user_note ?? null,
    p_proof_image_url: data.proof_image_url ?? null,
    p_proof_image_hash: data.proof_image_hash ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return assignment as TaskAssignment;
}

export async function updateTaskAssignment(assignmentId: string, updates: TaskAssignmentUpdate) {
  if (!assignmentId) throw new Error('Assignment belum dibuat. Coba refresh halaman dan klik Mulai Task lagi.');
  const { data, error } = await supabase
    .from('task_assignments')
    .update(updates)
    .eq('id', assignmentId)
    .select()
    .single();

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function getUserTaskAssignments(userId: string) {
  const { data: accounts } = await supabase.from('reddit_accounts').select('id').eq('user_id', userId);
  const accountIds = (accounts || []).map(a => a.id);
  if (accountIds.length === 0) return [];

  const { data, error } = await supabase
    .from('task_assignments')
    .select(`*, tasks(*), reddit_accounts(*)`)
    .in('reddit_account_id', accountIds)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function getPayoutHistory(userId: string) {
  const { data, error } = await supabase
    .from('payouts')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

// Routes through SECURITY DEFINER RPC `request_payout` so the eligibility
// gate (7-day holding period OR 5 approved tasks, plus Rp500K weekly cap)
// runs server-side and can't be bypassed by editing client JS. The userId
// argument is kept for backwards-compat callers but the RPC reads auth.uid()
// for authorization.
export async function requestPayout(
  _userId: string,
  amount: number,
  paymentType: 'ewallet' | 'bank',
  provider: string,
  accountNumber: string,
  accountHolderName: string,
) {
  const { data, error } = await supabase.rpc('request_payout', {
    p_amount: amount,
    p_payment_type: paymentType,
    p_provider: provider,
    p_account_number: accountNumber,
    p_account_holder_name: accountHolderName,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

// Lightweight pre-check so the UI can show a friendly message
// (or hide the request button) before the user clicks. Returns the
// raw RPC payload: { eligible, reason?, message?, days_old, approved_tasks, weekly_total, weekly_cap }.
export async function checkPayoutEligibility(userId: string, amount: number) {
  const { data, error } = await supabase.rpc('validate_payout_eligibility', {
    p_user_id: userId,
    p_amount: amount,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data as {
    eligible: boolean;
    reason?: 'holding_period' | 'earnings_floor' | 'weekly_cap' | 'insufficient_balance' | 'minimum_payout';
    message?: string;
    days_old?: number;
    approved_tasks?: number;
    weekly_total?: number;
    weekly_cap?: number;
    task_earnings?: number;
    bonus_total?: number;
    bonus_unlocked?: boolean;
    bonus_unlock_floor?: number;
    available_unlocked?: number;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// PeTa transactional emails (Resend)
// Fire-and-forget: failures are logged but never block the user flow.
// ─────────────────────────────────────────────────────────────────────────────

export type PetaEmailType = 'welcome' | 'payout_request' | 'payout_paid' | 'task_approved' | 'general';

export async function sendPetaEmail(opts: {
  to: string;
  subject: string;
  body: string;
  type?: PetaEmailType;
  link?: string;
  previewText?: string;
}) {
  try {
    const { data, error } = await supabase.functions.invoke('send-peta-email', {
      body: {
        to: opts.to,
        subject: opts.subject,
        body: opts.body,
        type: opts.type,
        link: opts.link,
        preview_text: opts.previewText,
      },
    });
    if (error) {
      console.error('send-peta-email failed:', error);
    }
    return { data, error };
  } catch (e) {
    console.error('send-peta-email exception:', e);
    return { data: null, error: e };
  }
}

export async function sendWelcomeEmail(to: string, fullName: string) {
  return sendPetaEmail({
    to,
    subject: 'Selamat datang di PeTa Army 🎉',
    type: 'welcome',
    body: `Halo <b>${fullName}</b>,<br><br>Selamat datang di PeTa — tempat ngumpulin cuan dari tugas-tugas ringan di internet.<br><br>Langkah selanjutnya: selesaikan onboarding 5 menit, klaim bonus Rp50K, dan mulai kerjain task pertama kamu.`,
    link: 'https://penghasilantambahan.com/onboarding',
    previewText: 'Selamat datang di PeTa! Mulai onboarding dan klaim bonus Rp50K.',
  });
}

export async function sendPayoutRequestEmail(to: string, fullName: string, amount: number) {
  return sendPetaEmail({
    to,
    subject: 'Payout request diterima ⏳',
    type: 'payout_request',
    body: `Halo <b>${fullName}</b>,<br><br>Kami sudah terima request payout kamu sebesar <b>Rp${amount.toLocaleString('id-ID')}</b>.<br><br>Admin akan memproses transfer maksimal 24 jam kerja ke metode yang kamu pilih saat request. Cek status payout di halaman Earnings.`,
    link: 'https://penghasilantambahan.com/earnings',
    previewText: `Request payout Rp${amount.toLocaleString('id-ID')} diterima. Proses max 24 jam.`,
  });
}

export async function sendPayoutPaidEmail(
  to: string,
  fullName: string,
  amount: number,
  provider?: string,
  accountNumber?: string,
  accountHolderName?: string,
) {
  const destination = provider
    ? `${provider}${accountNumber ? ` — ${accountNumber}` : ''}${accountHolderName ? ` atas nama ${accountHolderName}` : ''}`
    : 'rekening yang terdaftar';

  return sendPetaEmail({
    to,
    subject: 'Payout sudah ditransfer! ✅',
    type: 'payout_paid',
    body: `Halo <b>${fullName}</b>,<br><br>Payout kamu sebesar <b>Rp${amount.toLocaleString('id-ID')}</b> sudah ditransfer ke <b>${destination}</b>.<br><br>Cek mutasi rekening/e-wallet kamu. Kalau ada kendala, hubungi admin via WhatsApp.`,
    link: 'https://penghasilantambahan.com/earnings',
    previewText: `Payout Rp${amount.toLocaleString('id-ID')} sudah ditransfer. Cek rekening/e-wallet kamu!`,
  });
}

export async function sendTaskApprovedEmail(to: string, fullName: string, taskTitle: string, reward: number) {
  return sendPetaEmail({
    to,
    subject: 'Task approved — reward masuk saldo! 🎉',
    type: 'task_approved',
    body: `Halo <b>${fullName}</b>,<br><br>Task kamu <b>"${taskTitle}"</b> sudah di-approve admin. Reward <b>Rp${reward.toLocaleString('id-ID')}</b> otomatis masuk saldo.<br><br>Langsung cek saldo atau tarik kapan aja tanpa minimum.`,
    link: 'https://penghasilantambahan.com/earnings',
    previewText: `Task "${taskTitle}" approved! Rp${reward.toLocaleString('id-ID')} masuk saldo.`,
  });
}

// Returns the user's saldo split so the Earnings UI can show the
// new "task cair langsung, bonus tunggu Rp100K dari task" rule
// (server enforces via validate_payout_eligibility).
//   tasks          = approved task rewards               (cashable always)
//   manualAdj      = manual_adjustment credits           (cashable always)
//   bonus          = signup_bonus + referral bonuses     (locked until tasks >= floor)
//   bonusUnlocked  = tasks >= BONUS_UNLOCK_FLOOR
//   cashable       = tasks + manualAdj + (bonus if unlocked)
//   total          = tasks + manualAdj + bonus           (display only)
//
// Back-compat fields kept so older UI doesn't break mid-deploy:
//   earned   = tasks + manualAdj  (was: fromWork + other)
//   fromWork = tasks              (was: tasks + signup_bonus)
//   referral = bonus              (now includes signup_bonus too)
export const BONUS_UNLOCK_FLOOR = 100000;
export const MIN_PAYOUT = 0;

export async function completeOnboarding(): Promise<void> {
  try {
    const { error } = await supabase.rpc('complete_onboarding');
    if (error) console.warn('complete_onboarding error:', error);
  } catch (err) {
    console.warn('complete_onboarding exception:', err);
  }
}

export async function getTotalEarnings(_userId: string): Promise<{
  tasks: number;
  manualAdj: number;
  signupBonus: number;     // signup_bonus only
  referralBonus: number;   // referral_bonus_referrer + _referee
  bonus: number;           // signupBonus + referralBonus combined
  bonusUnlocked: boolean;
  cashable: number;
  total: number;
  // Back-compat
  earned: number;
  referral: number;
  fromWork: number;
  // Reddit Army breakdown (added 2026-07-30)
  redditArmyPhase1Instant?: number;
  redditArmyDailyCredited?: number;
  redditArmyHoldReleased?: number;
  redditArmyRetentionHeld?: number;
  redditArmyPendingCashable?: number;
}> {
  // SECURITY DEFINER RPC: returns the same shape but runs server-side so it
  // does not depend on task_assignments RLS or on user_id being non-NULL.
  // The userId argument is kept for backwards-compat callers; the RPC reads
  // auth.uid() for authorization.
  const { data, error } = await supabase.rpc('get_user_earnings');
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data as {
    tasks: number;
    manualAdj: number;
    signupBonus: number;
    referralBonus: number;
    bonus: number;
    bonusUnlocked: boolean;
    cashable: number;
    total: number;
    earned: number;
    referral: number;
    fromWork: number;
    redditArmyPhase1Instant?: number;
    redditArmyDailyCredited?: number;
    redditArmyHoldReleased?: number;
    redditArmyRetentionHeld?: number;
    redditArmyPendingCashable?: number;
  };
}

// Admin-only: attach the correct owner to a broken assignment whose user_id
// is NULL (legacy forum_comment rows created before the 2026-07-14 fix).
export async function adminRepairAssignmentUserId(assignmentId: string, userId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_repair_assignment_user_id', {
    p_assignment_id: assignmentId,
    p_user_id: userId,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// Mask a name for privacy: "Ahmad" -> "A****", "Ahmad Rifki" -> "A**** R."
function maskName(name?: string | null) {
  if (!name) return 'PeTa Army';
  const parts = name.trim().split(/\s+/);
  const first = parts[0] || 'PeTa Army';
  const masked = first.length <= 1 ? first : first[0] + '*'.repeat(Math.max(2, first.length - 1));
  if (parts[1]) return `${masked} ${parts[1][0].toUpperCase()}.`;
  return masked;
}

const relativeTime = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'baru saja';
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
};

export type CommunityEvent = {
  kind: 'signup' | 'payout' | 'referral';
  who: string;       // masked
  amount?: number;
  at: string;        // ISO
  rel: string;       // relative time string
};

// Onboarding step keys recognised by the SECURITY DEFINER RPC
export type OnboardingStep =
  | 'signup' | 'wa_group' | 'warp' | 'reddit_account' | 'reddit_url';

// Server-side credit claim. Amounts/descriptions are fixed in the RPC, so the
// client can't tamper. Idempotent on the server side too.
export async function claimOnboardingBonus(step: OnboardingStep) {
  const { error } = await supabase.rpc('claim_onboarding_bonus', { p_step: step });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// Highest karma across all reddit accounts for a user. Used by Reddit Army
// progress bar without re-hitting reddit.com. Also surfaces status_flag so
// Tasks/Earnings/Account pages can show a "your Reddit account got banned —
// fix it" banner without re-running the sync.
export async function getMaxRedditKarma(userId: string): Promise<{
  karma: number;
  level: number;
  accountAgeDays: number;
  username: string | null;
  accountId: string | null;
  pendingKarma: number | null;
  pendingSubmittedAt: string | null;
  statusFlag: RedditStatusFlag;
  flaggedAt: string | null;
  hasFlaggedAccount: boolean;
}> {
  const { data, error } = await supabase
    .from('reddit_accounts')
    .select('id, username, karma, level, account_age_days, pending_karma, pending_karma_submitted_at, status_flag, flagged_at')
    .eq('user_id', userId)
    .order('karma', { ascending: false });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  const rows = (data || []) as Array<{
    id: string; username: string; karma: number; level: number; account_age_days: number;
    pending_karma: number | null; pending_karma_submitted_at: string | null;
    status_flag: RedditStatusFlag; flagged_at: string | null;
  }>;
  if (rows.length === 0) {
    return {
      karma: 0, level: 0, accountAgeDays: 0,
      username: null, accountId: null,
      pendingKarma: null, pendingSubmittedAt: null,
      statusFlag: 'unknown', flaggedAt: null,
      hasFlaggedAccount: false,
    };
  }
  const top = rows[0];
  const hasFlaggedAccount = rows.some(
    (r) => r.status_flag === 'suspended' || r.status_flag === 'not_found'
  );
  return {
    karma: top.karma || 0,
    level: top.level || 0,
    accountAgeDays: top.account_age_days || 0,
    username: top.username,
    accountId: top.id,
    pendingKarma: top.pending_karma ?? null,
    pendingSubmittedAt: top.pending_karma_submitted_at ?? null,
    statusFlag: (top.status_flag || 'unknown') as RedditStatusFlag,
    flaggedAt: top.flagged_at,
    hasFlaggedAccount,
  };
}

export async function getCommunityStats() {
  const [armyCount, paidPayouts] = await Promise.all([
    supabase.from('users').select('id', { count: 'exact', head: true }).in('role', ['army', 'hero_army']).eq('is_active', true),
    supabase.from('payouts').select('amount').eq('status', 'paid'),
  ]);
  const totalMembers = armyCount.count || 0;
  const totalPaid = (paidPayouts.data || []).reduce((s: number, p: any) => s + (p.amount || 0), 0);
  return { totalMembers, totalPaid };
}

// Referral analytics — clicks/signups/conversion-rate per user.
// trackReferralClick fires on Landing.tsx when ?ref=<code> is present.
// Dedup is enforced server-side per (ref_code, visitor_session) so a user
// reloading their own preview doesn't inflate the counter.
export async function trackReferralClick(refCode: string) {
  if (!refCode || refCode.length < 4) return;
  const SESSION_KEY = 'peta_visitor_session';
  let session = '';
  try {
    session = localStorage.getItem(SESSION_KEY) || '';
    if (!session) {
      session = (crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      localStorage.setItem(SESSION_KEY, session);
    }
  } catch { /* private mode etc — fall back to noop session */ }

  // Fire and forget — don't block UI on click tracking.
  try {
    await supabase.rpc('track_referral_click', {
      p_ref_code: refCode,
      p_session: session,
      p_user_agent: navigator.userAgent.slice(0, 500),
    });
  } catch {
    // tracking failure is non-fatal
  }
}

export async function getReferralAnalytics(userId: string) {
  const { data, error } = await supabase.rpc('get_referral_analytics', { p_user_id: userId });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data as {
    totalClicks: number;
    uniqueClicks: number;
    signups: number;
    totalEarned: number;
    conversionRate: number;
  };
}

export async function adminGetReferralLeaderboard(limit = 20) {
  const { data, error } = await supabase.rpc('admin_get_referral_leaderboard', { p_limit: limit });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data as Array<{
    user_id: string;
    email: string;
    full_name: string;
    ref_code: string;
    total_clicks: number;
    unique_clicks: number;
    signups: number;
    total_earned: number;
    conversion_rate: number;
  }>) || [];
}

// Founding-cohort scarcity: max 100 founding members. Returns real count
// from DB via SECURITY DEFINER RPC so anon visitors can see it (RLS on
// public.users blocks anon reads, so a direct select returns 0).
export const FOUNDING_LIMIT = 100;
export async function getFoundingMembers() {
  const { data, error } = await supabase.rpc('get_founding_members_count');
  if (error) {
    // Fallback to direct count if RPC missing (e.g. before migration applied).
    // RLS will return 0 for anon, but at least the call won't throw.
    return { count: 0, max: FOUNDING_LIMIT, slotsLeft: FOUNDING_LIMIT, isFull: false, percent: 0 };
  }
  return data as {
    count: number;
    max: number;
    slotsLeft: number;
    isFull: boolean;
    percent: number;
  };
}

export async function getCommunityFeed(limit = 12): Promise<CommunityEvent[]> {
  const { data: rpcRows, error } = await supabase.rpc('get_public_community_feed', { p_limit: limit });
  if (!error && Array.isArray(rpcRows) && rpcRows.length > 0) {
    return rpcRows.map((r: any) => ({
      kind: r.kind,
      who: r.who,
      amount: r.amount || undefined,
      at: r.created_at,
      rel: relativeTime(r.created_at),
    }));
  }

  const [signups, payouts, refs] = await Promise.all([
    supabase
      .from('users')
      .select('full_name, email, created_at')
      .in('role', ['army', 'hero_army'])
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase
      .from('payouts')
      .select('amount, paid_at, users(full_name, email)')
      .eq('status', 'paid')
      .not('paid_at', 'is', null)
      .order('paid_at', { ascending: false })
      .limit(limit),
    supabase
      .from('user_credits')
      .select('amount, created_at, users(full_name, email)')
      .eq('source', 'referral_bonus_referrer')
      .order('created_at', { ascending: false })
      .limit(limit),
  ]);

  const events: CommunityEvent[] = [];

  (signups.data || []).forEach((u: any) => {
    events.push({
      kind: 'signup',
      who: maskName(u.full_name || u.email?.split('@')[0]),
      at: u.created_at,
      rel: relativeTime(u.created_at),
    });
  });

  (payouts.data || []).forEach((p: any) => {
    events.push({
      kind: 'payout',
      who: maskName(p.users?.full_name || p.users?.email?.split('@')[0]),
      amount: p.amount,
      at: p.paid_at,
      rel: relativeTime(p.paid_at),
    });
  });

  (refs.data || []).forEach((c: any) => {
    events.push({
      kind: 'referral',
      who: maskName(c.users?.full_name || c.users?.email?.split('@')[0]),
      amount: c.amount,
      at: c.created_at,
      rel: relativeTime(c.created_at),
    });
  });

  // Newest first, capped to limit
  events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return events.slice(0, limit);
}

export async function getReferralStats(userId: string) {
  const { data: profile } = await supabase
    .from('users')
    .select('referral_code')
    .eq('id', userId)
    .single();

  // RLS blocks SELECT on other users' rows, so we use a SECURITY DEFINER RPC.
  const { data: countData } = await supabase.rpc('get_referral_count', { p_user_id: userId });
  const count = (countData as number) ?? 0;

  const { data: bonusRows } = await supabase
    .from('user_credits')
    .select('amount')
    .eq('user_id', userId)
    .in('source', ['referral_bonus_referrer']);

  const totalBonus = (bonusRows || []).reduce((s: number, r: any) => s + r.amount, 0);

  return {
    code: profile?.referral_code as string | undefined,
    invitedCount: count,
    totalBonus,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin broadcast messaging — email + WhatsApp
// ─────────────────────────────────────────────────────────────────────────────

export type BroadcastChannel = 'email' | 'whatsapp';
export type BroadcastSummary = {
  id: string;
  subject: string;
  body: string;
  channels: BroadcastChannel[];
  created_at: string;
  total_targets: number;
  email_sent: number;
  email_failed: number;
  wa_sent: number;
  wa_failed: number;
};

export type BroadcastRecipientStatus = 'pending' | 'sent' | 'failed' | 'skipped' | 'manual_pending';
export type BroadcastRecipient = {
  id: string;
  user_id: string;
  channel: BroadcastChannel;
  email_snapshot: string | null;
  whatsapp_snapshot: string | null;
  status: BroadcastRecipientStatus;
  error: string | null;
  sent_at: string | null;
  full_name: string | null;
};

export async function createBroadcast(
  subject: string,
  body: string,
  channels: BroadcastChannel[] = ['email', 'whatsapp']
): Promise<string> {
  const { data, error } = await supabase.rpc('admin_create_broadcast', {
    p_subject: subject,
    p_body: body,
    p_channels: channels,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data as string;
}

export async function listBroadcasts(limit = 50): Promise<BroadcastSummary[]> {
  const { data, error } = await supabase.rpc('admin_list_broadcasts', { p_limit: limit });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as BroadcastSummary[];
}

export async function getBroadcastRecipients(broadcastId: string): Promise<BroadcastRecipient[]> {
  const { data, error } = await supabase.rpc('admin_broadcast_recipients', { p_broadcast_id: broadcastId });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as BroadcastRecipient[];
}

export async function markRecipientSent(recipientId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_mark_recipient_sent', { p_recipient_id: recipientId });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// Trigger the actual email send via edge function. Returns counts + whether
// Resend is configured (so the UI can prompt admin to set it up if not).
export async function sendBroadcastEmails(broadcastId: string): Promise<{
  success: boolean;
  sent: number;
  failed: number;
  skipped: number;
  resend_configured: boolean;
}> {
  const { data, error } = await supabase.functions.invoke('send-broadcast-emails', {
    body: { broadcast_id: broadcastId },
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

// Trigger WhatsApp blast via Fonnte gateway (background, no popups).
// Falls back gracefully with status='not_configured' if FONNTE_TOKEN unset.
// `stripUrls` switches the edge fn into Fonnte-Free-Plan-safe mode (URLs in
// the body are replaced with "(cek di email atau buka app PeTa)" so the
// message doesn't hit Fonnte's "invalid message request on free package"
// reject for links).
export async function sendBroadcastWhatsapp(
  broadcastId: string,
  opts: { stripUrls?: boolean } = {},
): Promise<{
  sent: number;
  failed: number;
  status: 'done' | 'not_configured' | 'no_recipients';
  message?: string;
  errors?: string[];
  free_package_blocked?: number;
  hint?: string;
}> {
  const { data, error } = await supabase.functions.invoke('send-broadcast-whatsapp', {
    body: { broadcast_id: broadcastId, strip_urls: !!opts.stripUrls },
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

// Diagnostic: fetch Fonnte device + plan/quota so the admin can see if the
// WhatsApp gateway is connected, what plan tier is active (Free vs Personal),
// and how much daily quota is left.
export async function getFonnteDeviceStatus(): Promise<{
  ok: boolean;
  device?: any;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke('send-broadcast-whatsapp', {
    body: { diag: true },
  });
  if (error) return { ok: false, error: error.message || String(error) };
  return data;
}

// On-demand retry for stale pending WhatsApp recipients. Reuses the same
// retry edge fn that pg_cron pings every 5 minutes — admin can trigger
// manually for impatient retries. Defaults to "any pending older than 1 min"
// when the admin clicks; cron uses 5 min.
export async function retryPendingWhatsapp(opts: { olderThanMinutes?: number } = {}): Promise<{
  ok: boolean;
  retried: number;
  sent: number;
  failed: number;
  skipped: number;
  fonnte_plan?: 'free' | 'paid';
  errors?: string[];
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke('retry-pending-whatsapp', {
    body: { olderThanMinutes: opts.olderThanMinutes ?? 1, limit: 100 },
  });
  if (error) return { ok: false, retried: 0, sent: 0, failed: 0, skipped: 0, error: error.message || String(error) };
  return data;
}

// Build a wa.me deeplink for a single recipient. Normalizes Indonesian
// numbers (08… → 628…) and URL-encodes the message body.
export function buildWhatsappLink(phone: string, message: string): string {
  let p = (phone || '').replace(/[^0-9]/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  // Most Indo numbers should start with 62 after normalization
  return `https://wa.me/${p}?text=${encodeURIComponent(message)}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Straight Ltd order → PeTa task sync (admin-only)
// ─────────────────────────────────────────────────────────────────────────────

export type PendingRedditOrder = {
  id: number;
  status: string;
  subreddit: string | null;
  thread_url: string;
  target_type: 'upvote' | 'comment' | 'thread';
  requested_upvotes: number;
  notes: string | null;
  created_at: string;
  client_email: string | null;
};

export async function listPendingRedditOrders(): Promise<PendingRedditOrder[]> {
  const { data, error } = await supabase.rpc('admin_list_pending_reddit_orders');
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as PendingRedditOrder[];
}

export async function importRedditOrder(opts: {
  orderId: number;
  rewardAmount?: number;
  minLevel?: number;
  titleOverride?: string;
}): Promise<{ task_id: string; order_id: number; task_type: string }> {
  const { data, error } = await supabase.rpc('admin_import_reddit_order', {
    p_order_id: opts.orderId,
    p_reward_amount: opts.rewardAmount ?? null,
    p_min_level: opts.minLevel ?? 0,
    p_title_override: opts.titleOverride ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export type TaskCategory =
  | 'reddit_upvote'
  | 'reddit_comment'
  | 'reddit_post_thread'
  | 'forum_comment'
  | 'youtube_upload'
  | 'preferred_source'
  | 'linkedin_like'
  | 'linkedin_follow'
  | 'linkedin_comment'
  | 'trustpilot_review'
  | 'google_maps_review'
  | 'quora_upvote'
  | 'yelp_review'
  | 'clutch_review'
  | 'clutch_review_english'
  | 'facebook_group_comment'
  | 'avvo_review'
  | 'avvo_comment'
  | 'facebook_page_review';
export type TaskStatus = 'draft' | 'active' | 'paused' | 'completed';

export type AdminTaskUpdate = {
  taskId: string;
  title?: string;
  description?: string;
  brief?: string;
  post_to_wa_group?: boolean;
  wa_group_draft?: string | null;
  target_url?: string;
  task_category?: TaskCategory;
  reward_amount?: number;
  max_assignments?: number;
  per_account_limit?: number;
  min_karma?: number;
  min_account_age_days?: number;
  start_at?: string | null;
  end_at?: string | null;
  status?: TaskStatus;
};

export async function adminUpdateTask(u: AdminTaskUpdate): Promise<string> {
  const { data, error } = await supabase.rpc('admin_update_task', {
    p_task_id: u.taskId,
    p_title: u.title ?? null,
    p_description: u.description ?? null,
    p_brief: u.brief ?? null,
    p_post_to_wa_group: u.post_to_wa_group ?? null,
    p_wa_group_draft: u.wa_group_draft ?? null,
    p_target_url: u.target_url ?? null,
    p_task_category: u.task_category ?? null,
    p_reward_amount: u.reward_amount ?? null,
    p_max_assignments: u.max_assignments ?? null,
    p_per_account_limit: u.per_account_limit ?? null,
    p_min_karma: u.min_karma ?? null,
    p_min_account_age_days: u.min_account_age_days ?? null,
    p_start_at: u.start_at ?? null,
    p_end_at: u.end_at ?? null,
    p_status: u.status ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data as string;
}

export type AdminCreateTaskInput = {
  title: string;
  description: string;
  brief: string;
  target_url: string;
  task_category: TaskCategory;
  reward_amount: number;
  max_assignments: number;
  per_account_limit: number;
  min_karma?: number;
  min_account_age_days?: number;
  start_at?: string | null;
  end_at?: string | null;
  post_to_wa_group?: boolean;
  wa_group_draft?: string | null;
  status?: TaskStatus;
};

export async function adminCreateTask(u: AdminCreateTaskInput) {
  const { data, error } = await supabase.rpc('admin_create_task', {
    p_title: u.title,
    p_description: u.description,
    p_brief: u.brief,
    p_target_url: u.target_url,
    p_task_category: u.task_category,
    p_reward_amount: u.reward_amount,
    p_max_assignments: u.max_assignments,
    p_per_account_limit: u.per_account_limit,
    p_min_karma: u.min_karma ?? 0,
    p_min_account_age_days: u.min_account_age_days ?? 0,
    p_start_at: u.start_at ?? null,
    p_end_at: u.end_at ?? null,
    p_post_to_wa_group: u.post_to_wa_group ?? false,
    p_wa_group_draft: u.wa_group_draft ?? null,
    p_status: u.status ?? 'draft',
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function adminApproveAssignment(assignmentId: string): Promise<void> {
  // v3: bypass supabase.rpc() stale-schema / body-stripping issues by calling
  // the PostgREST endpoint directly with the current session token.
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) {
    throw new Error('Sesi admin tidak aktif. Coba logout dan login ulang.');
  }
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/admin_approve_assignment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${sessionData.session.access_token}`,
    },
    body: JSON.stringify({ p_assignment_id: assignmentId }),
  });
  if (!res.ok) {
    let message = `Gagal approve (${res.status})`;
    try {
      const err = await res.json();
      message = err.message || message;
    } catch {}
    throw new Error(message);
  }
}

export async function adminMarkPayoutPaid(payoutId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_mark_payout_paid', {
    p_payout_id: payoutId,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

export async function adminCancelPayout(payoutId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_cancel_payout', {
    p_payout_id: payoutId,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

export async function adminUpdateTaskStatus(taskId: string, status: 'draft' | 'active' | 'paused' | 'completed'): Promise<void> {
  const { error } = await supabase.rpc('admin_update_task_status', {
    p_task_id: taskId,
    p_status: status,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

export async function adminDeleteTask(taskId: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  const { data, error } = await supabase.rpc('admin_delete_task', { p_task_id: taskId });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data;
}

export async function adminReviewTaskEligibility(
  taskId: string,
  decision: 'approved' | 'revision' | 'rejected',
  reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('admin_review_task_eligibility', {
    p_task_id: taskId,
    p_decision: decision,
    p_reason: reason ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

export async function adminReviewAssignmentVisibility(
  assignmentId: string,
  visibility: 'visible' | 'not_visible' | 'unknown',
  reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('admin_review_assignment_visibility', {
    p_assignment_id: assignmentId,
    p_visibility: visibility,
    p_reason: reason ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// Army-side: list tasks this user can actually do right now (filtered server-side).
export type EligibleTask = {
  id: string;
  task_code?: string | null;
  title: string;
  description: string;
  brief: string | null;
  target_url: string;
  task_type: 'comment' | 'upvote' | 'upload';
  task_category: TaskCategory;
  reward_amount: number;
  max_assignments: number;
  current_assignments: number;
  min_karma: number;
  min_account_age_days: number;
  per_account_limit: number;
  status: string;
  start_at: string | null;
  end_at: string | null;
  created_at: string;
  can_do_with_account_id: string | null;
  url_status?: string | null;
  url_check_error?: string | null;
};

export async function listEligibleTasksForUser(): Promise<EligibleTask[]> {
  const { data, error } = await supabase.rpc('list_eligible_tasks_for_user');
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as EligibleTask[];
}

// Army-side: own task assignments awaiting approval / rejected. Used by
// Tasks.tsx to surface "still being reviewed" + "rejected — try again"
// rows so users always know where their work stands.
export type MyAssignmentRow = {
  id: string;
  task_id: string;
  task_code?: string | null;
  status: 'submitted' | 'rejected' | 'in_progress' | 'approved';
  admin_notes: string | null;
  can_retry: boolean;
  proof_url: string | null;
  draft_comment: string | null;
  created_at: string;
  updated_at: string;
  task_title: string;
  task_category: TaskCategory;
  task_reward: number;
  task_target_url: string | null;
};

export async function getMyPendingAssignments(): Promise<MyAssignmentRow[]> {
  const { data, error } = await supabase.rpc('get_my_pending_assignments');
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as MyAssignmentRow[];
}

export type TaskHistoryRow = {
  id: string;
  assignment_id: string;
  task_id: string;
  task_code?: string | null;
  status: 'approved' | 'rejected' | 'reverted';
  admin_notes: string | null;
  can_retry: boolean;
  proof_url: string | null;
  submitted_url?: string | null;
  submitted_username?: string | null;
  proof_image_url?: string | null;
  proof_media?: Array<{ type?: string; url?: string }> | null;
  draft_comment: string | null;
  user_note?: string | null;
  event_at: string;
  task_title: string;
  task_category: TaskCategory;
  task_reward: number;
  task_target_url: string | null;
};

export async function getMyTaskHistory(): Promise<TaskHistoryRow[]> {
  const { data, error } = await supabase.rpc('get_my_task_history');
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as TaskHistoryRow[];
}

// Reset a rejected assignment back to in_progress so the user can re-upload
// proof. The immutable history table keeps the original rejection event.
export async function retryRejectedAssignment(assignmentId: string): Promise<void> {
  const { error } = await supabase.rpc('retry_rejected_assignment', { p_assignment_id: assignmentId });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// Admin: reject WITH reason + retry flag. allow_retry=true (default) lets
// the army member re-upload proof. false = final reject, no retry.
export async function adminRejectAssignment(assignmentId: string, reason: string, allowRetry = true): Promise<void> {
  const { error } = await supabase.rpc('admin_reject_assignment', {
    p_assignment_id: assignmentId,
    p_reason: reason,
    p_can_retry: allowRetry,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// Admin: cancel an in_progress assignment and immediately free the slot
export async function adminCancelInProgressAssignment(assignmentId: string, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('admin_cancel_in_progress_assignment', {
    p_assignment_id: assignmentId,
    p_reason: reason || 'Dibatalkan admin: pengerjaan idle / dilepas kembali ke antrean',
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// Admin: revert an approved or rejected assignment back to submitted.
// Approved → reverses the user_credits reward (negative row), decrements task slots.
// Rejected → no balance change, just resets status.
export async function adminRevertAssignment(assignmentId: string, reason: string): Promise<void> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) {
    throw new Error('Sesi admin tidak aktif. Coba logout dan login ulang.');
  }
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/admin_revert_assignment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${sessionData.session.access_token}`,
    },
    body: JSON.stringify({ p_assignment_id: assignmentId, p_reason: reason }),
  });
  if (!res.ok) {
    let message = `Gagal revert (${res.status})`;
    try {
      const err = await res.json();
      message = err.message || message;
    } catch {}
    throw new Error(message);
  }
}

// Delete a broadcast (admin only). Cascade deletes recipients.
export async function deleteBroadcast(broadcastId: string): Promise<void> {
  const { error } = await supabase.from('broadcasts').delete().eq('id', broadcastId);
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// ============================================================
// ADMIN INBOX — unified email + WhatsApp conversations.
//
// Inbound: webhooks (Fonnte for WA, email forwarder for SMTP) insert into
// inbox_messages via service_role. Frontend just reads.
// Outbound: admin types reply → admin_send_inbox_reply RPC inserts a
// pending row → frontend invokes inbox-send-reply edge fn → fn dispatches
// via Spacemail SMTP (email) or Fonnte (WA) and marks status=sent/failed.
// ============================================================
export type InboxChannel = 'email' | 'whatsapp';
export type InboxDirection = 'inbound' | 'outbound';
export type InboxDeliveryStatus = 'pending' | 'sent' | 'delivered' | 'failed';

export type InboxThreadRow = {
  id: string;
  channel: InboxChannel;
  participant_email: string | null;
  participant_phone: string | null;
  participant_name: string | null;
  user_id: string | null;
  subject: string | null;
  last_message_at: string;
  last_message_preview: string | null;
  last_message_direction: InboxDirection | null;
  unread_count: number;
  is_archived: boolean;
  matched_user_name: string | null;
};

export type InboxMessageRow = {
  id: string;
  direction: InboxDirection;
  body: string;
  subject: string | null;
  external_message_id: string | null;
  delivery_status: InboxDeliveryStatus;
  delivery_error: string | null;
  created_at: string;
  sent_by_name: string | null;
};

export async function listInboxThreads(opts?: { channel?: InboxChannel; includeArchived?: boolean; limit?: number; }): Promise<InboxThreadRow[]> {
  const { data, error } = await supabase.rpc('admin_list_inbox_threads', {
    p_limit: opts?.limit ?? 100,
    p_channel: opts?.channel ?? null,
    p_include_archived: opts?.includeArchived ?? false,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as InboxThreadRow[];
}

export async function getThreadMessages(threadId: string): Promise<InboxMessageRow[]> {
  const { data, error } = await supabase.rpc('admin_get_thread_messages', { p_thread_id: threadId });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as InboxMessageRow[];
}

export async function sendInboxReply(threadId: string, body: string, subject?: string): Promise<{ messageId: string; sendResult: any; }> {
  // Step 1 — queue the message in DB
  const { data: messageId, error } = await supabase.rpc('admin_send_inbox_reply', {
    p_thread_id: threadId,
    p_body: body,
    p_subject: subject ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');

  // Step 2 — kick off the edge function to actually dispatch via SMTP/Fonnte
  const { data: sendResult, error: invokeErr } = await supabase.functions.invoke('inbox-send-reply', {
    body: { message_id: messageId },
  });
  if (invokeErr) {
    // The DB row remains in 'pending' — admin can retry. Surface the error.
    throw new Error(invokeErr.message || 'send failed');
  }
  return { messageId: messageId as string, sendResult };
}

export async function createInboxThread(opts: {
  channel: InboxChannel;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  subject?: string | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc('admin_create_inbox_thread', {
    p_channel: opts.channel,
    p_email: opts.email ?? null,
    p_phone: opts.phone ?? null,
    p_name: opts.name ?? null,
    p_subject: opts.subject ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data as string;
}

export async function archiveInboxThread(threadId: string, archived = true): Promise<void> {
  const { error } = await supabase.rpc('admin_archive_inbox_thread', {
    p_thread_id: threadId,
    p_archived: archived,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

export async function logInboundMessage(opts: {
  channel: InboxChannel;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  subject?: string | null;
  body: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('admin_log_inbound_message', {
    p_channel: opts.channel,
    p_email: opts.email ?? null,
    p_phone: opts.phone ?? null,
    p_name: opts.name ?? null,
    p_subject: opts.subject ?? null,
    p_body: opts.body,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return data as string;
}

// Poll Spacemail IMAP for new inbound emails and ingest them into the
// inbox. Returns { processed, skipped, errors }. Skipped = bounces / auto
// replies. Called on demand by the admin Inbox UI, and (optionally) on a
// pg_cron schedule for true background polling.
export async function pollInboxEmail(): Promise<{ ok: boolean; processed: number; skipped: number; errors: string[]; error?: string; }> {
  const { data, error } = await supabase.functions.invoke('inbox-poll-email', { body: {} });
  if (error) return { ok: false, processed: 0, skipped: 0, errors: [error.message || String(error)] };
  return { ok: data?.ok ?? false, processed: data?.processed ?? 0, skipped: data?.skipped ?? 0, errors: data?.errors ?? [], error: data?.error };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function extFromMimeType(type: string): string {
  switch (type) {
    case 'image/jpeg': return 'jpg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'image/gif': return 'gif';
    case 'image/heic': return 'heic';
    case 'image/heif': return 'heif';
    default: return 'jpg';
  }
}

function mimeTypeFromExt(ext: string): string {
  switch (ext) {
    case 'jpg':
    case 'jpeg': return 'image/jpeg';
    case 'png': return 'image/png';
    case 'webp': return 'image/webp';
    case 'gif': return 'image/gif';
    case 'heic': return 'image/heic';
    case 'heif': return 'image/heif';
    default: return 'image/jpeg';
  }
}

// Upload a task-proof screenshot to Supabase Storage. Returns public URL.
// File path pattern: <userId>/<taskId>-<timestamp>.<ext>
export async function uploadTaskProofImage(opts: {
  userId: string;
  taskId: string;
  file: File;
}): Promise<string> {
  if (!opts.userId || !UUID_REGEX.test(opts.userId)) {
    throw new Error('Sesi user tidak valid. Coba refresh halaman dan login ulang.');
  }
  if (!opts.taskId || !UUID_REGEX.test(opts.taskId)) {
    throw new Error('Task ID tidak valid. Coba kembali ke daftar task.');
  }

  const validExts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'];
  let ext = (opts.file.name.split('.').pop() || '').toLowerCase();
  if (!ext || !validExts.includes(ext)) {
    // Camera captures sometimes arrive with no useful name/extension.
    // Fall back to the MIME type, and ultimately default to jpg.
    ext = extFromMimeType(opts.file.type || '');
  }

  const path = `${opts.userId}/${opts.taskId}-${Date.now()}.${ext}`;
  const contentType = opts.file.type || mimeTypeFromExt(ext);

  const { error } = await supabase.storage.from('task-proofs').upload(path, opts.file, {
    cacheControl: '3600',
    upsert: false,
    contentType,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  const { data: publicUrl } = supabase.storage.from('task-proofs').getPublicUrl(path);
  return publicUrl.publicUrl;
}

// Google Maps review orders: fetch the client photo bound to the caller's
// active assignment (SECURITY DEFINER RPC; see migration 20261120000000).
export async function getMyReviewImage(taskId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('fn_get_my_review_image', { p_task_id: taskId });
  if (error) {
    console.warn('getMyReviewImage failed:', error);
    return null;
  }
  return (data as string | null) || null;
}

export async function getReviewImageSignedUrl(storagePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('review-images').createSignedUrl(storagePath, 60 * 60);
  if (error) {
    console.warn('getReviewImageSignedUrl failed:', error);
    return null;
  }
  return data?.signedUrl || null;
}

export interface TaskSlotAssetSummary {
  total_drafts: number;
  available_drafts: number;
  total_images: number;
  available_images: number;
  has_paired_images: boolean;
  is_per_slot_allocation: boolean;
  my_assignment_has_image: boolean;
}

export async function getTaskSlotAssetSummary(taskId: string): Promise<TaskSlotAssetSummary | null> {
  const { data, error } = await supabase.rpc('fn_get_task_slot_asset_summary', { p_task_id: taskId });
  if (error) {
    console.warn('getTaskSlotAssetSummary failed:', error);
    return null;
  }
  return (data as TaskSlotAssetSummary | null) || null;
}

export interface AdminTaskSlotDraft {
  id: string;
  draft_index: number;
  comment_text: string;
  assignment_id: string | null;
  is_assigned: boolean;
}

export interface AdminTaskSlotImage {
  id: string;
  image_index: number;
  draft_index: number | null;
  storage_path: string;
  assignment_id: string | null;
  is_assigned: boolean;
  signedUrl: string | null;
}

export interface AdminTaskSlotAssets {
  drafts: AdminTaskSlotDraft[];
  images: AdminTaskSlotImage[];
}

export async function adminGetTaskSlotAssets(orderId: number): Promise<AdminTaskSlotAssets> {
  const { data, error } = await supabase.rpc('admin_get_task_slot_assets', { p_order_id: orderId });
  if (error || !data) {
    if (error) console.warn('adminGetTaskSlotAssets failed:', error);
    return { drafts: [], images: [] };
  }
  const raw = data as {
    drafts?: AdminTaskSlotDraft[];
    images?: Array<Omit<AdminTaskSlotImage, 'signedUrl'>>;
  };
  const rawImages = raw.images || [];
  const images: AdminTaskSlotImage[] = await Promise.all(
    rawImages.map(async (img) => ({
      ...img,
      signedUrl: await getReviewImageSignedUrl(img.storage_path),
    })),
  );
  return {
    drafts: raw.drafts || [],
    images,
  };
}

export async function downloadReviewImageFile(
  storagePath: string,
  signedUrl?: string | null,
  filenamePrefix = 'google-maps-review-foto',
): Promise<'downloaded' | 'opened'> {
  let blob: Blob | null = null;
  try {
    const { data, error } = await supabase.storage.from('review-images').download(storagePath);
    if (!error && data) {
      blob = data;
    }
  } catch {
    // Fall back to signed URL fetch below.
  }

  const resolvedUrl = signedUrl || (blob ? null : await getReviewImageSignedUrl(storagePath));
  if (!blob && resolvedUrl) {
    try {
      const resp = await fetch(resolvedUrl);
      if (resp.ok) {
        blob = await resp.blob();
      }
    } catch {
      // Fall back to opening signed URL in a new tab below.
    }
  }

  if (blob) {
    const ext = storagePath.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'jpg';
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `${filenamePrefix}.${ext}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    return 'downloaded';
  }

  if (resolvedUrl) {
    window.open(resolvedUrl, '_blank', 'noopener,noreferrer');
    return 'opened';
  }

  throw new Error('Gagal mengunduh foto review');
}

export async function getReviewImagesByAssignmentIds(
  assignmentIds: string[],
): Promise<Record<string, { url: string; imageIndex: number }>> {
  const uniqueIds = Array.from(new Set(assignmentIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const { data, error } = await supabase
    .from('reddit_order_review_images')
    .select('assignment_id, image_index, storage_path')
    .in('assignment_id', uniqueIds);

  if (error || !data) return {};

  const result: Record<string, { url: string; imageIndex: number }> = {};
  await Promise.all(
    (data as Array<{ assignment_id: string | null; image_index: number; storage_path: string }>).map(async (row) => {
      if (!row.assignment_id) return;
      const url = await getReviewImageSignedUrl(row.storage_path);
      if (url) {
        result[row.assignment_id] = { url, imageIndex: row.image_index };
      }
    }),
  );
  return result;
}

// Send a TEST broadcast to a single recipient (typically the admin themselves)
// before blasting to the full audience. Returns whether the email actually
// went out via Resend.
export async function sendTestBroadcast(opts: {
  subject: string;
  body: string;
  channels: BroadcastChannel[];
  testEmail?: string | null;
  testWhatsapp?: string | null;
}): Promise<{
  broadcast_id: string;
  email_test?: { sent: boolean; error?: string };
  whatsapp_test?: { sent: boolean; error?: string; link?: string };
}> {
  const { data, error } = await supabase.rpc('admin_send_test_broadcast', {
    p_subject: opts.subject,
    p_body: opts.body,
    p_channels: opts.channels,
    p_test_email: opts.testEmail ?? null,
    p_test_whatsapp: opts.testWhatsapp ?? null,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  const broadcastId = data as string;
  const out: any = { broadcast_id: broadcastId };

  if (opts.channels.includes('email')) {
    try {
      const res = await sendBroadcastEmails(broadcastId);
      out.email_test = {
        sent: res.sent > 0,
        error: res.failed > 0 ? `${res.failed} failed` : (res.sent === 0 ? 'no_provider' : undefined),
      };
    } catch (e: any) {
      out.email_test = { sent: false, error: e.message || String(e) };
    }
  }

  if (opts.channels.includes('whatsapp')) {
    try {
      const res = await sendBroadcastWhatsapp(broadcastId);
      out.whatsapp_test = {
        sent: res.sent > 0,
        error: res.status === 'not_configured'
          ? 'FONNTE_TOKEN belum di-setup'
          : (res.failed > 0 ? `${res.failed} failed` : undefined),
      };
    } catch (e: any) {
      out.whatsapp_test = { sent: false, error: e.message || String(e) };
    }
    if (opts.testWhatsapp) {
      const message = `*${opts.subject}*\n\n${opts.body}`;
      out.whatsapp_test.link = buildWhatsappLink(opts.testWhatsapp, message);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp Password Reset (Fonnte)
// ─────────────────────────────────────────────────────────────────────────────

export async function sendWaPasswordReset(whatsapp: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke('send-wa-password-reset', {
    body: {
      whatsapp,
      base_url: typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com',
    },
  });
  if (error) return { ok: false, error: error.message || String(error) };
  return data || { ok: false, error: 'unknown_error' };
}

// ============================================================
// REDDIT ARMY PROGRAM
// API client for the gamified 2-phase Reddit Army program.
// See docs/superpowers/specs/2026-07-29-reddit-army-gamification-design.md
// ============================================================

export type RedditArmyStatus =
  | 'not_started'
  | 'phase1_active'
  | 'phase1_complete'
  | 'phase2_active'
  | 'resigning'
  | 'resigned'
  | 'expelled';

export type RedditArmyCohort = 'new_self_register' | 'warmed_purchased';

export type RedditArmyProfile = {
  id: string;
  user_id: string;
  warmed_account_id: string | null;
  program_status: RedditArmyStatus;
  current_challenge_level: number;
  cohort: RedditArmyCohort | null;
  invited_by: string | null;
  invited_at: string | null;
  warmed_account_provided_at: string | null;
  current_level_started_at: string | null;
  phase1_started_at: string | null;
  phase1_completed_at: string | null;
  phase2_started_at: string | null;
  resign_requested_at: string | null;
  resign_effective_at: string | null;
  resign_active_days: number;
  resigned_at: string | null;
  expelled_at: string | null;
  expelled_reason: string | null;
  daily_bonus_rate: number;
  retention_hold_rate: number;
  last_sync_at: string | null;
  last_active_date: string | null;
  notes: string | null;
  created_at?: string;
};

export type ChallengeTaskRow = {
  task_id: string;
  title: string;
  description: string | null;
  brief?: string | null;
  target_url: string | null;
  reward_amount: number;
  target_count?: number;
  level_number: number;
  level_name: string;
  assignment_id: string | null;
  assignment_status: 'in_progress' | 'submitted' | 'approved' | 'rejected' | null;
  proof_image_url?: string | null;
  proof_url?: string | null;
  can_retry: boolean | null;
  level_locked: boolean;
  days_until_unlock: number;
  min_days_at_level: number;
};

export type DailyActivityResult = {
  date: string;
  active: boolean;
  credited: boolean;
  amount: number;
  comments: number;
  posts: number;
  karma_delta: number;
};

export type RedditArmyProfileResult = {
  profile: RedditArmyProfile | null;
  retentionHeld: number;
  pendingCashable: number;
  todayActivity: {
    activity_date: string;
    is_active_day: boolean;
    bonus_credited: boolean;
    credited_amount: number;
    comments_today: number;
    posts_today: number;
    karma_delta: number;
  } | null;
  recentActivities: DailyActivityResult[];
  redditUsername: string | null;
};

/** Read the calling user's Reddit Army profile + summary stats. */
export async function getRedditArmyProfile(): Promise<RedditArmyProfileResult | null> {
  const { data, error } = await supabase.rpc('get_reddit_army_profile');
  if (error) {
    console.error('[getRedditArmyProfile]', error);
    return null;
  }
  if (!data || data.length === 0) return null;
  const row = data[0];
  return {
    profile: row.profile,
    retentionHeld: row.retention_held ?? 0,
    pendingCashable: row.pending_cashable ?? 0,
    todayActivity: row.today_activity,
    recentActivities: Array.isArray(row.recent_activities) ? row.recent_activities : [],
    redditUsername: row.reddit_username ?? null,
  };
}

/**
 * Army activates a pending invitation. For cohort 'new_self_register',
 * the username is required (it's the army's own Reddit account). For
 * 'warmed_purchased', the warmed account is already assigned by admin
 * and the username is ignored.
 */
export async function activateRedditArmyInvitation(
  username?: string
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('activate_reddit_army_invitation', {
    p_username: username ?? null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** List challenge tasks for the user's current level (with assignment status). */
export async function listChallengeTasksForUser(): Promise<ChallengeTaskRow[]> {
  const { data, error } = await supabase.rpc('list_challenge_tasks_for_user');
  if (error) {
    console.error('[listChallengeTasksForUser]', error);
    return [];
  }
  return data ?? [];
}

/** Claim a challenge task slot. */
export async function claimChallengeTask(
  taskId: string,
  redditAccountId: string
): Promise<{ ok: boolean; assignmentId?: string; error?: string }> {
  const { data, error } = await supabase.rpc('claim_challenge_task', {
    p_task_id: taskId,
    p_reddit_account_id: redditAccountId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, assignmentId: data as string };
}

export type ChallengeTaskProgress = {
  task_id: string;
  assignment_id: string | null;
  assignment_status: 'in_progress' | 'submitted' | 'approved' | 'rejected' | null;
  progress_count: number;
  target_count: number;
  progress_complete: boolean;
  can_submit: boolean;
};

/** Get live progress for a challenge task (counts detected Reddit activity). */
export async function getChallengeTaskProgress(taskId: string): Promise<ChallengeTaskProgress | null> {
  const { data, error } = await supabase.rpc('get_challenge_task_progress', {
    p_task_id: taskId,
  });
  if (error) {
    console.error('[getChallengeTaskProgress]', error);
    return null;
  }
  return data as ChallengeTaskProgress;
}

/** Submit a challenge task with mandatory proof (screenshot or profile URL). */
export async function submitChallengeTaskWithProof(
  taskId: string,
  proofUrl?: string,
  proofImageUrl?: string
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('submit_challenge_task_with_proof', {
    p_task_id: taskId,
    p_proof_url: proofUrl ?? null,
    p_proof_image_url: proofImageUrl ?? null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Army requests resignation. Status -> 'resigning', effective_at = NOW + 30 days. */
export async function requestRedditArmyResignation(): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('request_resignation');
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Army cancels an in-progress resignation. */
export async function cancelRedditArmyResignation(): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('cancel_resignation');
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

// ---- Admin ----

export type RedditArmyAdminStats = {
  total_members: number;
  phase1_active: number;
  phase2_active: number;
  resigning: number;
  resigned: number;
  expelled: number;
  total_hold: number;
  release_this_week: number;
};

export async function getRedditArmyAdminStats(): Promise<RedditArmyAdminStats | null> {
  const { data, error } = await supabase.rpc('get_reddit_army_stats_for_admin');
  if (error) {
    console.error('[getRedditArmyAdminStats]', error);
    return null;
  }
  if (!data || data.length === 0) return null;
  return data[0];
}

/** Admin invite a user into Reddit Army with a specific cohort. */
export async function adminInviteRedditArmy(
  userId: string,
  cohort: RedditArmyCohort,
  warmedAccountId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('admin_invite_reddit_army', {
    p_user_id: userId,
    p_cohort: cohort,
    p_warmed_account_id: warmedAccountId || null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** List Reddit accounts available as warmed accounts (not yet linked to active army profiles). */
export async function listAvailableWarmedAccounts(): Promise<{ id: string; username: string; karma: number; account_age_days: number; level: number }[]> {
  const { data, error } = await supabase.rpc('list_available_warmed_accounts');
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  return (data || []) as { id: string; username: string; karma: number; account_age_days: number; level: number }[];
}

/** Admin revoke a pending invitation (status must be 'not_started'). */
export async function adminRevokeRedditArmyInvitation(
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('admin_revoke_reddit_army_invitation', {
    p_user_id: userId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Admin list all members. */
export async function adminListRedditArmyMembers(): Promise<RedditArmyProfile[]> {
  const { data, error } = await supabase
    .from('reddit_army_profiles')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    console.error('[adminListRedditArmyMembers]', error);
    return [];
  }
  return (data ?? []) as RedditArmyProfile[];
}

/** Member contact info (for admin follow-up): name, email, whatsapp by user_id. */
export async function adminListRedditArmyContacts(
  userIds: string[]
): Promise<Record<string, { full_name: string | null; email: string | null; whatsapp: string | null }>> {
  if (userIds.length === 0) return {};
  const { data, error } = await supabase
    .from('users')
    .select('id, full_name, email, whatsapp')
    .in('id', userIds);
  if (error || !data) return {};
  const map: Record<string, { full_name: string | null; email: string | null; whatsapp: string | null }> = {};
  for (const u of data) {
    map[u.id] = { full_name: u.full_name, email: u.email, whatsapp: u.whatsapp };
  }
  return map;
}

export type ArmyTaskProgress = {
  user_id: string;
  task_id: string;
  task_title: string | null;
  level_number: number;
  level_name: string | null;
  status: string;
  can_retry: boolean | null;
  updated_at: string | null;
};

/**
 * Fetch all reddit_challenge task assignments across members, so admin can see
 * per-member task progress (claimed/in_progress/submitted/approved/rejected +
 * how long each has been sitting) for follow-up. Joined to levels for context.
 */
export async function adminListRedditArmyTaskProgress(): Promise<ArmyTaskProgress[]> {
  const { data, error } = await supabase
    .from('task_assignments')
    .select(`
      user_id,
      status,
      can_retry,
      updated_at,
      tasks!inner (
        id,
        title,
        task_category,
        challenge_level_id,
        reddit_challenge_levels ( level_number, level_name )
      )
    `)
    .eq('tasks.task_category', 'reddit_challenge')
    .order('updated_at', { ascending: false, nullsFirst: false });
  if (error || !data) return [];
  return (data as any[]).map((r) => {
    const lvl = (r.tasks?.reddit_challenge_levels as any) ?? {};
    return {
      user_id: r.user_id,
      task_id: r.tasks?.id,
      task_title: r.tasks?.title ?? null,
      level_number: lvl.level_number ?? 0,
      level_name: lvl.level_name ?? null,
      status: r.status,
      can_retry: r.can_retry,
      updated_at: r.updated_at,
    } as ArmyTaskProgress;
  });
}

/** Admin list bonus holds, optionally filtered by status. */
export async function adminListBonusHolds(status?: 'held' | 'vesting' | 'released' | 'forfeited') {
  let q = supabase.from('bonus_holds').select('*, users(email,full_name)').order('created_at', { ascending: false });
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) {
    console.error('[adminListBonusHolds]', error);
    return [];
  }
  return data ?? [];
}

/** Admin forfeit all held/vesting holds for a user (ghosting / suspended). */
export async function adminForfeitRedditArmyHolds(
  userId: string,
  reason: string
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('admin_forfeit_holds', {
    p_user_id: userId,
    p_reason: reason,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Admin list/edit challenge levels (read). */
export type ChallengeLevel = {
  id: string;
  level_number: number;
  level_name: string;
  title: string;
  description: string | null;
  target_type: 'comment_count' | 'post_count' | 'karma_threshold' | 'combined';
  target_count: number | null;
  target_subreddits: string[] | null;
  reward_amount: number;
  display_order: number;
  is_active: boolean;
};

export async function adminListChallengeLevels(): Promise<ChallengeLevel[]> {
  const { data, error } = await supabase
    .from('reddit_challenge_levels')
    .select('*')
    .order('level_number', { ascending: true });
  if (error) {
    console.error('[adminListChallengeLevels]', error);
    return [];
  }
  return (data ?? []) as ChallengeLevel[];
}

/** Admin update a challenge level (reward_amount, is_active, etc.). */
export async function adminUpdateChallengeLevel(
  levelId: string,
  updates: Partial<Pick<ChallengeLevel, 'level_name' | 'title' | 'description' | 'reward_amount' | 'is_active' | 'target_count'>>
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase
    .from('reddit_challenge_levels')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', levelId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Admin create a challenge task linked to a level. */
export async function adminCreateChallengeTask(opts: {
  levelId: string;
  title: string;
  description?: string;
  targetUrl?: string;
  rewardAmount: number;
  maxAssignments?: number;
  perAccountLimit?: number;
  brief?: string;
}): Promise<{ ok: boolean; taskId?: string; error?: string }> {
  const { data, error } = await supabase.rpc('admin_create_challenge_task', {
    p_level_id: opts.levelId,
    p_title: opts.title,
    p_description: opts.description ?? null,
    p_target_url: opts.targetUrl ?? null,
    p_reward_amount: opts.rewardAmount,
    p_max_assignments: opts.maxAssignments ?? 1,
    p_per_account_limit: opts.perAccountLimit ?? 1,
    p_brief: opts.brief ?? null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, taskId: data as string };
}

/** Admin trigger manual sync for a user (via edge function). */
export async function adminTriggerDailySync(
  userIds: string[]
): Promise<{ ok: boolean; synced?: number; errors?: string[] }> {
  const { data, error } = await supabase.functions.invoke('sync-reddit-daily-activity', {
    body: { user_ids: userIds },
  });
  if (error) return { ok: false, errors: [error.message] };
  return {
    ok: true,
    synced: data?.synced ?? 0,
    errors: (data?.errors ?? []).map((e: any) => `${e.user_id}: ${e.reason}`),
  };
}

/**
 * Sync Reddit activity for the calling user via the deployed edge function.
 *
 * The edge function runs server-side and uses a multi-proxy chain with
 * retries, which is far more reliable than the browser's direct fetch to
 * public CORS proxies (which frequently fail with all_proxies_failed).
 */
export async function syncMyRedditDailyActivity(opts: {
  username: string;
  redditAccountId: string;
}): Promise<{
  ok: boolean;
  commentsToday?: number;
  postsToday?: number;
  karmaAtEnd?: number;
  error?: string;
}> {
  const clean = String(opts.username || '')
    .replace(/^.*?(?:reddit\.com\/)?(?:u\/|user\/)?/i, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 32);
  if (!clean) return { ok: false, error: 'invalid_username' };

  // Get the calling user's id so the edge function can target them.
  const session = (await supabase.auth.getSession()).data.session;
  const uid = session?.user?.id;
  if (!uid) return { ok: false, error: 'unauthenticated' };

  try {
    const { data, error } = await supabase.functions.invoke('sync-reddit-daily-activity', {
      body: { user_ids: [uid] },
    });
    if (error) return { ok: false, error: error.message || 'edge_function_error' };
    if (!data?.ok) return { ok: false, error: data?.error || 'edge_function_error' };

    const errors: any[] = data.errors ?? [];
    if (errors.length > 0) {
      // If the edge function could not fetch for this user (proxies down),
      // report the reason — UI will offer manual fallback.
      return { ok: false, error: errors[0]?.reason || 'sync_failed' };
    }
    // synced >= 1 means the user's activity was recorded.
    return { ok: true, commentsToday: data.synced ?? 0 };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'edge_function_error' };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Reddit Army — Phase 2 check-in (honor system) + multi-proof media
// See migration 20260829_reddit_army_phase2_checkin_multiproof.sql
// ─────────────────────────────────────────────────────────────────────────────

/** One proof item: an uploaded screenshot or an external (Reddit) URL. */
export type ProofMediaEntry = {
  type: 'image' | 'url';
  url: string;
  name?: string;
};

const MAX_PROOF_FILES = 10;
const MAX_PROOF_FILE_BYTES = 10 * 1024 * 1024; // 10MB per image

/**
 * Upload multiple proof screenshots to the task-proofs bucket and return
 * ProofMediaEntry[] ready to store in a `proof_media` jsonb column.
 * folder e.g. "challenge-proofs/<assignmentId>" or "daily-checkins/<uid>".
 */
export async function uploadProofImages(opts: {
  userId: string;
  folder: string;
  files: File[];
}): Promise<ProofMediaEntry[]> {
  if (!opts.userId || !UUID_REGEX.test(opts.userId)) {
    throw new Error('Sesi user tidak valid. Coba refresh halaman dan login ulang.');
  }
  const files = opts.files.slice(0, MAX_PROOF_FILES);
  const entries: ProofMediaEntry[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > MAX_PROOF_FILE_BYTES) {
      throw new Error(`Screenshot #${i + 1} kebesaran (max 10MB). Compress dulu ya.`);
    }
    let ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!ext || !['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'].includes(ext)) {
      ext = extFromMimeType(file.type || '');
    }
    const path = `${opts.userId}/${opts.folder}-${Date.now()}-${i}.${ext}`;
    const { error } = await supabase.storage.from('task-proofs').upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || mimeTypeFromExt(ext),
    });
    if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
    const { data: pub } = supabase.storage.from('task-proofs').getPublicUrl(path);
    entries.push({ type: 'image', url: pub.publicUrl, name: file.name });
  }
  return entries;
}

/**
 * Submit a challenge task with multi-proof: writes status='submitted',
 * the legacy single-proof columns (first image / first URL) for backward
 * compatibility, and the full proof_media array.
 */
export async function submitChallengeAssignmentProof(opts: {
  assignmentId: string;
  proofMedia: ProofMediaEntry[];
}): Promise<void> {
  const firstImage = opts.proofMedia.find((p) => p.type === 'image')?.url ?? null;
  const firstUrl = opts.proofMedia.find((p) => p.type === 'url')?.url ?? null;
  if (!firstImage && !firstUrl) {
    throw new Error('Minimal 1 bukti (screenshot atau link) sebelum submit.');
  }
  const { data, error } = await supabase
    .from('task_assignments')
    .update({
      status: 'submitted',
      proof_image_url: firstImage,
      proof_url: firstUrl,
      submitted_url: firstUrl,
      proof_media: opts.proofMedia,
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', opts.assignmentId)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
  if (!data) throw new Error('Misi tidak ditemukan atau tidak dapat diperbarui. Pastikan sesi kamu masih aktif.');
}

/** Army self-reports today's Reddit activity (Phase 2 check-in, honor system). */
export async function selfReportDailyActivity(opts: {
  commentsToday: number;
  postsToday: number;
  proofs: ProofMediaEntry[];
  note?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('self_report_daily_activity', {
    p_comments_today: opts.commentsToday,
    p_posts_today: opts.postsToday,
    p_proofs: opts.proofs,
    p_note: opts.note?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export type DailyActivityLogRow = {
  id: string;
  user_id: string;
  activity_date: string;
  comments_today: number;
  posts_today: number;
  is_active_day: boolean;
  bonus_credited: boolean;
  credited_amount: number;
  sync_source: string | null;
  note: string | null;
  proof_media: ProofMediaEntry[] | null;
  verified_by_admin: boolean | null;
  verified_at: string | null;
  users?: { full_name: string | null; email: string | null } | null;
};

/** Admin: recent Phase-2 check-ins (for spot-checking self-reports). */
export async function adminListDailyActivityLog(days = 14): Promise<DailyActivityLogRow[]> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const { data, error } = await supabase
    .from('reddit_daily_activity')
    .select('*, users(full_name, email)')
    .gte('activity_date', cutoff.toISOString().split('T')[0])
    .order('activity_date', { ascending: false })
    .limit(200);
  if (error) {
    console.error('[adminListDailyActivityLog]', error);
    throw new Error(error.message || 'Gagal memuat log check-in.');
  }
  return (data ?? []) as unknown as DailyActivityLogRow[];
}

/** Admin: mark a self-reported check-in as verified (spot check) or suspicious. */
export async function adminVerifyDailyActivity(id: string, ok: boolean): Promise<void> {
  const { error } = await supabase
    .from('reddit_daily_activity')
    .update({
      verified_by_admin: ok,
      verified_at: ok ? new Date().toISOString() : null,
    })
    .eq('id', id);
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

/** Admin: manually release one stuck hold (repair valve, logged). */
export async function adminReleaseHold(holdId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('admin_release_hold', {
    p_hold_id: holdId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message || 'Terjadi kesalahan. Coba lagi.');
}

// ============================================================
// YouTube Account 3-Step Verification API
// ============================================================

export type YouTubeAccount = {
  id: string;
  user_id: string;
  channel_name: string;
  channel_url: string;
  verification_screenshot_url: string;
  verification_status: 'pending' | 'approved' | 'rejected';
  rejection_reason?: string | null;
  is_active: boolean;
  created_at: string;
  verified_at?: string | null;
  verified_by?: string | null;
};

export type AdminYouTubeAccountRow = YouTubeAccount & {
  user_full_name?: string | null;
  user_email?: string | null;
  user_whatsapp?: string | null;
};

export async function uploadYouTubeVerificationScreenshot(userId: string, file: File): Promise<string> {
  const validExts = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'];
  let ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ext || !validExts.includes(ext)) {
    ext = 'jpg';
  }
  const path = `${userId}/yt-verify-${Date.now()}.${ext}`;
  const contentType = file.type || 'image/jpeg';
  const { error } = await supabase.storage.from('task-proofs').upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType,
  });
  if (error) throw new Error(error.message || 'Gagal mengupload screenshot. Coba lagi.');
  const { data: publicUrl } = supabase.storage.from('task-proofs').getPublicUrl(path);
  return publicUrl.publicUrl;
}

export async function getMyYouTubeAccounts(): Promise<YouTubeAccount[]> {
  const { data, error } = await supabase
    .from('youtube_accounts')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    console.error('[getMyYouTubeAccounts]', error);
    return [];
  }
  return data ?? [];
}

export async function registerYouTubeAccount(opts: {
  channelName: string;
  channelUrl: string;
  file: File;
}): Promise<YouTubeAccount> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Silakan login terlebih dahulu.');

  const screenshotUrl = await uploadYouTubeVerificationScreenshot(user.id, opts.file);

  const { data, error } = await supabase
    .from('youtube_accounts')
    .insert({
      user_id: user.id,
      channel_name: opts.channelName.trim(),
      channel_url: opts.channelUrl.trim(),
      verification_screenshot_url: screenshotUrl,
      verification_status: 'pending',
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message || 'Gagal mendaftarkan channel YouTube.');
  return data;
}

export async function adminListYouTubeAccounts(): Promise<AdminYouTubeAccountRow[]> {
  const { data, error } = await supabase.rpc('admin_list_youtube_accounts');
  if (error) {
    console.error('[adminListYouTubeAccounts]', error);
    throw new Error(error.message || 'Gagal memuat antrean akun YouTube.');
  }
  return data ?? [];
}

export async function adminReviewYouTubeAccount(
  accountId: string,
  decision: 'approved' | 'rejected',
  reason?: string
): Promise<YouTubeAccount> {
  const { data, error } = await supabase.rpc('admin_review_youtube_account', {
    p_account_id: accountId,
    p_decision: decision,
    p_reason: reason || null,
  });
  if (error) throw new Error(error.message || 'Gagal memproses verifikasi channel YouTube.');
  return data;
}

// ============================================================
// GROWTH & RECRUITMENT MANAGEMENT
// ============================================================

export type GrowthParticipationSegment = {
  total: number;
  ever_attempted: number;
  ever_attempted_rate: number;
  ever_submitted: number;
  ever_submitted_rate: number;
  ever_approved: number;
  ever_approved_rate: number;
  active_7d: number;
  active_7d_rate: number;
  active_14d?: number;
  active_14d_rate?: number;
  inactive_14d?: number;
  active_30d: number;
  active_30d_rate: number;
};

export type GrowthOverviewParticipation = {
  total_army: number;
  active_accounts: number;
  ever_attempted: number;
  ever_attempted_rate: number;
  ever_submitted: number;
  ever_submitted_rate: number;
  ever_approved: number;
  ever_approved_rate: number;
  active_7d: number;
  active_7d_rate: number;
  active_14d: number;
  active_14d_rate: number;
  inactive_14d?: number;
  inactive_14d_rate?: number;
  lapsed_14d?: number;
  lapsed_14d_rate?: number;
  never_attempted?: number;
  never_attempted_rate?: number;
  at_risk_8_14d?: number;
  active_30d: number;
  active_30d_rate: number;
  active_this_month: number;
  active_this_month_rate: number;
  by_acquisition: Partial<Record<'legacy' | 'invitation' | 'organic', GrowthParticipationSegment>>;
};

export type GrowthOverviewData = {
  users: {
    total: number;
    legacy: number;
    invitation: number;
    organic: number;
    active: number;
    at_risk: number;
    inactive: number;
    never_logged_in: number;
    never_submitted_task: number;
  };
  participation?: GrowthOverviewParticipation;
  recruitment: {
    created: number;
    sent: number;
    clicked: number;
    registered: number;
    first_task: number;
    active: number;
    inactive: number;
  };
  funnel: Array<{ step: string; count: number }>;
};

export type UserActivityMonitoringRow = {
  id: string;
  full_name: string;
  email: string;
  whatsapp: string | null;
  acquisition_type: 'legacy' | 'invitation' | 'organic';
  created_at: string;
  last_login_at: string | null;
  first_login_at: string | null;
  last_task_activity_at: string | null;
  first_task_submitted_at: string | null;
  invitation_code: string | null;
  campaign_name: string | null;
  recruiter_name: string | null;
  activity_status: 'not_started' | 'logged_in_no_task' | 'active' | 'at_risk' | 'inactive';
  tasks_7d: number;
  total_tasks_submitted: number;
  total_approved: number;
  total_rejected: number;
  total_reward: number;
};

export type GrowthKpiUser = {
  user_id: string;
  full_name: string;
  email: string;
  acquisition_type?: 'legacy' | 'invitation' | 'organic' | null;
  is_active: boolean;
  counted_tasks: number;
  in_progress_tasks: number;
  submitted_tasks: number;
  approved_tasks: number;
  rejected_tasks: number;
  active_days: number;
  weekday_active_days: number;
  weekend_active_days: number;
  weekend_tasks: number;
  target_weekdays: number;
  kpi_percentage: number;
  meets_kpi: boolean;
};

export type GrowthKpiSummary = {
  period: string;
  period_start: string;
  period_end: string;
  target_weekdays: number;
  kpi_target_percentage: number;
  total_members: number;
  members_with_activity: number;
  members_meeting_kpi: number;
  average_kpi_percentage: number;
  total_counted_tasks: number;
  total_in_progress_tasks: number;
  total_approved_tasks: number;
  total_rejected_tasks: number;
  users: GrowthKpiUser[];
};

export type GrowthRollingPeriod = {
  days: number;
  label: string;
  period_start: string;
  period_end: string;
  target_weekdays: number;
  total_members: number;
  members_with_activity: number;
  members_meeting_kpi: number;
  average_kpi_percentage: number;
  total_counted_tasks: number;
  total_in_progress_tasks: number;
  total_approved_tasks: number;
  total_rejected_tasks: number;
  users: GrowthKpiUser[];
};

export type GrowthRollingKpiSummary = {
  as_of: string;
  kpi_target_percentage: number;
  periods: GrowthRollingPeriod[];
};

export type RecruiterPerformanceRow = {
  recruiter_id: string;
  recruiter_name: string;
  email: string;
  role: string;
  recruiter_code?: string;
  invitations_created: number;
  invitations_sent: number;
  link_clicks: number;
  registrations: number;
  first_task_submissions: number;
  active_users: number;
  at_risk_users: number;
  inactive_users: number;
  reg_conversion_rate: number | null;
  activation_rate: number | null;
  active_user_rate: number | null;
};

export type CampaignRow = {
  id: string;
  campaign_code: string;
  campaign_name: string;
  description: string | null;
  target_audience: string | null;
  created_by: string | null;
  assigned_recruiter_id: string | null;
  start_date: string | null;
  end_date: string | null;
  status: 'draft' | 'active' | 'paused' | 'completed';
  created_at: string;
  updated_at: string;
  assigned_recruiter?: { full_name: string } | null;
};

export type InvitationRow = {
  id: string;
  invitation_code: string;
  campaign_id: string | null;
  recruiter_id: string | null;
  created_by: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  source: string | null;
  channel: 'whatsapp' | 'email' | 'telegram' | 'linkedin' | 'direct' | 'other';
  secure_token: string;
  expires_at: string | null;
  sent_at: string | null;
  clicked_at: string | null;
  click_count: number;
  registered_user_id: string | null;
  registered_at: string | null;
  first_login_at: string | null;
  first_task_submitted_at: string | null;
  status: 'created' | 'sent' | 'clicked' | 'registered' | 'first_login' | 'first_task_submitted' | 'active' | 'inactive' | 'declined' | 'expired';
  internal_notes: string | null;
  created_at: string;
  updated_at: string;
  campaign?: { campaign_name: string } | null;
  recruiter?: { full_name: string } | null;
};

export type FollowupRow = {
  id: string;
  user_id: string | null;
  invitation_id: string | null;
  assigned_to: string;
  category: 'not_started' | 'logged_in_no_task' | 'at_risk' | 'inactive' | 'new_registration' | 'custom';
  followup_status: 'pending' | 'contacted' | 'resolved' | 'ignored';
  notes: string | null;
  contacted_at: string | null;
  next_followup_at: string | null;
  created_at: string;
  updated_at: string;
  user?: { full_name: string; email: string; whatsapp: string | null; last_login_at: string | null; last_task_activity_at: string | null } | null;
  invitation?: { full_name: string; phone: string | null; invitation_code: string } | null;
  assignee?: { full_name: string } | null;
};

export async function getGrowthRollingKpiSummary(): Promise<GrowthRollingKpiSummary> {
  const { data, error } = await supabase.rpc('get_growth_rolling_kpi_summary');
  if (error) throw new Error(error.message || 'Gagal memuat KPI rolling aktivitas.');
  return data as GrowthRollingKpiSummary;
}

export async function getGrowthKpiSummary(period?: string): Promise<GrowthKpiSummary> {
  const { data, error } = await supabase.rpc('get_growth_kpi_summary', {
    p_period: period || null,
  });
  if (error) throw new Error(error.message || 'Gagal memuat KPI aktivitas bulanan.');
  return data as GrowthKpiSummary;
}

export async function getGrowthOverview(filters?: {
  startDate?: string;
  endDate?: string;
  campaignId?: string;
  recruiterId?: string;
}): Promise<GrowthOverviewData> {
  const { data, error } = await supabase.rpc('get_growth_overview', {
    p_start_date: filters?.startDate ? new Date(filters.startDate).toISOString() : null,
    p_end_date: filters?.endDate ? new Date(filters.endDate).toISOString() : null,
    p_campaign_id: filters?.campaignId || null,
    p_recruiter_id: filters?.recruiterId || null,
  });
  if (error) throw new Error(error.message || 'Gagal memuat ringkasan growth.');
  return data as GrowthOverviewData;
}

export async function getUserActivityMonitoring(filters?: {
  search?: string;
  acquisitionType?: string;
  activityStatus?: string;
  campaignId?: string;
  recruiterId?: string;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; users: UserActivityMonitoringRow[] }> {
  const { data, error } = await supabase.rpc('get_user_activity_monitoring', {
    p_search: filters?.search?.trim() || null,
    p_acquisition_type: filters?.acquisitionType || null,
    p_activity_status: filters?.activityStatus || null,
    p_campaign_id: filters?.campaignId || null,
    p_recruiter_id: filters?.recruiterId || null,
    p_limit: filters?.limit ?? 50,
    p_offset: filters?.offset ?? 0,
  });
  if (error) throw new Error(error.message || 'Gagal memuat monitoring aktivitas user.');
  return (data || { total: 0, users: [] }) as { total: number; users: UserActivityMonitoringRow[] };
}

export async function getRecruiterPerformance(): Promise<RecruiterPerformanceRow[]> {
  const { data, error } = await supabase.rpc('get_recruiter_performance');
  if (error) throw new Error(error.message || 'Gagal memuat performa recruiter.');
  return (data || []) as RecruiterPerformanceRow[];
}

export async function updateRecruiterInviteCode(recruiterId: string, newCode: string): Promise<{ ok: boolean; new_code?: string; message?: string; error?: string }> {
  const { data, error } = await supabase.rpc('update_recruiter_invite_code', {
    p_recruiter_id: recruiterId,
    p_new_code: newCode.trim(),
  });
  if (error) throw new Error(error.message || 'Gagal mengubah kode undangan.');
  if (data && !data.ok) throw new Error(data.error || 'Gagal mengubah kode undangan.');
  return data;
}

export async function getCampaigns(): Promise<CampaignRow[]> {
  const { data, error } = await supabase
    .from('invitation_campaigns')
    .select('*, assigned_recruiter:assigned_recruiter_id(full_name)')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message || 'Gagal memuat daftar campaign.');
  return (data || []) as CampaignRow[];
}

export async function createCampaign(payload: {
  campaignCode: string;
  campaignName: string;
  description?: string;
  targetAudience?: string;
  assignedRecruiterId?: string;
  startDate?: string;
  endDate?: string;
  status?: 'draft' | 'active' | 'paused' | 'completed';
}): Promise<CampaignRow> {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('invitation_campaigns')
    .insert({
      campaign_code: payload.campaignCode.trim(),
      campaign_name: payload.campaignName.trim(),
      description: payload.description?.trim() || null,
      target_audience: payload.targetAudience?.trim() || null,
      assigned_recruiter_id: payload.assignedRecruiterId || null,
      created_by: user?.id || null,
      start_date: payload.startDate || null,
      end_date: payload.endDate || null,
      status: payload.status || 'active',
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message || 'Gagal membuat campaign.');
  return data as CampaignRow;
}

export async function updateCampaign(id: string, payload: Partial<CampaignRow>): Promise<void> {
  const { error } = await supabase
    .from('invitation_campaigns')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message || 'Gagal memperbarui campaign.');
}

export async function deleteCampaign(id: string): Promise<void> {
  const { error } = await supabase
    .from('invitation_campaigns')
    .delete()
    .eq('id', id);
  if (error) throw new Error(error.message || 'Gagal menghapus campaign.');
}

export async function getInvitations(filters?: {
  campaignId?: string;
  recruiterId?: string;
  status?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; data: InvitationRow[] }> {
  let q = supabase
    .from('invitations')
    .select('*, campaign:campaign_id(campaign_name), recruiter:recruiter_id(full_name)', { count: 'exact' });

  if (filters?.campaignId) q = q.eq('campaign_id', filters.campaignId);
  if (filters?.recruiterId) q = q.eq('recruiter_id', filters.recruiterId);
  if (filters?.status && filters.status !== 'all') q = q.eq('status', filters.status);
  if (filters?.search?.trim()) {
    const s = filters.search.trim();
    q = q.or(`full_name.ilike.%${s}%,invitation_code.ilike.%${s}%,email.ilike.%${s}%,phone.ilike.%${s}%`);
  }

  const limit = filters?.limit ?? 50;
  const offset = filters?.offset ?? 0;
  q = q.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

  const { data, count, error } = await q;
  if (error) throw new Error(error.message || 'Gagal memuat daftar undangan.');
  return { total: count ?? 0, data: (data || []) as InvitationRow[] };
}

export async function createInvitation(payload: {
  fullName: string;
  email?: string;
  phone?: string;
  campaignId?: string;
  recruiterId?: string;
  channel?: string;
  source?: string;
  notes?: string;
  expiresInDays?: number;
}): Promise<InvitationRow> {
  const { data, error } = await supabase.rpc('admin_create_invitation', {
    p_full_name: payload.fullName.trim(),
    p_email: payload.email?.trim() || null,
    p_phone: payload.phone?.trim() || null,
    p_campaign_id: payload.campaignId || null,
    p_recruiter_id: payload.recruiterId || null,
    p_channel: payload.channel || 'whatsapp',
    p_source: payload.source?.trim() || null,
    p_notes: payload.notes?.trim() || null,
    p_expires_in_days: payload.expiresInDays || 30,
  });
  if (error) throw new Error(error.message || 'Gagal membuat invitation.');
  return data as InvitationRow;
}

export async function updateInvitation(id: string, payload: Partial<InvitationRow>): Promise<void> {
  const { error } = await supabase
    .from('invitations')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message || 'Gagal memperbarui invitation.');
}

export async function trackInvitationClick(token: string): Promise<{
  valid: boolean;
  type?: 'individual' | 'recruiter_code' | 'campaign_code';
  invitation_id?: string;
  invitation_code?: string;
  full_name?: string;
  email?: string;
  phone?: string;
  campaign_name?: string;
  recruiter_name?: string;
  code?: string;
  error?: string;
}> {
  const { data, error } = await supabase.rpc('track_invitation_click', {
    p_token: token.trim(),
  });
  if (error) return { valid: false, error: error.message };
  return (data || { valid: false }) as any;
}

export async function recordLoginEvent(method = 'password'): Promise<void> {
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    const deviceType = isMobile ? 'mobile' : 'desktop';
    let browser = 'Other';
    if (ua.includes('Chrome') && !ua.includes('Edg')) browser = 'Chrome';
    else if (ua.includes('Safari') && !ua.includes('Chrome')) browser = 'Safari';
    else if (ua.includes('Firefox')) browser = 'Firefox';
    else if (ua.includes('Edg')) browser = 'Edge';

    let os = 'Other';
    if (ua.includes('Win')) os = 'Windows';
    else if (ua.includes('Mac')) os = 'macOS';
    else if (ua.includes('Android')) os = 'Android';
    else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
    else if (ua.includes('Linux')) os = 'Linux';

    await supabase.rpc('record_user_login', {
      p_device_type: deviceType,
      p_browser: browser,
      p_os: os,
      p_method: method,
    });
  } catch (err) {
    console.debug('Failed to record user login:', err);
  }
}

export async function getFollowupQueue(filters?: {
  category?: string;
  status?: string;
  assignedTo?: string;
}): Promise<FollowupRow[]> {
  let q = supabase
    .from('invitation_followups')
    .select(`
      *,
      user:user_id(full_name, email, whatsapp, last_login_at, last_task_activity_at),
      invitation:invitation_id(full_name, phone, invitation_code),
      assignee:assigned_to(full_name)
    `);

  if (filters?.category && filters.category !== 'all') q = q.eq('category', filters.category);
  if (filters?.status && filters.status !== 'all') q = q.eq('followup_status', filters.status);
  if (filters?.assignedTo) q = q.eq('assigned_to', filters.assignedTo);

  const { data, error } = await q.order('created_at', { ascending: false });
  if (error) throw new Error(error.message || 'Gagal memuat antrean follow-up.');
  return (data || []) as FollowupRow[];
}

export async function createFollowup(payload: {
  userId?: string;
  invitationId?: string;
  assignedTo: string;
  category: 'not_started' | 'logged_in_no_task' | 'at_risk' | 'inactive' | 'new_registration' | 'custom';
  notes?: string;
  nextFollowupAt?: string;
}): Promise<FollowupRow> {
  const { data, error } = await supabase
    .from('invitation_followups')
    .insert({
      user_id: payload.userId || null,
      invitation_id: payload.invitationId || null,
      assigned_to: payload.assignedTo,
      category: payload.category,
      notes: payload.notes?.trim() || null,
      next_followup_at: payload.nextFollowupAt || null,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message || 'Gagal menambahkan follow-up.');
  return data as FollowupRow;
}

export async function updateFollowup(id: string, payload: Partial<FollowupRow>): Promise<void> {
  const { error } = await supabase
    .from('invitation_followups')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message || 'Gagal memperbarui status follow-up.');
}

export async function getUserGrowthDetail(userId: string): Promise<{
  profile: any;
  loginLogs: any[];
  taskLogs: any[];
  assignments: any[];
}> {
  const { data: redditAccs } = await supabase
    .from('reddit_accounts')
    .select('id')
    .eq('user_id', userId);
  const redditIds = (redditAccs || []).map((r: { id: string }) => r.id).filter(Boolean);

  const assignQuery = supabase
    .from('task_assignments')
    .select('*, task:task_id(title, reward_amount)')
    .order('created_at', { ascending: false })
    .limit(30);

  const scopedAssignQuery = redditIds.length > 0
    ? assignQuery.or(`user_id.eq.${userId},reddit_account_id.in.(${redditIds.join(',')})`)
    : assignQuery.eq('user_id', userId);

  const [profileRes, loginRes, taskLogRes, assignRes] = await Promise.all([
    supabase
      .from('users')
      .select('*, campaign:campaign_id(campaign_name), recruiter:recruiter_id(full_name), invitation:invitation_id(*)')
      .eq('id', userId)
      .single(),
    supabase
      .from('user_login_logs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('task_activity_logs')
      .select('*, task:task_id(title, reward_amount)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30),
    scopedAssignQuery,
  ]);

  return {
    profile: profileRes.data || null,
    loginLogs: loginRes.data || [],
    taskLogs: taskLogRes.data || [],
    assignments: assignRes.data || [],
  };
}

export type MonthlyGuaranteeConfig = {
  guarantee_amount: number;
  referral_code: string;
  is_active: boolean;
  updated_at?: string;
};

export type MonthlyGuaranteePeriodSummary = {
  period: string;
  total_members: number;
  recipients_count: number;
  total_cost: number;
  last_run_at: string;
};

export type MonthlyGuaranteeRecord = {
  id: string;
  period: string;
  user_id: string;
  full_name: string;
  email: string;
  whatsapp: string | null;
  previous_task_earnings: number;
  top_up_amount: number;
  guarantee_target: number;
  status: string;
  created_at: string;
};

export type MonthlyGuaranteeExecutionResult = {
  ok: boolean;
  period: string;
  dry_run: boolean;
  guarantee_amount: number;
  referral_code: string;
  summary: {
    total_eligible_members: number;
    members_processed: number;
    members_already_processed_skipped: number;
    recipients_count: number;
    total_topup_amount: number;
  };
  details: Array<{
    user_id: string;
    full_name: string;
    email: string;
    previous_task_earnings: number;
    top_up_amount: number;
    status: string;
  }>;
};

export async function getMonthlyGuaranteeConfig(): Promise<MonthlyGuaranteeConfig> {
  const { data, error } = await supabase.rpc('get_monthly_guarantee_config');
  if (error) throw new Error(error.message || 'Gagal memuat config jaminan bulanan.');
  return data as MonthlyGuaranteeConfig;
}

export async function updateMonthlyGuaranteeConfig(payload: {
  amount: number;
  referralCode: string;
  isActive: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc('update_monthly_guarantee_config', {
    p_guarantee_amount: payload.amount,
    p_referral_code: payload.referralCode,
    p_is_active: payload.isActive,
  });
  if (error) throw new Error(error.message || 'Gagal menyimpan config jaminan bulanan.');
}

export async function getMonthlyGuaranteeHistory(period?: string): Promise<{
  periods: MonthlyGuaranteePeriodSummary[];
  records: MonthlyGuaranteeRecord[];
}> {
  const { data, error } = await supabase.rpc('get_monthly_guarantee_history', {
    p_period: period || null,
  });
  if (error) throw new Error(error.message || 'Gagal memuat riwayat jaminan bulanan.');
  return (data || { periods: [], records: [] }) as any;
}

export async function processMonthlyGuarantee(
  period?: string,
  dryRun = false
): Promise<MonthlyGuaranteeExecutionResult> {
  const { data, error } = await supabase.rpc('process_monthly_guarantee', {
    p_period: period || null,
    p_dry_run: dryRun,
  });
  if (error) throw new Error(error.message || 'Gagal memproses jaminan bulanan.');
  return data as MonthlyGuaranteeExecutionResult;
}

// ============================================================
// Task URL Liveness & Closed-Thread Guard
// ============================================================
export type TaskUrlVerifyResult = {
  url: string;
  ok: boolean;
  broken: boolean;
  status: 'ok' | 'unverified_protected' | 'gone_410' | 'not_found_404' | 'closed_topic' | 'search_page' | 'invalid_url' | 'error';
  http_status: number | null;
  reason: string | null;
};

export function isInvalidOrSearchTaskUrl(url?: string | null): boolean {
  const u = (url || '').trim().toLowerCase();
  if (!u || !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[:/?#]|$)/i.test(u)) return true;
  return (
    /^https?:\/\/(?:[a-z0-9-]+\.)?google\.[a-z.]+\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?bing\.com\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?search\.yahoo\.com(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?duckduckgo\.com\/(?:\?|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?quora\.com\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?indiehackers\.com\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/community\.hubspot\.com\/t5\/forums\/searchpage(?:[/?#]|$)/i.test(u) ||
    /\/(?:search|searchpage)(?:\?|$)/i.test(u)
  );
}

export async function verifyTaskUrl(url: string): Promise<TaskUrlVerifyResult> {
  if (isInvalidOrSearchTaskUrl(url)) {
    return {
      url,
      ok: false,
      broken: true,
      status: 'search_page',
      http_status: null,
      reason: 'URL tidak valid atau masih berupa halaman pencarian (bukan link diskusi langsung).',
    };
  }
  try {
    const resp = await fetch('/api/verify-task-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!resp.ok) {
      return { url, ok: true, broken: false, status: 'error', http_status: resp.status, reason: null };
    }
    return (await resp.json()) as TaskUrlVerifyResult;
  } catch {
    return { url, ok: true, broken: false, status: 'error', http_status: null, reason: null };
  }
}

export async function verifyTaskUrlsBatch(urls: string[]): Promise<TaskUrlVerifyResult[]> {
  const results: TaskUrlVerifyResult[] = [];
  for (let i = 0; i < urls.length; i += 20) {
    const chunk = urls.slice(i, i + 20);
    const resp = await fetch('/api/verify-task-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: chunk }),
    });
    if (!resp.ok) throw new Error('Gagal memverifikasi batch URL task.');
    const data = (await resp.json()) as { results?: TaskUrlVerifyResult[] };
    if (Array.isArray(data.results)) results.push(...data.results);
  }
  return results;
}

export async function reportBrokenTask(input: {
  taskId: string;
  reason: 'no_link' | 'gone_410' | 'not_found_404' | 'closed_topic' | 'other';
  detail?: string;
  verifiedBroken?: boolean;
}): Promise<{ ok: boolean; paused: boolean; report_count: number }> {
  const { data, error } = await supabase.rpc('fn_report_broken_task', {
    p_task_id: input.taskId,
    p_reason: input.reason,
    p_detail: input.detail ?? null,
    p_verified_broken: input.verifiedBroken ?? false,
  });
  if (error) throw new Error(error.message || 'Gagal melaporkan masalah link task.');
  return (data || { ok: true, paused: false, report_count: 1 }) as { ok: boolean; paused: boolean; report_count: number };
}

export async function adminMarkTaskUrlHealth(input: {
  taskId: string;
  urlStatus: string;
  error?: string | null;
  pauseIfBroken?: boolean;
}): Promise<{ ok: boolean; broken: boolean }> {
  const { data, error } = await supabase.rpc('admin_mark_task_url_health', {
    p_task_id: input.taskId,
    p_url_status: input.urlStatus,
    p_error: input.error ?? null,
    p_pause_if_broken: input.pauseIfBroken ?? true,
  });
  if (error) throw new Error(error.message || 'Gagal memperbarui status link task.');
  return (data || { ok: true, broken: false }) as { ok: boolean; broken: boolean };
}
