import { spath } from '../../lib/path';
import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  ExternalLink,
  RefreshCw,
  X,
  Save,
  MessageSquare,
  ChevronRight,
  Search,
  Image as ImageIcon,
  Loader2,
  Link as LinkIcon,
  Pause,
  Play,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { AdminLayout, AdminBreadcrumb } from '../../components/AdminLayout';
import {
  getAdminAllOrders,
  updateOrderDetail,
  adminPauseOrder,
  adminResumeOrder,
  adminUploadDeliveryProof,
  formatUSD,
  getTicketByOrderId,
  getAdminSupplierFulfillment,
  getOrderCommentDrafts,
  adminUpdateSupplierFulfillment,
  type AdminSupplierFulfillment,
} from '../../lib/api';
import { ImageUploadWithPaste } from '../../components/ImageUploadWithPaste';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';
import { cleanInternalText } from '../../../../lib/internalText';
import { supabase } from '../../../../lib/supabase';
import { resolveTaskCode } from '../../../../lib/taskCode';

const STATUS_CONFIG: Record<string, { label: string; class: string; dot: string }> = {
  pending: { label: 'Pending', class: 'bg-amber-50 text-amber-700 ring-amber-200', dot: 'bg-amber-500' },
  processing: { label: 'Processing', class: 'bg-blue-50 text-blue-700 ring-blue-200', dot: 'bg-blue-500' },
  paused: { label: 'Paused', class: 'bg-purple-50 text-purple-700 ring-purple-200', dot: 'bg-purple-500' },
  completed: { label: 'Completed', class: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' },
  cancelled: { label: 'Cancelled', class: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500' },
};

const SERVICE_CONFIG: Record<string, { label: string; emoji: string; color: string }> = {
  upvote: { label: 'Upvotes', emoji: '⬆️', color: 'bg-orange-100 text-orange-700' },
  comment: { label: 'Comments', emoji: '💬', color: 'bg-blue-100 text-blue-700' },
  thread: { label: 'New Thread', emoji: '📌', color: 'bg-purple-100 text-purple-700' },
  youtube_upload: { label: 'YouTube Upload', emoji: '▶️', color: 'bg-red-100 text-red-700' },
  preferred_source: { label: 'Preferred Source', emoji: '⭐', color: 'bg-emerald-100 text-emerald-700' },
  linkedin_like: { label: 'LinkedIn Like', emoji: '👍', color: 'bg-blue-100 text-blue-700' },
  linkedin_follow: { label: 'LinkedIn Follow', emoji: '🏢', color: 'bg-blue-100 text-blue-700' },
  linkedin_comment: { label: 'LinkedIn Comment', emoji: '💬', color: 'bg-blue-100 text-blue-700' },
  trustpilot_review: { label: 'Trustpilot Review', emoji: '⭐', color: 'bg-emerald-100 text-emerald-700' },
  google_maps_review: { label: 'Google Maps Review', emoji: '📍', color: 'bg-emerald-100 text-emerald-700' },
  quora_upvote: { label: 'Quora Up Votes', emoji: '🔺', color: 'bg-red-100 text-red-700' },
  yelp_review: { label: 'Yelp Review', emoji: '⭐', color: 'bg-red-100 text-red-700' },
  clutch_review: { label: 'Clutch.co Review (Anonym/Random)', emoji: '⭐', color: 'bg-indigo-100 text-indigo-700' },
  clutch_review_english: { label: 'Clutch.co Review (English Account)', emoji: '🇺🇸', color: 'bg-indigo-100 text-indigo-800' },
  facebook_group_comment: { label: 'Facebook Group Comment', emoji: '💬', color: 'bg-blue-100 text-blue-700' },
  avvo_review: { label: 'Avvo Review', emoji: '⚖️', color: 'bg-indigo-100 text-indigo-700' },
  facebook_page_review: { label: 'Facebook Review (Fb page customer feedback)', emoji: '⭐', color: 'bg-blue-100 text-blue-700' },
  reseller_order: { label: 'Social Engagement', emoji: '🌐', color: 'bg-indigo-100 text-indigo-700' },
};

type AdminOrderRecord = {
  id: number;
  target_type?: string | null;
  status: string;
  thread_url: string;
  subreddit?: string | null;
  requested_upvotes: number;
  delivered_upvotes: number;
  cost_credits: number;
  created_at: string;
  completed_at?: string | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  notes: string | null;
  admin_notes?: string | null;
  delivery_proof_text?: string | null;
  delivery_proof_url?: string | null;
  users?: {
    email?: string | null;
    full_name?: string | null;
  } | null;
};

function parseOrderNotes(raw: string | null) {
  if (!raw) return { clientNote: '', commentText: '', useSuggested: false, brand: '', mentionMode: '', keyword: '', youtubeMeta: null as { title?: string; description?: string; tags?: string; privacy?: string; video_url?: string } | null };
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.service === 'forum_comment') {
      return {
        clientNote: cleanInternalText(parsed.client_notes || ''),
        commentText: parsed.comment_text || '',
        useSuggested: !!parsed.use_suggested_comment,
        brand: parsed.brand_name || parsed.brand_domain || '',
        mentionMode: parsed.brand_mention_mode || '',
        keyword: parsed.source_keyword || '',
        youtubeMeta: null,
      };
    }
    if (parsed?.service === 'youtube_upload') {
      return {
        clientNote: cleanInternalText(parsed.client_notes || ''),
        commentText: '',
        useSuggested: false,
        brand: '',
        mentionMode: '',
        keyword: '',
        youtubeMeta: {
          title: parsed.title || '',
          description: parsed.description || '',
          tags: parsed.tags || '',
          privacy: parsed.privacy || 'unlisted',
          video_url: parsed.video_url || '',
        },
      };
    }
    if (parsed?.service) {
      return {
        clientNote: [cleanInternalText(parsed.client_notes || ''), cleanInternalText(parsed.review_brief || ''), cleanInternalText(parsed.business_name || '')].filter(Boolean).join(' · '),
        commentText: parsed.comment_text || '',
        useSuggested: parsed.review_mode === 'custom',
        brand: parsed.brand_name || parsed.brand_domain || '',
        mentionMode: '',
        keyword: '',
        youtubeMeta: null,
      };
    }
  } catch {
    return { clientNote: cleanInternalText(raw), commentText: '', useSuggested: false, brand: '', mentionMode: '', keyword: '', youtubeMeta: null };
  }
  return { clientNote: cleanInternalText(raw), commentText: '', useSuggested: false, brand: '', mentionMode: '', keyword: '', youtubeMeta: null };
}

