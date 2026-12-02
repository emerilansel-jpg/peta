const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const GOOGLE_REDIRECT_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*google\.[a-z.]+\/(?:goto|url|aclk)(?:[/?#]|$)/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function isSafeHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function resolveGoogleRedirect(sourceUrl: string): Promise<string | null> {
  try {
    const followed = await fetch(sourceUrl, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'StraightSERPResolver/1.0',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    const followedUrl = followed.url || '';
    if (isSafeHttpUrl(followedUrl) && !GOOGLE_REDIRECT_RE.test(followedUrl)) return followedUrl;
  } catch {
    // Retry with manual hops below.
  }

  let current = sourceUrl;
  for (let hop = 0; hop < 6; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      headers: {
        'User-Agent': 'StraightSERPResolver/1.0',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    const location = response.headers.get('location');
    if (!location) return null;
    const next = new URL(location, current).href;
    if (!isSafeHttpUrl(next)) return null;
    if (!GOOGLE_REDIRECT_RE.test(next)) return next;
    current = next;
  }
  return null;
}

export const onRequestOptions: PagesFunction = async () => new Response(null, { status: 204, headers: CORS });

export const onRequestPost: PagesFunction = async (context) => {
  try {
    const body = await context.request.json().catch(() => ({})) as { urls?: unknown };
    const urls = Array.from(new Set(
      Array.isArray(body.urls)
        ? body.urls.map((value) => String(value || '').trim()).filter((value) => GOOGLE_REDIRECT_RE.test(value))
        : []
    )).slice(0, 20);

    const results: Array<{ source_url: string; resolved_url: string | null; ok: boolean }> = [];
    for (let i = 0; i < urls.length; i += 6) {
      const batch = urls.slice(i, i + 6);
      const resolvedBatch = await Promise.all(batch.map(async (source_url) => {
        try {
          const resolved_url = await resolveGoogleRedirect(source_url);
          return { source_url, resolved_url, ok: !!resolved_url };
        } catch {
          return { source_url, resolved_url: null, ok: false };
        }
      }));
      results.push(...resolvedBatch);
    }

    return json({ results });
  } catch {
    return json({ error: 'SERP URL resolution failed' }, 400);
  }
};
