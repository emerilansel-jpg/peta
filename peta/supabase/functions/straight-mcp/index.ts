// Supabase Edge Function: straight-mcp
// Remote Streamable HTTP MCP endpoint for Straight.ltd clients.
// Auth: Per-user Personal Access Token (Authorization: Bearer str_live_... or X-Straight-Token),
// verified via SHA-256 hash against public.straight_mcp_tokens (mcp_resolve_token).
// Security:
//   - Deployed with verify_jwt = false so clients pass str_live_... without Supabase JWTs.
//   - Zero admin RPCs exposed; every DB read is explicitly scoped by user_id and writes pass
//     through service_role-only impersonated user RPC wrappers (mcp_*).
//   - Enforces token scope (read_only vs full_access) and dry-run confirm=true before mutations.

// @ts-ignore - Deno runtime resolved at deploy
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
};

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, X-Straight-Token, apikey, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
};

type TokenContext = {
  token_id: string;
  user_id: string;
  email: string;
  full_name: string | null;
  role: string;
  scope: 'read_only' | 'full_access';
  credit_balance: number;
};

type ToolDef = {
  name: string;
  description: string;
  writeScopeRequired?: boolean;
  isWriteAction?: (args: Record<string, unknown>) => boolean;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  handler: (args: Record<string, unknown>, ctx: TokenContext, sb: ReturnType<typeof createClient>) => Promise<unknown>;
};

// Cached ephemeral GoTrue access tokens for user-scoped Edge Function invocations (rank-forum-pages / generate-forum-comment)
const userJwtCache = new Map<string, { accessToken: string; expiresAtMs: number }>();

function getSupabaseEnv() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!supabaseUrl || !serviceKey) {
    throw new Error('Server configuration incomplete (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
  }
  return { supabaseUrl, serviceKey, anonKey };
}

