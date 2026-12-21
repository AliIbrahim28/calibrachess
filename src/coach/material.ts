import type { PieceSymbol } from 'chess.js';
import { PIECE_NAMES, PIECE_VALUES } from './patterns';

/** Pieces each side took in a line, most valuable first once settled. */
export interface MaterialSwing {
  won: PieceSymbol[];
  lost: PieceSymbol[];
}

const isMinor = (piece: PieceSymbol) => piece === 'n' || piece === 'b';
const byValue = (a: PieceSymbol, b: PieceSymbol) => PIECE_VALUES[b] - PIECE_VALUES[a];

/** Drops equal trades: a rook for a rook, or a knight for a bishop. */
export function settleTrades(won: PieceSymbol[], lost: PieceSymbol[]): MaterialSwing {
  const left = [...won];
  const against: PieceSymbol[] = [];
  for (const piece of lost) {
    const same = left.indexOf(piece);
    const equal = same >= 0 ? same : isMinor(piece) ? left.findIndex(isMinor) : -1;
    if (equal >= 0) left.splice(equal, 1);
    else against.push(piece);
  }
  return { won: left.sort(byValue), lost: against.sort(byValue) };
}

const COUNT_WORDS = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

function listPieces(pieces: PieceSymbol[]): string {
  const words: string[] = [];
  for (const piece of new Set(pieces)) {
    const count = pieces.filter((other) => other === piece).length;
    words.push(`${COUNT_WORDS[count] ?? count} ${PIECE_NAMES[piece]}${count > 1 ? 's' : ''}`);
  }
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** "wins two pawns", "wins the exchange", "wins a queen for a rook"; null when nothing is won. */
export function describeSwing({ won, lost }: MaterialSwing): string | null {
  const total = (pieces: PieceSymbol[]) =>
    pieces.reduce((sum, piece) => sum + PIECE_VALUES[piece], 0);
  if (won.length === 0 || total(won) <= total(lost)) return null;
  if (won.length === 1 && won[0] === 'r' && lost.length === 1 && isMinor(lost[0])) {
    return 'wins the exchange';
  }
  return `wins ${listPieces(won)}${lost.length > 0 ? ` for ${listPieces(lost)}` : ''}`;
}
