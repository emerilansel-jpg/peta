export type TaskCodeInput = {
  id?: string | null;
  task_code?: string | null;
  source_order_id?: number | null;
};

const UUID_EXTRACT_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Resolve the canonical human-readable PeTa Task ID (e.g. "TSK#288").
 * Falls back to "TSK#<source_order_id>" for Straight-backed tasks when
 * the DB column isn't populated yet.
 */
export function resolveTaskCode(input: TaskCodeInput | null | undefined): string | null {
  const code = input?.task_code?.trim();
  if (code) return code;
  if (input?.source_order_id !== null && input?.source_order_id !== undefined) {
    const orderNum = Number(input.source_order_id);
    if (Number.isFinite(orderNum) && orderNum > 0) {
      return `TSK#${orderNum}`;
    }
  }
  return null;
}

/**
 * Strip copied UI label prefixes such as "Task ID: TSK#288", "PeTa: TSK#288", or "Order #288".
 */
export function normalizeTaskSearchQuery(query: string): string {
  return query
    .trim()
    .replace(/^(?:task\s*id|peta|order)\s*[:-]?\s*/i, '')
    .trim();
}

/**
 * Match a UUID (task_id or assignment_id) safely:
 * requires full UUID, an embedded UUID (e.g. pasted URL), or a >=6-char hex/hyphen prefix
 * so short numbers like "288" match TSK#288 instead of random hex inside unrelated UUIDs.
 */
export function matchesUuidQuery(uuid: string | null | undefined, query: string): boolean {
  const rawId = uuid?.trim().toLowerCase();
  const q = normalizeTaskSearchQuery(query).toLowerCase();
  if (!rawId || !q) return false;
  const embedded = q.match(UUID_EXTRACT_RE)?.[0];
  if (embedded) return rawId === embedded.toLowerCase();
  if (/^[0-9a-f-]{6,36}$/.test(q) && (q.length >= 6 || q.includes('-'))) {
    return rawId.startsWith(q);
  }
  return false;
}

/**
 * Match Task ID search queries across human-readable codes ("TSK#288", "tsk#288",
 * "tsk288", "#288", "288", "Task ID: TSK#288", "TSK-M#12") and Task UUIDs.
 */
export function matchesTaskCodeQuery(input: TaskCodeInput | null | undefined, query: string): boolean {
  const q = normalizeTaskSearchQuery(query).toLowerCase();
  if (!q) return true;

  if (matchesUuidQuery(input?.id, q)) return true;

  const code = resolveTaskCode(input);
  if (!code) return false;
  const lower = code.toLowerCase();
  if (lower.includes(q)) return true;
  const normalizedCode = lower.replace(/[^a-z0-9]/g, '');
  const normalizedQuery = q.replace(/[^a-z0-9]/g, '');
  return normalizedQuery.length > 0 && normalizedCode.includes(normalizedQuery);
}
