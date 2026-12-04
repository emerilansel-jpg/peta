import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, CheckCircle2, XCircle, RotateCcw, Search,
  ExternalLink, X, Clock, AlertTriangle, RefreshCw,
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { CardSkeleton } from '../components/Skeleton';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import {
  getMyPendingAssignments, retryRejectedAssignment, getMyTaskHistory,
  type MyAssignmentRow, type TaskHistoryRow,
} from '../lib/api';
import { toast } from '../components/Toast';
import { TaskIdBadge } from '../components/TaskIdBadge';
import { matchesTaskCodeQuery } from '../lib/taskCode';

type Tab = 'approved' | 'rejected';

const INTERNAL_NOTE_MARKERS = /\[(LIVE-OK|VPN-WINDSCRIBE|VPN-ACTIVE|SEARCH-FIRST|BULE-ACCOUNT)\]/g;

function getPlatformInfo(a: Pick<TaskHistoryRow, 'task_category' | 'task_title' | 'task_target_url'>): {
  key: string;
  label: string;
} {
  const cat = (a.task_category || '').toLowerCase();
  const text = `${a.task_title || ''} ${a.task_target_url || ''}`.toLowerCase();

  if (cat === 'reddit_challenge') return { key: 'reddit', label: 'Challenge' };
  if (cat.startsWith('reddit')) return { key: 'reddit', label: 'Reddit' };
  if (cat === 'youtube_upload') return { key: 'youtube', label: 'YouTube' };
  if (cat === 'google_maps_review') return { key: 'google_maps', label: 'Google Maps' };
  if (cat === 'preferred_source') return { key: 'google', label: 'Google' };
  if (cat === 'facebook_group_comment' || cat === 'facebook_page_review') {
    return { key: 'facebook', label: 'Facebook' };
  }
  if (cat === 'avvo_review' || cat === 'avvo_comment') return { key: 'avvo', label: 'Avvo' };
  if (cat === 'yelp_review') return { key: 'yelp', label: 'Yelp' };
  if (cat === 'clutch_review' || cat === 'clutch_review_english') return { key: 'clutch', label: 'Clutch' };
  if (cat.startsWith('linkedin')) return { key: 'linkedin', label: 'LinkedIn' };
  if (cat === 'quora_upvote') return { key: 'quora', label: 'Quora' };
  if (cat === 'trustpilot_review') return { key: 'trustpilot', label: 'Trustpilot' };

  if (text.includes('youtube.com') || text.includes('youtu.be') || text.includes('youtube')) {
    return { key: 'youtube', label: 'YouTube' };
  }
  if (text.includes('reddit.com') || text.includes('r/')) {
    return { key: 'reddit', label: 'Reddit' };
  }
  if (text.includes('google.com/maps') || text.includes('maps.google') || text.includes('maps.app.goo.gl') || text.includes('google maps')) {
    return { key: 'google_maps', label: 'Google Maps' };
  }
  if (text.includes('facebook.com') || text.includes('fb.com')) {
    return { key: 'facebook', label: 'Facebook' };
  }
  if (text.includes('avvo.com')) return { key: 'avvo', label: 'Avvo' };
  if (text.includes('yelp.com')) return { key: 'yelp', label: 'Yelp' };
  if (text.includes('clutch.co')) return { key: 'clutch', label: 'Clutch' };
  if (text.includes('linkedin.com')) return { key: 'linkedin', label: 'LinkedIn' };
  if (text.includes('quora.com')) return { key: 'quora', label: 'Quora' };
  if (text.includes('trustpilot.com')) return { key: 'trustpilot', label: 'Trustpilot' };
  return { key: 'forum', label: 'Forum' };
}