async function sha256Hex(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function centsToUsd(cents: number | null | undefined): string {
  const n = Number(cents || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}$${(Math.abs(n) / 100).toFixed(2)}`;
}

function parseNotesSafe(notes: unknown) {
  if (!notes || typeof notes !== 'string') return null;
  const trimmed = notes.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return { raw: trimmed };
  try {
    return JSON.parse(trimmed);
  } catch {
    return { raw: trimmed };
  }
}

function isInvalidOrSearchForumUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    const search = parsed.search.toLowerCase();
    if (!/^https?:$/.test(parsed.protocol)) return true;
    if (host.includes('google.') && (pathname === '/search' || pathname.startsWith('/goto') || pathname === '/url')) {
      return true;
    }
    if (host.endsWith('quora.com') && (pathname === '/search' || pathname.startsWith('/search/'))) return true;
    if (host.endsWith('indiehackers.com') && pathname === '/search') return true;
    if (host.includes('hubspot.com') && (pathname.includes('/search') || search.includes('q='))) return true;
    if (host.endsWith('reddit.com') && (pathname === '/search' || pathname.endsWith('/search') || pathname.endsWith('/search/'))) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function isRedditUrl(urlStr: string): boolean {
  try {
    return /(^|\.)reddit\.com$/i.test(new URL(urlStr).hostname);
  } catch {
    return false;
  }
}

function previewRequired(action: string, details: Record<string, unknown>) {
  return {
    preview_only: true,
    executed: false,
    action,
    instruction: 'Dry-run preview only. Present estimated cost/impact to the user and re-run with confirm=true after approval.',
    ...details,
  };
}

function extractPat(req: Request): string | null {
  const xHeader = req.headers.get('x-straight-token')?.trim();
  if (xHeader) return xHeader;
  const auth = req.headers.get('authorization')?.trim() || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

async function getUserAccessTokenForEdgeFunctions(
  sb: ReturnType<typeof createClient>,
  ctx: TokenContext,
): Promise<string> {
  const cached = userJwtCache.get(ctx.user_id);
  const now = Date.now();
  if (cached && cached.expiresAtMs - now > 120_000) {
    return cached.accessToken;
  }

  const { supabaseUrl, anonKey } = getSupabaseEnv();
  if (!anonKey) {
    throw new Error('SUPABASE_ANON_KEY missing for user edge function invocation');
  }

  const { data: linkData, error: linkErr } = await sb.auth.admin.generateLink({
    type: 'magiclink',
    email: ctx.email,
  });
  const hashedToken = linkData?.properties?.hashed_token;
  if (linkErr || !hashedToken) {
    throw new Error(`Unable to authorize user session for edge helper: ${linkErr?.message || 'missing token'}`);
  }

  const verifyResp = await fetch(`${supabaseUrl}/auth/v1/verify`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'magiclink',
      token_hash: hashedToken,
    }),
  });
  const verifyJson = await verifyResp.json().catch(() => ({}));
  if (!verifyResp.ok || !verifyJson?.access_token) {
    throw new Error(`Edge session verification failed (${verifyResp.status})`);
  }

  const expiresInSec = Number(verifyJson.expires_in || 3600);
  userJwtCache.set(ctx.user_id, {
    accessToken: verifyJson.access_token,
    expiresAtMs: now + Math.min(expiresInSec, 3600) * 1000,
  });
  return verifyJson.access_token;
}

async function invokeUserEdgeFunction(
  sb: ReturnType<typeof createClient>,
  ctx: TokenContext,
  fnName: string,
  body: Record<string, unknown>,
) {
  const { supabaseUrl, anonKey } = getSupabaseEnv();
  const userJwt = await getUserAccessTokenForEdgeFunctions(sb, ctx);
  const resp = await fetch(`${supabaseUrl}/functions/v1/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${userJwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({ error: `Invalid response (${resp.status})` }));
  if (!resp.ok || data?.error) {
    throw new Error(data?.error || `${fnName} failed (HTTP ${resp.status})`);
  }
  return data;
}

async function getOwnedOrderOrThrow(
  sb: ReturnType<typeof createClient>,
  userId: string,
  orderId: number,
) {
  const { data, error } = await sb
    .from('reddit_upvote_orders')
    .select('*')
    .eq('id', orderId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`Order #${orderId} not found for your account.`);
  return data;
}

async function getFreshAccount(sb: ReturnType<typeof createClient>, userId: string) {
  const { data, error } = await sb
    .from('users')
    .select('id, email, full_name, role, credit_balance')
    .eq('id', userId)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

function asInt(val: unknown, fallback?: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    if (fallback !== undefined) return fallback;
    throw new Error('Invalid integer parameter');
  }
  return n;
}

// ---------------------------------------------------------------------------
// Client Self-Service Tool Definitions (mirrors straight-client 14 tools)
// ---------------------------------------------------------------------------
const TOOLS: ToolDef[] = [
  {
    name: 'straight_client_status',
    description: 'Check your Straight.ltd account identity, token scope (read_only or full_access), USD credit balance, unread support tickets, and active orders.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async (_args, ctx, sb) => {
      const [acct, unreadRes, activeRes] = await Promise.all([
        getFreshAccount(sb, ctx.user_id),
        sb.from('order_tickets').select('id').eq('user_id', ctx.user_id).gt('unread_user', 0),
        sb.from('reddit_upvote_orders').select('id').eq('user_id', ctx.user_id).in('status', ['pending', 'processing', 'paused']),
      ]);
      return {
        ok: true,
        token_scope: ctx.scope,
        account: {
          id: acct.id,
          email: acct.email,
          full_name: acct.full_name,
          role: acct.role,
          credit_balance_cents: acct.credit_balance,
          credit_balance_usd: centsToUsd(acct.credit_balance),
        },
        unread_support_tickets: (unreadRes.data || []).length,
        active_or_paused_orders_count: (activeRes.data || []).length,
      };
    },
  },
  {
    name: 'straight_get_balance_and_transactions',
    description: 'Get your live USD credit balance, recent credit transactions, and PayPal top-up history.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Number of records (default 30)' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args, ctx, sb) => {
      const limit = asInt(args.limit ?? 30, 30);
      const [acct, txRes, topupsRes] = await Promise.all([
        getFreshAccount(sb, ctx.user_id),
        sb.from('credit_transactions').select('*').eq('user_id', ctx.user_id).order('created_at', { ascending: false }).limit(limit),
        sb.from('reddit_topup_requests').select('*').eq('user_id', ctx.user_id).order('created_at', { ascending: false }).limit(limit),
      ]);
      if (txRes.error) throw new Error(txRes.error.message);
      if (topupsRes.error) throw new Error(topupsRes.error.message);
      return {
        credit_balance_cents: acct.credit_balance,
        credit_balance_usd: centsToUsd(acct.credit_balance),
        credit_transactions: (txRes.data || []).map((c: Record<string, unknown>) => ({
          ...c,
          amount_usd: centsToUsd(Number(c.amount || 0)),
          balance_after_usd: centsToUsd(Number(c.balance_after || 0)),
        })),
        topup_requests: (topupsRes.data || []).map((t: Record<string, unknown>) => ({
          ...t,
          amount_usd: centsToUsd(Number(t.amount_cents || 0)),
        })),
      };
    },
  },
  {
    name: 'straight_list_services_and_pricing',
    description: 'Browse enabled Straight.ltd services, unit pricing matrix, optional reseller packages, and compute an order cost estimate.',
    inputSchema: {
      type: 'object',
      properties: {
        reseller_service_key: { type: 'string' },
        estimate_slug: { type: 'string' },
        estimate_quantity: { type: 'integer', minimum: 1, maximum: 10000 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args, _ctx, sb) => {
      const [servicesRes, pricingRes] = await Promise.all([
        sb
          .from('straight_services')
          .select('slug, name, badge_text, platform, category, task_type, unit_price_cents, min_quantity, max_quantity, url_pattern, url_placeholder, form_config, icon, theme_color, sort_order')
          .eq('enabled', true)
          .order('sort_order', { ascending: true }),
        sb
          .from('straight_pricing')
          .select('key, platform, service, mention_mode, label, price_cents, sort_order')
          .eq('enabled', true)
          .order('sort_order', { ascending: true }),
      ]);
      if (servicesRes.error) throw new Error(servicesRes.error.message);
      if (pricingRes.error) throw new Error(pricingRes.error.message);

      let resellerPackages = null;
      if (args.reseller_service_key) {
        const { data, error } = await sb.rpc('public_get_reseller_packages', {
          p_service_key: String(args.reseller_service_key),
        });
        if (error) throw new Error(error.message);
        resellerPackages = data;
      }

      let estimate = null;
      if (args.estimate_slug) {
        const slug = String(args.estimate_slug).trim().toLowerCase();
        const svc = (servicesRes.data || []).find((s: Record<string, unknown>) => s.slug === slug);
        if (!svc) throw new Error(`Enabled service "${slug}" not found`);
        const qty = asInt(args.estimate_quantity ?? svc.min_quantity ?? 1);
        let unitCents = Number(svc.unit_price_cents);
        if (svc.slug === 'linkedin_follow') {
          const { data: tierUnit } = await sb.rpc('fn_linkedin_follow_unit_price', {
            p_base_price_cents: unitCents,
            p_quantity: qty,
          });
          if (typeof tierUnit === 'number' && tierUnit > 0) unitCents = tierUnit;
        }
        const totalCents = unitCents * qty;
        estimate = {
          slug: svc.slug,
          name: svc.name,
          quantity: qty,
          valid_quantity_range: [svc.min_quantity, svc.max_quantity],
          within_range: qty >= Number(svc.min_quantity) && qty <= Number(svc.max_quantity),
          unit_price_cents: unitCents,
          unit_price_usd: centsToUsd(unitCents),
          total_cents: totalCents,
          total_usd: centsToUsd(totalCents),
        };
      }

      return {
        services: (servicesRes.data || []).map((s: Record<string, unknown>) => ({
          ...s,
          unit_price_usd: centsToUsd(Number(s.unit_price_cents || 0)),
        })),
        pricing_matrix: (pricingRes.data || []).map((p: Record<string, unknown>) => ({
          ...p,
          price_usd: centsToUsd(Number(p.price_cents || 0)),
        })),
        reseller_packages: resellerPackages,
        estimate,
      };
    },
  },
  {
    name: 'straight_research_ranking_forum',
    description: 'Run Ranking Forum keyword discovery (keyword_ideas), eligible forum Google SERP scan (serp_scan), or AI Overview citation check (ai_visibility). Free, does not spend credits.',
    inputSchema: {
      type: 'object',
      required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['keyword_ideas', 'serp_scan', 'ai_visibility'] },
        seed: { type: 'string' },
        keyword: { type: 'string' },
        brand: { type: 'string' },
        domain: { type: 'string' },
        language: { type: 'string' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args, ctx, sb) => {
      const mode = String(args.mode || '');
      const language = args.language ? String(args.language).trim() : undefined;

      if (mode === 'keyword_ideas') {
        const seed = String(args.seed || '').trim();
        if (!seed) throw new Error('seed is required for mode=keyword_ideas');
        return await invokeUserEdgeFunction(sb, ctx, 'rank-forum-pages', {
          seed,
          ...(language ? { language } : {}),
        });
      }

      if (mode === 'serp_scan') {
        const keyword = String(args.keyword || '').trim();
        if (!keyword) throw new Error('keyword is required for mode=serp_scan');
        const data = await invokeUserEdgeFunction(sb, ctx, 'rank-forum-pages', {
          keyword,
          ...(language ? { language } : {}),
        });
        if (data?.provider === 'fallback_top10') {
          return {
            serp_results: [],
            provider: 'unavailable',
            keyword: data.keyword || keyword,
            provider_notice: 'Live Google SERP access is temporarily unavailable. Provide a direct forum thread URL with straight_place_forum_order.',
          };
        }
        const filtered = (data?.serp_results || []).filter((item: Record<string, unknown>) => {
          const u = String(item?.url || '').trim();
          return u && !isInvalidOrSearchForumUrl(u) && !/reddit\.com/i.test(u);
        });
        return { ...data, serp_results: filtered };
      }

      if (mode === 'ai_visibility') {
        const keyword = String(args.keyword || '').trim();
        const brand = String(args.brand || '').trim();
        if (!keyword || !brand) throw new Error('keyword and brand are required for mode=ai_visibility');
        return await invokeUserEdgeFunction(sb, ctx, 'rank-forum-pages', {
          citation_check: true,
          keyword,
          brand,
          ...(args.domain ? { domain: String(args.domain).trim() } : {}),
          ...(language ? { language } : {}),
        });
      }

      throw new Error(`Unsupported mode "${mode}"`);
    },
  },
  {
    name: 'straight_generate_comment_draft',
    description: 'Draft an authentic, non-spammy comment for a live forum thread URL via Straight AI assistant. Free helper; does not place an order or deduct credits.',
    inputSchema: {
      type: 'object',
      required: ['target_url', 'mention_mode'],
      properties: {
        target_url: { type: 'string', description: 'Direct thread URL (search pages rejected)' },
        platform: { type: 'string' },
        brand_name: { type: 'string' },
        brand_domain: { type: 'string' },
        mention_mode: { type: 'string', enum: ['plain', 'link'], default: 'plain' },
        extra_instructions: { type: 'string' },
        language: { type: 'string' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args, ctx, sb) => {
      const targetUrl = String(args.target_url || '').trim();
      if (isInvalidOrSearchForumUrl(targetUrl)) {
        throw new Error('target_url cannot be a search results page. Provide a direct thread URL.');
      }
      if (!args.brand_name && !args.brand_domain) {
        throw new Error('brand_name or brand_domain is required.');
      }
      return await invokeUserEdgeFunction(sb, ctx, 'generate-forum-comment', {
        target_url: targetUrl,
        platform: args.platform ? String(args.platform).trim() : null,
        brand_name: args.brand_name ? String(args.brand_name).trim() : null,
        brand_domain: args.brand_domain ? String(args.brand_domain).trim() : null,
        mention_mode: args.mention_mode === 'link' ? 'link' : 'plain',
        extra_instructions: args.extra_instructions ? String(args.extra_instructions).trim() : null,
        language: args.language ? String(args.language).trim() : null,
      });
    },
  },
  {
    name: 'straight_my_orders',
    description: 'List ONLY your own Straight.ltd orders with URL health status (is_broken_url, can_update_url) and support ticket badges.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pending', 'processing', 'paused', 'completed', 'cancelled'] },
        target_type: { type: 'string' },
        broken_only: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args, ctx, sb) => {
      let q = sb
        .from('reddit_upvote_orders')
        .select('*')
        .eq('user_id', ctx.user_id)
        .order('created_at', { ascending: false })
        .limit(asInt(args.limit ?? 40, 40));
      if (args.status) q = q.eq('status', String(args.status));
      if (args.target_type) q = q.eq('target_type', String(args.target_type));

      const { data: orders, error } = await q;
      if (error) throw new Error(error.message);
      const myOrders = orders || [];
      if (myOrders.length === 0) return { count: 0, orders: [] };

      const myIds = myOrders.map((o: Record<string, unknown>) => Number(o.id));
      const [healthRes, ticketsRes] = await Promise.all([
        sb.rpc('mcp_get_orders_health_for_user', { p_user_id: ctx.user_id, p_order_id: null }),
        sb.from('order_tickets').select('id, order_id, status, unread_user, last_message_at').eq('user_id', ctx.user_id).in('order_id', myIds),
      ]);

      const healthMap = new Map(
        ((healthRes.data || []) as Array<Record<string, unknown>>).map((h) => [Number(h.order_id), h]),
      );
      const ticketMap = new Map(
        ((ticketsRes.data || []) as Array<Record<string, unknown>>).map((t) => [Number(t.order_id), t]),
      );

      let result = myOrders.map((o: Record<string, unknown>) => ({
        ...o,
        cost_usd: centsToUsd(Number(o.cost_credits || 0)),
        parsed_notes: parseNotesSafe(o.notes),
        url_health: healthMap.get(Number(o.id)) || null,
        support_ticket: ticketMap.get(Number(o.id)) || null,
      }));
      if (args.broken_only) {
        result = result.filter((o) => Boolean((o.url_health as Record<string, unknown> | null)?.is_broken_url));
      }
      return { count: result.length, orders: result };
    },
  },
  {
    name: 'straight_get_my_order_detail',
    description: 'Inspect full details for one of YOUR orders: delivery proofs (links & screenshots), URL health, refund cancellation preview, comment drafts, and support messages.',
    inputSchema: {
      type: 'object',
      required: ['order_id'],
      properties: { order_id: { type: 'integer', minimum: 1 } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args, ctx, sb) => {
      const orderId = asInt(args.order_id);
      const order = await getOwnedOrderOrThrow(sb, ctx.user_id, orderId);
      const [proofsRes, healthRes, cancelRes, draftsRes, ticketRes] = await Promise.all([
        sb.rpc('mcp_get_order_delivery_proofs_for_user', { p_user_id: ctx.user_id, p_order_id: orderId }),
        sb.rpc('mcp_get_orders_health_for_user', { p_user_id: ctx.user_id, p_order_id: orderId }),
        sb.rpc('mcp_get_order_cancellation_preview_for_user', { p_user_id: ctx.user_id, p_order_id: orderId }),
        sb.from('reddit_order_comment_drafts').select('id, draft_index, comment_text').eq('order_id', orderId).order('draft_index', { ascending: true }),
        sb.from('order_tickets').select('*').eq('order_id', orderId).eq('user_id', ctx.user_id).maybeSingle(),
      ]);

      let ticketMessages: unknown[] = [];
      if (ticketRes.data?.id) {
        const { data: tm } = await sb
          .from('ticket_messages')
          .select('id, ticket_id, sender_role, body, created_at')
          .eq('ticket_id', ticketRes.data.id)
          .order('created_at', { ascending: true });
        ticketMessages = tm || [];
      }

      return {
        order: { ...order, cost_usd: centsToUsd(order.cost_credits), parsed_notes: parseNotesSafe(order.notes) },
        url_health: Array.isArray(healthRes.data) ? healthRes.data[0] || null : healthRes.data || null,
        cancellation_preview: cancelRes.data || null,
        delivery_proofs: proofsRes.error ? [] : proofsRes.data || [],
        comment_drafts: draftsRes.data || [],
        support_ticket: ticketRes.data || null,
        ticket_messages: ticketMessages,
      };
    },
  },
  {
    name: 'straight_my_reviews',
    description: 'List your submitted Straight.ltd reviews and earned USD credit reward status.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async (_args, ctx, sb) => {
      const { data, error } = await sb
        .from('reviews')
        .select('*')
        .eq('user_id', ctx.user_id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return {
        count: (data || []).length,
        reviews: (data || []).map((r: Record<string, unknown>) => ({
          ...r,
          credit_awarded_usd: centsToUsd(Number(r.credit_awarded_cents || 0)),
        })),
      };
    },
  },
  {
    name: 'straight_place_service_order',
    description: 'Place an order for an enabled straight_services slug (e.g. google_maps_review, yelp_review, clutch_review, trustpilot_review, quora_upvote, linkedin_follow, facebook_group_comment). Requires full_access token; previews cost unless confirm=true.',
    writeScopeRequired: true,
    inputSchema: {
      type: 'object',
      required: ['service_slug', 'target_url', 'quantity'],
      properties: {
        service_slug: { type: 'string' },
        target_url: { type: 'string' },
        quantity: { type: 'integer', minimum: 1, maximum: 10000 },
        location: { type: 'string' },
        notes: { type: 'string' },
        review_mode: { type: 'string', enum: ['ai', 'brief', 'custom'] },
        review_brief: { type: 'string' },
        review_drafts: { type: 'array', items: { type: 'string' } },
        drip_interval_hours: { type: 'integer', minimum: 0, maximum: 168 },
        customer_attestation: { type: 'boolean' },
        confirm: { type: 'boolean', description: 'Set true only after user approves dry-run cost preview' },
      },
      additionalProperties: false,
    },
    handler: async (args, ctx, sb) => {
      const slug = String(args.service_slug || '').trim().toLowerCase();
      const targetUrl = String(args.target_url || '').trim();
      const qty = asInt(args.quantity);

      const [{ data: svc, error: sErr }, acct] = await Promise.all([
        sb.from('straight_services').select('*').eq('slug', slug).maybeSingle(),
        getFreshAccount(sb, ctx.user_id),
      ]);
      if (sErr) throw new Error(sErr.message);
      if (!svc) throw new Error(`Service "${slug}" does not exist`);
      if (!svc.enabled) throw new Error(`Service "${svc.name}" is currently paused`);
      if (qty < svc.min_quantity || qty > svc.max_quantity) {
        throw new Error(`Quantity must be between ${svc.min_quantity} and ${svc.max_quantity} for ${svc.name}`);
      }

      const cfg = (svc.form_config || {}) as Record<string, unknown>;
      if (cfg.requires_url !== false && slug !== 'yelp_review') {
        if (isInvalidOrSearchForumUrl(targetUrl)) {
          throw new Error('Please provide a valid direct target URL (search result pages are not allowed).');
        }
        if (svc.url_pattern && !new RegExp(String(svc.url_pattern), 'i').test(targetUrl)) {
          throw new Error(`Target URL format invalid for ${svc.name}. Example: ${svc.url_placeholder || 'valid URL'}`);
        }
      }
      if (slug === 'facebook_page_review' && !args.customer_attestation) {
        throw new Error('facebook_page_review requires customer_attestation=true.');
      }

      const formattedDrafts = Array.isArray(args.review_drafts)
        ? args.review_drafts.map((t) => String(t).trim()).filter(Boolean).map((comment_text) => ({ comment_text }))
        : [];
      if (cfg.requires_custom_drafts && formattedDrafts.length < qty) {
        throw new Error(`Please provide at least ${qty} unique review_drafts texts for ${svc.name}.`);
      }

      let unitCents = Number(svc.unit_price_cents);
      if (slug === 'linkedin_follow') {
        const { data: tierUnit } = await sb.rpc('fn_linkedin_follow_unit_price', {
          p_base_price_cents: unitCents,
          p_quantity: qty,
        });
        if (typeof tierUnit === 'number' && tierUnit > 0) unitCents = tierUnit;
      }
      const totalCents = unitCents * qty;
      const currentBalance = Number(acct.credit_balance || 0);
      const projectedBalance = currentBalance - totalCents;

      let effectiveNotes = args.notes ? String(args.notes).trim() : null;
      if (slug === 'facebook_page_review') {
        effectiveNotes = effectiveNotes ? `customer_attestation=true\n${effectiveNotes}` : 'customer_attestation=true';
      }

      if (!args.confirm) {
        return previewRequired('straight_place_service_order', {
          service: { slug: svc.slug, name: svc.name, platform: svc.platform },
          target_url: targetUrl,
          quantity: qty,
          unit_price_cents: unitCents,
          unit_price_usd: centsToUsd(unitCents),
          estimated_cost_cents: totalCents,
          estimated_cost_usd: centsToUsd(totalCents),
          current_balance_cents: currentBalance,
          current_balance_usd: centsToUsd(currentBalance),
          projected_balance_after_cents: projectedBalance,
          projected_balance_after_usd: centsToUsd(projectedBalance),
          sufficient_balance: projectedBalance >= 0,
        });
      }

      if (projectedBalance < 0) {
        throw new Error(`Insufficient credits: need ${centsToUsd(totalCents)}, available ${centsToUsd(currentBalance)}.`);
      }

      const { data: order, error: oErr } = await sb.rpc('mcp_place_generic_service_order', {
        p_user_id: ctx.user_id,
        p_service_slug: slug,
        p_target_url: targetUrl,
        p_quantity: qty,
        p_location: args.location ? String(args.location).trim() : null,
        p_notes: effectiveNotes,
        p_review_mode: args.review_mode ? String(args.review_mode) : (formattedDrafts.length > 0 ? 'custom' : args.review_brief ? 'brief' : 'ai'),
        p_review_brief: args.review_brief ? String(args.review_brief).trim() : null,
        p_review_drafts: formattedDrafts.length > 0 ? formattedDrafts : null,
        p_drip_interval_hours: asInt(args.drip_interval_hours ?? 0, 0),
        p_request_id: crypto.randomUUID(),
      });
      if (oErr) throw new Error(oErr.message);

      return { executed: true, order, cost_usd: centsToUsd(order?.cost_credits ?? totalCents) };
    },
  },
  {
    name: 'straight_place_forum_order',
    description: 'Place a Forum or Reddit comment order. Requires full_access token; previews cost unless confirm=true.',
    writeScopeRequired: true,
    inputSchema: {
      type: 'object',
      required: ['target_url', 'comment_text'],
      properties: {
        target_url: { type: 'string' },
        platform: { type: 'string' },
        comment_text: { type: 'string', minLength: 20 },
        use_suggested_comment: { type: 'boolean' },
        brand_name: { type: 'string' },
        brand_domain: { type: 'string' },
        brand_mention_mode: { type: 'string', enum: ['plain', 'link'] },
        source_keyword: { type: 'string' },
        notes: { type: 'string' },
        quantity: { type: 'integer', minimum: 1, maximum: 500 },
        comment_drafts: { type: 'array', items: { type: 'string' } },
        is_reply: { type: 'boolean' },
        reply_to_comment: { type: 'string' },
        confirm: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    handler: async (args, ctx, sb) => {
      const targetUrl = String(args.target_url || '').trim();
      const commentText = String(args.comment_text || '').trim();
      if (isInvalidOrSearchForumUrl(targetUrl)) {
        throw new Error('Target URL cannot be a search results page. Use a direct forum thread URL.');
      }
      if (commentText.length < 20) {
        throw new Error('comment_text must be at least 20 characters.');
      }

      const redditTarget = isRedditUrl(targetUrl) || String(args.platform || '').toLowerCase().includes('reddit');
      const platformPrefix = redditTarget ? 'reddit' : 'forum';
      const mentionMode = args.brand_mention_mode === 'link' ? 'link' : 'plain';
      const priceKey = `${platformPrefix}_comment_${mentionMode}`;
      const qty = asInt(args.quantity ?? 1, 1);
      const aiPremium = Boolean(args.use_suggested_comment);

      const [{ data: priceRow }, acct] = await Promise.all([
        sb.from('straight_pricing').select('key, price_cents, enabled').eq('key', priceKey).maybeSingle(),
        getFreshAccount(sb, ctx.user_id),
      ]);
      if (priceRow && priceRow.enabled === false) {
        throw new Error(`Pricing tier "${priceKey}" is currently disabled.`);
      }

      const baseUnit = priceRow?.price_cents ?? (mentionMode === 'link' ? 550 : 500);
      const totalCents = qty * (aiPremium ? Math.round(baseUnit * 1.1) : baseUnit);
      const currentBalance = Number(acct.credit_balance || 0);
      const projectedBalance = currentBalance - totalCents;

      const formattedDrafts = Array.isArray(args.comment_drafts)
        ? args.comment_drafts.map((t) => String(t).trim()).filter(Boolean).map((comment_text) => ({ comment_text }))
        : [];

      if (!args.confirm) {
        return previewRequired('straight_place_forum_order', {
          target_url: targetUrl,
          platform_prefix: platformPrefix,
          price_key: priceKey,
          ai_write_premium: aiPremium,
          quantity: qty,
          estimated_cost_cents: totalCents,
          estimated_cost_usd: centsToUsd(totalCents),
          current_balance_cents: currentBalance,
          current_balance_usd: centsToUsd(currentBalance),
          projected_balance_after_cents: projectedBalance,
          projected_balance_after_usd: centsToUsd(projectedBalance),
          sufficient_balance: projectedBalance >= 0,
          requires_reddit_screening: isRedditUrl(targetUrl),
        });
      }

      if (projectedBalance < 0) {
        throw new Error(`Insufficient credits: need ${centsToUsd(totalCents)}, available ${centsToUsd(currentBalance)}.`);
      }

      if (isRedditUrl(targetUrl)) {
        const { data: pilotEnabled, error: pilotErr } = await sb.rpc('contributor_pilot_enabled');
        if (pilotErr) throw new Error(pilotErr.message);
        if (pilotEnabled) {
          const screeningPayload = {
            target_url: targetUrl,
            platform: args.platform ?? null,
            comment_text: commentText,
            use_suggested_comment: aiPremium,
            brand_name: args.brand_name ?? null,
            brand_domain: args.brand_domain ?? null,
            brand_mention_mode: args.brand_mention_mode ?? null,
            source_keyword: args.source_keyword ?? null,
            notes: args.notes ?? null,
            quantity: qty,
            comment_drafts: formattedDrafts,
            is_reply: Boolean(args.is_reply),
            reply_to: args.reply_to_comment ?? null,
          };
          const screenRes = await invokeUserEdgeFunction(sb, ctx, 'generate-forum-comment', {
            action: 'screen_order',
            order: screeningPayload,
          });
          if (!screenRes || !['pass', 'manual_review'].includes(screenRes.verdict)) {
            throw new Error(`Order rejected by screening (${screenRes?.verdict || 'rejected'}): ${screenRes?.reason || 'Not approved'}`);
          }
        }
      }

      const { data: order, error: oErr } = await sb.rpc('mcp_place_forum_comment_order', {
        p_user_id: ctx.user_id,
        p_target_url: targetUrl,
        p_platform: args.platform ? String(args.platform).trim() : null,
        p_comment_text: commentText,
        p_use_suggested_comment: aiPremium,
        p_brand_name: args.brand_name ? String(args.brand_name).trim() : null,
        p_brand_domain: args.brand_domain ? String(args.brand_domain).trim() : null,
        p_brand_mention_mode: args.brand_mention_mode ? String(args.brand_mention_mode) : null,
        p_source_keyword: args.source_keyword ? String(args.source_keyword).trim() : null,
        p_notes: args.notes ? String(args.notes).trim() : null,
        p_quantity: qty,
        p_comment_drafts: formattedDrafts,
        p_is_reply: Boolean(args.is_reply),
        p_reply_to: args.reply_to_comment ? String(args.reply_to_comment).trim() : null,
      });
      if (oErr) throw new Error(oErr.message);

      return { executed: true, order, cost_usd: centsToUsd(order?.cost_credits ?? totalCents) };
    },
  },
  {
    name: 'straight_place_upvote_or_reseller_order',
    description: 'Place an Upvote order or a Reseller Package order. Requires full_access token; previews cost unless confirm=true.',
    writeScopeRequired: true,
    inputSchema: {
      type: 'object',
      required: ['order_kind', 'target_url'],
      properties: {
        order_kind: { type: 'string', enum: ['upvote', 'reseller'] },
        target_url: { type: 'string' },
        subreddit_or_platform: { type: 'string' },
        requested_upvotes: { type: 'integer', minimum: 1, maximum: 10000 },
        service_key: { type: 'string' },
        package_key: { type: 'string' },
        notes: { type: 'string' },
        confirm: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    handler: async (args, ctx, sb) => {
      const targetUrl = String(args.target_url || '').trim();
      if (isInvalidOrSearchForumUrl(targetUrl)) {
        throw new Error('Please provide a direct post/profile/target URL (search pages are not allowed).');
      }
      const acct = await getFreshAccount(sb, ctx.user_id);
      const currentBalance = Number(acct.credit_balance || 0);

      if (args.order_kind === 'upvote') {
        const qty = asInt(args.requested_upvotes);
        const priceKey = isRedditUrl(targetUrl) ? 'reddit_upvote' : 'forum_upvote';
        const { data: priceRow } = await sb.from('straight_pricing').select('price_cents').eq('key', priceKey).maybeSingle();
        const unitCents = priceRow?.price_cents ?? 50;
        const totalCents = qty * unitCents;
        const projectedBalance = currentBalance - totalCents;

        if (!args.confirm) {
          return previewRequired('straight_place_upvote_order', {
            target_url: targetUrl,
            price_key: priceKey,
            requested_upvotes: qty,
            unit_price_cents: unitCents,
            estimated_cost_cents: totalCents,
            estimated_cost_usd: centsToUsd(totalCents),
            current_balance_cents: currentBalance,
            projected_balance_after_cents: projectedBalance,
            projected_balance_after_usd: centsToUsd(projectedBalance),
            sufficient_balance: projectedBalance >= 0,
          });
        }
        if (projectedBalance < 0) {
          throw new Error(`Insufficient credits: need ${centsToUsd(totalCents)}, available ${centsToUsd(currentBalance)}.`);
        }

        const { data: order, error: oErr } = await sb.rpc('mcp_place_upvote_order', {
          p_user_id: ctx.user_id,
          p_thread_url: targetUrl,
          p_subreddit: args.subreddit_or_platform ? String(args.subreddit_or_platform).trim() : (isRedditUrl(targetUrl) ? 'Reddit' : 'Forum'),
          p_requested_upvotes: qty,
          p_notes: args.notes ? String(args.notes).trim() : null,
        });
        if (oErr) throw new Error(oErr.message);
        return { executed: true, order, cost_usd: centsToUsd(order?.cost_credits ?? totalCents) };
      }

      if (!args.service_key || !args.package_key) {
        throw new Error('service_key and package_key are required for order_kind=reseller');
      }
      const { data: pkgs, error: pkgErr } = await sb.rpc('public_get_reseller_packages', {
        p_service_key: String(args.service_key).trim(),
      });
      if (pkgErr) throw new Error(pkgErr.message);
      const pkg = (pkgs || []).find((p: Record<string, unknown>) => p.public_package_key === String(args.package_key).trim());
      if (!pkg) throw new Error(`Reseller package "${args.package_key}" not found under "${args.service_key}"`);

      const totalCents = Number(pkg.selling_price_cents || 0);
      const projectedBalance = currentBalance - totalCents;
      if (!args.confirm) {
        return previewRequired('straight_place_reseller_order', {
          service_key: args.service_key,
          package: pkg,
          target_url: targetUrl,
          estimated_cost_cents: totalCents,
          estimated_cost_usd: centsToUsd(totalCents),
          current_balance_cents: currentBalance,
          projected_balance_after_cents: projectedBalance,
          projected_balance_after_usd: centsToUsd(projectedBalance),
          sufficient_balance: projectedBalance >= 0,
        });
      }
      if (projectedBalance < 0) {
        throw new Error(`Insufficient credits: need ${centsToUsd(totalCents)}, available ${centsToUsd(currentBalance)}.`);
      }

      const { data: order, error: oErr } = await sb.rpc('mcp_place_reseller_order', {
        p_user_id: ctx.user_id,
        p_service_key: String(args.service_key).trim(),
        p_package_key: String(args.package_key).trim(),
        p_target_url: targetUrl,
        p_platform: args.subreddit_or_platform ? String(args.subreddit_or_platform).trim() : 'Social',
        p_notes: args.notes ? String(args.notes).trim() : null,
        p_request_id: crypto.randomUUID(),
      });
      if (oErr) throw new Error(oErr.message);
      return { executed: true, order, cost_usd: centsToUsd(order?.cost_credits ?? totalCents) };
    },
  },
  {
    name: 'straight_manage_my_order',
    description: 'Pause, resume, cancel (with refund preview), or replace a flagged broken URL on one of YOUR orders. Requires full_access token; previews unless confirm=true.',
    writeScopeRequired: true,
    inputSchema: {
      type: 'object',
      required: ['order_id', 'action'],
      properties: {
        order_id: { type: 'integer', minimum: 1 },
        action: { type: 'string', enum: ['pause', 'resume', 'cancel', 'update_broken_url'] },
        reason: { type: 'string' },
        new_url: { type: 'string' },
        confirm: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    handler: async (args, ctx, sb) => {
      const orderId = asInt(args.order_id);
      const action = String(args.action || '');
      const order = await getOwnedOrderOrThrow(sb, ctx.user_id, orderId);

      if (action === 'update_broken_url') {
        const newUrl = String(args.new_url || '').trim();
        if (!newUrl) throw new Error('new_url is required when action=update_broken_url');
        if (isInvalidOrSearchForumUrl(newUrl)) {
          throw new Error('new_url cannot be a search results page.');
        }
      }

      const [cancelRes, healthRes] = await Promise.all([
        sb.rpc('mcp_get_order_cancellation_preview_for_user', { p_user_id: ctx.user_id, p_order_id: orderId }),
        sb.rpc('mcp_get_orders_health_for_user', { p_user_id: ctx.user_id, p_order_id: orderId }),
      ]);

      if (!args.confirm) {
        return previewRequired(`straight_manage_my_order.${action}`, {
          order: {
            id: order.id,
            status: order.status,
            target_type: order.target_type,
            thread_url: order.thread_url,
            requested_upvotes: order.requested_upvotes,
            delivered_upvotes: order.delivered_upvotes,
          },
          url_health: Array.isArray(healthRes.data) ? healthRes.data[0] || null : healthRes.data || null,
          cancellation_preview: cancelRes.data || null,
          proposed: {
            action,
            reason: args.reason || null,
            new_url: args.new_url || null,
          },
        });
      }

      const { data: res, error } = await sb.rpc('mcp_manage_order_for_user', {
        p_user_id: ctx.user_id,
        p_order_id: orderId,
        p_action: action,
        p_reason: args.reason ? String(args.reason).trim() : null,
        p_new_url: args.new_url ? String(args.new_url).trim() : null,
      });
      if (error) throw new Error(error.message);
      return { executed: true, action, result: res };
    },
  },
  {
    name: 'straight_my_tickets',
    description: 'List or view your support tickets (allowed on read_only tokens), or send a reply (requires full_access token + confirm=true).',
    isWriteAction: (args) => args.action === 'reply' || Boolean(args.mark_read),
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['list', 'view', 'reply'] },
        ticket_id: { type: 'integer', minimum: 1 },
        order_id: { type: 'integer', minimum: 1 },
        body: { type: 'string' },
        mark_read: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        confirm: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    handler: async (args, ctx, sb) => {
      const action = String(args.action || 'list');
      if (action === 'list') {
        let q = sb
          .from('order_tickets')
          .select('*, order:reddit_upvote_orders!order_id(id, status, target_type, subreddit, thread_url)')
          .eq('user_id', ctx.user_id)
          .order('last_message_at', { ascending: false, nullsFirst: false })
          .limit(asInt(args.limit ?? 40, 40));
        if (args.order_id) q = q.eq('order_id', asInt(args.order_id));
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        return { count: (data || []).length, tickets: data || [] };
      }

      if (!args.ticket_id && !args.order_id) throw new Error('ticket_id or order_id is required for view/reply');
      let tq = sb
        .from('order_tickets')
        .select('*, order:reddit_upvote_orders!order_id(id, status, target_type, subreddit, thread_url)')
        .eq('user_id', ctx.user_id);
      if (args.ticket_id) tq = tq.eq('id', asInt(args.ticket_id));
      if (args.order_id) tq = tq.eq('order_id', asInt(args.order_id));
      const { data: ticket, error: tErr } = await tq.maybeSingle();
      if (tErr) throw new Error(tErr.message);
      if (!ticket) throw new Error('Ticket not found for your account.');

      if (action === 'view') {
        const { data: msgs, error: mErr } = await sb
          .from('ticket_messages')
          .select('id, ticket_id, sender_role, body, created_at')
          .eq('ticket_id', ticket.id)
          .order('created_at', { ascending: true });
        if (mErr) throw new Error(mErr.message);
        if (args.mark_read && Number(ticket.unread_user || 0) > 0 && ctx.scope === 'full_access') {
          await sb.rpc('mcp_mark_ticket_read_for_user', { p_user_id: ctx.user_id, p_ticket_id: ticket.id });
        }
        return { ticket, messages: msgs || [] };
      }

      const body = String(args.body || '').trim();
      if (!body) throw new Error('body is required when action=reply');
      if (!args.confirm) {
        return previewRequired('straight_my_tickets.reply', {
          ticket_id: ticket.id,
          order_id: ticket.order_id,
          subject: ticket.subject,
          proposed_message: body,
        });
      }

      const { data: msg, error: iErr } = await sb
        .from('ticket_messages')
        .insert({
          ticket_id: ticket.id,
          sender_id: ctx.user_id,
          sender_role: 'user',
          body,
        })
        .select('id, ticket_id, sender_role, body, created_at')
        .single();
      if (iErr) throw new Error(iErr.message);

      await sb.rpc('mcp_mark_ticket_read_for_user', { p_user_id: ctx.user_id, p_ticket_id: ticket.id });
      return { executed: true, message: msg };
    },
  },
  {
    name: 'straight_my_feature_requests',
    description: 'List your Straight.ltd feature/platform requests (read_only), or submit a new request (requires full_access token + confirm=true).',
    isWriteAction: (args) => args.action === 'submit',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['list', 'submit'] },
        category: { type: 'string' },
        platform: { type: 'string' },
        service_type: { type: 'string' },
        description: { type: 'string' },
        estimated_volume: { type: 'integer', minimum: 1 },
        urgency: { type: 'string' },
        contact_method: { type: 'string' },
        confirm: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    handler: async (args, ctx, sb) => {
      if (args.action === 'list') {
        const { data, error } = await sb
          .from('feature_requests')
          .select('*')
          .eq('user_id', ctx.user_id)
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return { count: (data || []).length, feature_requests: data || [] };
      }

      const description = String(args.description || '').trim();
      if (!description) throw new Error('description is required when action=submit');
      const payload = {
        user_id: ctx.user_id,
        category: args.category ? String(args.category).trim() : 'new_platform',
        platform: args.platform ? String(args.platform).trim() : null,
        service_type: args.service_type ? String(args.service_type).trim() : null,
        description,
        estimated_volume: args.estimated_volume !== undefined ? asInt(args.estimated_volume) : null,
        urgency: args.urgency ? String(args.urgency).trim() : 'normal',
        contact_method: args.contact_method ? String(args.contact_method).trim() : null,
      };
      if (!args.confirm) {
        return previewRequired('straight_my_feature_requests.submit', { proposed: payload });
      }
      const { data, error } = await sb.from('feature_requests').insert(payload).select('*').single();
      if (error) throw new Error(error.message);
      return { executed: true, feature_request: data };
    },
  },
];

const TOOL_MAP = new Map<string, ToolDef>(TOOLS.map((t) => [t.name, t]));

function jsonRpcResponse(id: unknown, result: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id, result }),
    {
      status,
      headers: { ...CORS_HEADERS, ...extraHeaders, 'Content-Type': 'application/json' },
    },
  );
}

function jsonRpcError(
  id: unknown,
  code: number,
  message: string,
  status = 200,
  extraHeaders: Record<string, string> = {},
) {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }),
    {
      status,
      headers: { ...CORS_HEADERS, ...extraHeaders, 'Content-Type': 'application/json' },
    },
  );
}

