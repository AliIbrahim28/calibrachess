import type { PieceSymbol } from 'chess.js';

export interface CapturedGroup {
  piece: PieceSymbol;
  count: number;
}

const ORDER: PieceSymbol[] = ['q', 'r', 'b', 'n', 'p'];

const NAMES: Record<PieceSymbol, [string, string]> = {
  q: ['queen', 'queens'],
  r: ['rook', 'rooks'],
  b: ['bishop', 'bishops'],
  n: ['knight', 'knights'],
  p: ['pawn', 'pawns'],
  k: ['king', 'kings'],
};

/**
 * Captured pieces grouped by type, most valuable first, so a strip shows one
 * icon per type with "×N" instead of a row of identical pawns (Batch 4).
 */
export function groupCaptured(pieces: readonly PieceSymbol[]): CapturedGroup[] {
  return ORDER.map((piece) => ({
    piece,
    count: pieces.filter((p) => p === piece).length,
  })).filter((group) => group.count > 0);
}

/** "Captured: queen, 2 pawns", or "No captures yet". */
export function capturedLabel(groups: readonly CapturedGroup[]): string {
  if (groups.length === 0) return 'No captures yet';
  const parts = groups.map(({ piece, count }) =>
    count === 1 ? NAMES[piece][0] : `${count} ${NAMES[piece][1]}`,
  );
  return `Captured: ${parts.join(', ')}`;
}