function extractWorkProof(a: TaskHistoryRow) {
  const media = Array.isArray(a.proof_media) ? a.proof_media : [];
  const mediaImages = media
    .filter((m) => m?.type === 'image' && typeof m?.url === 'string' && m.url.trim())
    .map((m) => m.url!.trim());
  const images = Array.from(
    new Set([
      ...mediaImages,
      ...(a.proof_image_url ? [a.proof_image_url.trim()] : []),
    ].filter(Boolean))
  );
  const imageSet = new Set(images);

  const mediaLinks = media
    .filter((m) => m?.type === 'url' && typeof m?.url === 'string' && m.url.trim())
    .map((m) => m.url!.trim());
  const links = Array.from(
    new Set([
      ...(a.submitted_url ? [a.submitted_url.trim()] : []),
      ...(a.proof_url ? [a.proof_url.trim()] : []),
      ...mediaLinks,
    ].filter((u) => /^https?:\/\//i.test(u) && !imageSet.has(u)))
  );

  const cleanUserNote = (a.user_note || '')
    .replace(INTERNAL_NOTE_MARKERS, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    images,
    links,
    username: a.submitted_username?.trim() || '',
    comment: a.draft_comment?.trim() || '',
    userNote: cleanUserNote,
  };
}

function WorkProofDetails({
  row,
  tone,
  onOpenImage,
}: {
  row: TaskHistoryRow;
  tone: 'success' | 'danger';
  onOpenImage: (src: string, caption: string) => void;
}) {
  const { images, links, username, comment, userNote } = extractWorkProof(row);
  const targetUrl = row.task_target_url?.trim() || '';
  const hasAny = images.length > 0 || links.length > 0 || !!username || !!comment || !!userNote || !!targetUrl;
  if (!hasAny) return null;

  const chipBorder = tone === 'success' ? 'ring-success/20' : 'ring-danger/20';

  return (
    <div className={`mt-2.5 pt-2.5 border-t ${tone === 'success' ? 'border-success/15' : 'border-danger/15'} space-y-2`}>
      {username && (
        <p className="text-[11px] text-muted">
          Akun / nama submit: <span className="font-bold text-dark">{username}</span>
        </p>
      )}

      {(images.length > 0 || links.length > 0 || targetUrl) && (
        <div className="flex items-start gap-2.5 flex-wrap">
          {images.map((src, i) => (
            <button
              key={src + i}
              type="button"
              onClick={() => onOpenImage(src, row.task_title)}
              className={`block w-14 h-14 rounded-lg overflow-hidden ring-1 ${chipBorder} hover:ring-primary transition shrink-0 bg-white`}
              title={`Lihat screenshot ${i + 1}`}
            >
              <img src={src} alt={`Bukti ${i + 1}`} className="w-full h-full object-cover" />
            </button>
          ))}
          <div className="flex flex-wrap gap-1.5 items-center">
            {links.map((url, i) => (
              <a
                key={url + i}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg bg-white ring-1 ${chipBorder} text-primary hover:underline max-w-[230px] truncate`}
              >
                Link bukti {links.length > 1 ? i + 1 : ''} <ExternalLink size={10} className="shrink-0" />
              </a>
            ))}
            {targetUrl && (
              <a
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg bg-white ring-1 ${chipBorder} text-muted hover:text-dark hover:underline`}
              >
                Thread target <ExternalLink size={10} className="shrink-0" />
              </a>
            )}
          </div>
        </div>
      )}

      {comment && (
        <div className={`bg-white ring-1 ${chipBorder} rounded-lg p-2`}>
          <p className="text-[10px] uppercase font-bold tracking-wide text-muted mb-0.5">Komentar / Hasil Kerja</p>
          <p className="text-xs text-dark leading-snug whitespace-pre-wrap break-words">{comment}</p>
        </div>
      )}

      {userNote && (
        <p className="text-[11px] text-muted leading-snug">
          Catatan kamu: <span className="text-dark">{userNote}</span>
        </p>
      )}
    </div>
  );
}

export function TaskHistory() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [user, setUser] = React.useState<User | null>(null);
  const [searchParams] = useSearchParams();
  const [tab, setTab] = React.useState<Tab>(() => {
    const t = searchParams.get('tab');
    if (t === 'rejected') return 'rejected';
    return 'approved';
  });
  const [searchQuery, setSearchQuery] = React.useState('');
  const [platformFilter, setPlatformFilter] = React.useState<string>('all');
  const [lightbox, setLightbox] = React.useState<{ src: string; caption: string } | null>(null);

  React.useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { navigate('/login'); return; }
      setUser(data.user);
    })();
  }, [navigate]);

  const {
    data: myAssignments = [],
    isLoading: assignLoading,
    isError: assignError,
    error: assignErrObj,
    refetch: refetchAssign,
  } = useQuery<MyAssignmentRow[]>({
    queryKey: ['myAssignments', user?.id],
    queryFn: () => getMyPendingAssignments(),
    enabled: !!user?.id,
  });

  const {
    data: taskHistory = [],
    isLoading: historyLoading,
    isError: historyError,
    error: historyErrObj,
    refetch: refetchHistory,
  } = useQuery<TaskHistoryRow[]>({
    queryKey: ['taskHistory', user?.id],
    queryFn: () => getMyTaskHistory(),
    enabled: !!user?.id,
  });

  const loading = assignLoading || historyLoading;
  const hasLoadError = assignError || historyError;

  const liveRejected = myAssignments.filter((a) => a.status === 'rejected');
  const liveRejectedIds = new Set(liveRejected.map((a) => a.id));
  const historyRejectedByAssignment = new Map<string, TaskHistoryRow>();
  for (const row of taskHistory) {
    if (row.status === 'rejected' && !historyRejectedByAssignment.has(row.assignment_id)) {
      historyRejectedByAssignment.set(row.assignment_id, row);
    }
  }

  const approvedHistory = taskHistory.filter((a) => a.status === 'approved');

  const rejectedHistory = [
    ...liveRejected.map((a): TaskHistoryRow => {
      const snap = historyRejectedByAssignment.get(a.id);
      return {
        id: `live-${a.id}`,
        assignment_id: a.id,
        task_id: a.task_id,
        task_code: a.task_code ?? snap?.task_code ?? null,
        status: 'rejected',
        admin_notes: a.admin_notes,
        can_retry: a.can_retry,
        proof_url: a.proof_url || snap?.proof_url || null,
        submitted_url: snap?.submitted_url || null,
        submitted_username: snap?.submitted_username || null,
        proof_image_url: snap?.proof_image_url || null,
        proof_media: snap?.proof_media || null,
        draft_comment: a.draft_comment || snap?.draft_comment || null,
        user_note: snap?.user_note || null,
        event_at: a.updated_at,
        task_title: a.task_title,
        task_category: a.task_category,
        task_reward: a.task_reward,
        task_target_url: a.task_target_url,
      };
    }),
    ...taskHistory.filter((a) => a.status === 'rejected' && !liveRejectedIds.has(a.assignment_id)),
  ];

  const retryMutation = useMutation({
    mutationFn: retryRejectedAssignment,
    onSuccess: (_, assignmentId) => {
      const assignment = myAssignments.find((a) => a.id === assignmentId);
      toast.success('OK, coba lagi');
      queryClient.invalidateQueries({ queryKey: ['myAssignments', user?.id] });
      queryClient.invalidateQueries({ queryKey: ['taskHistory', user?.id] });
      queryClient.invalidateQueries({ queryKey: ['eligibleTasks', user?.id] });
      if (assignment) navigate(`/task/${assignment.task_id}`);
    },
    onError: (e: unknown) => toast.error(`Gagal: ${e instanceof Error ? e.message : String(e)}`),
  });

  if (!user || loading) {
    return (
      <Layout userRole="army">
        <div className="space-y-3"><CardSkeleton /><CardSkeleton /></div>
      </Layout>
    );
  }

  const rawList = tab === 'approved' ? approvedHistory : rejectedHistory;

  const platformOptionsMap = new Map<string, string>();
  for (const row of rawList) {
    const info = getPlatformInfo(row);
    if (!platformOptionsMap.has(info.key)) {
      platformOptionsMap.set(info.key, info.key === 'reddit' ? 'Reddit' : info.label);
    }
  }
  const platformOptions: Array<{ key: string; label: string }> = [
    { key: 'all', label: 'Semua' },
    ...Array.from(platformOptionsMap.entries()).map(([key, label]) => ({ key, label })),
  ];
  const effectivePlatformFilter = platformOptions.some((p) => p.key === platformFilter)
    ? platformFilter
    : 'all';

  const list = rawList
    .filter((a) => effectivePlatformFilter === 'all' || getPlatformInfo(a).key === effectivePlatformFilter)
    .filter((a) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        matchesTaskCodeQuery(a, searchQuery) ||
        (a.task_title || '').toLowerCase().includes(q) ||
        (a.submitted_username || '').toLowerCase().includes(q) ||
        (a.draft_comment || '').toLowerCase().includes(q) ||
        (a.admin_notes || '').toLowerCase().includes(q)
      );
    });

  // Stats — challenge tasks credit Tabungan Retensi rather than immediate cash.
  const totalApproved = approvedHistory.length;
  const totalCashEarned = approvedHistory.reduce(
    (sum, a) => sum + ((a.task_category as string) === 'reddit_challenge' ? 0 : (a.task_reward || 0)),
    0
  );
  const challengeCount = approvedHistory.filter((a) => (a.task_category as string) === 'reddit_challenge').length;

  return (
    <Layout userRole="army">
      <div className="max-w-2xl mx-auto pb-8">
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <button
            onClick={() => navigate('/tasks')}
            className="tap-shrink p-2 -ml-2 rounded-lg hover:bg-light text-muted hover:text-dark"
            aria-label="Kembali ke task"
          >
            <ArrowLeft size={22} />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold">Riwayat Task</h1>
            <p className="text-xs text-muted">
              {totalApproved} task approved · Total earned Rp{totalCashEarned.toLocaleString('id-ID')}
              {challengeCount > 0 ? ` · ${challengeCount} challenge retensi` : ''}
            </p>
          </div>
        </div>

        {/* Error banner — never silently pretend 0 tasks if RPC failed */}
        {hasLoadError && (
          <Card className="mb-4 bg-danger/10 ring-1 ring-danger/30" padding="sm">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle size={18} className="text-danger shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold text-sm text-danger">Gagal memuat riwayat pekerjaan</p>
                  <p className="text-xs text-danger/85 mt-0.5 break-words">
                    {((historyErrObj || assignErrObj) as Error)?.message || 'Coba muat ulang halaman beberapa saat lagi.'}
                  </p>
                </div>
              </div>
              <Button
                onClick={() => { void refetchHistory(); void refetchAssign(); }}
                variant="outline"
                size="sm"
                className="shrink-0 !border-danger !text-danger hover:!bg-danger hover:!text-white"
              >
                <RefreshCw size={13} /> Muat Ulang
              </Button>
            </div>
          </Card>
        )}

        {/* Tab switcher */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          <button
            onClick={() => setTab('approved')}
            className={`tap-shrink min-h-[48px] rounded-xl font-bold text-sm flex items-center justify-center gap-2 ${
              tab === 'approved'
                ? 'bg-success text-white shadow-md shadow-success/30'
                : 'bg-light text-dark ring-1 ring-border hover:ring-success/40'
            }`}
          >
            <CheckCircle2 size={16} />
            Approved ({approvedHistory.length})
          </button>
          <button
            onClick={() => setTab('rejected')}
            className={`tap-shrink min-h-[48px] rounded-xl font-bold text-sm flex items-center justify-center gap-2 ${
              tab === 'rejected'
                ? 'bg-danger text-white shadow-md shadow-danger/30'
                : 'bg-light text-dark ring-1 ring-border hover:ring-danger/40'
            }`}
          >
            <XCircle size={16} />
            Reject ({rejectedHistory.length})
          </button>
        </div>

        {/* Search */}
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari Task ID (TSK#...), judul, username, atau komentar..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-light border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
          />
        </div>

        {/* Platform filter chips */}
        {platformOptions.length > 1 && (
          <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
            {platformOptions.map((opt) => (
              <button
                key={opt.key}
                onClick={() => setPlatformFilter(opt.key)}
                className={`tap-shrink px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition ${
                  effectivePlatformFilter === opt.key
                    ? 'bg-primary text-white shadow-sm'
                    : 'bg-light text-muted ring-1 ring-border hover:ring-primary/40'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Results count */}
        {list.length !== rawList.length && (
          <p className="text-[10px] text-muted mb-3">
            {list.length} dari {rawList.length} task ditampilkan
          </p>
        )}

        {/* List */}
        {list.length === 0 ? (
          <Card className="text-center py-12">
            <div className="text-5xl mb-3">{tab === 'approved' ? '🎯' : '📭'}</div>
            <p className="font-bold">
              {rawList.length === 0
                ? tab === 'approved' ? 'Belum ada task approved' : 'Belum ada task ditolak'
                : 'Tidak ada yang cocok'
              }
            </p>
            <p className="text-sm text-muted mt-1">
              {rawList.length === 0
                ? tab === 'approved'
                  ? 'Kerjain task pertama kamu, approved masuk sini otomatis.'
                  : 'Task yang ditolak admin bakal muncul di sini beserta alasannya.'
                : 'Coba kata kunci atau filter lain.'
              }
            </p>
            {rawList.length > 0 && (
              <Button onClick={() => { setSearchQuery(''); setPlatformFilter('all'); }} variant="primary" size="sm" className="mt-4">
                Reset filter
              </Button>
            )}
            {rawList.length === 0 && (
              <Button onClick={() => navigate('/tasks')} variant="primary" size="md" className="mt-4">
                Lihat task aktif
              </Button>
            )}
          </Card>
        ) : (
          <div className="space-y-2.5">
            {tab === 'approved' && list.map((a) => {
              const platform = getPlatformInfo(a);
              const isChallenge = (a.task_category as string) === 'reddit_challenge';
              return (
                <Card key={a.id} padding="sm" className="ring-1 ring-success/25 bg-success/5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm leading-snug">{a.task_title}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <TaskIdBadge task={a} showLabel />
                        <span className="text-[10px] text-muted">
                          {new Date(a.event_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-success/15 text-success uppercase">
                          {platform.label}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold text-success money">
                        {isChallenge ? 'Retensi' : `+Rp${(a.task_reward || 0).toLocaleString('id-ID')}`}
                      </p>
                      <span className="text-[10px] font-bold text-success">
                        {isChallenge ? '✅ Tabungan Retensi' : '✅ Approved'}
                      </span>
                    </div>
                  </div>
                  <WorkProofDetails
                    row={a}
                    tone="success"
                    onOpenImage={(src, caption) => setLightbox({ src, caption })}
                  />
                </Card>
              );
            })}

            {tab === 'rejected' && list.map((a) => {
              const isLive = a.id.startsWith('live-');
              const isFinal = !a.can_retry;
              const isTimeout = (a.admin_notes || '').startsWith('Auto-cancelled');
              const platform = getPlatformInfo(a);
              return (
                <Card
                  key={a.id}
                  padding="sm"
                  className={`ring-1 ${isLive ? (isFinal ? 'ring-danger/60 bg-danger/10' : 'ring-danger/40 bg-danger/5') : 'ring-danger/20 bg-danger/5'}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                        <p className="font-bold text-sm leading-snug">{a.task_title}</p>
                        {isTimeout && (
                          <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-wide bg-warning/20 text-amber-900 px-1.5 py-0.5 rounded">
                            <Clock size={9} /> Waktu Habis
                          </span>
                        )}
                        {!isTimeout && isFinal && (
                          <span className="text-[9px] font-extrabold uppercase tracking-wide bg-danger text-white px-1.5 py-0.5 rounded">
                            FINAL
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <TaskIdBadge task={a} showLabel />
                        <p className="text-[10px] text-muted">
                          {isTimeout ? 'Kedaluwarsa ' : 'Ditolak '}
                          {new Date(a.event_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </p>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-danger/10 text-danger uppercase">
                          {platform.label}
                        </span>
                      </div>
                    </div>
                    <p className="text-sm font-extrabold text-muted money shrink-0 line-through">
                      Rp{(a.task_reward || 0).toLocaleString('id-ID')}
                    </p>
                  </div>
                  {a.admin_notes && (
                    <div className="bg-white ring-1 ring-danger/30 rounded-lg p-2 mb-2">
                      <p className="text-[10px] uppercase font-bold tracking-wide text-danger mb-0.5">
                        {isTimeout ? 'Keterangan' : 'Alasan ditolak'}
                      </p>
                      <p className="text-xs text-dark leading-snug whitespace-pre-wrap">{a.admin_notes}</p>
                    </div>
                  )}
                  <WorkProofDetails
                    row={a}
                    tone="danger"
                    onOpenImage={(src, caption) => setLightbox({ src, caption })}
                  />
                  {isLive && !isFinal && (
                    <Button
                      onClick={() => retryMutation.mutate(a.assignment_id)}
                      loading={retryMutation.isPending}
                      variant="primary"
                      size="sm"
                      fullWidth
                      className="mt-2.5 !bg-danger hover:!brightness-110"
                    >
                      <RotateCcw size={14} /> Coba Lagi (upload bukti baru)
                    </Button>
                  )}
                  {isLive && isFinal && (
                    <div className="mt-2.5 bg-white ring-1 ring-danger/20 rounded-lg p-2 text-center">
                      <p className="text-xs font-bold text-danger">
                        {isTimeout
                          ? 'Slot task sudah ditutup / melewati batas waktu'
                          : 'Reject final — task ini tidak bisa di-submit ulang'}
                      </p>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Screenshot lightbox */}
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
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightbox.src}
              alt={lightbox.caption || 'Screenshot bukti'}
              className="max-w-full max-h-[80vh] object-contain rounded-lg"
            />
            {lightbox.caption && (
              <p className="text-white text-sm mt-3 text-center max-w-prose">{lightbox.caption}</p>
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