async function handleJsonRpcMessage(
  msg: Record<string, unknown>,
  ctx: TokenContext,
  sb: ReturnType<typeof createClient>,
): Promise<Record<string, unknown> | null> {
  const id = msg.id;
  const method = String(msg.method || '');
  const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>;

  // Notifications have no id
  if (id === undefined || id === null) {
    return null;
  }

  if (method === 'initialize') {
    const requestedVersion = String(params.protocolVersion || '');
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion)
      ? requestedVersion
      : '2025-03-26';

    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: 'straight-client',
          version: '1.0.0',
        },
        instructions:
          ctx.scope === 'read_only'
            ? 'Connected to Straight.ltd in READ-ONLY mode. You can inspect account balance, orders, proofs, Ranking Forum SERP, AI Visibility, and comment drafts. Order placement and mutations require a full_access token.'
            : 'Connected to Straight.ltd in FULL-ACCESS mode. Always call ordering/mutating tools WITHOUT confirm=true first to preview cost and balance, show the preview to the user, and only pass confirm=true after approval.',
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    const visibleTools = TOOLS.filter((t) => !(ctx.scope === 'read_only' && t.writeScopeRequired)).map((t) => ({
      name: t.name,
      description:
        ctx.scope === 'read_only' && t.isWriteAction
          ? `${t.description} [Token is read_only: read actions allowed, write actions blocked]`
          : t.description,
      inputSchema: t.inputSchema,
      ...(t.annotations ? { annotations: t.annotations } : {}),
    }));
    return { jsonrpc: '2.0', id, result: { tools: visibleTools } };
  }

  if (method === 'tools/call') {
    const name = String(params.name || '');
    const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
    const tool = TOOL_MAP.get(name);
    if (!tool) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${name}` },
      };
    }

    const needsWrite = Boolean(tool.writeScopeRequired) || Boolean(tool.isWriteAction?.(args));
    if (needsWrite && ctx.scope !== 'full_access') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: `SCOPE_READ_ONLY: Your Straight.ltd MCP token only has "read_only" scope. Create a "full_access" token in Straight.ltd -> MCP / API to execute "${name}".`,
            },
          ],
        },
      };
    }

    try {
      const payload = await tool.handler(args, ctx, sb);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method === 'GET') {
    return new Response(
      JSON.stringify({
        error: 'Stateless Streamable HTTP endpoint: send JSON-RPC POST requests with Authorization: Bearer <token>.',
      }),
      {
        status: 405,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', Allow: 'POST, DELETE, OPTIONS' },
      },
    );
  }

  if (req.method === 'DELETE') {
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'POST') {
    return jsonRpcError(null, -32600, 'Method not allowed', 405);
  }

  try {
    const pat = extractPat(req);
    if (!pat || !pat.startsWith('str_live_')) {
      return jsonRpcError(
        null,
        -32001,
        'Unauthorized: pass your Straight.ltd Personal Access Token via "Authorization: Bearer str_live_..."',
        401,
      );
    }

    const { supabaseUrl, serviceKey } = getSupabaseEnv();
    const sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const hash = await sha256Hex(pat);
    const { data: resolvedRows, error: resErr } = await sb.rpc('mcp_resolve_token', {
      p_token_hash: hash,
    });
    if (resErr) {
      return jsonRpcError(null, -32603, `Token lookup error: ${resErr.message}`, 500);
    }
    const ctx = (Array.isArray(resolvedRows) ? resolvedRows[0] : resolvedRows) as TokenContext | undefined;
    if (!ctx?.user_id) {
      return jsonRpcError(
        null,
        -32001,
        'Invalid, expired, or revoked Straight.ltd MCP token.',
        401,
      );
    }

    const bodyText = await req.text();
    if (!bodyText || bodyText.length > 500_000) {
      return jsonRpcError(null, -32600, 'Invalid or oversized JSON-RPC payload', 400);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      return jsonRpcError(null, -32700, 'Parse error', 400);
    }

    const sessionHeader = { 'Mcp-Session-Id': ctx.token_id };

    if (Array.isArray(parsed)) {
      const responses = [];
      for (const item of parsed) {
        if (item && typeof item === 'object') {
          const r = await handleJsonRpcMessage(item as Record<string, unknown>, ctx, sb);
          if (r) responses.push(r);
        }
      }
      if (responses.length === 0) {
        return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...sessionHeader } });
      }
      return new Response(JSON.stringify(responses), {
        status: 200,
        headers: { ...CORS_HEADERS, ...sessionHeader, 'Content-Type': 'application/json' },
      });
    }

    if (!parsed || typeof parsed !== 'object') {
      return jsonRpcError(null, -32600, 'Invalid Request', 400);
    }

    const responseObj = await handleJsonRpcMessage(parsed as Record<string, unknown>, ctx, sb);
    if (!responseObj) {
      return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...sessionHeader } });
    }

    if ('error' in responseObj && !('result' in responseObj)) {
      return new Response(JSON.stringify(responseObj), {
        status: 200,
        headers: { ...CORS_HEADERS, ...sessionHeader, 'Content-Type': 'application/json' },
      });
    }

    return jsonRpcResponse((parsed as Record<string, unknown>).id, (responseObj as { result: unknown }).result, 200, sessionHeader);
  } catch (err) {
    return jsonRpcError(null, -32603, err instanceof Error ? err.message : String(err), 500);
  }
});
