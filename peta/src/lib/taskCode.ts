export type TaskCodeInput = {
  task_code?: string | null;
  source_order_id?: number | null;
};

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
 * Match Task ID search queries regardless of formatting:
 * "TSK#288", "tsk#288", "tsk288", "#288", or "288".
 */
export function matchesTaskCodeQuery(input: TaskCodeInput | null | undefined, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const code = resolveTaskCode(input);
  if (!code) return false;
  const lower = code.toLowerCase();
  if (lower.includes(q)) return true;
  const normalizedCode = lower.replace(/[^a-z0-9]/g, '');
  const normalizedQuery = q.replace(/[^a-z0-9]/g, '');
  return normalizedQuery.length > 0 && normalizedCode.includes(normalizedQuery);
}
