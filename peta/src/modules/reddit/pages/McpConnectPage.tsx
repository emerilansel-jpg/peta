import { useEffect, useState } from 'react';
import {
  Plug,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  Eye,
  Zap,
  Trash2,
  AlertTriangle,
  Terminal,
  Sparkles,
  RefreshCw,
  Lock,
  ExternalLink,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { RedditLayout } from '../components/RedditLayout';
import {
  listMyMcpTokens,
  createMyMcpToken,
  revokeMyMcpToken,
} from '../lib/api';
import type {
  StraightMcpToken,
  CreatedStraightMcpToken,
  McpTokenScope,
} from '../lib/api';

type ClientTab = 'antigravity' | 'openbot' | 'claude' | 'cursor' | 'curl';

const REMOTE_MCP_URL = 'https://www.straight.ltd/api/mcp';
const DIRECT_SUPABASE_MCP_URL = 'https://yorlsgzsawchpeeazcvi.supabase.co/functions/v1/straight-mcp';

const TOOL_CATALOG: Array<{
  name: string;
  scope: 'read_only' | 'full_access' | 'mixed';
  summary: string;
}> = [
  {
    name: 'straight_client_status',
    scope: 'read_only',
    summary: 'Verify token identity, scope, live USD credit balance, unread tickets, and active orders count.',
  },
  {
    name: 'straight_get_balance_and_transactions',
    scope: 'read_only',
    summary: 'Inspect USD balance, credit_transactions ledger (spend/topup/refund/adjust), and PayPal top-ups.',
  },
  {
    name: 'straight_list_services_and_pricing',
    scope: 'read_only',
    summary: 'Browse active Straight services, unit prices, reseller packages, and compute exact order estimates.',
  },
  {
    name: 'straight_research_ranking_forum',
    scope: 'read_only',
    summary: 'Discover keyword ideas, scan Google SERPs for eligible forum threads, or check AI Overview visibility.',
  },
  {
    name: 'straight_generate_comment_draft',
    scope: 'read_only',
    summary: 'Generate a natural, contextual forum comment draft via Straight AI without placing an order or spending credits.',
  },
  {
    name: 'straight_my_orders',
    scope: 'read_only',
    summary: 'List your own Straight orders with URL health status (is_broken_url) and ticket unread badges.',
  },
  {
    name: 'straight_get_my_order_detail',
    scope: 'read_only',
    summary: 'Inspect delivery proofs (links & screenshots), cancellation refund preview, comment drafts, and ticket thread.',
  },
  {
    name: 'straight_my_reviews',
    scope: 'read_only',
    summary: 'List your submitted Straight/Trustpilot/Advise reviews and earned USD reward credits.',
  },
  {
    name: 'straight_my_tickets',
    scope: 'mixed',
    summary: 'list & view work on read_only; sending a reply requires a full_access token + confirm=true.',
  },
  {
    name: 'straight_my_feature_requests',
    scope: 'mixed',
    summary: 'list works on read_only; submitting a new request requires full_access + confirm=true.',
  },
  {
    name: 'straight_place_service_order',
    scope: 'full_access',
    summary: 'Place dynamic service orders (Google Maps, Yelp, Clutch, Trustpilot, LinkedIn, Quora, FB). Dry-run preview unless confirm=true.',
  },
  {
    name: 'straight_place_forum_order',
    scope: 'full_access',
    summary: 'Place Forum/Reddit comment orders (auto-screens Reddit threads). Dry-run preview unless confirm=true.',
  },
  {
    name: 'straight_place_upvote_or_reseller_order',
    scope: 'full_access',
    summary: 'Place Reddit/Forum upvote or reseller package orders. Dry-run preview unless confirm=true.',
  },
  {
    name: 'straight_manage_my_order',
    scope: 'full_access',
    summary: 'Pause, resume, cancel (with refund), or replace a flagged 410/404 target URL on your own orders. Preview-first.',
  },
];

const PROMPT_EXAMPLES = [
  'Check my Straight.ltd USD balance, active orders, and any orders flagged with broken URLs.',
  'Use straight_research_ranking_forum to find eligible forum threads for "best cloud accounting" and check AI visibility for "Acme Books".',
  'Estimate the cost of 5 google_maps_review orders with straight_list_services_and_pricing, and draft 1 natural comment for this thread without placing the order yet.',
  'Show delivery proofs and support ticket updates for Order #299.',
];

function formatDateTime(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getTokenState(t: StraightMcpToken): { label: string; cls: string } {
  if (t.is_revoked) {
    return { label: 'Revoked', cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
  }
  if (t.expires_at && new Date(t.expires_at).getTime() <= Date.now()) {
    return { label: 'Expired', cls: 'bg-rose-50 text-rose-700 ring-rose-200' };
  }
  return { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' };
}

export function McpConnectPage() {
  const [tokens, setTokens] = useState<StraightMcpToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tokenName, setTokenName] = useState('');
  const [scope, setScope] = useState<McpTokenScope>('read_only');
  const [expiresDays, setExpiresDays] = useState<string>('90');
  const [creating, setCreating] = useState(false);

  const [createdToken, setCreatedToken] = useState<CreatedStraightMcpToken | null>(null);
  const [injectTokenIntoSnippets, setInjectTokenIntoSnippets] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ClientTab>('antigravity');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadTokens = async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listMyMcpTokens();
      setTokens(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load MCP tokens');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    listMyMcpTokens()
      .then((rows) => {
        if (active) setTokens(rows);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load MCP tokens');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const copyText = async (key: string, text: string, label = 'Copied') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(label);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      toast.error('Copy failed — please copy manually');
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenName.trim()) {
      toast.error('Please enter a label for this token');
      return;
    }
    setCreating(true);
    try {
      const days = expiresDays === 'never' ? null : Number(expiresDays);
      const created = await createMyMcpToken({
        name: tokenName.trim(),
        scope,
        expiresDays: days,
      });
      setCreatedToken(created);
      setInjectTokenIntoSnippets(true);
      setTokenName('');
      toast.success('Token created — copy it now, it will not be shown again');
      await loadTokens();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create token');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    setRevokingId(tokenId);
    try {
      await revokeMyMcpToken(tokenId);
      toast.success('Token revoked immediately');
      setConfirmRevokeId(null);
      if (createdToken?.id === tokenId) {
        setCreatedToken(null);
        setInjectTokenIntoSnippets(false);
      }
      await loadTokens();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke token');
    } finally {
      setRevokingId(null);
    }
  };

  const snippetToken =
    createdToken && injectTokenIntoSnippets
      ? createdToken.raw_token
      : 'YOUR_STRAIGHT_MCP_TOKEN';

  const getConfigSnippet = (tab: ClientTab): { filename: string; language: string; note: string; code: string } => {
    switch (tab) {
      case 'antigravity':
        return {
          filename: '~/.gemini/config/mcp_config.json',
          language: 'JSON',
          note: 'Uses Antigravity native Streamable HTTP transport (url + headers). Restart or reload MCP Servers after saving.',
          code: JSON.stringify(
            {
              mcpServers: {
                'straight-client': {
                  url: REMOTE_MCP_URL,
                  headers: {
                    Authorization: `Bearer ${snippetToken}`,
                  },
                },
              },
            },
            null,
            2,
          ),
        };
      case 'openbot':
        return {
          filename: 'opencode.json (or OpenBot Settings -> MCP Servers)',
          language: 'JSON',
          note: 'In OpenBot UI or workspace opencode.json, register a remote Streamable HTTP MCP server. Keep your agent skill rules strict on confirm=true.',
          code: JSON.stringify(
            {
              $schema: 'https://opencode.ai/config.json',
              mcp: {
                servers: {
                  'straight-client': {
                    type: 'remote',
                    url: REMOTE_MCP_URL,
                    enabled: true,
                    headers: {
                      Authorization: `Bearer ${snippetToken}`,
                    },
                  },
                },
              },
            },
            null,
            2,
          ),
        };
      case 'claude':
        return {
          filename: 'claude_desktop_config.json (macOS / Windows)',
          language: 'JSON',
          note: 'Claude Desktop desktop JSON uses mcp-remote as a lightweight stdio bridge (requires Node.js 18+). Alternatively, Pro/Max plans can add Custom Connector URL directly in Settings -> Connectors.',
          code: JSON.stringify(
            {
              mcpServers: {
                'straight-client': {
                  command: 'npx',
                  args: [
                    '-y',
                    'mcp-remote',
                    REMOTE_MCP_URL,
                    '--header',
                    `Authorization: Bearer ${snippetToken}`,
                  ],
                },
              },
            },
            null,
            2,
          ),
        };
      case 'cursor':
        return {
          filename: '~/.cursor/mcp.json (or Windsurf mcp_config.json)',
          language: 'JSON',
          note: 'Cursor & Windsurf support remote Streamable HTTP URLs natively with custom Bearer headers.',
          code: JSON.stringify(
            {
              mcpServers: {
                'straight-client': {
                  url: REMOTE_MCP_URL,
                  headers: {
                    Authorization: `Bearer ${snippetToken}`,
                  },
                },
              },
            },
            null,
            2,
          ),
        };
      case 'curl':
        return {
          filename: 'Terminal verification (JSON-RPC 2.0 POST)',
          language: 'BASH',
          note: 'Quick sanity check in terminal to list your available tools with your active token.',
          code: `curl -sS -X POST "${REMOTE_MCP_URL}" \\
  -H "Authorization: Bearer ${snippetToken}" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`,
        };
    }
  };

  const activeSnippet = getConfigSnippet(activeTab);

  return (
    <RedditLayout>
      <div className="p-6 md:p-10 max-w-5xl mx-auto space-y-8">
        {/* Hero */}
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-50 text-orange-700 ring-1 ring-orange-100 text-xs font-bold uppercase tracking-wider mb-3">
            <Plug size={12} />
            MCP & API Access
          </div>
          <h1 className="text-3xl font-bold text-slate-900">Connect your AI agent to Straight.ltd</h1>
          <p className="text-slate-600 mt-2 max-w-3xl">
            Let Claude Desktop, Cursor, Antigravity, or OpenBot check your balance, research Ranking Forum SERPs,
            monitor order delivery proofs, or queue new orders safely using a revocable <strong>Personal Access Token</strong> — never your account password.
          </p>
        </div>

        {/* Security Guarantees + Endpoint Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Lock size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">SHA-256 Token Auth</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Tokens (<code>str_live_...</code>) are shown once and stored strictly as SHA-256 hashes. Revoke any agent in 1 click without changing your password.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Scoped Least Privilege</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Use <code>read_only</code> tokens for reporting &amp; SEO research (zero spend risk), or <code>full_access</code> for AI-assisted ordering.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Zap size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Preview Before Spending</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Every order or cancellation tool dry-runs estimated USD cost &amp; balance first and rejects execution unless <code>confirm=true</code>.
              </p>
            </div>
          </div>
        </div>

        {/* Remote Endpoint Banner */}
        <div className="bg-slate-900 text-white rounded-2xl p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-orange-400">
              Remote Streamable HTTP MCP Endpoint
            </div>
            <div className="font-mono text-sm md:text-base text-white mt-1 break-all">{REMOTE_MCP_URL}</div>
            <div className="text-xs text-slate-400 mt-1">
              Auth header: <code className="text-slate-200">Authorization: Bearer str_live_...</code>
              {' · '}
              Direct fallback:{' '}
              <button
                type="button"
                onClick={() => copyText('direct-url', DIRECT_SUPABASE_MCP_URL, 'Fallback URL copied')}
                className="underline text-slate-300 hover:text-white"
              >
                copy Edge Function URL
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyText('mcp-url', REMOTE_MCP_URL, 'Endpoint URL copied')}
            className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-sm font-semibold inline-flex items-center gap-2 shrink-0 transition"
          >
            {copiedKey === 'mcp-url' ? <Check size={16} /> : <Copy size={16} />}
            Copy endpoint
          </button>
        </div>

        {/* One-time Created Token Secret Box */}
        {createdToken && (
          <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-5 md:p-6 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800">
                  <KeyRound size={14} />
                  New token ready — copy it now
                </div>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  {createdToken.name}{' '}
                  <span className="ml-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-white text-slate-700 ring-1 ring-emerald-200">
                    {createdToken.scope}
                  </span>
                </h3>
                <p className="text-xs text-emerald-900 mt-1">
                  For your security, Straight.ltd only keeps the SHA-256 hash. Once you leave or dismiss this box, you cannot reveal this secret again.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreatedToken(null);
                  setInjectTokenIntoSnippets(false);
                }}
                className="text-xs font-medium text-emerald-800 hover:text-emerald-950 px-2 py-1 rounded"
              >
                Dismiss
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1 font-mono text-xs md:text-sm bg-white border border-emerald-200 rounded-xl px-4 py-3 text-slate-900 break-all select-all">
                {createdToken.raw_token}
              </div>
              <button
                type="button"
                onClick={() => copyText('new-pat', createdToken.raw_token, 'Personal Access Token copied')}
                className="px-4 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0"
              >
                {copiedKey === 'new-pat' ? <Check size={16} /> : <Copy size={16} />}
                Copy token
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-emerald-950 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={injectTokenIntoSnippets}
                onChange={(e) => setInjectTokenIntoSnippets(e.target.checked)}
                className="rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
              />
              Pre-fill this token into the client configuration snippets below
            </label>
          </div>
        )}

        {/* Token Generator + Token List */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Form */}
          <form
            onSubmit={handleCreateToken}
            className="lg:col-span-5 bg-white rounded-2xl ring-1 ring-slate-200 p-6 space-y-5 h-fit"
          >
            <div className="flex items-center gap-2">
              <KeyRound size={18} className="text-orange-600" />
              <h2 className="text-lg font-bold text-slate-900">Create MCP access token</h2>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-1.5">Token label</label>
              <input
                type="text"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                maxLength={80}
                placeholder="e.g. Claude Desktop — Work MacBook"
                className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">Permission scope</label>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setScope('read_only')}
                  className={`w-full text-left p-3.5 rounded-xl ring-1 transition ${
                    scope === 'read_only'
                      ? 'bg-orange-50 ring-orange-400'
                      : 'bg-slate-50 ring-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Eye size={14} className="text-orange-600" />
                      read_only
                    </span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      Safest
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Check balance, monitor orders &amp; delivery proofs, scan SERPs, check AI Visibility, and draft comments. Cannot place orders or spend credits.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setScope('full_access')}
                  className={`w-full text-left p-3.5 rounded-xl ring-1 transition ${
                    scope === 'full_access'
                      ? 'bg-orange-50 ring-orange-400'
                      : 'bg-slate-50 ring-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Zap size={14} className="text-orange-600" />
                      full_access
                    </span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">
                      Ordering enabled
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Everything in <code>read_only</code>, plus placing orders, pausing/canceling/fixing broken URLs, and replying to support tickets (with confirm=true guard).
                  </p>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-1.5">Expiration</label>
              <select
                value={expiresDays}
                onChange={(e) => setExpiresDays(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500 text-sm text-slate-900"
              >
                <option value="30">30 days</option>
                <option value="90">90 days (Recommended)</option>
                <option value="180">180 days</option>
                <option value="365">1 year</option>
                <option value="never">Never expires</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-bold transition inline-flex items-center justify-center gap-2"
            >
              <KeyRound size={16} />
              {creating ? 'Generating token...' : 'Generate secret token'}
            </button>
          </form>

          {/* Existing Tokens List */}
          <div className="lg:col-span-7 bg-white rounded-2xl ring-1 ring-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Your MCP tokens</h2>
                <p className="text-xs text-slate-500">Up to 10 active tokens per account. Revoking takes effect immediately.</p>
              </div>
              <button
                type="button"
                onClick={loadTokens}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                title="Refresh tokens"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 text-rose-800 text-xs flex items-center gap-2">
                <AlertTriangle size={15} />
                {error}
              </div>
            )}

            {loading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : tokens.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-sm text-slate-500">
                No tokens yet. Create your first token on the left to connect an AI assistant.
              </div>
            ) : (
              <div className="space-y-3">
                {tokens.map((t) => {
                  const st = getTokenState(t);
                  const isActive = st.label === 'Active';
                  return (
                    <div
                      key={t.id}
                      className="p-4 rounded-xl ring-1 ring-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 truncate">{t.name}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ring-1 ${st.cls}`}>
                            {st.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              t.scope === 'full_access'
                                ? 'bg-orange-100 text-orange-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {t.scope}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                          <span className="font-mono text-slate-700">{t.token_prefix}</span>
                          <span>Created {formatDateTime(t.created_at)}</span>
                          <span>Expires {t.expires_at ? formatDateTime(t.expires_at) : 'Never'}</span>
                          <span>Uses: {t.use_count}</span>
                          {t.last_used_at && <span>Last used {formatDateTime(t.last_used_at)}</span>}
                        </div>
                      </div>

                      {isActive && (
                        <div className="shrink-0">
                          {confirmRevokeId === t.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={revokingId === t.id}
                                onClick={() => handleRevoke(t.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                              >
                                {revokingId === t.id ? 'Revoking...' : 'Confirm revoke'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-white ring-1 ring-slate-300 text-xs font-medium text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(t.id)}
                              className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-600 ring-1 ring-slate-200 hover:ring-rose-200 text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Trash2 size={13} />
                              Revoke
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Client Setup Snippets */}
        <div className="bg-white rounded-2xl ring-1 ring-slate-200 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <Terminal size={18} className="text-orange-600" />
                Client setup guide
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Pick your AI client and paste the config below. Replace <code>YOUR_STRAIGHT_MCP_TOKEN</code> with your <code>str_live_...</code> token.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'antigravity', label: 'Antigravity' },
              { id: 'openbot', label: 'OpenBot / OpenCode' },
              { id: 'claude', label: 'Claude Desktop' },
              { id: 'cursor', label: 'Cursor / Windsurf' },
              { id: 'curl', label: 'cURL Test' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as ClientTab)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                  activeTab === tab.id
                    ? 'bg-orange-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-mono font-semibold text-slate-800">{activeSnippet.filename}</span>
              <span className="uppercase tracking-wider font-bold text-slate-400">{activeSnippet.language}</span>
            </div>
            <p className="text-xs text-slate-600">{activeSnippet.note}</p>

            <div className="relative">
              <pre className="bg-slate-950 text-slate-100 rounded-xl p-4 text-xs font-mono overflow-x-auto leading-relaxed">
                {activeSnippet.code}
              </pre>
              <button
                type="button"
                onClick={() => copyText(`snippet-${activeTab}`, activeSnippet.code, 'Config copied')}
                className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {copiedKey === `snippet-${activeTab}` ? <Check size={13} /> : <Copy size={13} />}
                Copy
              </button>
            </div>
          </div>
        </div>

        {/* Example Prompts + Tool Catalog */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-2xl ring-1 ring-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Sparkles size={18} className="text-orange-600" />
              Try asking your AI agent
            </h2>
            <div className="space-y-2.5">
              {PROMPT_EXAMPLES.map((prompt, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-slate-50 ring-1 ring-slate-200 flex items-start justify-between gap-2"
                >
                  <p className="text-xs text-slate-700 leading-relaxed">&ldquo;{prompt}&rdquo;</p>
                  <button
                    type="button"
                    onClick={() => copyText(`prompt-${idx}`, prompt, 'Prompt copied')}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200 shrink-0"
                    title="Copy prompt"
                  >
                    {copiedKey === `prompt-${idx}` ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  </button>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-xs text-amber-900 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle size={14} />
                Agent safety best practice
              </div>
              <p>
                Keep <strong>read_only</strong> tokens for daily SEO scanning or Slack/assistant bots, and only switch to a{' '}
                <strong>full_access</strong> token when you want the AI to draft and place orders (always review the dry-run cost summary before confirming).
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white rounded-2xl ring-1 ring-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Available MCP tools ({TOOL_CATALOG.length})</h2>
              <a
                href="https://modelcontextprotocol.io/introduction"
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-orange-600 hover:text-orange-700 inline-flex items-center gap-1"
              >
                About MCP <ExternalLink size={12} />
              </a>
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto pr-1">
              {TOOL_CATALOG.map((tool) => (
                <div key={tool.name} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <code className="text-xs font-bold text-slate-900">{tool.name}</code>
                    <p className="text-xs text-slate-600 mt-0.5">{tool.summary}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 w-fit ${
                      tool.scope === 'read_only'
                        ? 'bg-slate-100 text-slate-700'
                        : tool.scope === 'mixed'
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-orange-50 text-orange-700'
                    }`}
                  >
                    {tool.scope}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </RedditLayout>
  );
}
