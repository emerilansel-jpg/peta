import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Check, X, ExternalLink, Clock, ImageIcon, Undo2, Search, Filter } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { CardSkeleton } from '../../components/Skeleton';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { TaskIdBadge } from '../../components/TaskIdBadge';
import { supabase } from '../../lib/supabase';
import { adminApproveAssignment, adminRejectAssignment, adminRevertAssignment, adminRepairAssignmentUserId, sendTaskApprovedEmail, sendPetaEmail, adminReviewAssignmentVisibility, getReviewImagesByAssignmentIds } from '../../lib/api';
import { toast } from '../../components/Toast';
import { matchesTaskCodeQuery, matchesUuidQuery, normalizeTaskSearchQuery, resolveTaskCode } from '../../lib/taskCode';

// ─── Multi-proof helpers (proof_media jsonb, additive to legacy cols) ───
export function proofImages(a: any): string[] {
  const fromMedia: string[] = (a?.proof_media ?? [])
    .filter((p: any) => p?.type === 'image' && p?.url)
    .map((p: any) => p.url);
  const legacy = a?.proof_image_url ? [a.proof_image_url] : [];
  return Array.from(new Set([...fromMedia, ...legacy]));
}

export function proofLinks(a: any): string[] {
  const fromMedia: string[] = (a?.proof_media ?? [])
    .filter((p: any) => p?.type === 'url' && p?.url)
    .map((p: any) => p.url);
  const legacy = [a?.submitted_url, a?.proof_url].filter(Boolean) as string[];
  return Array.from(new Set([...fromMedia, ...legacy]));
}

