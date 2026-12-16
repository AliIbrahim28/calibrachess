/** Splits a static piece SVG into its viewBox and inner markup so it can be inlined. */
export function splitSvg(source: string): { viewBox: string; inner: string } {
  const open = source.match(/<svg\b[^>]*>/);
  if (!open) return { viewBox: '0 0 45 45', inner: '' };
  const viewBox = open[0].match(/viewBox="([^"]+)"/)?.[1] ?? '0 0 45 45';
  const start = (open.index ?? 0) + open[0].length;
  const end = source.lastIndexOf('</svg>');
  return { viewBox, inner: source.slice(start, end < start ? undefined : end).trim() };
}

/** "../assets/pieces/pebble/wK.svg" -> "wK" */
export function pieceKeyFromPath(path: string): string | null {
  const match = path.match(/([wb][PNBRQK])\.svg$/);
  return match ? match[1] : null;
}
