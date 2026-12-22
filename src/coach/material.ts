import { Chess, type Color, type PieceSymbol } from 'chess.js';
import { PIECE_NAMES, PIECE_VALUES } from '../chess/pieces';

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

const worth = (pieces: PieceSymbol[]) =>
  pieces.reduce((sum, piece) => sum + PIECE_VALUES[piece], 0);

/** How far to follow a line, and how many quiet moves in a row end an exchange. */
const LOOK_AHEAD = 12;
const QUIET = 2;

/**
 * What a line wins for `player`: everything taken until the first exchange is
 * over. Nothing when the rest of the line gives it all back.
 */
export function swingOfLine(fen: string, lineUci: string[], player: Color): MaterialSwing {
  const chess = new Chess(fen);
  const won: PieceSymbol[] = [];
  const lost: PieceSymbol[] = [];
  let settled: MaterialSwing | null = null;
  let promotions = 0;
  let quiet = 0;
  try {
    for (const uci of lineUci.slice(0, LOOK_AHEAD)) {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const mine = move.color === player;
      if (move.captured) (mine ? won : lost).push(move.captured);
      if (move.promotion) promotions += (mine ? 1 : -1) * (PIECE_VALUES[move.promotion] - 1);
      quiet = move.captured ? 0 : quiet + 1;
      if (quiet === QUIET) settled ??= settleTrades(won, lost);
    }
  } catch {
    // The line ends where it stops making sense.
  }
  if (worth(won) - worth(lost) + promotions <= 0) return { won: [], lost: [] };
  return settled ?? settleTrades(won, lost);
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
  if (won.length === 0 || worth(won) <= worth(lost)) return null;
  if (won.length === 1 && won[0] === 'r' && lost.length === 1 && isMinor(lost[0])) {
    return 'wins the exchange';
  }
  return `wins ${listPieces(won)}${lost.length > 0 ? ` for ${listPieces(lost)}` : ''}`;
}