function ProofThumbs({ a, onOpen, size = 'sm' }: { a: any; onOpen: (src: string) => void; size?: 'sm' | 'lg' }) {
  const images = proofImages(a);
  if (images.length === 0) return null;
  const box = size === 'lg' ? 'w-20 h-20' : 'w-14 h-14';
  return (
    <div className="flex gap-1.5 flex-wrap">
      {images.slice(0, 4).map((src, i) => (
        <button
          key={i}
          onClick={() => onOpen(src)}
          className={`block ${box} rounded-lg overflow-hidden ring-1 ring-border hover:ring-primary transition group shrink-0 relative`}
          title={`Bukti ${i + 1}${images.length > 1 ? ` dari ${images.length}` : ''}`}
        >
          <img src={src} alt={`Bukti ${i + 1}`} className="w-full h-full object-cover group-hover:scale-105 transition" />
          {i === 3 && images.length > 4 && (
            <span className="absolute inset-0 bg-black/60 text-white text-[10px] font-bold grid place-items-center">
              +{images.length - 4}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function ProofUrlChips({ a }: { a: any }) {
  const links = proofLinks(a);
  if (links.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {links.map((url, i) => (
        <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] text-primary font-semibold hover:underline max-w-[220px] truncate">
          Link bukti {links.length > 1 ? i + 1 : ''} <ExternalLink size={10} />
        </a>
      ))}
    </div>
  );
}

function TaskIdentityChips({
  task,
  activeQuery,
  onToggleFilter,
  compact = false,
}: {
  task: { id?: string | null; task_code?: string | null; source_order_id?: number | null } | null | undefined;
  activeQuery: string;
  onToggleFilter: (value: string) => void;
  compact?: boolean;
}) {
  const filterKey = resolveTaskCode(task) || task?.id || '';
  const isActive =
    Boolean(filterKey) &&
    normalizeTaskSearchQuery(activeQuery).toLowerCase() === filterKey.toLowerCase();

  return (
    <>
      <TaskIdBadge task={task} showLabel />
      {task?.id && (
        <span
          className="font-mono text-[10px] text-slate-400 select-all"
          title={`Task UUID: ${task.id}`}
        >
          {task.id.slice(0, 8)}
        </span>
      )}
      {filterKey && (
        <button
          type="button"
          onClick={() => onToggleFilter(isActive ? '' : filterKey)}
          className={`text-[10px] font-semibold inline-flex items-center gap-0.5 hover:underline ${
            isActive ? 'text-dark' : 'text-primary'
          }`}
          title={isActive ? 'Hapus filter task ini' : `Filter antrean ke ${filterKey}`}
        >
          <Filter size={9} />
          {!compact && (isActive ? 'Reset' : 'Filter')}
        </button>
      )}
    </>
  );
}

// Pre-baked rejection reasons for fast admin triage — covers ~90% of why
// upvote/comment proofs get rejected. Admin can override with custom text.
const REJECT_PRESETS = [
  'Screenshot blur / kepotong — upload yang jelas dan full thread terlihat.',
  'Panah upvote belum aktif (masih abu-abu). Pastikan kamu sudah klik panah ke atas, terus screenshot.',
  'Akun Reddit di screenshot beda dengan akun terdaftar. Pakai akun yang udah connect ke PeTa.',
  'Komentar terlalu pendek / generik. Komen yang nambah value (1-2 kalimat).',
  'Komentar kena auto-remove sama Reddit. Coba di subreddit lain atau pakai akun karma lebih tinggi.',
  'Bukan thread yang diminta. Cek URL target di brief task.',
  'Lokasi profil Facebook terlihat/aktif — matikan lokasi sebelum posting. Ini mencurigakan untuk forum luar negeri.',
  'Foto profil tidak cocok dengan target audience (misal: foto Indonesia di forum North America). Ganti foto yang sesuai.',
];

// Format like "Sen, 13 Mei 2026 · 17:42" (Bahasa Indonesia day + 24h time).
function formatSubmittedAt(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    const day = d.toLocaleDateString('id-ID', { weekday: 'short' });
    const date = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `${day}, ${date} · ${time}`;
  } catch {
    return iso;
  }
}

export function AdminApprovalQueue() {
  // View toggle: pending (live queue) vs approved/rejected (history audit).
  const [view, setView] = useState<'pending' | 'approved' | 'rejected' | 'reverted'>('pending');
  const [searchParams, setSearchParams] = useSearchParams();
  // Category filter: 'all' | 'regular' (exclude reddit_challenge) | 'challenge'.
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'regular' | 'challenge'>('all');
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || searchParams.get('task') || '');

  const updateSearchQuery = (nextValue: string) => {
    setSearchQuery(nextValue);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('task');
    if (nextValue.trim()) {
      nextParams.set('q', nextValue);
    } else {
      nextParams.delete('q');
    }
    setSearchParams(nextParams, { replace: true });
  };
  // Date range filter — scoped to the history tabs. Format YYYY-MM-DD.
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  // Lightbox state — opens an in-page modal so admin doesn't lose their
  // place in the approval queue every time they want to inspect proof.
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string } | null>(null);
  // Reject reason modal — opens when admin clicks reject. Forces them to
  // provide a reason so the army member knows what to fix when they retry.
  const [rejectTarget, setRejectTarget] = useState<{ id: string; title: string; username: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [finalRejectOpen, setFinalRejectOpen] = useState(false);
  // Repair modal — for legacy forum_comment rows whose user_id is NULL.
  const [repairTarget, setRepairTarget] = useState<{ id: string; title: string } | null>(null);
  const [repairUserId, setRepairUserId] = useState('');
  // Revert modal — admin can revert approved/rejected back to submitted.
  const [revertTarget, setRevertTarget] = useState<{ id: string; title: string; username: string; status: string; reward: number } | null>(null);
  const [revertReason, setRevertReason] = useState('');

  // Diagnostic — exposes auth.uid + is_admin so we can see WHY the queue
  // is empty without guessing.  Always runs (anon-callable RPC).
  const { data: debug } = useQuery({
    queryKey: ['adminSessionDebug'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_session_debug');
      if (error) return { error: error.message };
      return data as { auth_uid: string | null; public_users_role: string | null; is_admin: boolean; submitted_count: number };
    },
    refetchInterval: 30_000,
  });

  const { data: assignments = [], isLoading, refetch, error: queueError } = useQuery({
    queryKey: ['pendingApprovals'],
    queryFn: async () => {
      // SECURITY DEFINER RPC — bypasses PostgREST embed quirks + stale RLS.
      // Returns flat rows; we adapt them to the legacy nested shape that the
      // JSX below expects (a.tasks.title / a.reddit_accounts.username).
      const { data, error } = await supabase.rpc('admin_pending_approvals');
      if (error) throw error;
      return (data || []).map((r: any) => ({
        id: r.assignment_id,
        status: r.status,
        proof_url: r.proof_url,
        proof_image_url: r.proof_image_url,
        proof_media: r.proof_media ?? [],
        proof_urls: r.proof_urls ?? [],
        contributor_workflow: r.contributor_workflow,
        first_proof_submitted_at: r.first_proof_submitted_at,
        visibility_check_after: r.visibility_check_after,
        visibility_status: r.visibility_status,
        visibility_reason: r.visibility_reason,
        submitted_url: r.submitted_url,
        submitted_username: r.submitted_username,
        draft_comment: r.draft_comment,
        user_note: r.user_note,
        admin_notes: r.admin_notes,
        created_at: r.created_at,
        updated_at: r.updated_at,
        submitted_at: r.submitted_at,
        tasks: {
          id: r.task_id ?? null,
          title: r.task_title,
          task_code: r.task_code ?? null,
          reward_amount: r.task_reward,
          target_url: r.task_target_url,
          task_category: r.task_category,
          task_type: r.task_type,
        },
        reddit_accounts: { username: r.submitted_username || r.reddit_username },
        army_user_id: r.army_user_id,
        army_email: r.army_email,
        army_name: r.army_name,
      }));
    },
    refetchInterval: 30_000, // surface new submissions within 30s
  });

  // Apply category filter (all / regular / challenge) and search query across TSK# code, task UUID, title, URL, or member.
  const matchesApprovalSearch = (a: {
    id?: string | null;
    proof_url?: string | null;
    submitted_url?: string | null;
    tasks?: { id?: string | null; title?: string | null; task_code?: string | null; target_url?: string | null } | null;
    army_name?: string | null;
    army_email?: string | null;
    reddit_accounts?: { username?: string | null } | null;
  }) => {
    const q = normalizeTaskSearchQuery(searchQuery).toLowerCase();
    if (!q) return true;
    return (
      matchesTaskCodeQuery(a.tasks, searchQuery) ||
      matchesUuidQuery(a.id, searchQuery) ||
      (a.tasks?.title || '').toLowerCase().includes(q) ||
      (a.tasks?.target_url || '').toLowerCase().includes(q) ||
      (a.proof_url || '').toLowerCase().includes(q) ||
      (a.submitted_url || '').toLowerCase().includes(q) ||
      (a.army_name || '').toLowerCase().includes(q) ||
      (a.army_email || '').toLowerCase().includes(q) ||
      (a.reddit_accounts?.username || '').toLowerCase().includes(q)
    );
  };

  const categoryScopedAssignments = assignments.filter((a: any) => {
    if (categoryFilter === 'all') return true;
    const isChallenge = a.tasks?.task_category === 'reddit_challenge';
    return categoryFilter === 'challenge' ? isChallenge : !isChallenge;
  });

  const filteredAssignments = categoryScopedAssignments.filter(matchesApprovalSearch);

  // Build quick-filter task pills (grouped by TSK# code or short task UUID) for instant curation.
  type PendingTaskChip = { filterValue: string; label: string; title: string; taskId: string | null; count: number };
  const pendingTaskChipMap = new Map<string, PendingTaskChip>();
  for (const a of categoryScopedAssignments) {
    const code = resolveTaskCode(a.tasks);
    const taskId = a.tasks?.id ? String(a.tasks.id) : null;
    const filterValue = code || taskId || '';
    if (!filterValue) continue;
    const label = code || `${taskId!.slice(0, 8)}…`;
    const existing = pendingTaskChipMap.get(filterValue);
    if (existing) {
      existing.count += 1;
    } else {
      pendingTaskChipMap.set(filterValue, {
        filterValue,
        label,
        title: a.tasks?.title || filterValue,
        taskId,
        count: 1,
      });
    }
  }
  const pendingTaskChips = Array.from(pendingTaskChipMap.values()).sort(
    (x, y) => y.count - x.count || x.label.localeCompare(y.label),
  );

  // History audit trail — admin can review past approvals + rejections
  // (with the original screenshot/URL/comment) without relying on memory.
  // Date range filter scopes results to a calendar period.
  const { data: historyRaw = [], isLoading: historyLoading } = useQuery({
    queryKey: ['adminApprovalHistory', view, fromDate, toDate],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_approval_history', {
        p_from: fromDate || null,
        p_to: toDate || null,
      });
      if (error) throw error;
      return data || [];
    },
    // Always fetch so tab counters (Approved/Rejected/Reverted) show
    // correct counts even when admin is on the "Menunggu" view.
    enabled: true,
    refetchInterval: 60_000,
  });
  const history = (historyRaw as any[]).map((r) => ({
    id: r.id,
    status: r.status,
    proof_url: r.proof_url,
    proof_image_url: r.proof_image_url,
    proof_media: r.proof_media ?? [],
    submitted_url: r.submitted_url,
    submitted_username: r.submitted_username,
    draft_comment: r.draft_comment,
    user_note: r.user_note,
    admin_notes: r.admin_notes,
    can_retry: r.can_retry,
    created_at: r.created_at,
    updated_at: r.updated_at,
    resolved_at: r.resolved_at,
    tasks: {
      id: r.task_id ?? null,
      title: r.task_title,
      task_code: r.task_code ?? null,
      reward_amount: r.task_reward,
      target_url: r.task_target_url,
      task_category: r.task_category,
      task_type: r.task_type,
    },
    reddit_accounts: { username: r.submitted_username || r.reddit_username },
    army_user_id: r.army_user_id,
    army_email: r.army_email,
    army_name: r.army_name,
  }));
  const approvedHistory = history.filter((h) => h.status === 'approved');
  const rejectedHistory = history.filter((h) => h.status === 'rejected');
  const revertedHistory = history.filter((h) => h.status === 'reverted');
  const currentTabHistoryTotal = (view === 'approved' ? approvedHistory : view === 'rejected' ? rejectedHistory : revertedHistory).length;
  const visibleHistory = (view === 'approved' ? approvedHistory : view === 'rejected' ? rejectedHistory : revertedHistory)
    .filter(matchesApprovalSearch);

  const gmapsAssignmentIds = (view === 'pending' ? filteredAssignments : visibleHistory)
    .filter((a: any) => a.tasks?.task_category === 'google_maps_review' || a.tasks?.task_category === 'google_maps_review_targeted')
    .map((a: any) => String(a.id));

  const { data: reviewImageMap = {} } = useQuery({
    queryKey: ['approvalReviewImages', gmapsAssignmentIds.join(',')],
    queryFn: () => getReviewImagesByAssignmentIds(gmapsAssignmentIds),
    enabled: gmapsAssignmentIds.length > 0,
  });

  const approveMutation = useMutation({
    mutationFn: async (a: any) => {
      await adminApproveAssignment(a.id);
      return a;
    },
    onSuccess: (a: any) => {
      toast.success('Approved ✅');
      if (a?.army_email && a?.army_name) {
        if (a.tasks?.task_category === 'reddit_challenge') {
          // Challenge rewards are HELD (tabungan retensi), not cash — say it
          // honestly instead of quoting the display-only reward_amount.
          sendPetaEmail({
            to: a.army_email,
            subject: 'Misi challenge kamu di-approve! 🎖️',
            type: 'general',
            body: `Halo <b>${a.army_name}</b>,<br><br>Misi challenge <b>${a.tasks?.title || 'task'}</b> udah di-approve ✅ Bonus level kamu masuk <b>tabungan retensi (locked)</b> sesuai program Reddit Army dan bakal cair sesuai ketentuan. Lanjut ke misi berikutnya di halaman Reddit Army!`,
            link: 'https://penghasilantambahan.com/reddit-army',
            previewText: 'Misi challenge di-approve — bonus masuk tabungan retensi.',
          }).catch(() => {});
        } else {
          sendTaskApprovedEmail(
            a.army_email,
            a.army_name,
            a.tasks?.title || 'Task',
            a.tasks?.reward_amount || 0
          ).catch(() => {});
        }
      }
      refetch();
    },
    onError: (e: any) => {
      const msg = e?.message || String(e) || 'Gagal approve';
      toast.error(`Gagal approve: ${msg}`);
      console.error('adminApproveAssignment error:', e);
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason, allowRetry }: { id: string; reason: string; allowRetry: boolean }) =>
      adminRejectAssignment(id, reason, allowRetry),
    onSuccess: (_, vars) => {
      toast.success(vars.allowRetry ? 'Rejected — army bisa coba lagi' : 'Rejected FINAL — no retry');
      setRejectTarget(null);
      setRejectReason('');
      refetch();
    },
    onError: (e: any) => toast.error(`Gagal reject: ${e.message || e}`),
  });

  const reviewVisibilityMutation = useMutation({
    mutationFn: ({ id, visibility, reason }: { id: string; visibility: 'visible' | 'not_visible' | 'unknown'; reason?: string }) =>
      adminReviewAssignmentVisibility(id, visibility, reason),
    onSuccess: (_, vars) => {
      toast.success(`Status tayang: ${vars.visibility === 'visible' ? 'Tayang' : vars.visibility === 'not_visible' ? 'Belum tayang' : 'Unknown'}`);
      refetch();
    },
    onError: (e: any) => toast.error(`Gagal update status tayang: ${e.message || e}`),
  });

  const repairMutation = useMutation({
    mutationFn: ({ id, userId }: { id: string; userId: string }) =>
      adminRepairAssignmentUserId(id, userId),
    onSuccess: () => {
      toast.success('Assignment di-repair ✅ User ID + kredit (jika approved) sudah di-link.');
      setRepairTarget(null);
      setRepairUserId('');
      refetch();
    },
    onError: (e: any) => toast.error(`Gagal repair: ${e.message || e}`),
  });

  const revertMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      adminRevertAssignment(id, reason),
    onSuccess: () => {
      toast.success('Assignment di-revert ke submitted ✅');
      setRevertTarget(null);
      setRevertReason('');
      refetch();
    },
    onError: (e: any) => toast.error(`Gagal revert: ${e.message || e}`),
  });

  const openRejectModal = (a: any) => {
    setRejectReason('');
    setRejectTarget({
      id: a.id,
      title: a.tasks?.title || 'Task',
      username: a.reddit_accounts?.username || '?',
    });
  };

  return (
    <Layout userRole="admin">
      <div className="mb-4">
        <p className="text-xs uppercase tracking-wide font-bold text-muted">Admin Console</p>
        <h1 className="text-2xl sm:text-3xl font-extrabold">Approval Queue</h1>
        <p className="text-sm text-muted">
          {view === 'pending' && `${assignments.length} task menunggu review`}
          {view === 'approved' && `${approvedHistory.length} task sudah di-approve`}
          {view === 'rejected' && `${rejectedHistory.length} task di-reject`}
          {view === 'reverted' && `${revertedHistory.length} task di-revert`}
        </p>
      </div>

      {/* View toggle: live queue | approved history | rejected history */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar mb-3">
        {([
          ['pending', `Menunggu (${assignments.length})`],
          ['approved', `Approved (${approvedHistory.length})`],
          ['rejected', `Reject (${rejectedHistory.length})`],
          ['reverted', `Reverted (${revertedHistory.length})`],
        ] as const).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setView(k)}
            className={`tap-shrink shrink-0 px-3 py-1.5 rounded-full text-xs font-bold ${
              view === k
                ? k === 'approved'
                  ? 'bg-success text-white'
                  : k === 'rejected'
                    ? 'bg-danger text-white'
                    : k === 'reverted'
                      ? 'bg-warning text-white'
                      : 'bg-primary text-white'
                : 'bg-white ring-1 ring-border text-muted'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Search by TSK# code, Task ID (UUID), title, URL, or member */}
      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => updateSearchQuery(e.target.value)}
          placeholder="Cari TSK#288, Task ID (UUID), judul task, URL, atau member..."
          className="w-full min-h-[42px] pl-10 pr-10 rounded-xl bg-white ring-1 ring-border text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => updateSearchQuery('')}
            aria-label="Reset pencarian"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-muted hover:text-dark hover:bg-light"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Category filter + Quick Task ID curation chips */}
      {view === 'pending' && assignments.length > 0 && (
        <div className="space-y-2 mb-4">
          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-xs text-muted self-center mr-1">Tipe:</span>
            {([
              ['all', 'Semua'],
              ['regular', 'Regular'],
              ['challenge', '🏆 Challenge'],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setCategoryFilter(k)}
                className={`tap-shrink px-2.5 py-1 rounded-full text-xs font-semibold ${
                  categoryFilter === k
                    ? k === 'challenge'
                      ? 'bg-yellow-400 text-yellow-900'
                      : 'bg-primary text-white'
                    : 'bg-white ring-1 ring-border text-muted'
                }`}
              >
                {label}
              </button>
            ))}
            {(categoryFilter !== 'all' || searchQuery.trim() !== '') && (
              <span className="text-xs text-muted self-center ml-auto">
                Menampilkan {filteredAssignments.length} dari {assignments.length}
              </span>
            )}
          </div>

          {pendingTaskChips.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <span className="text-[11px] font-semibold text-muted shrink-0 inline-flex items-center gap-1 mr-0.5">
                <Filter size={11} /> Per Task:
              </span>
              <button
                type="button"
                onClick={() => updateSearchQuery('')}
                className={`tap-shrink shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                  !searchQuery.trim()
                    ? 'bg-dark text-white'
                    : 'bg-white ring-1 ring-border text-muted hover:text-dark'
                }`}
              >
                Semua ({categoryScopedAssignments.length})
              </button>
              {pendingTaskChips.map((chip) => {
                const active = normalizeTaskSearchQuery(searchQuery).toLowerCase() === chip.filterValue.toLowerCase();
                return (
                  <button
                    key={chip.filterValue}
                    type="button"
                    onClick={() => updateSearchQuery(active ? '' : chip.filterValue)}
                    title={`${chip.title}${chip.taskId ? ` (${chip.taskId})` : ''}`}
                    className={`tap-shrink shrink-0 px-2.5 py-1 rounded-full text-[11px] font-mono font-bold transition ${
                      active
                        ? 'bg-primary text-white'
                        : 'bg-white ring-1 ring-border text-slate-700 hover:bg-light'
                    }`}
                  >
                    {chip.label} ({chip.count})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {view !== 'pending' && searchQuery.trim() !== '' && (
        <div className="flex items-center justify-between text-xs text-muted mb-3 px-1">
          <span>
            Menampilkan {visibleHistory.length} dari {currentTabHistoryTotal} riwayat cocok dengan "{searchQuery.trim()}"
          </span>
          <button
            type="button"
            onClick={() => updateSearchQuery('')}
            className="text-primary font-semibold hover:underline"
          >
            Reset filter
          </button>
        </div>
      )}

      {/* Date range filter — only relevant for history views. */}
      {view !== 'pending' && (
        <Card className="mb-4" padding="sm">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] uppercase font-bold tracking-wide text-muted mb-1">Dari tanggal</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                max={toDate || undefined}
                className="px-3 py-2 bg-light rounded-lg border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold tracking-wide text-muted mb-1">Sampai tanggal</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                min={fromDate || undefined}
                className="px-3 py-2 bg-light rounded-lg border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
              />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => { setFromDate(''); setToDate(''); }}
                disabled={!fromDate && !toDate}
                className="tap-shrink px-3 py-2 rounded-lg text-xs font-bold bg-light text-muted ring-1 ring-border hover:ring-primary/40 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Reset
              </button>
              {([
                { key: '7', label: '7 hari', from: -6 },
                { key: '30', label: '30 hari', from: -29 },
                { key: 'month', label: 'Bulan ini', monthStart: true },
              ] as const).map((preset) => (
                <button
                  key={preset.key}
                  onClick={() => {
                    const today = new Date();
                    const start = new Date();
                    if ('monthStart' in preset && preset.monthStart) {
                      start.setDate(1);
                    } else if ('from' in preset) {
                      start.setDate(start.getDate() + preset.from);
                    }
                    setFromDate(start.toISOString().split('T')[0]);
                    setToDate(today.toISOString().split('T')[0]);
                  }}
                  className="tap-shrink px-3 py-2 rounded-lg text-xs font-bold bg-primary/10 text-primary ring-1 ring-primary/30 hover:bg-primary/20"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {(fromDate || toDate) && (
              <span className="text-xs text-muted ml-auto">
                Menampilkan: {fromDate || 'awal'} → {toDate || 'sekarang'}
              </span>
            )}
          </div>
        </Card>
      )}

      {view === 'pending' && debug && !('error' in debug) && !debug.is_admin && (
        <Card className="mb-3 bg-danger/10 ring-danger/40" padding="sm">
          <p className="font-extrabold text-danger text-sm">⚠️ Session bukan admin</p>
          <p className="text-xs text-danger/90 mt-1 leading-snug">
            auth.uid: <code>{debug.auth_uid || 'NULL'}</code> · role: <code>{debug.public_users_role || 'NULL'}</code> · is_admin: <code>false</code>
          </p>
          <p className="text-xs text-danger/90 mt-2"><b>Fix:</b> Logout & login ulang (JWT expired) — kalau masih, cek kamu login pakai akun admin yang benar.</p>
        </Card>
      )}
      {view === 'pending' && debug && !('error' in debug) && debug.is_admin && debug.submitted_count !== assignments.length && (
        <Card className="mb-3 bg-warning/10 ring-warning/40" padding="sm">
          <p className="font-extrabold text-warning text-sm">⚠️ Sync mismatch</p>
          <p className="text-xs text-warning/90 mt-1">DB punya <b>{debug.submitted_count}</b> submitted, UI render <b>{assignments.length}</b>. Refresh atau tunggu 30 detik.</p>
        </Card>
      )}
      {view === 'pending' && queueError && (
        <Card className="mb-3 bg-danger/10 ring-danger/40" padding="sm">
          <p className="font-extrabold text-danger text-sm">⚠️ Query error</p>
          <p className="text-xs text-danger/90 mt-1"><code>{(queueError as any)?.message || String(queueError)}</code></p>
        </Card>
      )}

      {/* ===== HISTORY VIEW (approved / rejected audit trail) ===== */}
      {view !== 'pending' && (
        historyLoading ? (
          <div className="space-y-3"><CardSkeleton /><CardSkeleton /></div>
        ) : visibleHistory.length === 0 ? (
          <Card className="text-center py-12">
            <div className="text-5xl mb-3">{searchQuery.trim() ? '🔍' : view === 'approved' ? '✅' : view === 'reverted' ? '↩️' : '📋'}</div>
            <p className="font-bold">
              {searchQuery.trim()
                ? 'Tidak ada riwayat yang cocok'
                : `Belum ada riwayat ${view === 'approved' ? 'approve' : view === 'reverted' ? 'revert' : 'reject'}`}
            </p>
            <p className="text-sm text-muted mt-1">
              {searchQuery.trim()
                ? 'Coba kata kunci TSK#xxx, Task UUID, judul, atau member lain.'
                : `Riwayat ${view === 'approved' ? 'approval' : view === 'reverted' ? 'revert' : 'rejection'} akan muncul di sini.`}
            </p>
            {searchQuery.trim() && (
              <Button onClick={() => updateSearchQuery('')} variant="outline" size="sm" className="mt-3">
                Reset pencarian
              </Button>
            )}
          </Card>
        ) : (
          <div className="space-y-2">
            {visibleHistory.map((a: any) => {
              const isApproved = a.status === 'approved';
              const isReverted = a.status === 'reverted';
              return (
                <Card key={a.id} padding="sm" className={
                  isReverted
                    ? 'ring-1 ring-warning/30 bg-warning/5'
                    : isApproved
                      ? 'ring-1 ring-success/30 bg-success/5'
                      : 'ring-1 ring-danger/30 bg-danger/5'
                }>
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <TaskIdentityChips task={a.tasks} activeQuery={searchQuery} onToggleFilter={updateSearchQuery} />
                        <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                          a.status === 'reverted'
                            ? 'bg-warning/15 text-warning'
                            : isApproved
                              ? 'bg-success/15 text-success'
                              : 'bg-danger/15 text-danger'
                        }`}>
                          {a.status === 'reverted' ? '↩️ Reverted' : isApproved ? '✅ Approved' : '❌ Rejected'}
                        </span>
                        {!isApproved && a.can_retry === false && (
                          <span className="text-[9px] font-extrabold uppercase bg-danger text-white px-1.5 py-0.5 rounded">FINAL</span>
                        )}
                        <span className="text-[10px] text-muted">{formatSubmittedAt(a.resolved_at || a.updated_at || a.created_at)}</span>
                      </div>
                      <p className="font-bold text-sm leading-snug">{a.tasks?.title}</p>
                      <p className="text-[11px] text-muted mt-0.5">
                        u/{a.reddit_accounts?.username || '-'} · {a.army_email || 'no email'}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-extrabold money shrink-0" style={{ color: isReverted ? '#FFB740' : isApproved ? '#06D6A0' : undefined }}>
                        Rp{(a.tasks?.reward_amount || 0).toLocaleString('id-ID')}
                      </p>
                      {a.tasks?.task_category === 'reddit_challenge' && (
                        <span className="block text-[10px] text-right font-medium text-purple-600">
                          {a.tasks?.title?.includes('Veteran') ? 'Bonus Fase 1' : 'Tabungan Retensi'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Evidence row — multi-proof gallery + URLs + comment, same as pending view */}
                  <div className="flex items-start gap-3 flex-wrap">
                    <ProofThumbs a={a} onOpen={(src) => setLightbox({ src, caption: `${a.tasks?.title} - u/${a.reddit_accounts?.username}` })} />
                    <ProofUrlChips a={a} />
                    {a.tasks?.target_url && (
                      <a href={a.tasks.target_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] text-muted font-semibold hover:underline shrink-0">
                        Thread asli <ExternalLink size={10} />
                      </a>
                    )}
                  </div>

                  {a.draft_comment?.trim() && (
                    <div className="mt-2 bg-white ring-1 ring-border rounded-lg p-2">
                      <p className="text-[10px] uppercase font-bold text-muted mb-0.5">Komentar</p>
                      <p className="text-xs text-dark whitespace-pre-wrap leading-snug">{a.draft_comment}</p>
                    </div>
                  )}

                  {!isApproved && a.admin_notes?.trim() && (
                    <div className="mt-2 bg-white ring-1 ring-danger/30 rounded-lg p-2">
                      <p className="text-[10px] uppercase font-bold text-danger mb-0.5">Alasan reject</p>
                      <p className="text-xs text-dark whitespace-pre-wrap leading-snug">{a.admin_notes}</p>
                    </div>
                  )}

                  {/* Revert button — only show if not already reverted */}
                  {a.status !== 'reverted' && (
                    <div className="mt-3 pt-2 border-t border-border/50">
                      <Button
                        onClick={() => setRevertTarget({
                          id: a.id,
                          title: a.tasks?.title || 'Task',
                          username: a.reddit_accounts?.username || '?',
                          status: a.status,
                          reward: a.tasks?.reward_amount || 0,
                        })}
                        variant="outline"
                        size="sm"
                        className="!border-warning !text-warning hover:!bg-warning hover:!text-white"
                      >
                        <Undo2 size={13} /> Revert ke Submitted
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )
      )}

      {/* ===== PENDING VIEW (live queue) ===== */}
      {view === 'pending' && (isLoading ? (
        <div className="space-y-3"><CardSkeleton /><CardSkeleton /></div>
      ) : assignments.length === 0 ? (
        <Card className="text-center py-12">
          <div className="text-5xl mb-3">🎉</div>
          <p className="font-bold">Inbox zero!</p>
          <p className="text-sm text-muted">Semua task sudah direview.</p>
        </Card>
      ) : filteredAssignments.length === 0 ? (
        <Card className="text-center py-10">
          <p className="font-bold">Tidak ada yang cocok</p>
          <p className="text-sm text-muted mt-1">Coba kata kunci Task ID atau filter lain.</p>
          {searchQuery.trim() && (
            <Button onClick={() => updateSearchQuery('')} variant="outline" size="sm" className="mt-3">
              Reset pencarian
            </Button>
          )}
        </Card>
      ) : (
        <>
          {/* Desktop table — dense scannable layout for fast triage */}
          <Card className="hidden md:block overflow-x-auto" padding="sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="px-2 py-2 font-semibold text-muted">Submitted</th>
                  <th className="px-2 py-2 font-semibold text-muted">Task</th>
                  <th className="px-2 py-2 font-semibold text-muted">Username</th>
                  <th className="px-2 py-2 font-semibold text-muted">Bukti</th>
                  <th className="px-2 py-2 font-semibold text-muted">Komentar</th>
                  <th className="px-2 py-2 font-semibold text-muted text-right">Reward</th>
                  <th className="px-2 py-2 font-semibold text-muted text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredAssignments.map((a: any) => {
                  const images = proofImages(a);
                  const links = proofLinks(a);
                  const hasProof = images.length > 0;
                  const hasComment = !!a.draft_comment?.trim();
                  const hasUserNote = !!a.user_note?.trim();
                  const noEvidence = !hasProof && links.length === 0 && !hasComment;
                  const broken = !a.army_user_id;
                  return (
                    <tr key={a.id} className={`border-b border-border last:border-0 hover:bg-light/60 ${noEvidence ? 'bg-warning/5' : ''} ${broken ? 'bg-danger/5' : ''}`}>
                      <td className="px-2 py-3 align-top whitespace-nowrap">
                        <span className="text-xs text-muted flex items-center gap-1">
                          <Clock size={11} /> {formatSubmittedAt(a.submitted_at || a.updated_at || a.created_at)}
                        </span>
                        {broken && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-danger bg-danger/10 px-2 py-0.5 rounded-full">
                            ⚠️ Missing owner
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-3 align-top">
                        <div className="mb-1 flex items-center gap-1.5 flex-wrap">
                          <TaskIdentityChips task={a.tasks} activeQuery={searchQuery} onToggleFilter={updateSearchQuery} compact />
                        </div>
                        <p className="font-bold leading-snug">{a.tasks?.title}</p>
                        {a.tasks?.target_url && (
                          <a
                            href={a.tasks.target_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary font-semibold hover:underline mt-0.5"
                          >
                            Thread <ExternalLink size={10} />
                          </a>
                        )}
                        {a.contributor_workflow && (
                          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              a.visibility_status === 'visible'
                                ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
                                : a.visibility_status === 'not_visible'
                                ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
                                : 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
                            }`}>
                              {a.visibility_status === 'visible' ? '✓ Tayang' : a.visibility_status === 'not_visible' ? '✕ Belum Tayang' : '⏳ Cek Tayang'}
                            </span>
                            {a.visibility_check_after && (
                              <span className="text-[9px] text-muted">
                                Max: {new Date(a.visibility_check_after).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 align-top text-xs">
                        <span className="font-semibold text-slate-900">{a.army_name || '-'}</span>
                        <span className="block text-[10px] text-muted mt-0.5">{a.reddit_accounts?.username || ''}</span>
                      </td>
                      <td className="px-2 py-3 align-top">
                        {hasProof ? (
                          <ProofThumbs a={a} onOpen={(src) => setLightbox({ src, caption: `${a.tasks?.title} - ${a.reddit_accounts?.username}` })} />
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-muted font-bold">optional</span>
                        )}
                        {links.length > 0 && (
                          <div className="mt-1">
                            <ProofUrlChips a={a} />
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 align-top max-w-xs">
                        {hasComment ? (
                          <details>
                            <summary className="text-xs text-primary cursor-pointer hover:underline list-none">
                              {a.draft_comment.length > 60
                                ? a.draft_comment.slice(0, 60) + '… (klik)'
                                : a.draft_comment}
                            </summary>
                            <p className="text-xs whitespace-pre-wrap mt-1.5 p-2 bg-light rounded-lg max-w-[400px]">
                              {a.draft_comment}
                            </p>
                          </details>
                        ) : (
                          <span className="text-[11px] text-muted">—</span>
                        )}
                        {hasUserNote && (
                          <p className="text-[10px] text-muted mt-1.5">
                            📝 Catatan: {a.user_note}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-3 align-top text-right whitespace-nowrap font-extrabold text-primary money">
                        Rp{a.tasks?.reward_amount?.toLocaleString('id-ID')}
                        {a.tasks?.task_category === 'reddit_challenge' && (
                          <span className="block text-[10px] font-medium text-purple-600">
                            {a.tasks?.title?.includes('Veteran') ? 'Bonus Fase 1' : 'Tabungan Retensi'}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-3 align-top text-right whitespace-nowrap">
                        <div className="flex justify-end gap-1 items-center">
                          {a.contributor_workflow && a.visibility_status !== 'visible' && (
                            <button
                              onClick={() => reviewVisibilityMutation.mutate({ id: a.id, visibility: 'visible' })}
                              disabled={reviewVisibilityMutation.isPending}
                              className="tap-shrink px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300 text-[10px] font-bold"
                              title="Tandai komentar sudah tayang publik"
                            >
                              Set Tayang
                            </button>
                          )}
                          <Button
                            onClick={() => approveMutation.mutate(a)}
                            variant="success"
                            size="sm"
                            disabled={approveMutation.isPending || broken || (a.contributor_workflow && a.visibility_status !== 'visible')}
                            title={
                              broken
                                ? 'Repair owner sebelum approve'
                                : (a.contributor_workflow && a.visibility_status !== 'visible')
                                ? 'Verifikasi tayang terlebih dahulu (klik Set Tayang)'
                                : 'Approve'
                            }
                          >
                            <Check size={14} />
                          </Button>
                          <Button
                            onClick={() => openRejectModal(a)}
                            variant="outline"
                            size="sm"
                            disabled={rejectMutation.isPending}
                            className="!border-danger !text-danger hover:!bg-danger hover:!text-white"
                          >
                            <X size={14} />
                          </Button>
                          {broken && (
                            <Button
                              onClick={() => setRepairTarget({ id: a.id, title: a.tasks?.title })}
                              variant="primary"
                              size="sm"
                              className="!bg-danger hover:!bg-danger/90"
                              title="Link owner"
                            >
                              Repair
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          {/* Mobile cards — compact, action-first */}
          <div className="md:hidden space-y-2">
            {filteredAssignments.map((a: any) => {
              const images = proofImages(a);
              const links = proofLinks(a);
                  const hasProof = images.length > 0;
                  const hasComment = !!a.draft_comment?.trim();
                  const hasUserNote = !!a.user_note?.trim();
                  const broken = !a.army_user_id;
                  return (
                <Card key={a.id} padding="sm">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-1.5 flex-wrap">
                        <TaskIdentityChips task={a.tasks} activeQuery={searchQuery} onToggleFilter={updateSearchQuery} />
                      </div>
                      <p className="font-bold text-sm leading-snug truncate">{a.tasks?.title}</p>
                      <div className="flex items-center gap-2 text-[11px] text-muted mt-0.5 flex-wrap">
                        <span className="font-semibold text-slate-900">{a.army_name || '-'}</span>
                        {a.reddit_accounts?.username && a.reddit_accounts.username !== a.army_name && (
                          <span className="text-[10px] text-muted">({a.reddit_accounts.username})</span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted flex items-center gap-1 mt-0.5">
                        <Clock size={10} /> {formatSubmittedAt(a.submitted_at || a.updated_at || a.created_at)}
                      </p>
                      {a.contributor_workflow && (
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            a.visibility_status === 'visible'
                              ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
                              : a.visibility_status === 'not_visible'
                              ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
                              : 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
                          }`}>
                            {a.visibility_status === 'visible' ? '✓ Tayang' : a.visibility_status === 'not_visible' ? '✕ Belum Tayang' : '⏳ Cek Tayang'}
                          </span>
                          {a.visibility_check_after && (
                            <span className="text-[10px] text-muted">
                              Deadline: {new Date(a.visibility_check_after).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
                            </span>
                          )}
                        </div>
                      )}
                      {broken && (
                        <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-danger bg-danger/10 px-2 py-0.5 rounded-full">
                          ⚠️ Missing owner
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-base font-extrabold text-primary money shrink-0">
                        Rp{a.tasks?.reward_amount?.toLocaleString('id-ID')}
                      </p>
                      {a.tasks?.task_category === 'reddit_challenge' && (
                        <span className="block text-[10px] text-right font-medium text-purple-600">
                          {a.tasks?.title?.includes('Veteran') ? 'Bonus Fase 1' : 'Tabungan Retensi'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2 items-stretch">
                    {hasProof ? (
                      <ProofThumbs a={a} onOpen={(src) => setLightbox({ src, caption: `${a.tasks?.title} - ${a.reddit_accounts?.username}` })} size="lg" />
                    ) : (
                      <div className="w-20 h-20 rounded-lg bg-warning/10 ring-1 ring-warning/30 grid place-items-center shrink-0">
                        <ImageIcon size={20} className="text-warning/60" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      {hasComment ? (
                        <details>
                          <summary className="text-xs text-primary cursor-pointer hover:underline list-none">
                            💬 {a.draft_comment.slice(0, 50)}{a.draft_comment.length > 50 ? '…' : ''}
                          </summary>
                          <p className="text-xs whitespace-pre-wrap mt-1.5 p-2 bg-light rounded-lg">
                            {a.draft_comment}
                          </p>
                        </details>
                      ) : !hasProof && links.length === 0 ? (
                        <p className="text-[11px] text-warning">No screenshot or URL</p>
                      ) : (
                        <p className="text-[11px] text-muted">No comment</p>
                      )}
                      {hasUserNote && (
                        <p className="text-[10px] text-muted mt-1">
                          📝 {a.user_note}
                        </p>
                      )}
                      <div className="mt-1 space-y-1">
                        {a.tasks?.target_url && (
                          <a
                            href={a.tasks.target_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary font-semibold hover:underline"
                          >
                            Buka thread <ExternalLink size={10} />
                          </a>
                        )}
                        <ProofUrlChips a={a} />
                      </div>
                    </div>
                  </div>

                  {a.tasks?.task_category === 'trustpilot_review' && (
                    <div className="mt-2.5 p-2 rounded-lg bg-rose-50 ring-1 ring-rose-300 text-xs text-rose-950">
                      <p className="font-bold text-rose-900 flex items-center gap-1">
                        ⭐ Trustpilot Review Check:
                      </p>
                      <p className="mt-0.5">
                        Username yang disubmit: <b className="font-mono bg-white px-1.5 py-0.5 rounded border border-rose-300">{a.reddit_accounts?.username || a.submitted_username}</b>.
                        Wajib nama <b>Bule / English</b> (misal: Alex, Sarah, David). Jika nama lokal Indonesia, <b>REJECT</b>!
                      </p>
                    </div>
                  )}

                  {(a.tasks?.task_category === 'google_maps_review' || a.tasks?.task_category === 'google_maps_review_targeted') && (
                    <div className="mt-2.5 p-2 rounded-lg bg-emerald-50 ring-1 ring-emerald-300 text-xs text-emerald-950">
                      <p className="font-bold text-emerald-900 flex items-center gap-1">
                        📍 Google Maps Review Check:
                      </p>
                      <p className="mt-0.5">
                        Nama Google Reviewer yang disubmit: <b className="font-mono bg-white px-1.5 py-0.5 rounded border border-emerald-300">{a.reddit_accounts?.username || a.submitted_username}</b>.
                        Pastikan screenshot membuktikan ulasan sudah tayang publik dengan rating bintang 5 di listing Google Maps target.
                      </p>
                      {reviewImageMap[a.id] && (
                        <div className="mt-2 flex items-center gap-2.5 pt-2 border-t border-emerald-200/80">
                          <button
                            type="button"
                            onClick={() => setLightbox({ src: reviewImageMap[a.id].url, caption: `Foto Klien #${reviewImageMap[a.id].imageIndex} untuk ${a.reddit_accounts?.username || a.submitted_username || 'worker'}` })}
                            className="shrink-0 w-12 h-12 rounded-lg overflow-hidden ring-1 ring-emerald-400 bg-white hover:opacity-90"
                          >
                            <img src={reviewImageMap[a.id].url} alt="Foto klien" className="w-full h-full object-cover" />
                          </button>
                          <p className="text-[11px] text-emerald-900 font-semibold leading-snug">
                            📷 Foto klien #{reviewImageMap[a.id].imageIndex} wajib ikut dilampirkan worker pada review Google Maps-nya.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {a.tasks?.task_category === 'yelp_review' && (
                    <div className="mt-2.5 p-2 rounded-lg bg-red-50 ring-1 ring-red-300 text-xs text-red-950">
                      <p className="font-bold text-red-900 flex items-center gap-1">
                        🔴 Yelp Review Check:
                      </p>
                      <p className="mt-0.5">
                        Username Yelp: <b className="font-mono bg-white px-1.5 py-0.5 rounded border border-red-300">{a.reddit_accounts?.username || a.submitted_username}</b>.
                        Wajib nama <b>Bule / English</b>, foto avatar, VPN aktif, dan profil bisnis dibuka dari <b>hasil pencarian Yelp</b>, bukan link langsung.
                      </p>
                      <p className="mt-1 font-semibold">Cek marker: [VPN-ACTIVE] · [SEARCH-FIRST] · [BULE-ACCOUNT]. Jika tidak lengkap, <b>REJECT</b>.</p>
                    </div>
                  )}

                  {(a.tasks?.task_category === 'avvo_review' || a.tasks?.task_category === 'avvo_comment') && (
                    <div className="mt-2.5 p-2 rounded-lg bg-indigo-50 ring-1 ring-indigo-300 text-xs text-indigo-950">
                      <p className="font-bold text-indigo-900 flex items-center gap-1">⚖️ Avvo Check:</p>
                      <p className="mt-0.5">Wajib marker <b>[VPN-WINDSCRIBE]</b> dan <b>[BULE-ACCOUNT]</b>. Pastikan akun Avvo bernama Bule / English dan VPN Windscribe aktif sebelum membuka Avvo. Jika tidak lengkap, <b>REJECT</b>.</p>
                    </div>
                  )}

                  {a.tasks?.task_category === 'facebook_page_review' && (
                    <div className="mt-2.5 p-2 rounded-lg bg-blue-50 ring-1 ring-blue-300 text-xs text-blue-950">
                      <p className="font-bold text-blue-900 flex items-center gap-1">⭐ Facebook Review (Fb page customer feedback) Check:</p>
                      <p className="mt-0.5">Pastikan reviewer adalah customer nyata, feedback berdasarkan pengalaman firsthand, tidak ada janji rating tertentu, screenshot dan URL publik cocok dengan Page target, serta reviewer identity terisi. Jika tidak terbukti, <b>REJECT</b>.</p>
                    </div>
                  )}

                  {(a.tasks?.task_category === 'clutch_review' || a.tasks?.task_category === 'clutch_review_english') && (
                    <div className="mt-2.5 p-2 rounded-lg bg-sky-50 ring-1 ring-sky-300 text-xs text-sky-950">
                      <p className="font-bold text-sky-900 flex items-center gap-1">
                        {a.tasks?.task_category === 'clutch_review_english'
                          ? '🇺🇸 Clutch Review Check (English-Speaking Country Account):'
                          : '🔷 Clutch Review Check (Anonym / Random Account):'}
                      </p>
                      <p className="mt-0.5">
                        Reviewer Clutch: <b className="font-mono bg-white px-1.5 py-0.5 rounded border border-sky-300">{a.reddit_accounts?.username || a.submitted_username}</b>.
                        {a.tasks?.task_category === 'clutch_review_english'
                          ? ' Pastikan akun LinkedIn/Google berasal dari negara English-speaking (US/UK/CA/AU/NZ/IE), TIDAK memakai Remain Anonymous, review B2B bintang 5 sesuai brief, dan screenshot terverifikasi.'
                          : ' Akun bebas/random atau Remain Anonymous diperbolehkan. Pastikan review B2B bintang 5 sesuai brief dan screenshot terverifikasi.'}
                      </p>
                    </div>
                  )}

                  <div className="flex gap-2 mt-3 items-center">
                    {a.contributor_workflow && a.visibility_status !== 'visible' && (
                      <Button
                        onClick={() => reviewVisibilityMutation.mutate({ id: a.id, visibility: 'visible' })}
                        variant="outline"
                        size="sm"
                        disabled={reviewVisibilityMutation.isPending}
                        className="!border-emerald-300 !text-emerald-700 hover:!bg-emerald-50 text-xs font-bold shrink-0"
                        title="Tandai komentar sudah tayang publik"
                      >
                        ✓ Set Tayang
                      </Button>
                    )}
                    <Button
                      onClick={() => approveMutation.mutate(a)}
                      variant="success"
                      size="sm"
                      loading={approveMutation.isPending}
                      disabled={approveMutation.isPending || broken || (a.contributor_workflow && a.visibility_status !== 'visible')}
                      fullWidth
                      title={
                        broken
                          ? 'Repair owner sebelum approve'
                          : (a.contributor_workflow && a.visibility_status !== 'visible')
                          ? 'Set Tayang terlebih dahulu'
                          : 'Approve'
                      }
                    >
                      <Check size={14} /> Approve
                    </Button>
                    <Button
                      onClick={() => openRejectModal(a)}
                      variant="outline"
                      size="sm"
                      loading={rejectMutation.isPending}
                      className="!border-danger !text-danger hover:!bg-danger hover:!text-white"
                    >
                      <X size={14} /> Reject
                    </Button>
                  </div>
                  {broken && (
                    <Button
                      onClick={() => setRepairTarget({ id: a.id, title: a.tasks?.title })}
                      variant="primary"
                      size="sm"
                      fullWidth
                      className="mt-2 !bg-danger hover:!bg-danger/90"
                    >
                      Repair owner
                    </Button>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      ))}

      {/* Reject reason modal — admin must provide reason so user knows what
          to fix when they hit "Coba lagi" on the Tasks page. */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setRejectTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative bg-white w-full max-w-md rounded-2xl shadow-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-extrabold flex items-center gap-2 text-danger">
                <X size={20} /> Reject Task
              </h3>
              <button onClick={() => setRejectTarget(null)} className="p-1 text-muted hover:text-dark">
                <X size={20} />
              </button>
            </div>
            <p className="text-sm text-muted mb-1">
              <b className="text-dark">{rejectTarget.title}</b> · u/{rejectTarget.username}
            </p>
            <p className="text-xs text-muted mb-3">
              Alasan reject akan ditampilkan ke army member supaya mereka tau apa yang harus diperbaiki.
            </p>

            <p className="text-xs uppercase font-bold tracking-wide text-muted mb-1.5">
              Quick pick:
            </p>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {REJECT_PRESETS.map((preset, idx) => (
                <button
                  key={idx}
                  onClick={() => setRejectReason(preset)}
                  className="text-[11px] bg-light hover:bg-danger/10 text-dark hover:text-danger rounded-full px-2.5 py-1 ring-1 ring-black/5 tap-shrink text-left max-w-full truncate"
                  title={preset}
                >
                  {preset.length > 50 ? preset.slice(0, 50) + '…' : preset}
                </button>
              ))}
            </div>

            <p className="text-xs uppercase font-bold tracking-wide text-muted mb-1.5">
              Alasan (wajib):
            </p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Tulis alasan rejection (min 10 huruf). Yang dilihat army member."
              rows={4}
              autoFocus
              className="w-full px-3 py-2.5 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-danger focus:bg-white transition text-sm mb-3"
            />

            <p className="text-[11px] uppercase font-bold tracking-wide text-muted mb-2">
              Pilih jenis rejection:
            </p>
            <div className="space-y-2">
              <Button
                onClick={() => rejectMutation.mutate({ id: rejectTarget.id, reason: rejectReason, allowRetry: true })}
                loading={rejectMutation.isPending && rejectMutation.variables?.allowRetry === true}
                disabled={rejectReason.trim().length < 10 || rejectMutation.isPending}
                variant="primary"
                size="md"
                fullWidth
                className="!bg-warning hover:!brightness-110"
              >
                🔄 Reject + Kasih Kesempatan Coba Lagi
              </Button>
              <Button
                onClick={() => setFinalRejectOpen(true)}
                loading={rejectMutation.isPending && rejectMutation.variables?.allowRetry === false}
                disabled={rejectReason.trim().length < 10 || rejectMutation.isPending}
                variant="outline"
                size="md"
                fullWidth
                className="!border-danger !text-danger hover:!bg-danger hover:!text-white"
              >
                ⛔ Reject FINAL (tidak bisa coba lagi)
              </Button>
              <button
                onClick={() => setRejectTarget(null)}
                disabled={rejectMutation.isPending}
                className="w-full text-xs text-muted hover:text-dark font-semibold py-2 disabled:opacity-50"
              >
                Batal
              </button>
            </div>
            <p className="text-[10px] text-muted/80 mt-3 leading-snug">
              💡 <b>Coba lagi</b>: typical case, user lupa screenshot bagus / salah klik. <br />
              💡 <b>Final</b>: kalau jelas cheating (screenshot palsu, akun bukan punya sendiri, atau berkali-kali submit asal).
            </p>
          </div>
        </div>
      )}

      {/* FINAL reject confirmation — irreversible, so it gets an explicit modal
          (window.confirm was too weak for an action that permanently blocks a
          worker from retrying). */}
      {finalRejectOpen && rejectTarget && (
        <ConfirmDialog
          open={finalRejectOpen}
          title="Reject FINAL?"
          tone="danger"
          description={
            <>
              <p>Army member <b>@{rejectTarget.username}</b> tidak bisa coba lagi untuk task ini. Pakai hanya jika jelas curang / cheating / berkali-kali gagal.</p>
              <p className="mt-2 text-xs">Aksi ini tidak bisa di-undo.</p>
            </>
          }
          confirmLabel="⛔ Ya, Reject FINAL"
          cancelLabel="Batal"
          loading={rejectMutation.isPending && rejectMutation.variables?.allowRetry === false}
          onConfirm={() => {
            rejectMutation.mutate(
              { id: rejectTarget.id, reason: rejectReason, allowRetry: false },
              { onSuccess: () => setFinalRejectOpen(false) }
            );
          }}
          onClose={() => setFinalRejectOpen(false)}
        />
      )}

      {/* Repair owner modal — for legacy forum_comment rows with user_id = NULL. */}
      {repairTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setRepairTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative bg-white w-full max-w-md rounded-2xl shadow-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-extrabold flex items-center gap-2 text-danger">
                🔧 Repair Owner
              </h3>
              <button onClick={() => setRepairTarget(null)} className="p-1 text-muted hover:text-dark">
                <X size={20} />
              </button>
            </div>
            <p className="text-sm text-muted mb-1">
              <b className="text-dark">{repairTarget.title}</b>
            </p>
            <p className="text-xs text-danger mb-3">
              Assignment ini tidak punya user_id (owner tidak bisa terdeteksi). Masukkan user ID yang benar supaya saldo masuk ke akun army.
            </p>
            <p className="text-xs uppercase font-bold tracking-wide text-muted mb-1.5">
              User ID (UUID):
            </p>
            <input
              type="text"
              value={repairUserId}
              onChange={(e) => setRepairUserId(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              className="w-full px-3 py-2.5 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-danger focus:bg-white transition text-sm mb-4"
            />
            <div className="space-y-2">
              <Button
                onClick={() => repairMutation.mutate({ id: repairTarget.id, userId: repairUserId.trim() })}
                loading={repairMutation.isPending}
                disabled={repairUserId.trim().length < 36 || repairMutation.isPending}
                variant="primary"
                size="md"
                fullWidth
                className="!bg-danger hover:!bg-danger/90"
              >
                🔧 Link Owner & Backfill Kredit
              </Button>
              <button
                onClick={() => setRepairTarget(null)}
                disabled={repairMutation.isPending}
                className="w-full text-xs text-muted hover:text-dark font-semibold py-2 disabled:opacity-50"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revert modal — admin reverts approved/rejected back to submitted. */}
      {revertTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setRevertTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative bg-white w-full max-w-md rounded-2xl shadow-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-extrabold flex items-center gap-2 text-warning">
                <Undo2 size={20} /> Revert Task
              </h3>
              <button onClick={() => setRevertTarget(null)} className="p-1 text-muted hover:text-dark">
                <X size={20} />
              </button>
            </div>
            <p className="text-sm text-muted mb-1">
              <b className="text-dark">{revertTarget.title}</b> · u/{revertTarget.username}
            </p>
            <div className={`text-xs font-bold px-2 py-1 rounded-full inline-block mb-3 ${
              revertTarget.status === 'approved' ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
            }`}>
              {revertTarget.status === 'approved' ? '✅ Approved' : '❌ Rejected'}
            </div>

            {revertTarget.status === 'approved' && (
              <div className="bg-warning/10 ring-1 ring-warning/30 rounded-lg p-3 mb-3">
                <p className="text-xs font-bold text-warning">
                  ⚠️ Saldo akan dikurangi Rp{revertTarget.reward.toLocaleString('id-ID')}
                </p>
                <p className="text-[11px] text-warning/80 mt-1">
                  Reward yang sudah masuk ke user akan di-reverse (dimasukkan sebagai negative credit).
                </p>
              </div>
            )}

            {revertTarget.status === 'rejected' && (
              <div className="bg-light ring-1 ring-border rounded-lg p-3 mb-3">
                <p className="text-xs font-bold text-muted">
                  ℹ️ Tidak ada perubahan saldo (task ini belum pernah dikredit).
                </p>
                <p className="text-[11px] text-muted/80 mt-1">
                  Status akan dikembalikan ke submitted dan user bisa submit ulang.
                </p>
              </div>
            )}

            <p className="text-xs uppercase font-bold tracking-wide text-muted mb-1.5">
              Alasan revert (wajib):
            </p>
            <textarea
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
              placeholder="Tulis alasan revert (min 10 huruf). Contoh: Salah approve, perlu review ulang."
              rows={3}
              autoFocus
              className="w-full px-3 py-2.5 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-warning focus:bg-white transition text-sm mb-3"
            />

            <div className="space-y-2">
              <Button
                onClick={() => {
                  if (!confirm(`Yakin revert task ini? Status akan kembali ke submitted.`)) return;
                  revertMutation.mutate({ id: revertTarget.id, reason: revertReason });
                }}
                loading={revertMutation.isPending}
                disabled={revertReason.trim().length < 10 || revertMutation.isPending}
                variant="primary"
                size="md"
                fullWidth
                className="!bg-warning hover:!brightness-110"
              >
                <Undo2 size={15} /> Revert ke Submitted
              </Button>
              <button
                onClick={() => setRevertTarget(null)}
                disabled={revertMutation.isPending}
                className="w-full text-xs text-muted hover:text-dark font-semibold py-2 disabled:opacity-50"
              >
                Batal
              </button>
            </div>
            <p className="text-[10px] text-muted/80 mt-3 leading-snug">
              💡 Assignment akan kembali ke status <b>submitted</b> di approval queue. Admin bisa review ulang dan approve/reject kembali.
            </p>
          </div>
        </div>
      )}

      {/* Image lightbox modal — Esc/backdrop click closes. Stays in-page so admin keeps queue scroll position. */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            onClick={() => setLightbox(null)}
            className="absolute top-4 right-4 bg-white/10 hover:bg-white/20 text-white rounded-full p-2"
            aria-label="Tutup"
          >
            <X size={22} />
          </button>
          <div
            className="relative max-w-5xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightbox.src}
              alt={lightbox.caption || 'Screenshot bukti'}
              className="max-w-full max-h-[80vh] object-contain rounded-lg"
            />
            {lightbox.caption && (
              <p className="text-white text-sm mt-3 text-center max-w-prose">
                {lightbox.caption}
              </p>
            )}
            <a
              href={lightbox.src}
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/80 hover:text-white text-xs mt-2 inline-flex items-center gap-1"
            >
              Buka di tab baru <ExternalLink size={11} />
            </a>
          </div>
        </div>
      )}
    </Layout>
  );
}
