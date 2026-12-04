export function cleanInternalText(value: string | null | undefined) {
  if (!value) return '';

  return value
    .split(/\r?\n/)
    .map((line) => line
      .replace(/\bgeneration_provider\s*=\s*[^;\n,}"']+;?\s*/gi, '')
      .replace(/\bdraft_context_fetched\s*=\s*(yes|no);?\s*/gi, '')
      .replace(/\bcontext_fetched\s*=\s*(yes|no);?\s*/gi, '')
      .replace(/\bdeepseek\b/gi, 'draft assistant')
      .trim())
    .filter(Boolean)
    .join('\n');
}

export function stripClientSuppliedTexts(
  raw: string | null | undefined,
  opts?: { stripSingular?: boolean },
): string {
  if (!raw) return '';
  const pattern = opts?.stripSingular
    ? /\n*CLIENT-SUPPLIED TEXTS?:[\s\S]*$/i
    : /\n*CLIENT-SUPPLIED TEXTS:[\s\S]*$/i;
  return raw.replace(pattern, '').replace(/\n{3,}/g, '\n\n').trim();
}
