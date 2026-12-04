import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus, X, Download, ExternalLink, Zap, Pencil, Calendar, ClipboardList, ShieldCheck, Clock3, Users, GripVertical, Eye, EyeOff, Trash2, AlertTriangle, RefreshCw, Search } from 'lucide-react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import { Layout } from '../../components/Layout';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { CardSkeleton } from '../../components/Skeleton';
import { TaskIdBadge } from '../../components/TaskIdBadge';
import { AdminSlotAssetsPanel } from '../../components/AdminSlotAssetsPanel';
import { supabase } from '../../lib/supabase';
import { toast } from '../../components/Toast';
import { listPendingRedditOrders, importRedditOrder, adminUpdateTask, adminCreateTask, adminUpdateTaskStatus, adminDeleteTask, adminReviewTaskEligibility, adminCancelInProgressAssignment, isInvalidOrSearchTaskUrl, verifyTaskUrlsBatch, adminMarkTaskUrlHealth } from '../../lib/api';
import { cleanInternalText, stripClientSuppliedTexts } from '../../lib/internalText';
import { matchesTaskCodeQuery, resolveTaskCode } from '../../lib/taskCode';

// Convert ISO timestamp to local-datetime input format (YYYY-MM-DDTHH:mm).
function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Local-datetime input value (YYYY-MM-DDTHH:mm) to ISO string. Empty means null.
function localInputToIso(s: string): string | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const COMMENT_PRESETS = [5000, 8000, 11000, 14000, 17000, 20000];
const UPVOTE_PRESETS  = [500, 1000, 1500, 2000];
// LEVEL_OPTIONS removed; gates now use min_karma + min_age directly.

type FilterKey = 'all' | 'pending_review' | 'draft' | 'active' | 'paused' | 'broken' | 'hidden';
type TaskStatus = 'draft' | 'active' | 'paused' | 'completed';
type TaskCategory = 'reddit_upvote' | 'reddit_comment' | 'reddit_post_thread' | 'forum_comment' | 'youtube_upload';

function isBrokenTask(t: Pick<TaskRow, 'url_status' | 'target_url' | 'task_category'>): boolean {
  if (t.url_status && ['gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url'].includes(t.url_status)) {
    return true;
  }
  if ((t.task_category as string) !== 'reddit_challenge' && isInvalidOrSearchTaskUrl(t.target_url)) {
    return true;
  }
  return false;
}

const TASK_CATEGORY_OPTIONS: Array<[TaskCategory, string, string, number]> = [
  ['reddit_upvote', 'Upvote', 'Rp500-1K', 500],
  ['reddit_comment', 'Reddit comment', 'Rp3K-5K', 3000],
  ['forum_comment', 'Forum comment', 'Rp3K-5K', 3000],
  ['reddit_post_thread', 'Post thread', 'Rp5K-10K', 5000],
  ['youtube_upload', 'YouTube upload', 'Rp10K', 10000],
];

type TaskRow = {
  id: string;
  title: string | null;
  description: string | null;
  brief: string | null;
  post_to_wa_group: boolean | null;
  wa_group_draft: string | null;
  target_url: string | null;
  task_type: 'upvote' | 'comment' | 'upload' | string | null;
  task_category: TaskCategory | null;
  reward_amount: number;
  current_assignments: number | null;
  max_assignments: number | null;
  per_account_limit: number | null;
  min_level: number | null;
  min_karma: number | null;
  min_account_age_days: number | null;
  start_at: string | null;
  end_at: string | null;
  status: TaskStatus;
  display_order: number;
  is_hidden: boolean;
  task_code?: string | null;
  source_order_id?: number | null;
  source_order?: { status?: string | null; user_id?: string | null } | null;
  task_assignments?: Array<{ status: string }>;
  eligibility_status?: 'legacy' | 'pending' | 'approved' | 'revision' | 'rejected' | null;
  eligibility_reason?: string | null;
  url_status?: string | null;
  url_check_error?: string | null;
};

const FILTERS: Array<[FilterKey, string, (tasks: TaskRow[], stats: { all_clean: number; draft: number; active: number; paused: number; broken: number; hidden: number; pending_review: number }) => number]> = [
  ['all', 'Semua', (_tasks, stats) => stats.all_clean],
  ['pending_review', 'Review Kelayakan', (_tasks, stats) => stats.pending_review],
  ['draft', 'Draft', (_tasks, stats) => stats.draft],
  ['active', 'Aktif', (_tasks, stats) => stats.active],
  ['paused', 'Paused', (_tasks, stats) => stats.paused],
  ['broken', 'Link Rusak', (_tasks, stats) => stats.broken],
  ['hidden', 'Hidden', (_tasks, stats) => stats.hidden],
];

