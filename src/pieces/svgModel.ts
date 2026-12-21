/** Splits a piece SVG into its viewBox and inner markup so it can be inlined. */
export function splitSvg(source: string): { viewBox: string; inner: string } {
  const open = source.match(/<svg\b[^>]*>/);
  const end = source.lastIndexOf('</svg>');
  if (!open || end < 0) return { viewBox: '0 0 45 45', inner: '' };
  return {
    viewBox: open[0].match(/viewBox="([^"]+)"/)?.[1] ?? '0 0 45 45',
    inner: source.slice((open.index ?? 0) + open[0].length, end).trim(),
  };
}

/** "./calibra/wK.svg" -> "wK" */
export function pieceKeyFromPath(path: string): string | null {
  return path.match(/([wb][PNBRQK])\.svg$/)?.[1] ?? null;
}
