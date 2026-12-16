const DIGIT_WORDS: Record<string, string> = {
  '0': 'zero',
  '1': 'one',
  '2': 'two',
  '3': 'three',
  '4': 'four',
  '5': 'five',
  '6': 'six',
  '7': 'seven',
  '8': 'eight',
  '9': 'nine',
};

const PIECE_WORDS: Record<string, string> = {
  K: 'king',
  Q: 'queen',
  R: 'rook',
  B: 'bishop',
  N: 'knight',
};

const NUMBER_WORDS: Record<number, string> = {
  0: 'zero',
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
  10: 'ten',
  11: 'eleven',
  12: 'twelve',
  13: 'thirteen',
  14: 'fourteen',
  15: 'fifteen',
};

function numberToWords(raw: string): string {
  const num = Number.parseInt(raw, 10);
  if (!Number.isNaN(num) && num in NUMBER_WORDS) {
    return NUMBER_WORDS[num];
  }
  return raw
    .split('')
    .map((ch) => DIGIT_WORDS[ch] ?? ch)
    .join(' ');
}

function squareToWords(square: string): string {
  const file = square[0];
  const rank = DIGIT_WORDS[square[1]] ?? square[1];
  return `${file} ${rank}`;
}

function suffixToWords(suffix: string | undefined): string {
  if (suffix === '#') return ' checkmate';
  if (suffix === '+') return ' check';
  return '';
}

function promotionToWords(promo: string | undefined): string {
  if (!promo) return '';
  const piece = PIECE_WORDS[promo.toUpperCase()] ?? promo;
  return ` promotes to ${piece}`;
}

/**
 * Converts chess notation (SAN moves, castling, promotions, squares, and
 * evaluations) into natural spoken English for Web Speech synthesis,
 * keeping pacing smooth with no extra commas, ellipses, or redundant periods.
 */
export function toSpeakable(text: string): string {
  let out = text;

  // Remove ellipses ("..." or "…") that trigger long artificial TTS pauses
  out = out.replace(/\.{2,}|…/g, '');

  // Normalize paragraph breaks to a single clean pause and remove stray single newlines
  out = out.replace(/\r\n/g, '\n');
  out = out.replace(/([.!?])\s*\n{2,}/g, '$1 ');
  out = out.replace(/\n{2,}/g, '. ');
  out = out.replace(/\n/g, ' ');

  // 1. Castling (O-O-O must come before O-O)
  out = out.replace(
    /\bO-O-O([+#])?(?=\s|$|[.,!?;:)])/g,
    (_m, suffix: string | undefined) =>
      `castles queenside${suffixToWords(suffix)}`,
  );
  out = out.replace(
    /\bO-O([+#])?(?=\s|$|[.,!?;:)])/g,
    (_m, suffix: string | undefined) =>
      `castles kingside${suffixToWords(suffix)}`,
  );

  // 2. Mate scores like +M3, -M2, M3
  out = out.replace(
    /(^|[\s(])([+-])?M(\d+)\b/g,
    (_m, lead: string, sign: string | undefined, n: string) => {
      const prefix = sign === '-' ? 'minus ' : '';
      return `${lead}${prefix}mate in ${numberToWords(n)}`;
    },
  );

  // 3. Signed or decimal evaluations like +1.4, -0.8, 0.0
  out = out.replace(
    /(^|[\s(])([+-])(\d+)\.(\d+)\b/g,
    (
      _m,
      lead: string,
      sign: string,
      whole: string,
      frac: string,
    ) => {
      const signWord = sign === '+' ? 'plus' : 'minus';
      const fracWords = frac
        .split('')
        .map((d) => DIGIT_WORDS[d] ?? d)
        .join(' ');
      return `${lead}${signWord} ${numberToWords(whole)} point ${fracWords}`;
    },
  );

  // 4. Piece SAN moves: Nf3, Qxd5+, Nbd2, R1e2#, Qh4#
  out = out.replace(
    /\b([KQRBN])([a-h]?[1-8]?)(x)?([a-h][1-8])(?:=([QRBN]))?([+#])?(?=\s|$|[.,!?;:)])/g,
    (
      _m,
      piece: string,
      disambig: string,
      capture: string | undefined,
      dest: string,
      promo: string | undefined,
      suffix: string | undefined,
    ) => {
      const pieceName = PIECE_WORDS[piece] ?? piece;
      const disambigSpoken = disambig
        ? ` ${disambig
            .split('')
            .map((ch) => DIGIT_WORDS[ch] ?? ch)
            .join(' ')}`
        : '';
      const action = capture ? 'takes' : 'to';
      return `${pieceName}${disambigSpoken} ${action} ${squareToWords(dest)}${promotionToWords(promo)}${suffixToWords(suffix)}`;
    },
  );

  // 5. Pawn captures & promotions: exd5, bxa8=Q+, hxg6#
  out = out.replace(
    /\b([a-h])x([a-h][1-8])(?:=([QRBN]))?([+#])?(?=\s|$|[.,!?;:)])/g,
    (
      _m,
      file: string,
      dest: string,
      promo: string | undefined,
      suffix: string | undefined,
    ) =>
      `${file} takes ${squareToWords(dest)}${promotionToWords(promo)}${suffixToWords(suffix)}`,
  );

  // 6. Pawn pushes with promotion or check: e8=Q, e8=Q#, g4+, e4
  out = out.replace(
    /\b([a-h][1-8])(?:=([QRBN]))?([+#])?(?=\s|$|[.,!?;:)])/g,
    (
      _m,
      dest: string,
      promo: string | undefined,
      suffix: string | undefined,
    ) => `${squareToWords(dest)}${promotionToWords(promo)}${suffixToWords(suffix)}`,
  );

  // Clean up arrows, duplicate punctuation, and extra whitespace
  out = out.replace(/\s*→\s*/g, ' to ');
  out = out.replace(/([.!?])\s*[.!?]+/g, '$1');
  out = out.replace(/\s{2,}/g, ' ').trim();

  return out;
}
