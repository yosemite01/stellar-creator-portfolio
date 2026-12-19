export type CompareSelection = {
  left: string;
  right: string;
};

const COMPARE_PARAM_KEYS = ['left', 'right'] as const;

function normalizeId(value: string | null | undefined): string {
  if (!value) return '';
  return value.trim();
}

/**
 * Parse compare selections from URL query params.
 * Returns null when either side is missing or both sides are identical.
 */
export function parseCompareParams(
  params: URLSearchParams | Record<string, string | string[] | undefined> | null | undefined,
): CompareSelection | null {
  if (!params) return null;

  const get = (key: (typeof COMPARE_PARAM_KEYS)[number]): string => {
    if (params instanceof URLSearchParams) {
      return normalizeId(params.get(key));
    }
    const raw = params[key];
    if (Array.isArray(raw)) return normalizeId(raw[0]);
    return normalizeId(raw);
  };

  const left = get('left');
  const right = get('right');

  if (!left || !right) return null;
  if (left === right) return null;

  return { left, right };
}

/**
 * Build a query string for a compare selection.
 * Returns an empty string when the selection is incomplete or invalid.
 */
export function buildCompareQuery(selection: Partial<CompareSelection> | null | undefined): string {
  if (!selection) return '';
  const left = normalizeId(selection.left);
  const right = normalizeId(selection.right);
  if (!left || !right || left === right) return '';

  const params = new URLSearchParams();
  params.set('left', left);
  params.set('right', right);
  return params.toString();
}

/**
 * Build a shareable compare URL path (relative) for a selection.
 */
export function buildComparePath(selection: Partial<CompareSelection> | null | undefined): string {
  const query = buildCompareQuery(selection);
  return query ? `/compare?${query}` : '/compare';
}

/**
 * Build an absolute shareable compare URL.
 */
export function buildCompareUrl(
  origin: string,
  selection: Partial<CompareSelection> | null | undefined,
): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}${buildComparePath(selection)}`;
}

/**
 * Build the OG image URL for a shared compare page.
 */
export function buildCompareOgImageUrl(
  origin: string,
  selection: Partial<CompareSelection> | null | undefined,
): string {
  const base = origin.replace(/\/+$/, '');
  const query = buildCompareQuery(selection);
  return query ? `${base}/compare/og?${query}` : `${base}/compare/og`;
}
