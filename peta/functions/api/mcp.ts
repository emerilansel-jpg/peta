// Cloudflare Pages proxy for Straight.ltd Remote MCP Endpoint:
//   https://straight.ltd/api/mcp  -->  Supabase Edge Function /functions/v1/straight-mcp
// Keeps user configs clean on straight.ltd domain with zero Supabase anon key required from users.

interface Env {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
}

const DEFAULT_SUPABASE_URL = 'https://yorlsgzsawchpeeazcvi.supabase.co';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, X-Straight-Token, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return onRequestOptions(context as never);
  }

  const baseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const targetUrl = `${baseUrl}/functions/v1/straight-mcp`;

  const forwardHeaders = new Headers();
  for (const h of [
    'authorization',
    'x-straight-token',
    'content-type',
    'accept',
    'mcp-session-id',
    'mcp-protocol-version',
  ]) {
    const val = request.headers.get(h);
    if (val) forwardHeaders.set(h, val);
  }

  const hasBody = !['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase());
  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers: forwardHeaders,
    body: hasBody ? await request.arrayBuffer() : undefined,
  });

  const respHeaders = new Headers(upstream.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    respHeaders.set(k, v);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders,
  });
};
