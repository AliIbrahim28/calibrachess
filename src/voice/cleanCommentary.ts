export interface CleanCommentaryOptions {
  /** Bot ratings (e.g. [800, 2000]) so bare matching numbers are stripped while unrelated 4-digit numbers stay. */
  botRatings?: readonly number[];
  /** Optional bot names to ensure no name appears more than once in the final string. */
  dedupeNames?: readonly string[];
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Sanitizes EVERY Watch commentary string before it goes to the board speech
 * bubble, "Now playing" card, transcript, or Web Speech Speaker.
 *
 * Strips:
 * - "Stockfish"
 * - "Lvl", "Lvl N", "level N", "level"
 * - "approximately", "approx", "approx."
 * - Rating patterns: "~1600", "(~1600)", "~3000+", "(~3000+ approx.)", "1600 rated", "1600 elo"
 * - Bare numbers matching a bot's configured rating (without touching unrelated numbers or +1.4 evals)
 *
 * Preserves all real chess content: SAN moves (Nf3, Qxd5+, O-O), squares (e4),
 * evaluations (+1.4, -0.3, +M2), and non-rating numbers (e.g. 1972).
 */
export function cleanCommentary(
  rawText: string,
  options: CleanCommentaryOptions = {},
): string {
  if (!rawText) return '';
  let text = rawText;

  // 1. Remove parenthetical engine/rating chunks like "(Stockfish ~2000)", "(~1600)", "(approx. 1200)", "(Lvl 12)"
  text = text.replace(
    /\(\s*(?:stockfish\s*)?(?:approx(?:imately)?\.?\s*)?(?:~+\s*\d{3,4}\+?|(?:lvl|level)\s*\d+|\d{3,4}\+?\s*(?:rated|elo|approx(?:imately)?\.?))\s*(?:approx(?:imately)?\.?|rated|elo)?\s*\)/gi,
    ' ',
  );

  // 2. Remove "Stockfish"
  text = text.replace(/\bstockfish\b/gi, ' ');

  // 3. Remove "Lvl 12", "Level 12", standalone "Lvl"
  text = text.replace(/\b(?:lvl|level)\s*\d+\b/gi, ' ');
  text = text.replace(/\blvl\b/gi, ' ');
  text = text.replace(/\blevel\s+(?:bot|engine|player)\b/gi, ' ');

  // 4. Remove "approximately" / "approx." / "approx"
  text = text.replace(/\bapproximately\b/gi, ' ');
  text = text.replace(/\bapprox\.?(?=\s|$|[),.;:!?])/gi, ' ');

  // 5. Remove tilde ratings like "~1600", "~3000+", "~ 800" and standalone "~"
  text = text.replace(/~\s*\d{3,4}\+?/g, ' ');
  text = text.replace(/~/g, ' ');

  // 6. Remove explicit "1600 rated", "2000-rated", "1600 elo", "3000+ rated"
  text = text.replace(/\b\d{3,4}\+?[\s-]+(?:rated|elo)\b/gi, ' ');

  // 7. Remove bare numbers matching any active bot rating (never touching +/- evals or decimal numbers)
  const ratings = options.botRatings ?? [];
  for (const rawRating of ratings) {
    if (!Number.isFinite(rawRating)) continue;
    const rounded = Math.round(rawRating);
    if (rounded < 100) continue;
    const escaped = escapeRegExp(String(rounded));
    // Do not strip if preceded by +, -, or . (e.g. +1.4, -800 cp) or followed by decimal digits or cp/ms
    const ratingRe = new RegExp(
      `(?<![+\\-.\\d])\\b${escaped}\\+?(?!\\.\\d|\\s*(?:cp|ms|wpm))\\b`,
      'gi',
    );
    text = text.replace(ratingRe, ' ');
  }

  // 8. Clean up empty parentheses, leftover punctuation, and whitespace
  text = text
    .replace(/\(\s*[,;:\-·]*\s*\)/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:]){2,}/g, '$1')
    .replace(/,\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;:\-·]+/, '')
    .trim();

  // 9. Enforce at most one occurrence per bot name if dedupeNames supplied
  if (options.dedupeNames && options.dedupeNames.length > 0) {
    for (const rawName of options.dedupeNames) {
      const name = rawName.trim();
      if (!name) continue;
      const escaped = escapeRegExp(name);
      let seen = 0;
      const re = new RegExp(`\\b${escaped}(?:'s)?\\b`, 'gi');
      text = text.replace(re, (match) => {
        seen += 1;
        if (seen === 1) return match;
        return match.toLowerCase().endsWith("'s") ? 'the' : 'it';
      });
    }
    text = text.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  }

  // Capitalize first letter if cleaning stripped a leading prefix (leaving lowercase start)
  if (text.length > 0 && /^[a-z]/.test(text) && !/^[a-h][1-8x=]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }

  return text;
}
