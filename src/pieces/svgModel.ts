/**
 * Splits a static piece SVG into its viewBox and inner markup so it can be
 * inlined. A file with only width/height gets a viewBox from them. Every id in
 * the file (and each url(#id) / href="#id" that points at it) is prefixed, so
 * pieces from different files never share an id on one page.
 */
export function splitSvg(
  source: string,
  idPrefix = '',
): { viewBox: string; inner: string } {
  const open = source.match(/<svg\b[^>]*>/);
  if (!open) return { viewBox: '0 0 45 45', inner: '' };
  const tag = open[0];
  const width = tag.match(/\swidth="([\d.]+)"/)?.[1];
  const height = tag.match(/\sheight="([\d.]+)"/)?.[1];
  const viewBox =
    tag.match(/viewBox="([^"]+)"/)?.[1] ??
    (width && height ? `0 0 ${width} ${height}` : '0 0 45 45');
  const start = (open.index ?? 0) + tag.length;
  const end = source.lastIndexOf('</svg>');
  let inner = source.slice(start, end < start ? undefined : end).trim();
  if (idPrefix) {
    inner = inner
      .replace(/\bid="([^"]+)"/g, `id="${idPrefix}$1"`)
      .replace(/url\(#([^)]+)\)/g, `url(#${idPrefix}$1)`)
      .replace(/href="#([^"]+)"/g, `href="#${idPrefix}$1"`);
  }
  return { viewBox, inner };
}

/** "../pieces/chessnut/wK.svg" -> { set: "chessnut", key: "wK" } */
export function pieceFileFromPath(path: string): { set: string; key: string } | null {
  const match = path.match(/([^/]+)\/([wb][PNBRQK])\.svg$/);
  return match ? { set: match[1], key: match[2] } : null;
}