function serviceMetric(order: AdminOrderRecord) {
  if (['facebook_group_comment', 'avvo_review', 'avvo_comment', 'facebook_page_review'].includes(order.target_type || '')) {
    return { label: 'Comments', value: String(order.requested_upvotes || 0), deliveredLabel: 'comments' };
  }
  if ((order.target_type || 'upvote') === 'comment') {
    return { label: 'Comments', value: '1', deliveredLabel: 'comment' };
  }
  if ((order.target_type || 'upvote') === 'youtube_upload') {
    return { label: 'YouTube Upload', value: '1', deliveredLabel: 'uploaded' };
  }
  if ((order.target_type || '') === 'reseller_order') {
    return {
      label: order.subreddit || 'Units',
      value: String(order.requested_upvotes || 0),
      deliveredLabel: 'delivered',
    };
  }
  return {
    label: 'Upvotes',
    value: String(order.requested_upvotes || 0),
    deliveredLabel: 'delivered',
  };
}

export function AdminOrders() {
  const [params, setParams] = useSearchParams();
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [editingOrder, setEditingOrder] = useState<AdminOrderRecord | null>(null);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const data = await getAdminAllOrders();
      setOrders(data as AdminOrderRecord[]);

      // If URL has ?focus=ID, open that order
      const focusId = params.get('focus');
      if (focusId) {
        const order = data.find((o) => o.id === parseInt(focusId));
        if (order) setEditingOrder(order);
        params.delete('focus');
        setParams(params, { replace: true });
      }
    } catch {
      toast.error('Failed to load orders');
    }
    setLoading(false);
  };

  const handleQuickPause = async (orderId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await adminPauseOrder(orderId, 'Paused via admin dashboard');
      toast.success(`Order #${orderId} paused. PeTa tasks on hold.`);
      await loadOrders();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to pause order');
    }
  };

  const handleQuickResume = async (orderId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await adminResumeOrder(orderId);
      toast.success(`Order #${orderId} resumed. PeTa tasks re-activated.`);
      await loadOrders();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to resume order');
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useRealtimeRefresh({ table: 'reddit_upvote_orders' }, () => loadOrders());

  const filteredOrders = orders.filter((o) => {
    if (filter !== 'all' && o.status !== filter) return false;
    if (query) {
      const q = query.toLowerCase();
      const matches =
        o.thread_url?.toLowerCase().includes(q) ||
        o.users?.email?.toLowerCase().includes(q) ||
        o.users?.full_name?.toLowerCase().includes(q) ||
        o.id.toString().includes(q);
      if (!matches) return false;
    }
    return true;
  });

  // Group orders by service type for header stats
  const serviceStats = orders.reduce((acc: Record<string, number>, o) => {
    const t = o.target_type || 'upvote';
    acc[t] = (acc[t] || 0) + 1;
    return acc;
  }, {});

  return (
    <AdminLayout>
      <div className="p-6 md:p-10 max-w-7xl mx-auto">
        <AdminBreadcrumb items={[{ label: 'Admin', href: spath('/admin') }, { label: 'Orders' }]} />

        <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-4 gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">Orders</h1>
            <p className="text-slate-600 mt-1">Reddit growth services · process & deliver</p>
          </div>
          <button
            onClick={loadOrders}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg ring-1 ring-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>

        {/* Service type quick stats — matches client side */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <ServiceCard label="Reddit Upvotes" emoji="⬆️" count={serviceStats.upvote || 0} active />
          <ServiceCard label="Forum Comments" emoji="💬" count={serviceStats.comment || 0} active />
          <ServiceCard label="YouTube Uploads" emoji="▶️" count={serviceStats.youtube_upload || 0} active />
          <ServiceCard label="Reddit Threads" emoji="📌" count={serviceStats.thread || 0} comingSoon="Q4 2026" />
        </div>

        {/* Filter + search */}
        <div className="bg-white rounded-xl ring-1 ring-slate-200 p-2 mb-6 flex flex-col md:flex-row gap-2">
          <div className="flex gap-1 overflow-x-auto">
            {['all', 'pending', 'processing', 'paused', 'completed', 'cancelled'].map((f) => {
              const count = f === 'all' ? orders.length : orders.filter((o) => o.status === f).length;
              return (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                    filter === f ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {f === 'all' ? 'All' : STATUS_CONFIG[f]?.label || f}
                  <span className="ml-1.5 text-xs opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
          <div className="md:ml-auto relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by ID, URL, or email..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full md:w-72 pl-9 pr-3 py-1.5 rounded-lg ring-1 ring-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        </div>

        {/* Orders table */}
        <div className="bg-white rounded-2xl ring-1 ring-slate-200 overflow-hidden">
          {loading ? (
            <p className="p-12 text-center text-slate-500">Loading...</p>
          ) : filteredOrders.length === 0 ? (
            <p className="p-12 text-center text-slate-500">No orders match this filter</p>
          ) : (
            <>
              {/* Desktop table */}
              <table className="hidden md:table w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-left text-xs font-semibold text-slate-600 uppercase tracking-wider px-6 py-3">Order</th>
                    <th className="text-left text-xs font-semibold text-slate-600 uppercase tracking-wider px-6 py-3">Client</th>
                    <th className="text-right text-xs font-semibold text-slate-600 uppercase tracking-wider px-6 py-3">Service</th>
                    <th className="text-right text-xs font-semibold text-slate-600 uppercase tracking-wider px-6 py-3">Revenue</th>
                    <th className="text-center text-xs font-semibold text-slate-600 uppercase tracking-wider px-6 py-3">Status</th>
                    <th className="text-right text-xs font-semibold text-slate-600 uppercase tracking-wider px-6 py-3">Date</th>
                    <th className="text-right text-xs font-semibold text-slate-600 uppercase tracking-wider px-6 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((order) => {
                    const status = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
                    const metric = serviceMetric(order);
                    return (
                      <tr key={order.id} className="hover:bg-slate-50">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2 mb-1">
                            <p className="font-semibold text-slate-900">#{order.id}</p>
                            <ServiceBadge targetType={order.target_type || 'upvote'} />
                          </div>
                          <a
                            href={order.thread_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-slate-500 hover:text-orange-600 flex items-center gap-1"
                          >
                            {order.thread_url.substring(0, 40)}...
                            <ExternalLink size={10} />
                          </a>
                        </td>
                        <td className="px-6 py-4">
                          <p className="text-sm font-medium text-slate-900">{order.users?.full_name}</p>
                          <p className="text-xs text-slate-500">{order.users?.email}</p>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <p className="font-semibold text-slate-900">{metric.value}</p>
                          <p className="text-xs text-slate-500">{metric.label}</p>
                          {order.delivered_upvotes > 0 && (
                            <p className="text-xs text-emerald-600">{order.delivered_upvotes} {metric.deliveredLabel}</p>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right font-semibold text-slate-900">
                          {formatUSD(order.cost_credits)}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex justify-center">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ring-1 ${status.class}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
                              {status.label}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right text-sm text-slate-500">
                          {new Date(order.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {order.status === 'paused' ? (
                              <button
                                type="button"
                                onClick={(e) => handleQuickResume(order.id, e)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 ring-1 ring-emerald-200 text-xs font-semibold"
                                title="Resume delivery"
                              >
                                <Play size={11} className="fill-emerald-700" />
                                Resume
                              </button>
                            ) : order.status === 'processing' || order.status === 'pending' ? (
                              <button
                                type="button"
                                onClick={(e) => handleQuickPause(order.id, e)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 ring-1 ring-purple-200 text-xs font-semibold"
                                title="Pause delivery"
                              >
                                <Pause size={11} />
                                Pause
                              </button>
                            ) : null}
                            <button
                              onClick={() => setEditingOrder(order)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg ring-1 ring-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                            >
                              Manage
                              <ChevronRight size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredOrders.map((order) => {
                  const status = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
                  const metric = serviceMetric(order);
                  return (
                    <button
                      key={order.id}
                      onClick={() => setEditingOrder(order)}
                      className="block w-full text-left p-4 hover:bg-slate-50"
                    >
                      <div className="flex justify-between items-start mb-2">
                        <div>
                          <p className="font-semibold text-slate-900">#{order.id}</p>
                          <p className="text-xs text-slate-500">{order.users?.email}</p>
                        </div>
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ring-1 ${status.class}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
                          {status.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-sm">
                        <div>
                          <p className="text-xs text-slate-500">{metric.label}</p>
                          <p className="font-semibold text-slate-900">{metric.value}</p>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Revenue</p>
                          <p className="font-semibold text-slate-900">{formatUSD(order.cost_credits)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Date</p>
                          <p className="font-semibold text-slate-900">
                            {new Date(order.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Edit modal */}
      {editingOrder && (
        <OrderEditModal
          key={editingOrder.id}
          order={editingOrder}
          onClose={() => setEditingOrder(null)}
          onSaved={() => {
            setEditingOrder(null);
            loadOrders();
          }}
        />
      )}
    </AdminLayout>
  );
}

function ServiceBadge({ targetType }: { targetType: string }) {
  const cfg = SERVICE_CONFIG[targetType] || SERVICE_CONFIG.upvote;
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${cfg.color}`}>
      {cfg.emoji} {cfg.label}
    </span>
  );
}

function ServiceCard({
  label,
  emoji,
  count,
  active,
  comingSoon,
}: {
  label: string;
  emoji: string;
  count: number;
  active?: boolean;
  comingSoon?: string;
}) {
  return (
    <div
      className={`p-4 rounded-xl ring-1 transition relative ${
        active
          ? 'bg-white ring-emerald-200'
          : 'bg-slate-50/50 ring-slate-200'
      }`}
    >
      {comingSoon && (
        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[9px] font-bold uppercase tracking-wider">
          {comingSoon}
        </span>
      )}
      {active && count > 0 && (
        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[9px] font-bold uppercase tracking-wider">
          Active
        </span>
      )}
      <div className="text-2xl">{emoji}</div>
      <p className={`text-xl font-bold mt-1 ${active ? 'text-slate-900' : 'text-slate-400'}`}>{count}</p>
      <p className={`text-xs ${active ? 'text-slate-600' : 'text-slate-500'}`}>{label}</p>
    </div>
  );
}

function OrderEditModal({
  order,
  onClose,
  onSaved,
}: {
  order: AdminOrderRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isCommentOrder = ['comment', 'facebook_group_comment', 'avvo_review', 'avvo_comment', 'facebook_page_review'].includes(order.target_type || '');
  const isBulkCommentOrder = ['facebook_group_comment', 'avvo_review', 'avvo_comment', 'facebook_page_review'].includes(order.target_type || '');
  const isYouTubeUploadOrder = (order.target_type || 'upvote') === 'youtube_upload';
  const isPreferredOrder = (order.target_type || '') === 'preferred_source';
  const isSingleUnitOrder = isCommentOrder && !isBulkCommentOrder || isYouTubeUploadOrder;
  const parsedNotes = parseOrderNotes(order.notes);
  const [status, setStatus] = useState(order.status);
  const [deliveredStr, setDeliveredStr] = useState(
    order.delivered_upvotes ? String(order.delivered_upvotes) : ''
  );
  const [adminNotes, setAdminNotes] = useState(order.admin_notes || '');
  const [cancelReason, setCancelReason] = useState(order.cancel_reason || '');
  const [proofText, setProofText] = useState(order.delivery_proof_text || '');
  const [proofUrl, setProofUrl] = useState(order.delivery_proof_url || '');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofMode, setProofMode] = useState<'text' | 'url' | 'image'>(
    order.delivery_proof_url && order.delivery_proof_url.match(/\.(png|jpg|jpeg|gif|webp)/i)
      ? 'image'
      : order.delivery_proof_url
      ? 'url'
      : 'text'
  );
  const [saving, setSaving] = useState(false);
  const [ticketId, setTicketId] = useState<number | null>(null);
  const [fulfillment, setFulfillment] = useState<AdminSupplierFulfillment | null>(null);
  const [fulfillmentStatus, setFulfillmentStatus] = useState<string>('pending');
  const [supplierRef, setSupplierRef] = useState<string>('');
  const [supplierNotes, setSupplierNotes] = useState<string>('');
  const [commentDrafts, setCommentDrafts] = useState<Array<{ id: string; draft_index: number; comment_text: string }>>([]);
  const [linkedTask, setLinkedTask] = useState<{ id: string; task_code: string | null; status: string } | null>(null);

  useEffect(() => {
    let active = true;
    getTicketByOrderId(order.id).then((t) => {
      if (active && t) setTicketId(t.id);
    });
    getOrderCommentDrafts(order.id).then((drafts) => {
      if (active) setCommentDrafts(drafts);
    });
    if (order.target_type !== 'reseller_order') {
      supabase
        .from('tasks')
        .select('id, task_code, status')
        .eq('source_order_id', order.id)
        .maybeSingle()
        .then(({ data }) => {
          if (!active) return;
          if (data) {
            setLinkedTask({
              id: data.id,
              task_code: (data as { task_code?: string | null }).task_code ?? null,
              status: data.status,
            });
          } else {
            setLinkedTask(null);
          }
        });
    }
    getAdminSupplierFulfillment(order.id).then((f) => {
      if (active && f) {
        setFulfillment(f);
        setFulfillmentStatus(f.fulfillment_status || 'pending');
        setSupplierRef(f.supplier_order_ref || '');
        setSupplierNotes(f.supplier_notes || '');
      }
    });
    return () => {
      active = false;
    };
  }, [order.id, order.target_type]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const delivered = isSingleUnitOrder ? (status === 'completed' ? 1 : 0) : (parseInt(deliveredStr) || 0);
      let finalProofUrl: string | null = proofUrl.trim() || null;

      // If user selected image mode and provided new file, upload it
      if (proofMode === 'image' && proofFile) {
        finalProofUrl = await adminUploadDeliveryProof(order.id, proofFile);
      }

      // If user switched mode, clear the irrelevant fields
      const updates: Record<string, string | number | null> = {
        status,
        delivered_upvotes: delivered,
        admin_notes: adminNotes.trim(),
        delivery_proof_text: proofMode === 'text' ? proofText.trim() : null,
        delivery_proof_url: proofMode !== 'text' ? finalProofUrl : null,
      };

      if (status === 'cancelled') {
        updates.cancel_reason = cancelReason.trim() || null;
      }

      await updateOrderDetail(order.id, updates);

      if (fulfillment) {
        await adminUpdateSupplierFulfillment(
          order.id,
          fulfillmentStatus,
          supplierRef.trim() || null,
          supplierNotes.trim() || null
        );
      }

      toast.success('Order updated' + (status === 'completed' ? ' · client will be notified' : status === 'cancelled' ? ' · refund processed automatically' : ''));
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xl font-bold text-slate-900">Order #{order.id}</h3>
              {order.target_type !== 'reseller_order' && (
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 ring-1 ring-slate-200 select-all">
                  PeTa: {resolveTaskCode({ task_code: linkedTask?.task_code, source_order_id: order.id })}
                  {linkedTask?.status ? ` · ${linkedTask.status}` : ''}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500">{order.users?.email}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100">
            <X size={18} className="text-slate-500" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Order details (read-only) */}
          <div className="p-4 rounded-xl bg-slate-50 ring-1 ring-slate-200">
            <h4 className="font-semibold text-sm text-slate-900 mb-3">Order details</h4>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-slate-500">{isCommentOrder ? 'Target page' : isYouTubeUploadOrder ? 'Video source' : isPreferredOrder ? 'Button URL' : 'Thread URL'}</p>
                <a href={order.thread_url} target="_blank" rel="noopener noreferrer" className="text-orange-600 hover:underline break-all flex items-center gap-1">
                  {order.thread_url.substring(0, 40)}... <ExternalLink size={10} />
                </a>
              </div>
              <div>
                <p className="text-xs text-slate-500">{isCommentOrder || isPreferredOrder ? 'Platform' : 'Subreddit'}</p>
                <p className="font-medium">
                  {isPreferredOrder
                    ? 'Google'
                    : order.subreddit
                      ? (isCommentOrder ? order.subreddit : isYouTubeUploadOrder ? 'YouTube' : `r/${order.subreddit}`)
                      : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Requested</p>
                <p className="font-medium">
                  {isPreferredOrder
                    ? `${order.requested_upvotes} selections`
                    : isBulkCommentOrder
                      ? `${order.requested_upvotes} comments`
                      : isSingleUnitOrder
                        ? (isYouTubeUploadOrder ? '1 upload' : '1 comment')
                        : `${order.requested_upvotes} upvotes`}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Revenue</p>
                <p className="font-medium">{formatUSD(order.cost_credits)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Created</p>
                <p className="font-medium">{new Date(order.created_at).toLocaleString('en-US')}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Completed</p>
                <p className="font-medium">{order.completed_at ? new Date(order.completed_at).toLocaleString('en-US') : '—'}</p>
              </div>
            </div>
            {parsedNotes.commentText && (
              <div className="mt-3 pt-3 border-t border-slate-200">
                <p className="text-xs text-slate-500">Final comment</p>
                <p className="text-sm text-slate-900 mt-1 whitespace-pre-wrap">{parsedNotes.commentText}</p>
                <p className="text-xs text-slate-500 mt-2">
                  {parsedNotes.useSuggested ? 'Suggested assistant used' : 'Client-written'}
                  {parsedNotes.brand ? ` · Brand: ${parsedNotes.brand}` : ''}
                  {parsedNotes.mentionMode ? ` · ${parsedNotes.mentionMode}` : ''}
                  {parsedNotes.keyword ? ` · Keyword: ${parsedNotes.keyword}` : ''}
                </p>
              </div>
            )}
            {commentDrafts.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-200">
                <p className="text-xs text-slate-500">Customer review texts ({commentDrafts.length})</p>
                <div className="mt-2 space-y-2">
                  {commentDrafts.map((draft) => (
                    <div key={draft.id} className="rounded-lg bg-slate-50 p-2.5">
                      <p className="text-[10px] font-bold text-slate-500 mb-1">TEXT #{draft.draft_index + 1}</p>
                      <p className="text-sm text-slate-900 whitespace-pre-wrap">{draft.comment_text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {parsedNotes.youtubeMeta && (
              <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
                <p className="text-xs text-slate-500">YouTube upload details</p>
                <p className="text-sm text-slate-900 font-semibold">{parsedNotes.youtubeMeta.title}</p>
                {parsedNotes.youtubeMeta.description && (
                  <p className="text-sm text-slate-900 whitespace-pre-wrap">{parsedNotes.youtubeMeta.description}</p>
                )}
                {parsedNotes.youtubeMeta.tags && (
                  <p className="text-xs text-slate-500">Tags: {parsedNotes.youtubeMeta.tags}</p>
                )}
                <p className="text-xs text-slate-500 capitalize">Privacy: {parsedNotes.youtubeMeta.privacy}</p>
              </div>
            )}
            {parsedNotes.clientNote && (
              <div className="mt-3 pt-3 border-t border-slate-200">
                <p className="text-xs text-slate-500">Client note</p>
                <p className="text-sm text-slate-900 mt-1 italic">"{parsedNotes.clientNote}"</p>
              </div>
            )}
          </div>

          {/* Supplier Fulfillment Box (Admin Only - SolusiMedsos) */}
          {fulfillment && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-indigo-100 text-indigo-800">
                    Supplier: {fulfillment.supplier}
                  </span>
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white border border-indigo-200 text-indigo-900">
                    {fulfillment.supplier_code}
                  </span>
                </div>
                <a
                  href={`https://wa.me/${fulfillment.supplier_wa}?text=${encodeURIComponent(
                    `Halo Admin SolusiMedsos, saya mau order:\n- Layanan: ${fulfillment.supplier_service_name}\n- Paket: ${fulfillment.supplier_package} (Kode: ${fulfillment.supplier_code})\n- Target URL: ${order.thread_url}\n- Catatan: ${parsedNotes.clientNote || '-'}\nRef Order: #${order.id}\nMohon info total & rekening pembayarannya. Terima kasih!`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition"
                >
                  <MessageSquare size={13} />
                  Forward to SolusiMedsos (WhatsApp)
                </a>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="bg-white p-2.5 rounded-lg border border-indigo-100">
                  <p className="text-slate-500 text-[10px] uppercase font-semibold">Supplier Cost</p>
                  <p className="font-bold text-slate-900 mt-0.5">Rp {fulfillment.supplier_cost_idr.toLocaleString('id-ID')}</p>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-indigo-100">
                  <p className="text-slate-500 text-[10px] uppercase font-semibold">Selling Price (2x)</p>
                  <p className="font-bold text-emerald-700 mt-0.5">
                    Rp {fulfillment.selling_price_idr.toLocaleString('id-ID')} ({formatUSD(fulfillment.selling_price_cents)})
                  </p>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-indigo-100">
                  <p className="text-slate-500 text-[10px] uppercase font-semibold">Net Profit Margin</p>
                  <p className="font-bold text-emerald-600 mt-0.5">
                    Rp {(fulfillment.selling_price_idr - fulfillment.supplier_cost_idr).toLocaleString('id-ID')} (50%)
                  </p>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-indigo-100">
                  <p className="text-slate-500 text-[10px] uppercase font-semibold">Fulfillment Status</p>
                  <p className="font-bold text-indigo-700 mt-0.5 capitalize">{fulfillmentStatus.replace('_', ' ')}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Update Fulfillment Status</label>
                  <select
                    value={fulfillmentStatus}
                    onChange={(e) => setFulfillmentStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs border border-indigo-200 bg-white text-slate-900 font-medium focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="pending">Pending</option>
                    <option value="awaiting_payment">Awaiting Supplier Payment</option>
                    <option value="submitted">Submitted to Supplier</option>
                    <option value="processing">Processing</option>
                    <option value="completed">Completed</option>
                    <option value="failed">Failed</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier Ref / Order #</label>
                  <input
                    type="text"
                    value={supplierRef}
                    onChange={(e) => setSupplierRef(e.target.value)}
                    placeholder="e.g. WA-12345 or Transfer Ref"
                    className="w-full px-3 py-2 rounded-lg text-xs border border-indigo-200 bg-white text-slate-900 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Internal Fulfillment Notes</label>
                <input
                  type="text"
                  value={supplierNotes}
                  onChange={(e) => setSupplierNotes(e.target.value)}
                  placeholder="Notes for fulfillment team..."
                  className="w-full px-3 py-2 rounded-lg text-xs border border-indigo-200 bg-white text-slate-900 focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>
          )}

          {/* Editable fields */}
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 bg-white text-slate-900 font-medium"
            >
              <option value="pending">Pending — awaiting our review</option>
              <option value="processing">Processing — delivery in progress</option>
              <option value="paused">Paused — delivery on hold</option>
              <option value="completed">Completed — delivery done</option>
              <option value="cancelled">Cancelled — credits refunded automatically</option>
            </select>
          </div>

          {status === 'cancelled' && (
            <div className="p-4 rounded-xl bg-rose-50 ring-1 ring-rose-100 space-y-3">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Cancellation reason <span className="text-rose-600">*</span>
                </label>
                <textarea
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  rows={2}
                  placeholder="Why is this order being cancelled? (visible in refund audit)"
                  className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none text-slate-900 bg-white"
                />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>Total paid: {formatUSD(order.cost_credits)}</span>
                <span>Delivered: {order.delivered_upvotes} / {order.requested_upvotes}</span>
                <span className="font-semibold text-rose-700">
                  Refund amount: {formatUSD(
                    order.delivered_upvotes >= order.requested_upvotes
                      ? 0
                      : (order.requested_upvotes - order.delivered_upvotes) * order.cost_credits / order.requested_upvotes
                  )}
                </span>
              </div>
            </div>
          )}

          {!isSingleUnitOrder && (
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">
              {isPreferredOrder ? 'Delivered selections' : 'Delivered upvotes'} <span className="text-slate-400 font-normal">(of {order.requested_upvotes})</span>
            </label>
            <input
              type="number"
              value={deliveredStr}
              onChange={(e) => setDeliveredStr(e.target.value)}
              onBlur={() => {
                const n = parseInt(deliveredStr) || 0;
                const clamped = Math.max(0, Math.min(order.requested_upvotes, n));
                setDeliveredStr(clamped > 0 ? String(clamped) : '');
              }}
              min="0"
              max={order.requested_upvotes}
              placeholder="0"
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900"
            />
            <p className="text-xs text-slate-500 mt-1">Track partial delivery for transparency</p>
          </div>
          )}

          {/* Delivery proof (visible to client) */}
          <div className="p-4 rounded-xl bg-emerald-50/50 ring-1 ring-emerald-100">
            <label className="block text-sm font-bold text-slate-900 mb-2">
              📸 Delivery proof <span className="text-xs font-normal text-emerald-700">(visible to client)</span>
            </label>
            <p className="text-xs text-slate-600 mb-3">Show the client proof of delivery — text note, URL, or screenshot.</p>

            {/* Mode tabs */}
            <div className="inline-flex bg-white rounded-lg ring-1 ring-slate-200 p-1 mb-3">
              {([
                { key: 'text', label: 'Text', icon: MessageSquare },
                { key: 'url', label: 'URL', icon: LinkIcon },
                { key: 'image', label: 'Screenshot', icon: ImageIcon },
              ] as const).map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setProofMode(m.key)}
                    className={`px-3 py-1.5 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
                      proofMode === m.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon size={12} />
                    {m.label}
                  </button>
                );
              })}
            </div>

            {proofMode === 'text' && (
              <textarea
                value={proofText}
                onChange={(e) => setProofText(e.target.value)}
                rows={3}
                placeholder={isYouTubeUploadOrder
                  ? 'E.g. Video uploaded to YouTube. URL: https://youtube.com/watch?v=...'
                  : isCommentOrder
                  ? 'E.g. Comment placed and visible on the target thread. Screenshot attached.'
                  : 'E.g. Delivered 50 upvotes across 3 hours via aged accounts. All upvotes are stable.'}
                className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none text-slate-900 bg-white"
              />
            )}

            {proofMode === 'url' && (
              <input
                type="url"
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
                placeholder={isYouTubeUploadOrder
                  ? 'https://youtube.com/watch?v=... (link to the uploaded video)'
                  : isCommentOrder
                  ? 'https://forum.example.com/thread/... (link to the placed comment)'
                  : 'https://reddit.com/r/.../comments/... (link to the boosted thread)'}
                className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900 bg-white"
              />
            )}

            {proofMode === 'image' && (
              <>
                {order.delivery_proof_url && !proofFile && (
                  <div className="mb-3 p-3 rounded-lg ring-1 ring-slate-200 bg-white flex items-center justify-between">
                    <a
                      href={order.delivery_proof_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 text-sm text-emerald-700 hover:text-emerald-900"
                    >
                      <ImageIcon size={14} />
                      Current proof image
                      <ExternalLink size={10} />
                    </a>
                    <span className="text-xs text-slate-500">Upload below to replace</span>
                  </div>
                )}
                <ImageUploadWithPaste
                  value={proofFile}
                  onChange={setProofFile}
                  label="Upload proof screenshot"
                  helperText="Drop, click, or paste (Ctrl+V). PNG, JPG, WebP · Max 5MB"
                />
              </>
            )}
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">Admin notes (internal)</label>
            <textarea
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              rows={3}
              placeholder="Internal notes — NOT visible to client. Track delivery details, issues, batch IDs..."
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none text-slate-900"
            />
          </div>

          <div className="p-4 rounded-xl bg-blue-50 ring-1 ring-blue-100 flex items-start gap-3">
            <MessageSquare size={16} className="text-blue-600 mt-0.5 shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-blue-900">Need to talk to the client?</p>
              <p className="text-xs text-blue-700 mt-0.5">Every order has a built-in conversation thread.</p>
            </div>
            {ticketId && (
              <Link
                to={spath(`/admin/tickets/${ticketId}`)}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1"
              >
                Open thread
                <ChevronRight size={12} />
              </Link>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-4 flex gap-3">
          <button
            onClick={onClose}
            disabled={saving}
            className="flex-1 px-4 py-2.5 rounded-lg ring-1 ring-slate-300 text-slate-700 font-semibold hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || (status === 'cancelled' && !cancelReason.trim())}
            className="flex-1 px-4 py-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold inline-flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  );
}