// Sortable task row for drag-and-drop reordering in the admin queue.
function SortableTaskItem({
  task,
  onEdit,
  onToggleStatus,
  onToggleHidden,
  onDelete,
  onReviewEligibility,
  onCancelInProgress,
  onRefundBrokenOrder,
}: {
  task: TaskRow;
  onEdit: (t: TaskRow) => void;
  onToggleStatus: (t: TaskRow) => void;
  onToggleHidden: (t: TaskRow) => void;
  onDelete: (t: TaskRow) => void;
  onReviewEligibility?: (t: TaskRow, decision: 'approved' | 'revision' | 'rejected', reason?: string) => void;
  onCancelInProgress?: (t: TaskRow) => void;
  onRefundBrokenOrder?: (t: TaskRow) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });

  const approvedCount = (task as any).task_assignments?.filter((a: any) => a.status === 'approved').length || 0;
  const workingCount = (task as any).task_assignments?.filter((a: any) => a.status === 'in_progress').length || 0;
  const waitingCount = (task as any).task_assignments?.filter((a: any) => a.status === 'submitted').length || 0;
  const approvedPct = Math.min(100, Math.round((approvedCount / Math.max(1, Number(task.max_assignments || 1))) * 100));
  const [slotAssetsOpen, setSlotAssetsOpen] = React.useState(false);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 'auto',
    position: 'relative' as const,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <Card padding="sm" className={isDragging ? 'opacity-50 shadow-xl ring-2 ring-primary' : ''}>
        <div className="flex items-start gap-2">
          <button
            {...attributes}
            {...listeners}
            className="tap-shrink mt-1 p-1 text-muted hover:text-dark rounded-lg hover:bg-light"
            aria-label="Drag untuk reorder"
            title="Drag untuk reorder"
          >
            <GripVertical size={18} />
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-3 mb-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <TaskIdBadge task={task} showLabel />
                  <span className="text-[10px] uppercase tracking-wide font-bold bg-light text-muted px-2 py-0.5 rounded-full">
                    {formatTaskCategory(task)}
                  </span>
                  <span className={`text-[10px] uppercase tracking-wide font-bold px-2 py-0.5 rounded-full ${
                    task.status === 'active' ? 'bg-success/15 text-success' :
                    task.status === 'paused' ? 'bg-warning/15 text-warning' :
                    task.status === 'completed' ? 'bg-light text-dark' : 'bg-light text-muted'
                  }`}>
                    {formatStatus(task.status)}
                  </span>
                  {task.eligibility_status === 'pending' && (
                    <span className="text-[10px] uppercase tracking-wide font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full ring-1 ring-amber-300">
                      ⏳ Butuh Review Kelayakan
                    </span>
                  )}
                  {task.is_hidden && (
                    <span className="text-[10px] uppercase tracking-wide font-bold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                      Hidden
                    </span>
                  )}
                  {task.url_status && ['gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url'].includes(task.url_status) && (
                    <span
                      className="text-[10px] uppercase tracking-wide font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full ring-1 ring-rose-300 inline-flex items-center gap-1"
                      title={task.url_check_error || task.url_status}
                    >
                      <AlertTriangle size={10} />
                      {task.url_status === 'gone_410' ? '410 Gone' : task.url_status === 'not_found_404' ? '404 Dead' : task.url_status === 'closed_topic' ? 'Topic Ditutup' : task.url_status === 'search_page' ? 'Halaman Search' : 'URL Invalid'}
                    </span>
                  )}
                </div>
                <p className="font-bold leading-snug">
                  {task.title}
                </p>
                <p className="text-xs text-muted line-clamp-1">{formatTaskDescription(task)}</p>
                {((task.brief && task.brief.trim()) || task.source_order_id) && (
                  <details
                    className="mt-1.5"
                    onToggle={(e) => setSlotAssetsOpen((e.currentTarget as HTMLDetailsElement).open)}
                  >
                    <summary className="text-[11px] font-bold text-warning bg-warning/10 px-2 py-0.5 rounded-full inline-flex items-center gap-1 cursor-pointer hover:bg-warning/20 list-none">
                      {task.source_order_id ? 'Brief & aset per slot - klik buka' : 'Brief lengkap - klik buka'}
                    </summary>
                    <div className="mt-2 space-y-2">
                      {(() => {
                        if (!task.brief || !task.brief.trim()) return null;
                        const cleanedBriefParts = splitForumBrief(
                          stripClientSuppliedTexts(task.brief, { stripSingular: Number(task.max_assignments || 1) > 1 }),
                        );
                        return (
                          <>
                            {cleanedBriefParts.commentPost && (
                              <div className="p-2.5 bg-yellow-50 ring-1 ring-yellow-200 rounded-lg text-xs whitespace-pre-line leading-relaxed text-yellow-950">
                                <p className="font-extrabold uppercase text-[10px] mb-1">Brief / Comment</p>
                                {cleanInternalText(cleanedBriefParts.commentPost || '-')}
                              </div>
                            )}
                            {cleanedBriefParts.standardBrief && (
                              <div className="p-2.5 bg-sky-50 ring-1 ring-sky-200 rounded-lg text-xs whitespace-pre-line leading-relaxed text-sky-950">
                                <p className="font-extrabold uppercase text-[10px] mb-1">Standard Brief</p>
                                {cleanInternalText(cleanedBriefParts.standardBrief || '-')}
                              </div>
                            )}
                          </>
                        );
                      })()}
                      {task.source_order_id && (
                        <div className="p-2.5 bg-amber-50/70 ring-1 ring-amber-200 rounded-lg space-y-2">
                          <p className="font-extrabold uppercase text-[10px] text-amber-900">
                            Jatah Per Slot (1 Army = 1 Draf + Foto Unik)
                          </p>
                          <AdminSlotAssetsPanel
                            orderId={task.source_order_id}
                            enabled={slotAssetsOpen}
                            tone="amber"
                          />
                        </div>
                      )}
                      {(task.post_to_wa_group || Boolean(task.wa_group_draft?.trim())) && (
                        <div className="p-2.5 bg-green-50 ring-1 ring-green-200 rounded-lg text-xs whitespace-pre-line leading-relaxed text-green-950">
                          <p className="font-extrabold uppercase text-[10px] mb-1">
                            Draft WA Group {task.post_to_wa_group ? '(siap dipost manual)' : '(preview)'}
                          </p>
                          {cleanInternalText(task.wa_group_draft || '-')}
                        </div>
                      )}
                    </div>
                  </details>
                )}
              </div>
              <p className="text-lg font-extrabold text-primary money shrink-0">
                Rp{task.reward_amount.toLocaleString('id-ID')}
              </p>
            </div>

            {task.eligibility_status === 'pending' && onReviewEligibility && (
              <div className="my-2 p-2.5 bg-amber-50 rounded-xl ring-1 ring-amber-200 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="text-xs font-bold text-amber-900">Task Reddit Butuh Review Kelayakan Dispatch</p>
                  <p className="text-[11px] text-amber-700">Pastikan thread aktif, topik relevan, dan brief patuh aturan subreddit sebelum dibuka ke army.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onReviewEligibility(task, 'approved')}
                    className="tap-shrink px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                  >
                    ✓ Loloskan & Aktifkan
                  </button>
                  <button
                    onClick={() => {
                      const reason = window.prompt('Masukkan alasan penolakan / revisi:') || '';
                      if (reason) onReviewEligibility(task, 'rejected', reason);
                    }}
                    className="tap-shrink px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm"
                  >
                    ✕ Tolak
                  </button>
                </div>
              </div>
            )}

            <div className="mb-2">
              <div className="h-1.5 rounded-full bg-light overflow-hidden">
                <div
                  className="h-full bg-primary"
                  style={{ width: approvedPct + '%' }}
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-muted flex-wrap">
                <span className="font-bold text-dark">
                  {approvedCount}/{task.max_assignments} selesai
                </span>
                {workingCount > 0 && (
                  <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                    {workingCount} dikerjakan
                    {onCancelInProgress && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm('Lepas slot pengerjaan task ini agar bisa langsung diambil oleh member lain?')) {
                            onCancelInProgress(task);
                          }
                        }}
                        className="text-[9px] text-danger hover:underline font-bold ml-0.5 cursor-pointer"
                        title="Lepas slot dan kembalikan ke antrean publik"
                      >
                        [Lepas Slot]
                      </button>
                    )}
                  </span>
                )}
                {waitingCount > 0 && (
                  <span className="text-[10px] bg-warning/10 text-warning px-1.5 py-0.5 rounded-full font-semibold">
                    {waitingCount} menunggu review
                  </span>
                )}
                <span className="text-[10px]">
                  ({task.current_assignments}/{task.max_assignments} slot terpakai)
                </span>
                <span>-</span>
                <span>{formatGate(task)}</span>
                {(task.start_at || task.end_at) && (
                  <span className="text-[10px] bg-light px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
                    <Calendar size={10} />
                    {task.start_at ? new Date(task.start_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '-'}
                    {' to '}
                    {task.end_at ? new Date(task.end_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '-'}
                  </span>
                )}
                {task.source_order_id && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                    task.source_order?.status === 'cancelled' ? 'bg-danger/10 text-danger' :
                    isBrokenTask(task) ? 'bg-rose-100 text-rose-800' :
                    task.status === 'completed' ? 'bg-success/15 text-success' :
                    task.status === 'paused' ? 'bg-slate-100 text-slate-700' :
                    'bg-warning/10 text-warning'
                  }`}>
                    B2B {
                      task.source_order?.status === 'cancelled'
                        ? '✕ Order Cancelled'
                        : isBrokenTask(task)
                        ? '⏸️ Menunggu Client (Link Rusak)'
                        : task.status === 'completed'
                        ? '✓ Complete'
                        : task.status === 'paused'
                        ? '⏸️ Paused'
                        : '⏳ Processing'
                    }
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={() => onEdit(task)}
                  className="text-primary font-bold hover:underline flex items-center gap-1"
                  title="Edit semua parameter"
                >
                  <Pencil size={12} /> Edit
                </button>
                {!(isBrokenTask(task) && task.status !== 'active') ? (
                  <button
                    onClick={() => onToggleStatus(task)}
                    className="text-primary font-bold hover:underline"
                  >
                    {task.status === 'active' ? 'Pause' : 'Activate'}
                  </button>
                ) : (
                  task.source_order_id && task.source_order?.status !== 'cancelled' && task.source_order?.status !== 'completed' && waitingCount === 0 && onRefundBrokenOrder && (
                    <button
                      onClick={() => onRefundBrokenOrder(task)}
                      className="text-rose-700 font-bold hover:underline"
                      title="Cancel order di Straight, refund saldo penuh ke client, dan sembunyikan task rusak ini"
                    >
                      Refund Client
                    </button>
                  )
                )}
                <button
                  onClick={() => onToggleHidden(task)}
                  className={`font-bold hover:underline flex items-center gap-1 ${task.is_hidden ? 'text-success' : 'text-muted'}`}
                  title={task.is_hidden ? 'Tampilkan ke army' : 'Sembunyikan dari army'}
                >
                  {task.is_hidden ? <><Eye size={12} /> Tampilkan</> : <><EyeOff size={12} /> Sembunyikan</>}
                </button>
                <button
                  onClick={() => onDelete(task)}
                  className="text-danger font-bold hover:underline flex items-center gap-1"
                  title="Hapus task permanen"
                >
                  <Trash2 size={12} /> Hapus
                </button>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function AdminTaskQueue() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [showSheet, setShowSheet] = React.useState(false);
  const [filter, setFilter] = React.useState<FilterKey>('all');
  const [searchQuery, setSearchQuery] = React.useState('');
  // Scope separates Regular tasks from Reddit Army challenge tasks
  // (task_category='reddit_challenge') so they don't mix in one list.
  const [scope, setScope] = React.useState<'all' | 'regular' | 'army'>('all');
  const [bulkImporting, setBulkImporting] = React.useState(false);
  // Edit-sheet state, pre-populated when admin clicks "Edit" on a task row.
  const [editingTask, setEditingTask] = React.useState<TaskRow | null>(null);
  const [editForm, setEditForm] = React.useState({
    title: '',
    description: '',
    brief: '',
    post_to_wa_group: false,
    wa_group_draft: '',
    target_url: '',
    task_category: 'reddit_comment' as TaskCategory,
    reward_amount: '0',
    max_assignments: '1',
    per_account_limit: '1',
    min_karma: '',
    min_account_age_days: '',
    start_at: '',
    end_at: '',
    status: 'draft' as 'draft' | 'active' | 'paused' | 'completed',
  });

  // Blast modal state
  const [blastTask, setBlastTask] = React.useState<TaskRow | null>(null);
  const [blastMode, setBlastMode] = React.useState<'test' | 'blast' | 'skip'>('blast');
  const [blastTestPhone, setBlastTestPhone] = React.useState('');
  const [blastLoading, setBlastLoading] = React.useState(false);

  // Use string state for number inputs so users on mobile can delete the
  // leading 0 and type freely. Parsed to int on submit. Empty = 0.
  const [form, setForm] = React.useState({
    title: '',
    description: '',
    brief: '',
    post_to_wa_group: false,
    wa_group_draft: '',
    target_url: '',
    task_category: 'reddit_comment' as TaskCategory,
    reward_amount: '8000',
    max_assignments: '5',
    per_account_limit: '1',
    min_karma: '',
    min_account_age_days: '',
  });

  React.useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      // Keep session warm; no need to store user locally since adminCreateTask uses auth.uid().
      if (!data.user) navigate('/login');
    });
  }, [navigate]);

  const { data: tasks = [], isLoading, refetch } = useQuery({
    queryKey: ['adminTasks'],
    queryFn: async () => {
      const { data } = await supabase
        .from('tasks')
        .select('*, task_assignments(id, status), source_order:source_order_id(status, user_id)')
        .order('display_order', { ascending: true })
        .order('created_at', { ascending: false });
      return (data || []) as TaskRow[];
    },
  });

  const refundBrokenOrderMutation = useMutation({
    mutationFn: async (task: TaskRow) => {
      if (!task.source_order_id) throw new Error('Order B2B tidak ditemukan');
      const { error } = await supabase.rpc('fn_client_cancel_order', {
        p_order_id: task.source_order_id,
        p_reason: `Refund otomatis admin: ${task.url_check_error || task.url_status || 'Link target 410/search/closed'}`,
      });
      if (error) throw error;
      await supabase.rpc('admin_update_task_hidden', { p_task_id: task.id, p_hidden: true });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminTasks'] });
      toast.success('Order client dibatalkan, saldo di-refund penuh, dan task rusak disembunyikan.');
    },
    onError: (err: any) => {
      toast.error(err?.message || 'Gagal refund order client');
    },
  });

  const cancelInProgressMutation = useMutation({
    mutationFn: async (task: TaskRow) => {
      const inProg = (task as any).task_assignments?.find((a: any) => a.status === 'in_progress');
      if (!inProg?.id) throw new Error('Tidak ada assignment in_progress');
      await adminCancelInProgressAssignment(inProg.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminTasks'] });
      toast.success('Slot pengerjaan berhasil dilepas ke publik.');
    },
    onError: (err: any) => {
      toast.error(err?.message || 'Gagal melepas slot');
    },
  });

  // Parse string state to int with sensible defaults. Empty = 0.
  const parseInt0 = (s: string) => {
    const n = parseInt(s, 10);
    return Number.isNaN(n) ? 0 : n;
  };
  const parseInt1 = (s: string) => {
    const n = parseInt(s, 10);
    return Number.isNaN(n) || n < 1 ? 1 : n;
  };

  const create = useMutation({
    mutationFn: async (publishStatus: 'draft' | 'active') => {
      await adminCreateTask({
        title: form.title,
        description: form.description,
        brief: form.brief,
        target_url: form.target_url,
        task_category: form.task_category,
        reward_amount: parseInt0(form.reward_amount),
        max_assignments: parseInt1(form.max_assignments),
        per_account_limit: parseInt1(form.per_account_limit),
        min_karma: parseInt0(form.min_karma),
        min_account_age_days: parseInt0(form.min_account_age_days),
        post_to_wa_group: form.post_to_wa_group,
        wa_group_draft: form.wa_group_draft,
        status: publishStatus,
      });
    },
    onSuccess: (_data, publishStatus) => {
      toast.success(publishStatus === 'draft' ? 'Disimpan sebagai draft' : 'Task aktif & visible buat army');
      setForm({ title: '', description: '', brief: '', post_to_wa_group: false, wa_group_draft: '', target_url: '', task_category: 'reddit_comment', reward_amount: '8000', max_assignments: '5', per_account_limit: '1', min_karma: '', min_account_age_days: '' });
      setShowSheet(false);
      refetch();
    },
    onError: (e: unknown) => toast.error(errorMessage(e, 'Gagal membuat task')),
  });

  const toggleStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'active' | 'paused' }) => {
      await adminUpdateTaskStatus(id, status);
    },
    onSuccess: () => { toast.success('Status diupdate'); refetch(); },
    onError: (e: any) => toast.error(e?.message || 'Gagal update status'),
  });

  const toggleHidden = useMutation({
    mutationFn: async ({ id, hidden }: { id: string; hidden: boolean }) => {
      const { error } = await supabase.from('tasks').update({ is_hidden: hidden }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.hidden ? 'Task disembunyikan dari army' : 'Task ditampilkan kembali');
      refetch();
    },
    onError: () => toast.error('Gagal update visibilitas'),
  });

  // Delete task with confirmation modal
  const [deleteTarget, setDeleteTarget] = React.useState<TaskRow | null>(null);
  const deleteMutation = useMutation({
    mutationFn: async (taskId: string) => adminDeleteTask(taskId),
    onSuccess: (data) => {
      if (data?.ok) {
        toast.success('Task berhasil dihapus');
        setDeleteTarget(null);
        refetch();
      } else {
        toast.error(data?.message || 'Gagal menghapus task');
      }
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal menghapus task'),
  });

  // Drag-and-drop sensors: pointer + touch so it works on desktop and mobile.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = filtered.findIndex((t) => t.id === active.id);
    const newIndex = filtered.findIndex((t) => t.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(filtered, oldIndex, newIndex);
    // Persist new order for the visible tasks. Non-visible tasks keep their old order.
    const updates = reordered.map((t, i) => ({
      id: t.id,
      display_order: (i + 1) * 1000,
    }));
    // Use individual updates instead of upsert — upsert would try INSERT
    // and fail because status is NOT NULL without a DEFAULT.
    Promise.all(
      updates.map((u) =>
        supabase.from('tasks').update({ display_order: u.display_order }).eq('id', u.id)
      )
    ).then((results) => {
      const errors = results.filter((r) => r.error);
      if (errors.length > 0) {
        toast.error('Gagal menyimpan urutan');
      } else {
        toast.success('Urutan task diupdate');
        refetch();
      }
    });
  };
  const sendTaskBlast = async (taskId: string, testMode: boolean, testPhone?: string) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error('Not authenticated');

    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-task-blast`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          task_id: taskId,
          test_mode: testMode,
          test_whatsapp: testPhone || undefined,
        }),
      }
    );

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Blast failed');
    return data;
  };

  // Straight Ltd order queue import into PeTa tasks. The list shows
  // pending orders that haven't been imported yet; admin can one-click
  // import each, or batch-import all at once.
  const { data: pendingOrders = [], isLoading: ordersLoading } = useQuery({
    queryKey: ['pendingRedditOrders'],
    queryFn: listPendingRedditOrders,
  });

  const importOrderMutation = useMutation({
    mutationFn: (orderId: number) => importRedditOrder({ orderId }),
    onSuccess: () => {
      toast.success('Order di-import sebagai task');
      queryClient.invalidateQueries({ queryKey: ['pendingRedditOrders'] });
      queryClient.invalidateQueries({ queryKey: ['adminTasks'] });
    },
    onError: (e: unknown) => toast.error(`Import gagal: ${errorMessage(e, 'Unknown error')}`),
  });

  // Open Edit sheet for a task and pre-populate form with current values.
  const openEdit = (t: TaskRow) => {
    setEditForm({
      title: t.title || '',
      description: t.description || '',
      brief: t.brief || '',
      post_to_wa_group: Boolean(t.post_to_wa_group),
      wa_group_draft: t.wa_group_draft || '',
      target_url: t.target_url || '',
      task_category: (t.task_category ||
        (t.task_type === 'upvote' ? 'reddit_upvote' : 'reddit_comment')) as TaskCategory,
      reward_amount: String(t.reward_amount ?? 0),
      max_assignments: String(t.max_assignments ?? 1),
      per_account_limit: String(t.per_account_limit ?? 1),
      // Empty string when 0 so user can clearly type from scratch.
      min_karma: t.min_karma ? String(t.min_karma) : '',
      min_account_age_days: t.min_account_age_days ? String(t.min_account_age_days) : '',
      start_at: isoToLocalInput(t.start_at),
      end_at: isoToLocalInput(t.end_at),
      status: t.status || 'draft',
    });
    setEditingTask(t);
  };

  const editMutation = useMutation({
    mutationFn: () => {
      if (!editingTask) throw new Error('No task selected');
      return adminUpdateTask({
        taskId: editingTask.id,
        title: editForm.title,
        description: editForm.description,
        brief: editForm.brief,
        post_to_wa_group: editForm.post_to_wa_group,
        wa_group_draft: editForm.wa_group_draft,
        target_url: editForm.target_url,
        task_category: editForm.task_category,
        reward_amount: parseInt0(editForm.reward_amount),
        max_assignments: parseInt1(editForm.max_assignments),
        per_account_limit: parseInt1(editForm.per_account_limit),
        min_karma: parseInt0(editForm.min_karma),
        min_account_age_days: parseInt0(editForm.min_account_age_days),
        start_at: localInputToIso(editForm.start_at),
        end_at: localInputToIso(editForm.end_at),
        status: editForm.status,
      });
    },
    onSuccess: () => {
      toast.success('Task updated');
      setEditingTask(null);
      refetch();
    },
    onError: (e: unknown) => toast.error(errorMessage(e, 'Task update failed')),
  });

  const importAll = async () => {
    if (bulkImporting) return;
    if (pendingOrders.length === 0) return;
    if (!confirm(`Import ${pendingOrders.length} order jadi PeTa task?`)) return;
    setBulkImporting(true);
    let ok = 0, fail = 0;
    for (const order of pendingOrders) {
      try {
        await importRedditOrder({ orderId: order.id });
        ok++;
      } catch {
        fail++;
      }
    }
    setBulkImporting(false);
    queryClient.invalidateQueries({ queryKey: ['pendingRedditOrders'] });
    queryClient.invalidateQueries({ queryKey: ['adminTasks'] });
    toast.success(`Import selesai: ${ok} sukses · ${fail} gagal`);
  };

  // Reddit Army challenge tasks live in their own program (/reddit-army) and
  // are managed separately — keep them out of the Regular task list by default.
  const isArmyTask = (t: TaskRow) => (t.task_category as string) === 'reddit_challenge';
  const scoped = tasks.filter((t) =>
    scope === 'all' ? true : scope === 'army' ? isArmyTask(t) : !isArmyTask(t)
  );

  const isBrokenQuarantined = (t: TaskRow) =>
    !t.is_hidden && t.status !== 'completed' && isBrokenTask(t) && t.source_order?.status !== 'cancelled';

  const filtered = scoped.filter((t) => {
    const matchesStatus =
      filter === 'all' ? !t.is_hidden && !(t.status !== 'active' && isBrokenTask(t)) :
      filter === 'hidden' ? t.is_hidden :
      filter === 'broken' ? isBrokenQuarantined(t) :
      filter === 'pending_review' ? t.eligibility_status === 'pending' && !t.is_hidden :
      filter === 'paused' ? t.status === 'paused' && !t.is_hidden && !isBrokenTask(t) :
      t.status === filter && !t.is_hidden;
    if (!matchesStatus) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      matchesTaskCodeQuery(t, searchQuery) ||
      (t.title || '').toLowerCase().includes(q) ||
      (t.target_url || '').toLowerCase().includes(q) ||
      (t.task_category || '').toLowerCase().includes(q)
    );
  });
  const allCleanCount = scoped.filter((t) => !t.is_hidden && !(t.status !== 'active' && isBrokenTask(t))).length;
  const pendingReviewCount = scoped.filter((t) => t.eligibility_status === 'pending' && !t.is_hidden).length;
  const draftCount = scoped.filter((t) => t.status === 'draft' && !t.is_hidden).length;
  const activeCount = scoped.filter((t) => t.status === 'active' && !t.is_hidden).length;
  const pausedCount = scoped.filter((t) => t.status === 'paused' && !t.is_hidden && !isBrokenTask(t)).length;
  const brokenCount = scoped.filter(isBrokenQuarantined).length;
  const hiddenCount = scoped.filter((t) => t.is_hidden).length;
  const openSlots = scoped.reduce((sum, t) => sum + Math.max(0, Number(t.max_assignments || 0) - Number(t.current_assignments || 0)), 0);

  const reviewEligibilityMutation = useMutation({
    mutationFn: ({ taskId, decision, reason }: { taskId: string; decision: 'approved' | 'revision' | 'rejected'; reason?: string }) =>
      adminReviewTaskEligibility(taskId, decision, reason),
    onSuccess: (_, vars) => {
      toast.success(vars.decision === 'approved' ? 'Task lolos review kelayakan & aktif!' : 'Status kelayakan task diupdate.');
      refetch();
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal update status kelayakan'),
  });

  const [scanningLinks, setScanningLinks] = React.useState(false);

  const handleScanActiveLinks = async () => {
    const targets = tasks.filter(
      (t) => t.status === 'active' && (t.task_category as string) !== 'reddit_challenge' && t.target_url
    );
    if (!targets.length) {
      toast('Tidak ada task aktif untuk discan.');
      return;
    }
    setScanningLinks(true);
    try {
      const uniqueUrls = Array.from(new Set(targets.map((t) => t.target_url!.trim())));
      const results = await verifyTaskUrlsBatch(uniqueUrls);
      const byUrl = new Map(results.map((r) => [r.url, r]));
      let brokenCount = 0;
      for (const t of targets) {
        const res = byUrl.get(t.target_url!.trim());
        if (!res) continue;
        if (res.broken) {
          brokenCount++;
          await adminMarkTaskUrlHealth({
            taskId: t.id,
            urlStatus: res.status,
            error: res.reason || res.status,
            pauseIfBroken: true,
          });
        } else if (res.status === 'ok' && t.url_status) {
          await adminMarkTaskUrlHealth({
            taskId: t.id,
            urlStatus: 'ok',
            error: null,
            pauseIfBroken: false,
          });
        }
      }
      await refetch();
      if (brokenCount > 0) {
        toast.success(`Scan selesai: ${brokenCount} task dengan link 410/404/closed/search otomatis di-pause!`);
      } else {
        toast.success(`Scan selesai: semua ${targets.length} task aktif sehat.`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Gagal scan link task.');
    } finally {
      setScanningLinks(false);
    }
  };

  return (
    <Layout userRole="admin">
      <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide font-bold text-primary">Operations Control</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold">Task Queue</h1>
          <p className="text-sm text-muted mt-1 max-w-2xl">
            Review client orders, set reward economics, and publish only tasks that are ready for PeTa members.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={handleScanActiveLinks} loading={scanningLinks} variant="outline" size="md">
            <RefreshCw size={16} className={scanningLinks ? 'animate-spin' : ''} /> Scan Link Rusak
          </Button>
          <Button onClick={() => setShowSheet(true)} variant="primary" size="md">
            <Plus size={18} /> Task Baru
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-5">
        <QueueStat icon={ShieldCheck} label="Active" value={activeCount} tone="success" />
        <QueueStat icon={Clock3} label="Draft review" value={draftCount} tone="muted" />
        <QueueStat icon={Users} label="Open slots" value={openSlots} tone="primary" />
        <QueueStat icon={ClipboardList} label="Client orders" value={pendingOrders.length} tone="warning" />
      </div>

      {/* Straight Ltd order queue import-as-task panel. Only shown when
          there are pending orders so it doesn't add visual noise. */}
      {!ordersLoading && pendingOrders.length > 0 && (
        <Card className="mb-5 bg-warning/5 ring-warning/30">
          <div className="flex items-start justify-between gap-3 mb-3 flex-wrap">
            <div>
              <p className="text-xs uppercase tracking-wide font-bold text-warning">Client Order Intake</p>
              <h2 className="text-lg sm:text-xl font-extrabold">
                {pendingOrders.length} order needs task review
              </h2>
              <p className="text-xs text-muted">
                Import creates a paused PeTa task from each Straight Ltd order. Review the brief, payout, slots, and account gates before activating.
              </p>
            </div>
            <Button
              onClick={importAll}
              loading={bulkImporting}
              disabled={pendingOrders.length === 0}
              variant="primary"
              size="sm"
            >
              <Zap size={14} /> Import all ({pendingOrders.length})
            </Button>
          </div>

          <div className="space-y-2">
            {pendingOrders.map((o) => (
              <div
                key={o.id}
                className="bg-white rounded-xl ring-1 ring-warning/30 p-3 flex items-start justify-between gap-3 flex-wrap"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-[10px] uppercase font-bold bg-warning/10 text-warning px-2 py-0.5 rounded-full">
                      #{o.id}
                    </span>
                    <span className="text-[10px] uppercase font-bold bg-light text-muted px-2 py-0.5 rounded-full">
                      {o.target_type}
                    </span>
                    {o.subreddit && (
                      <span className="text-xs text-muted">r/{o.subreddit}</span>
                    )}
                    <span className="text-xs font-bold">x{o.requested_upvotes}</span>
                  </div>
                  <a
                    href={o.thread_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary hover:underline truncate flex items-center gap-1"
                  >
                    {o.thread_url.replace(/^https?:\/\//, '').slice(0, 70)} <ExternalLink size={11} />
                  </a>
                  {o.client_email && (
                    <p className="text-[11px] text-muted truncate">Client: {o.client_email}</p>
                  )}
                </div>
                <Button
                  onClick={() => importOrderMutation.mutate(o.id)}
                  loading={importOrderMutation.isPending && importOrderMutation.variables === o.id}
                  variant="primary"
                  size="sm"
                >
                  <Download size={14} /> Import
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Search by Task ID, title, or URL */}
      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari Task ID (mis. TSK#288), judul, atau URL..."
          className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-white ring-1 ring-border text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
      </div>

      {/* Scope: separate Regular tasks from Reddit Army challenge tasks. */}
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <span className="text-[11px] uppercase tracking-wide font-bold text-muted mr-1">Tipe:</span>
        {([
          ['all', 'Semua'],
          ['regular', 'Reguler'],
          ['army', 'Reddit Army'],
        ] as const).map(([k, label]) => {
          const count = k === 'all'
            ? tasks.length
            : k === 'army'
              ? tasks.filter(isArmyTask).length
              : tasks.filter((t) => !isArmyTask(t)).length;
          return (
            <button
              key={k}
              onClick={() => setScope(k)}
              className={`tap-shrink shrink-0 px-3 py-1.5 rounded-full text-xs font-bold ${
                scope === k ? 'bg-dark text-white' : 'bg-white ring-1 ring-border text-muted'
              }`}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>

      {/* Filter */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar mb-4">
        {FILTERS.map(([k, l, getCount]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`tap-shrink shrink-0 px-3 py-1.5 rounded-full text-xs font-bold ${
              filter === k ? 'bg-primary text-white' : 'bg-white ring-1 ring-border text-muted'
            }`}
          >
            {l} ({getCount(scoped, { all_clean: allCleanCount, draft: draftCount, active: activeCount, paused: pausedCount, broken: brokenCount, hidden: hiddenCount, pending_review: pendingReviewCount })})
          </button>
        ))}
      </div>

      {filter === 'broken' && brokenCount > 0 && (
        <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 ring-1 ring-rose-200 text-xs text-rose-950 flex items-start gap-2.5">
          <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-rose-900">Task Dikarantina (410 Gone / Halaman Search / Thread Ditutup)</p>
            <p className="mt-0.5 text-rose-800 leading-relaxed">
              Task di bawah tidak tampil ke member PeTa Army dan terpisah dari antrean aktif. Client di Straight.ltd sudah diberi banner &amp; tombol untuk ganti link atau refund saldo penuh. Kamu juga bisa klik <b>Edit</b> untuk mengganti link atau <b>Refund Client</b> untuk menutup order &amp; mengembalikan saldo client secara langsung.
            </p>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3"><CardSkeleton /><CardSkeleton /></div>
      ) : filtered.length === 0 ? (
        <Card className="text-center py-10">
          <ClipboardList size={44} className="mx-auto mb-3 text-muted" />
          <p className="font-bold">Belum ada task</p>
          <p className="text-sm text-muted mb-4">Klik "Task Baru" untuk mulai.</p>
        </Card>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={filtered.map((t) => t.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-2">
              {filtered.map((t) => (
                <SortableTaskItem
                  key={t.id}
                  task={t}
                  onEdit={openEdit}
                  onReviewEligibility={(task, decision, reason) =>
                    reviewEligibilityMutation.mutate({ taskId: task.id, decision, reason })
                  }
                  onToggleStatus={(task) => {
                    if (task.status === 'draft') {
                      setBlastTask(task);
                      setBlastMode('blast');
                      setBlastTestPhone('');
                    } else {
                      toggleStatus.mutate({ id: task.id, status: task.status === 'active' ? 'paused' : 'active' });
                    }
                  }}
                  onToggleHidden={(task) => toggleHidden.mutate({ id: task.id, hidden: !task.is_hidden })}
                  onDelete={(task) => setDeleteTarget(task)}
                  onCancelInProgress={(task) => cancelInProgressMutation.mutate(task)}
                  onRefundBrokenOrder={(task) => {
                    if (!confirm(`Cancel order #${task.source_order_id} (${resolveTaskCode(task)}) di Straight, kembalikan saldo penuh ke client, dan sembunyikan task ini?`)) return;
                    refundBrokenOrderMutation.mutate(task);
                  }}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {/* Bottom sheet: create task */}
      {showSheet && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center animate-fade-in">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowSheet(false)} />
          <div className="relative bg-white w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto sm:rounded-3xl rounded-t-3xl shadow-2xl animate-slide-up safe-bottom">
            <div className="p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-extrabold">Buat Task Baru</h3>
                <button onClick={() => setShowSheet(false)} className="p-2 -mr-2 text-muted hover:text-dark">
                  <X size={22} />
                </button>
              </div>

              <div className="space-y-3">
                <Field label="Kategori Task">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {TASK_CATEGORY_OPTIONS.map(([cat, label, range, defaultReward]) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          const next = { ...form, task_category: cat, reward_amount: String(defaultReward) };
                          if (cat === 'forum_comment') {
                            if (!form.description.trim()) {
                              next.description = standardBriefForPlatform(platformForUrl(form.target_url, cat), form.target_url);
                            }
                            next.wa_group_draft = buildWaGroupDraft({
                              title: form.title,
                              platform: platformForUrl(form.target_url, cat),
                              reward: Number(defaultReward),
                              commentPost: form.brief,
                            });
                          }
                          setForm(next);
                        }}
                        className={`tap-shrink min-h-[68px] rounded-xl px-2 py-2 text-left ${
                          form.task_category === cat
                            ? 'bg-primary text-white shadow-md shadow-primary/30'
                            : 'bg-light ring-1 ring-border'
                        }`}
                      >
                        <p className="font-extrabold text-sm leading-tight">{label}</p>
                        <p className={`text-[10px] ${form.task_category === cat ? 'text-white/80' : 'text-muted'}`}>{range}</p>
                      </button>
                    ))}
                  </div>
                </Field>

                <Field label="Judul">
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder={form.task_category === 'reddit_upvote' ? 'Contoh: Upvote thread tentang AI' : form.task_category === 'reddit_post_thread' ? 'Contoh: Post thread baru di r/Indonesia' : form.task_category === 'forum_comment' ? 'Contoh: Comment di Quora/HubSpot/Facebook Group' : 'Contoh: Comment di r/Indonesia tentang AI'}
                    className={inputCls}
                  />
                </Field>

                <Field label={form.task_category === 'reddit_upvote' ? 'Deskripsi' : 'Brief lengkap / cara posting (dilihat member)'}>
                  <textarea
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder={form.task_category === 'reddit_upvote'
                      ? 'Penjelasan singkat task...'
                      : 'Instruksi lengkap buat member: langkah kerja, cara posting aman, brief platform. Ini yang tampil di kotak "Cara posting aman".'}
                    className={inputCls + ' min-h-[160px] resize-y'}
                    rows={7}
                  />
                </Field>

                <Field label={form.task_category === 'forum_comment' ? 'Target URL forum/community' : 'Target URL (Reddit thread)'}>
                  <input
                    type="url"
                    value={form.target_url}
                    onChange={(e) => setForm({ ...form, target_url: e.target.value })}
                    placeholder={form.task_category === 'forum_comment' ? 'https://www.quora.com/... atau https://www.facebook.com/groups/...' : 'https://reddit.com/r/...'}
                    className={inputCls}
                  />
                </Field>

                <Field label={form.task_category === 'reddit_upvote' ? 'Brief (opsional)' : 'Komentar siap-posting (yang di-copy member)'}>
                  <p className="text-[11px] text-muted mb-2">
                    {form.task_category === 'reddit_upvote'
                      ? 'Untuk upvote cukup link thread di atas. Brief opsional.'
                      : 'Cukup teks komentar final-nya aja — member nge-copy ini persis. Instruksi & cara posting taruh di field brief di atas.'}
                  </p>
                  <textarea
                    value={splitForumBrief(form.brief).commentPost}
                    onChange={(e) => setForm({ ...form, brief: e.target.value })}
                    placeholder={form.task_category === 'reddit_upvote'
                      ? 'Opsional...'
                      : 'Komentar final dari client yang harus diposting member, apa adanya.'}
                    className={inputCls + ' min-h-[120px] resize-y'}
                    rows={5}
                  />
                </Field>

                {form.task_category !== 'reddit_upvote' && (
                  <Field label="Draft WA Group (manual post)">
                    <label className="flex items-start gap-3 p-3 rounded-xl bg-light ring-1 ring-border cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.post_to_wa_group}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm({
                            ...form,
                            post_to_wa_group: checked,
                            wa_group_draft: checked && !form.wa_group_draft.trim()
                              ? buildWaGroupDraft({
                                title: form.title,
                                platform: platformForUrl(form.target_url, form.task_category),
                                reward: parseInt0(form.reward_amount),
                                commentPost: splitForumBrief(form.brief).commentPost,
                              })
                              : form.wa_group_draft,
                          });
                        }}
                        className="mt-1"
                      />
                      <span className="text-sm">
                        <b>Tandai untuk diposting ke WA group.</b>
                        <span className="block text-xs text-muted">Sistem tidak auto-post. Draft di bawah tinggal dicopy manual.</span>
                      </span>
                    </label>
                    <div className="mt-2">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-[11px] text-muted leading-snug">
                          Draft WA selalu bisa diedit di sini. Checkbox hanya penanda task ini akan dipost manual ke grup.
                        </p>
                        <div className="shrink-0 flex gap-3">
                          <button
                            type="button"
                            onClick={() => setForm({
                              ...form,
                              wa_group_draft: buildWaGroupDraft({
                                title: form.title,
                                platform: platformForUrl(form.target_url, form.task_category),
                                reward: parseInt0(form.reward_amount),
                                commentPost: splitForumBrief(form.brief).commentPost,
                              }),
                            })}
                            className="text-[11px] font-bold text-primary hover:underline"
                          >
                            Generate draft
                          </button>
                          <button
                            type="button"
                            onClick={() => navigator.clipboard?.writeText(form.wa_group_draft).then(() => toast.success('Draft WA dicopy'))}
                            className="text-[11px] font-bold text-primary hover:underline"
                          >
                            Copy draft WA
                          </button>
                        </div>
                      </div>
                      <textarea
                        value={form.wa_group_draft}
                        onChange={(e) => setForm({ ...form, wa_group_draft: e.target.value })}
                        placeholder="Draft pesan WA untuk admin copy-paste manual ke grup."
                        className={inputCls + ' min-h-[150px] resize-y'}
                        rows={6}
                      />
                    </div>
                  </Field>
                )}

                <Field label="Reward per task (Rp)">
                  <div className={`grid ${form.task_category === 'reddit_upvote' ? 'grid-cols-4' : 'grid-cols-3'} gap-2 mb-2`}>
                    {(form.task_category === 'reddit_upvote' ? UPVOTE_PRESETS : COMMENT_PRESETS).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setForm({ ...form, reward_amount: String(v) })}
                        className={`tap-shrink min-h-[40px] rounded-lg text-sm font-bold ${
                          parseInt0(form.reward_amount) === v ? 'bg-primary text-white' : 'bg-light text-dark ring-1 ring-border'
                        }`}
                      >
                        Rp{v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}K` : v}
                      </button>
                    ))}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.reward_amount}
                      onChange={(e) => setForm({ ...form, reward_amount: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls + ' pl-10'}
                      placeholder="0"
                    />
                  </div>
                </Field>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Max Total Slot">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.max_assignments}
                      onChange={(e) => setForm({ ...form, max_assignments: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                      placeholder="1"
                    />
                  </Field>
                  <Field label="Per akun Reddit (default 1)">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.per_account_limit}
                      onChange={(e) => setForm({ ...form, per_account_limit: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                      placeholder="1"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Min Karma (kosong = semua)">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.min_karma}
                      onChange={(e) => setForm({ ...form, min_karma: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                      placeholder="kosong = semua"
                    />
                  </Field>
                  <Field label="Min Age hari (kosong = semua)">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.min_account_age_days}
                      onChange={(e) => setForm({ ...form, min_account_age_days: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                      placeholder="kosong = semua"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    onClick={() => {
                      if (!form.title.trim()) { toast.error('Judul wajib diisi'); return; }
                      if (isInvalidOrSearchTaskUrl(form.target_url)) {
                        toast.error('Target URL wajib berupa link http(s) thread langsung (tidak boleh kosong atau halaman search).');
                        return;
                      }
                      create.mutate('draft');
                    }}
                    variant="outline"
                    size="lg"
                    loading={create.isPending}
                    fullWidth
                  >
                    Save Draft
                  </Button>
                  <Button
                    onClick={() => {
                      if (!form.title.trim()) { toast.error('Judul wajib diisi'); return; }
                      if (isInvalidOrSearchTaskUrl(form.target_url)) {
                        toast.error('Target URL wajib berupa link http(s) thread langsung (tidak boleh kosong atau halaman search).');
                        return;
                      }
                      if (form.task_category === 'forum_comment' && !forumTaskHasSubmittableComment(form.brief, form.description)) {
                        toast.error("Task forum butuh 'Komentar siap-posting' atau brief biar member bisa submit");
                        return;
                      }
                      create.mutate('active');
                    }}
                    variant="primary"
                    size="lg"
                    loading={create.isPending}
                    fullWidth
                  >
                    Publish Active
                  </Button>
                </div>
                <p className="text-[11px] text-muted text-center">
                  Draft tidak terlihat oleh army. Publish Active = langsung visible buat army yang memenuhi min karma/age.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom sheet: edit task, pre-populated with current values for the
          row admin clicked. Same field set as create + adds status,
          start_at, end_at scheduling. */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center animate-fade-in">
          <div className="absolute inset-0 bg-black/50" onClick={() => setEditingTask(null)} />
          <div className="relative bg-white w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto sm:rounded-3xl rounded-t-3xl shadow-2xl animate-slide-up safe-bottom">
            <div className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-xl font-extrabold truncate">Edit Task</h3>
                    <TaskIdBadge task={editingTask} showLabel />
                  </div>
                  <p className="text-xs text-muted truncate">{editingTask.title}</p>
                </div>
                <button onClick={() => setEditingTask(null)} className="p-2 -mr-2 text-muted hover:text-dark">
                  <X size={22} />
                </button>
              </div>

              <div className="space-y-3">
                <Field label="Status">
                  <div className="grid grid-cols-4 gap-2">
                    {(['draft', 'paused', 'active', 'completed'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setEditForm({ ...editForm, status: s })}
                        className={`tap-shrink min-h-[44px] rounded-xl text-xs font-bold ${
                          editForm.status === s
                            ? s === 'active' ? 'bg-success text-white'
                              : s === 'paused' ? 'bg-warning text-white'
                              : s === 'draft' ? 'bg-muted text-white'
                              : 'bg-light text-dark ring-1 ring-border'
                            : 'bg-light text-dark ring-1 ring-border'
                        }`}
                      >
                        {s === 'draft' ? 'Draft' : s === 'paused' ? 'Pause' : s === 'active' ? 'Active' : 'Done'}
                      </button>
                    ))}
                  </div>
                </Field>

                <Field label="Kategori">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {TASK_CATEGORY_OPTIONS.map(([cat, label]) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setEditForm({
                          ...editForm,
                          task_category: cat,
                          description: cat === 'forum_comment' && !editForm.description.trim()
                            ? standardBriefForPlatform(platformForUrl(editForm.target_url, cat), editForm.target_url)
                            : editForm.description,
                          wa_group_draft: cat === 'forum_comment' && !editForm.wa_group_draft.trim()
                            ? buildWaGroupDraft({
                              title: editForm.title,
                              platform: platformForUrl(editForm.target_url, cat),
                              reward: parseInt0(editForm.reward_amount),
                              commentPost: editForm.brief,
                            })
                            : editForm.wa_group_draft,
                        })}
                        className={`tap-shrink min-h-[44px] rounded-xl text-xs font-bold ${
                          editForm.task_category === cat
                            ? 'bg-primary text-white' : 'bg-light text-dark ring-1 ring-border'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Field>

                <Field label="Judul">
                  <input
                    type="text"
                    value={editForm.title}
                    onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                    className={inputCls}
                  />
                </Field>

                <Field label={editForm.task_category === 'reddit_upvote' ? 'Deskripsi' : 'Brief lengkap / cara posting (dilihat member)'}>
                  <textarea
                    value={editForm.description}
                    onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                    className={inputCls + ' min-h-[160px] resize-y'}
                    rows={7}
                  />
                </Field>

                <Field label={editForm.task_category === 'forum_comment' ? 'Target URL forum/community' : 'Target URL'}>
                  <input
                    type="url"
                    value={editForm.target_url}
                    onChange={(e) => setEditForm({ ...editForm, target_url: e.target.value })}
                    className={inputCls}
                  />
                </Field>

                <Field label={editForm.task_category === 'reddit_upvote' ? 'Brief (opsional)' : 'Komentar siap-posting (yang di-copy member)'}>
                  <p className="text-[11px] text-muted mb-2">
                    {editForm.task_category === 'reddit_upvote'
                      ? 'Untuk upvote cukup link thread. Brief opsional.'
                      : 'Cukup teks komentar final-nya aja — member nge-copy ini persis. Instruksi & cara posting taruh di field brief di atas.'}
                  </p>
                  <textarea
                    value={splitForumBrief(editForm.brief).commentPost}
                    onChange={(e) => setEditForm({ ...editForm, brief: e.target.value })}
                    placeholder={editForm.task_category === 'reddit_upvote'
                      ? 'Opsional...'
                      : 'Komentar final dari client yang harus diposting member, apa adanya.'}
                    className={inputCls + ' min-h-[120px] resize-y'}
                    rows={5}
                  />
                </Field>

                {editForm.task_category !== 'reddit_upvote' && (
                  <Field label="Draft WA Group (manual post)">
                    <label className="flex items-start gap-3 p-3 rounded-xl bg-light ring-1 ring-border cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.post_to_wa_group}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setEditForm({
                            ...editForm,
                            post_to_wa_group: checked,
                            wa_group_draft: checked && !editForm.wa_group_draft.trim()
                              ? buildWaGroupDraft({
                                title: editForm.title,
                                platform: platformForUrl(editForm.target_url, editForm.task_category),
                                reward: parseInt0(editForm.reward_amount),
                                commentPost: splitForumBrief(editForm.brief).commentPost,
                              })
                              : editForm.wa_group_draft,
                          });
                        }}
                        className="mt-1"
                      />
                      <span className="text-sm">
                        <b>Tandai untuk diposting ke WA group.</b>
                        <span className="block text-xs text-muted">Sistem tidak auto-post. Draft di bawah tinggal dicopy manual.</span>
                      </span>
                    </label>
                    <div className="mt-2">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-[11px] text-muted leading-snug">
                          Draft WA selalu bisa diedit di sini. Checkbox hanya penanda task ini akan dipost manual ke grup.
                        </p>
                        <div className="shrink-0 flex gap-3">
                          <button
                            type="button"
                            onClick={() => setEditForm({
                              ...editForm,
                              wa_group_draft: buildWaGroupDraft({
                                title: editForm.title,
                                platform: platformForUrl(editForm.target_url, editForm.task_category),
                                reward: parseInt0(editForm.reward_amount),
                                commentPost: splitForumBrief(editForm.brief).commentPost,
                              }),
                            })}
                            className="text-[11px] font-bold text-primary hover:underline"
                          >
                            Generate draft
                          </button>
                          <button
                            type="button"
                            onClick={() => navigator.clipboard?.writeText(editForm.wa_group_draft).then(() => toast.success('Draft WA dicopy'))}
                            className="text-[11px] font-bold text-primary hover:underline"
                          >
                            Copy draft WA
                          </button>
                        </div>
                      </div>
                      <textarea
                        value={editForm.wa_group_draft}
                        onChange={(e) => setEditForm({ ...editForm, wa_group_draft: e.target.value })}
                        placeholder="Draft pesan WA untuk admin copy-paste manual ke grup."
                        className={inputCls + ' min-h-[150px] resize-y'}
                        rows={6}
                      />
                    </div>
                  </Field>
                )}

                <Field label="Reward per task (Rp)">
                  <div className={`grid ${editForm.task_category === 'reddit_upvote' ? 'grid-cols-4' : 'grid-cols-3'} gap-2 mb-2`}>
                    {(editForm.task_category === 'reddit_upvote' ? UPVOTE_PRESETS : COMMENT_PRESETS).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setEditForm({ ...editForm, reward_amount: String(v) })}
                        className={`tap-shrink min-h-[40px] rounded-lg text-sm font-bold ${
                          parseInt0(editForm.reward_amount) === v ? 'bg-primary text-white' : 'bg-light text-dark ring-1 ring-border'
                        }`}
                      >
                        Rp{v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}K` : v}
                      </button>
                    ))}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editForm.reward_amount}
                      onChange={(e) => setEditForm({ ...editForm, reward_amount: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls + ' pl-10'}
                    />
                  </div>
                </Field>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Max Total Slot">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editForm.max_assignments}
                      onChange={(e) => setEditForm({ ...editForm, max_assignments: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Per akun Reddit">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editForm.per_account_limit}
                      onChange={(e) => setEditForm({ ...editForm, per_account_limit: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Min Karma (kosong = semua)">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editForm.min_karma}
                      onChange={(e) => setEditForm({ ...editForm, min_karma: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                      placeholder="kosong = semua"
                    />
                  </Field>
                  <Field label="Min Age hari (kosong = semua)">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editForm.min_account_age_days}
                      onChange={(e) => setEditForm({ ...editForm, min_account_age_days: e.target.value.replace(/[^0-9]/g, '') })}
                      className={inputCls}
                      placeholder="kosong = semua"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Start (optional)">
                    <input
                      type="datetime-local"
                      value={editForm.start_at}
                      onChange={(e) => setEditForm({ ...editForm, start_at: e.target.value })}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="End (optional)">
                    <input
                      type="datetime-local"
                      value={editForm.end_at}
                      onChange={(e) => setEditForm({ ...editForm, end_at: e.target.value })}
                      className={inputCls}
                    />
                  </Field>
                </div>

                <p className="text-[11px] text-muted leading-snug">
                  Set <b>Start</b> di masa depan biar task auto-mulai. <b>End</b> akan auto-pause task setelah tanggal lewat (admin tetap bisa manual toggle).
                  Default new auto-import dari B2B order = <b>paused</b> - review dulu sebelum aktifkan.
                </p>

                <Button
                  onClick={() => {
                    if (!editForm.title.trim()) { toast.error('Judul wajib diisi'); return; }
                    if ((editingTask.task_category as string) !== 'reddit_challenge' && (editForm.status === 'active' || editForm.target_url.trim()) && isInvalidOrSearchTaskUrl(editForm.target_url)) {
                      toast.error('Target URL wajib berupa link http(s) thread langsung (tidak boleh kosong atau halaman search).');
                      return;
                    }
                    if (editForm.end_at && editForm.start_at && editForm.end_at < editForm.start_at) {
                      toast.error('End date harus setelah Start date'); return;
                    }
                    if (editForm.task_category === 'forum_comment' && editForm.status === 'active' && !forumTaskHasSubmittableComment(editForm.brief, editForm.description)) {
                      toast.error("Task forum butuh 'Komentar siap-posting' atau brief biar member bisa submit");
                      return;
                    }
                    editMutation.mutate();
                  }}
                  variant="primary"
                  size="lg"
                  loading={editMutation.isPending}
                  fullWidth
                >
                  Simpan Perubahan
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Blast Modal: WA notification on task activate */}
      {blastTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="mb-2 text-lg font-bold text-gray-900">
              Kirim Notifikasi WA
            </h3>
            <p className="mb-4 text-sm text-gray-600">
              Task: <span className="font-semibold">{blastTask.title}</span>
            </p>

            <div className="mb-4 space-y-2">
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 hover:bg-gray-50">
                <input
                  type="radio"
                  name="blastMode"
                  value="test"
                  checked={blastMode === 'test'}
                  onChange={() => setBlastMode('test')}
                  className="h-4 w-4"
                />
                <div>
                  <div className="font-medium text-gray-900">Test ke nomor sendiri</div>
                  <div className="text-xs text-gray-500">Kirim preview ke WA admin</div>
                </div>
              </label>

              {blastMode === 'test' && (
                <input
                  type="text"
                  placeholder="Nomor WA (contoh: 08123456789)"
                  value={blastTestPhone}
                  onChange={(e) => setBlastTestPhone(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                />
              )}

              <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 hover:bg-gray-50">
                <input
                  type="radio"
                  name="blastMode"
                  value="blast"
                  checked={blastMode === 'blast'}
                  onChange={() => setBlastMode('blast')}
                  className="h-4 w-4"
                />
                <div>
                  <div className="font-medium text-gray-900">Blast ke Group + DM Army</div>
                  <div className="text-xs text-gray-500">Kirim ke WA group + DM individual ke semua army eligible</div>
                </div>
              </label>

              <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 hover:bg-gray-50">
                <input
                  type="radio"
                  name="blastMode"
                  value="skip"
                  checked={blastMode === 'skip'}
                  onChange={() => setBlastMode('skip')}
                  className="h-4 w-4"
                />
                <div>
                  <div className="font-medium text-gray-900">Skip notifikasi</div>
                  <div className="text-xs text-gray-500">Aktifkan task tanpa kirim WA</div>
                </div>
              </label>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setBlastTask(null)}
                className="flex-1 rounded-lg border px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                onClick={async () => {
                  if (!blastTask) return;
                  setBlastLoading(true);
                  try {
                    if (blastMode !== 'skip') {
                      await sendTaskBlast(
                        blastTask.id,
                        blastMode === 'test',
                        blastMode === 'test' ? blastTestPhone : undefined
                      );
                      toast.success(
                        blastMode === 'test' ? 'Test WA terkirim!' : 'Blast WA terkirim!'
                      );
                    }
                    toggleStatus.mutate({ id: blastTask.id, status: 'active' });
                    setBlastTask(null);
                  } catch (err: any) {
                    toast.error(err.message || 'Gagal kirim notifikasi');
                  } finally {
                    setBlastLoading(false);
                  }
                }}
                disabled={blastLoading || (blastMode === 'test' && !blastTestPhone)}
                className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50"
              >
                {blastLoading
                  ? 'Mengirim...'
                  : blastMode === 'skip'
                  ? 'Aktifkan Saja'
                  : blastMode === 'test'
                  ? 'Kirim Test'
                  : 'Kirim & Aktifkan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="mb-2 text-lg font-bold text-gray-900">
              🗑️ Hapus Task?
            </h3>
            <p className="mb-4 text-sm text-gray-600">
              Yakin hapus task <span className="font-semibold">"{deleteTarget.title}"</span>?
              Semua data task dan assignment terkait akan dihapus permanen.
              Tindakan ini tidak bisa dibatalkan.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="flex-1 rounded-lg border px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
                }}
                disabled={deleteMutation.isPending}
                className="flex-1 rounded-lg bg-danger px-4 py-2 text-sm font-medium text-white hover:bg-danger/90 disabled:opacity-50"
              >
                {deleteMutation.isPending ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}

const inputCls =
  'w-full min-h-[44px] px-4 py-2.5 text-base bg-light border-2 border-transparent rounded-xl focus:outline-none focus:border-primary focus:bg-white transition';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">{label}</label>
      {children}
    </div>
  );
}

function QueueStat({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  value: number;
  tone: 'primary' | 'success' | 'warning' | 'muted';
}) {
  const toneClass = {
    primary: 'text-primary bg-primary/10',
    success: 'text-success bg-success/10',
    warning: 'text-warning bg-warning/10',
    muted: 'text-muted bg-light',
  }[tone];

  return (
    <div className="bg-white ring-1 ring-border rounded-2xl p-3 flex items-center gap-3">
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${toneClass}`}>
        <Icon size={18} />
      </div>
      <div>
        <p className="text-[11px] uppercase tracking-wide font-bold text-muted">{label}</p>
        <p className="text-xl font-extrabold text-dark">{value.toLocaleString('id-ID')}</p>
      </div>
    </div>
  );
}

function formatTaskCategory(t: TaskRow) {
  const category = (t.task_category as string) || (t.task_type === 'upvote' ? 'reddit_upvote' : t.task_type === 'upload' ? 'youtube_upload' : 'reddit_comment');
  if (category === 'reddit_upvote') return 'Upvote';
  if (category === 'reddit_post_thread') return 'Post thread';
  if (category === 'forum_comment') return 'Forum comment';
  if (category === 'youtube_upload') return 'YouTube upload';
  if (category === 'preferred_source') return 'Google Preferred Source';
  if (category === 'trustpilot_review') return 'Trustpilot review';
  if (category === 'google_maps_review') return 'Google Maps review';
  if (category === 'quora_upvote') return 'Quora upvote';
  return 'Comment';
}

function formatStatus(status: string) {
  if (status === 'active') return 'Active';
  if (status === 'paused') return 'Paused';
  if (status === 'completed') return 'Done';
  return 'Draft';
}

function formatGate(t: TaskRow) {
  const gates: string[] = [];
  if (Number(t.min_karma || 0) > 0) gates.push(`${Number(t.min_karma).toLocaleString('id-ID')} karma`);
  if (Number(t.min_account_age_days || 0) > 0) gates.push(`${Number(t.min_account_age_days).toLocaleString('id-ID')}d age`);
  return gates.length ? `Gate: ${gates.join(' + ')}` : 'Gate: all eligible members';
}

function formatTaskDescription(t: TaskRow) {
  const raw = t.description || '';
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.service === 'forum_comment') {
      const pieces = [
        'Forum comment order',
        parsed.platform ? `Platform: ${parsed.platform}` : '',
        parsed.brand_name || parsed.brand_domain ? `Brand: ${parsed.brand_name || parsed.brand_domain}` : '',
        parsed.source_keyword ? `Keyword: ${parsed.source_keyword}` : '',
      ].filter(Boolean);
      return pieces.join(' · ');
    }
  } catch {
    // Non-JSON descriptions are regular PeTa task copy.
  }
  return cleanInternalText(raw);
}

function platformForUrl(url: string, category?: TaskCategory) {
  const text = url.toLowerCase();
  if (category === 'youtube_upload' || text.includes('youtube.com') || text.includes('youtu.be')) return 'YouTube';
  if ((category as string) === 'google_maps_review' || text.includes('maps.google') || text.includes('google.com/maps') || text.includes('maps.app.goo.gl')) return 'Google Maps';
  if (category === 'reddit_comment' || category === 'reddit_upvote' || text.includes('reddit.com')) return 'Reddit';
  if (text.includes('quora.com')) return 'Quora';
  if (text.includes('facebook.com/groups') || text.includes('fb.com/groups')) return 'Facebook Groups';
  if (text.includes('hubspot.com')) return 'HubSpot Community';
  if (text.includes('indiehackers.com')) return 'Indie Hackers';
  if (text.includes('stackoverflow.com')) return 'Stack Overflow';
  if (text.includes('stackexchange.com')) return 'Stack Exchange';
  if (text.includes('producthunt.com')) return 'Product Hunt';
  if (text.includes('discord.com') || text.includes('discord.gg')) return 'Discord Community';
  return category === 'forum_comment' ? 'Forum' : 'Reddit';
}

function buildStandardBriefTemplate(platform: string, targetUrl: string) {
  const lower = platform.toLowerCase();
  const platformSpecific =
    lower.includes('reddit') ? [
      'Platform-specific Reddit:',
      '- Wajib nyalakan Cloudflare WARP/VPN kalau Reddit terblokir dari jaringan kamu.',
      '- Login dengan akun Reddit yang dipakai untuk task.',
      '- Baca rules subreddit dan tone thread sebelum comment.',
      '- Jangan langsung drop link di akun baru. Plain mention lebih aman.',
      '- Copy permalink komentar kalau bisa, lalu submit URL + username + screenshot optional.',
    ] : lower.includes('quora') ? [
      'Platform-specific Quora:',
      '- Jawaban harus helpful dan cukup lengkap, bukan komentar pendek.',
      '- Mulai dengan konteks/pendapat, lalu beri alasan atau langkah praktis.',
      '- Hindari link di awal jawaban. Mention brand natural di tengah/akhir kalau relevan.',
      '- Copy URL answer/reply dan screenshot nama profil + jawaban.',
    ] : lower.includes('facebook') ? [
      'Platform-specific Facebook Groups:',
      '- Join group dulu jika belum member dan jawab pertanyaan onboarding secara normal.',
      '- Baca rules group, terutama aturan promo/link.',
      '- PENTING: Matikan/hapus lokasi profil SEBELUM posting. Lokasi Indonesia di forum luar negeri = mencurigakan.',
      '- Foto profil harus terlihat sesuai target audience (misal: Western untuk forum North America). Foto tidak matching = mencurigakan.',
      '- Jangan posting link kecuali rules memperbolehkan.',
      '- Komentar harus seperti member asli: singkat, relevan, dan tidak hard-selling.',
      '- Screenshot harus menunjukkan group/post, komentar, dan nama profil jika memungkinkan.',
    ] : lower.includes('hubspot') ? [
      'Platform-specific HubSpot Community:',
      '- Login / Join Community dengan email aktif.',
      '- Lengkapi profil secukupnya supaya tidak terlihat kosong.',
      '- Baca thread dan reply sebelumnya sebelum komentar.',
      '- Pakai komentar final yang sudah disediakan. Edit kecil hanya kalau perlu supaya nyambung dengan thread.',
      '- Jangan tambah link kalau thread tidak secara natural membutuhkan link.',
    ] : [
      `Platform-specific ${platform}:`,
      '- Login atau daftar akun jika dibutuhkan.',
      '- Baca rules, pinned thread, dan gaya bahasa member lain.',
      '- Jangan drop link kalau belum jelas diperbolehkan.',
      '- Komentar harus menjawab konteks thread, bukan promosi lepas.',
      '- Screenshot harus menunjukkan komentar sudah tampil dan username jika memungkinkan.',
    ];

  return [
    'COMMENT/POST YANG HARUS DIISI:',
    'Isi komentar final yang harus diposting member di sini. Member akan diminta copy komentar ini.',
    '',
    'DETAIL ORDER:',
    `- Platform: ${platform}`,
    `- Target URL: ${targetUrl || '-'}`,
    '- Brand/client mention: isi brand/client di sini',
    '',
    'LANGKAH KERJA UNTUK NEWBIE:',
    '1. Buka target URL.',
    '2. Login atau daftar akun kalau platform meminta.',
    '3. Baca thread/post dan aturan komunitas.',
    '4. Copy komentar/post yang sudah disediakan, lalu edit kecil hanya kalau perlu supaya natural.',
    '5. Publish, lalu submit URL komentar/thread dan username yang dipakai.',
    '',
    ...platformSpecific,
  ].join('\n');
}

// QA3 fix: forum comment tasks need a comment the member can post — either
// "Komentar siap-posting" (brief) or the description as fallback. Block publishing
// an active forum task that would leave members unable to submit.
function forumTaskHasSubmittableComment(brief: string, description: string) {
  return !!(splitForumBrief(brief).commentPost.trim() || description.trim());
}

function splitForumBrief(raw: string | null | undefined) {
  const text = raw || '';
  const commentMarker = 'COMMENT/POST YANG HARUS DIISI:';
  const detailMarker = 'DETAIL ORDER:';
  const stepsMarker = 'LANGKAH KERJA UNTUK NEWBIE:';
  const standardMarker = 'STANDARD BRIEF UNIVERSAL:';
  const platformMarker = 'Platform-specific';
  if (!text.includes(commentMarker) && !text.includes(standardMarker) && !text.includes(platformMarker)) {
    return { commentPost: text, standardBrief: '' };
  }
  const afterComment = text.includes(commentMarker) ? text.split(commentMarker)[1] : text;
  const nextMarkers = [detailMarker, stepsMarker, standardMarker, platformMarker]
    .map((marker) => ({ marker, index: afterComment.indexOf(marker) }))
    .filter((item) => item.index >= 0)
    .sort((a, b) => a.index - b.index);
  const commentPost = (nextMarkers.length ? afterComment.slice(0, nextMarkers[0].index) : afterComment).trim();
  const detailStart = text.indexOf(detailMarker);
  const standardStart = text.indexOf(standardMarker);
  const platformStart = text.indexOf(platformMarker);
  const standardBrief = platformStart >= 0
    ? text.slice(platformStart).trim()
    : standardStart >= 0
      ? text.slice(standardStart).trim()
      : detailStart >= 0 ? text.slice(detailStart).trim() : '';
  return { commentPost, standardBrief: normalizePostingBrief(standardBrief) };
}

function standardBriefForPlatform(platform: string, targetUrl: string) {
  return splitForumBrief(buildStandardBriefTemplate(platform, targetUrl)).standardBrief;
}

function normalizePostingBrief(raw: string) {
  return raw
    .split('\n')
    .map((line) => {
      if (/jawab seperti praktisi/i.test(line)) {
        return '- Kalau perlu edit kecil, pastikan tetap terdengar natural dan sesuai konteks thread.';
      }
      if (/mention brand/i.test(line)) {
        return '- Jangan tambah mention/link lain di luar komentar yang sudah disediakan.';
      }
      return line;
    })
    .join('\n')
    .trim();
}

function buildWaGroupDraft({
  title,
  platform,
  reward,
  commentPost,
}: {
  title: string;
  platform: string;
  reward: number;
  commentPost: string;
}) {
  const safeReward = Number(reward || 5000);
  const rewardLabel = `Rp${safeReward.toLocaleString('id-ID')}`;
  const isHighReward = safeReward >= 50000;
  const workSummary = (commentPost || '').trim();
  return [
    `${isHighReward ? 'HIGH REWARD TASK' : 'Task cepat tersedia'} - ${rewardLabel}`,
    '',
    `${title || `${platform} comment task`} sudah dibuka.`,
    isHighReward
      ? `Reward-nya jauh lebih besar dari task biasa: ${rewardLabel} untuk 1 slot.`
      : `Reward: ${rewardLabel} untuk 1 slot.`,
    '',
    `Yang dikerjakan: ${workSummary || 'baca thread, tulis komentar natural sesuai brief, lalu submit bukti.'}`,
    '',
    'Slot terbatas. Ambil sekarang sebelum keburu di-claim member lain.',
    '',
    'CTA: buka dashboard PeTa > Tugas > ambil task ini > submit URL komentar + username. Screenshot optional tapi sangat disarankan.',
  ].join('\n');
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}
