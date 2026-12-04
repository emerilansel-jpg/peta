// Supabase Edge Function: send-wa-password-reset
//
// Sends a password reset link via Fonnte WhatsApp API.
// Requires: FONNTE_TOKEN secret set in Supabase.
//
// Deploy:
//   supabase functions deploy send-wa-password-reset --project-ref <ref>

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function normalizePhone(phone: string): string {
  let p = phone.replace(/\D/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  if (!p.startsWith('62')) p = '62' + p;
  return p;
}

function generateToken(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let token = '';
  for (let i = 0; i < 32; i++) {
    token += chars.charAt(bytes[i] % chars.length);
  }
  return token;
}

// ---- Anti-abuse layers -------------------------------------------------
// Legit traffic is a handful of resets per day. Anything beyond these caps is
// treated as a Fonnte-quota drain attempt and silently answered with the same
// generic "ok" payload so the attacker learns nothing.

const GLOBAL_HOURLY_CAP = 25; // reset links sent platform-wide per hour
const PER_IP_WINDOW_MS = 10 * 60 * 1000;
const PER_IP_MAX = 5; // requests per IP per 10 min (best-effort, per isolate)

// In-memory per-IP bucket; resets per isolate — the DB global cap below is
// the authoritative layer, this just blunts bursts cheaply.
const ipHits = new Map<string, { count: number; windowStart: number }>();

function clientIp(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('cf-connecting-ip') ||
    'unknown'
  );
}

function ipThrottled(req: Request): boolean {
  const ip = clientIp(req);
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now - entry.windowStart > PER_IP_WINDOW_MS) {
    ipHits.set(ip, { count: 1, windowStart: now });
    return false;
  }
  entry.count++;
  return entry.count > PER_IP_MAX;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const { whatsapp, base_url } = await req.json();
    if (!whatsapp) {
      return json({ error: 'whatsapp_required' }, 400);
    }

    // Canonical host uses www: registrar apex forwarding drops query params on 302.
    // ponytail: upgrade to apex URL only if registrar forwarding preserves full request URI.
    const defaultOrigin = 'https://www.penghasilantambahan.com';
    const ALLOWED_ORIGINS = [
      'https://www.penghasilantambahan.com',
      'https://penghasilantambahan.com',
      'https://staging.penghasilantambahan.com',
      'https://www.straight.ltd',
      'https://straight.ltd',
    ];
    let origin = defaultOrigin;
    if (base_url && typeof base_url === 'string') {
      try {
        const parsed = new URL(base_url);
        const lowerOrigin = parsed.origin.toLowerCase();
        if (ALLOWED_ORIGINS.includes(lowerOrigin)) {
          if (lowerOrigin === 'https://penghasilantambahan.com') origin = 'https://www.penghasilantambahan.com';
          else if (lowerOrigin === 'https://straight.ltd') origin = 'https://www.straight.ltd';
          else origin = lowerOrigin;
        }
      } catch {
        origin = defaultOrigin;
      }
    }

    const normalizedPhone = normalizePhone(whatsapp);
    if (normalizedPhone.length < 10) {
      return json({ error: 'invalid_phone' }, 400);
    }

    const genericOk = json({ ok: true, message: 'Jika nomor terdaftar, link reset akan dikirim via WhatsApp.' });

    // Layer 1: per-IP burst throttle (best-effort).
    if (ipThrottled(req)) return genericOk;

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: 'supabase_not_configured' }, 500);
    }

    // Layer 2: global hourly cap on WA reset links sent (authoritative).
    try {
      const countRes = await fetch(
        `${supabaseUrl}/rest/v1/password_reset_tokens?method=eq.whatsapp&created_at=gte.${encodeURIComponent(new Date(Date.now() - 60 * 60 * 1000).toISOString())}&select=id`,
        {
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            Prefer: 'count=exact',
            Range: '0-0',
          },
        }
      );
      if (countRes.ok) {
        const total = parseInt(countRes.headers.get('content-range')?.split('/')[1] || '0', 10);
        if (total >= GLOBAL_HOURLY_CAP) {
          console.warn('WA reset hourly cap hit:', total);
          return genericOk;
        }
      }
    } catch {
      // Count failure should never block a legit reset.
    }

    // 1. Look up user by whatsapp number
    const userRes = await fetch(
      `${supabaseUrl}/rest/v1/users?whatsapp=eq.${normalizedPhone}&select=id,email,full_name,whatsapp&limit=1`,
      {
        headers: {
          'apikey': serviceRoleKey,
          'Authorization': `Bearer ${serviceRoleKey}`,
        },
      }
    );

    if (!userRes.ok) {
      console.error('User lookup failed:', await userRes.text());
      return json({ error: 'lookup_failed' }, 500);
    }

    const users = await userRes.json();
    if (!users || users.length === 0) {
      // Don't reveal whether number exists — same response either way
      return json({ ok: true, message: 'Jika nomor terdaftar, link reset akan dikirim via WhatsApp.' });
    }

    const user = users[0];

    // Cooldown check: max 1 reset whatsapp message per 60 seconds per user
    const cooldownRes = await fetch(
      `${supabaseUrl}/rest/v1/password_reset_tokens?user_id=eq.${user.id}&created_at=gte.${encodeURIComponent(new Date(Date.now() - 60 * 1000).toISOString())}&select=id&limit=1`,
      {
        headers: {
          'apikey': serviceRoleKey,
          'Authorization': `Bearer ${serviceRoleKey}`,
        },
      }
    );
    if (cooldownRes.ok) {
      const recent = await cooldownRes.json();
      if (recent && recent.length > 0) {
        return json({ ok: true, message: 'Jika nomor terdaftar, link reset akan dikirim via WhatsApp.' });
      }
    }

    // 2. Generate token and store it
    const token = generateToken();
    const tokenRes = await fetch(`${supabaseUrl}/rest/v1/password_reset_tokens`, {
      method: 'POST',
      headers: {
        'apikey': serviceRoleKey,
        'Authorization': `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify({
        user_id: user.id,
        token,
        method: 'whatsapp',
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      }),
    });

    if (!tokenRes.ok) {
      console.error('Token store failed:', await tokenRes.text());
      return json({ error: 'token_store_failed' }, 500);
    }

    // 3. Send via Fonnte
    const fonnteToken = Deno.env.get('FONNTE_TOKEN');
    if (!fonnteToken) {
      return json({ error: 'fonnte_not_configured' }, 500);
    }

    const resetUrl = `${origin}/reset-password?token=${token}`;
    const message = `🔐 *Reset Password PeTa*

Halo ${user.full_name || 'PeTa Army'}!

Kamu minta reset password. Klik link ini untuk buat password baru:
${resetUrl}

Link aktif 15 menit. Jangan bagikan ke siapa-siapa.

_Ga minta reset? Abaikan pesan ini._`;

    const fonnteRes = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        'Authorization': fonnteToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        target: normalizedPhone,
        message,
        countryCode: '62',
      }),
    });

    const fonnteData = await fonnteRes.json().catch(() => ({}));

    if (!fonnteRes.ok) {
      console.error('Fonnte send failed:', fonnteData);
      return json({ error: 'fonnte_send_failed', detail: fonnteData }, 502);
    }

    return json({
      ok: true,
      message: 'Link reset password dikirim ke WhatsApp kamu!',
      fonnte_status: fonnteData.status || 'sent',
    });
  } catch (e) {
    console.error('Function error:', e);
    return json({ error: 'internal_error', detail: (e as Error).message }, 500);
  }
});
