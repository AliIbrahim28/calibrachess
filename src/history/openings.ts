import { DEFAULT_POSITION } from 'chess.js';

/**
 * Compact built-in opening name detector from SAN move lists (no external data needed).
 */
interface OpeningEntry {
  moves: string[];
  name: string;
}

const OPENING_BOOK: OpeningEntry[] = [
  // 4+ plies (more specific first)
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], name: 'Ruy Lopez' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'], name: 'Italian Game (Giuoco Piano)' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], name: 'Italian Game (Two Knights)' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], name: 'Italian Game' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], name: 'Scotch Game' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6'], name: 'Four Knights Game' },
  { moves: ['e4', 'e5', 'Nf3', 'Nf6'], name: "Petrov's Defense" },
  { moves: ['e4', 'e5', 'Nf3', 'd6'], name: 'Philidor Defense' },
  { moves: ['e4', 'e5', 'Bc4'], name: "Bishop's Opening" },
  { moves: ['e4', 'e5', 'Nc3'], name: 'Vienna Game' },
  { moves: ['e4', 'e5', 'f4'], name: "King's Gambit" },
  { moves: ['e4', 'e5', 'Qh5'], name: "Wayward Queen Attack" },
  { moves: ['e4', 'c5', 'Nf3', 'd6', 'd4'], name: 'Sicilian Defense (Open)' },
  { moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4'], name: 'Sicilian Defense (Open)' },
  { moves: ['e4', 'c5', 'Nc3'], name: 'Sicilian Defense (Closed)' },
  { moves: ['e4', 'c5', 'c3'], name: 'Sicilian Defense (Alapin)' },
  { moves: ['e4', 'c5'], name: 'Sicilian Defense' },
  { moves: ['e4', 'e6', 'd4', 'd5'], name: 'French Defense' },
  { moves: ['e4', 'e6'], name: 'French Defense' },
  { moves: ['e4', 'c6', 'd4', 'd5'], name: 'Caro-Kann Defense' },
  { moves: ['e4', 'c6'], name: 'Caro-Kann Defense' },
  { moves: ['e4', 'd5'], name: 'Scandinavian Defense' },
  { moves: ['e4', 'd6', 'd4', 'Nf6'], name: 'Pirc Defense' },
  { moves: ['e4', 'Nf6'], name: "Alekhine's Defense" },
  { moves: ['e4', 'g6'], name: 'Modern Defense' },
  { moves: ['d4', 'd5', 'c4', 'c6'], name: 'Slav Defense' },
  { moves: ['d4', 'd5', 'c4', 'e6'], name: "Queen's Gambit Declined" },
  { moves: ['d4', 'd5', 'c4', 'dxc4'], name: "Queen's Gambit Accepted" },
  { moves: ['d4', 'd5', 'c4'], name: "Queen's Gambit" },
  { moves: ['d4', 'd5', 'Bf4'], name: 'London System' },
  { moves: ['d4', 'Nf6', 'Bf4'], name: 'London System' },
  { moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5'], name: 'Grunfeld Defense' },
  { moves: ['d4', 'Nf6', 'c4', 'g6'], name: "King's Indian Defense" },
  { moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'], name: 'Nimzo-Indian Defense' },
  { moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6'], name: "Queen's Indian Defense" },
  { moves: ['d4', 'Nf6', 'c4', 'c5'], name: 'Benoni Defense' },
  { moves: ['d4', 'f5'], name: 'Dutch Defense' },
  { moves: ['c4', 'e5'], name: 'English Opening (Reversed Sicilian)' },
  { moves: ['c4', 'c5'], name: 'English Opening (Symmetrical)' },
  { moves: ['c4'], name: 'English Opening' },
  { moves: ['Nf3', 'd5'], name: 'Reti Opening' },
  { moves: ['Nf3'], name: 'Reti Opening' },
  { moves: ['f4'], name: "Bird's Opening" },
  { moves: ['b3'], name: "Larsen's Opening" },
  { moves: ['f3', 'e5', 'g4'], name: "Barnes Opening (Fool's Mate)" },
  { moves: ['f3'], name: 'Barnes Opening' },
  { moves: ['g4'], name: 'Grob Opening' },
  { moves: ['e4', 'e5'], name: "King's Pawn Game" },
  { moves: ['e4'], name: "King's Pawn Opening" },
  { moves: ['d4', 'd5'], name: "Queen's Pawn Game" },
  { moves: ['d4'], name: "Queen's Pawn Opening" },
];

function stripAnnotations(san: string): string {
  return san.replace(/[+#!?]+$/g, '').trim();
}

export function detectOpeningName(sans: string[]): string {
  if (sans.length === 0) return 'Unplayed Game';
  const normalized = sans.slice(0, 8).map(stripAnnotations);

  for (const entry of OPENING_BOOK) {
    if (entry.moves.length > normalized.length) continue;
    let matched = true;
    for (let i = 0; i < entry.moves.length; i += 1) {
      if (normalized[i] !== entry.moves[i]) {
        matched = false;
        break;
      }
    }
    if (matched) return entry.name;
  }

  return 'Irregular Opening';
}

export interface OpeningBookMatch {
  /** Leading plies that follow a line in the built-in book. */
  plies: number;
  /** Name of the longest book line fully played, or null if none was completed. */
  name: string | null;
}

/**
 * How many leading plies of a game follow the built-in opening book.
 * Display-only helper (Play feed groups these moves as "all book").
 */
export function matchOpeningBook(sans: string[]): OpeningBookMatch {
  const normalized = sans.slice(0, 8).map(stripAnnotations);
  let plies = 0;
  let name: string | null = null;
  let nameLength = 0;
  for (const entry of OPENING_BOOK) {
    let common = 0;
    while (
      common < entry.moves.length &&
      common < normalized.length &&
      normalized[common] === entry.moves[common]
    ) {
      common += 1;
    }
    if (common > plies) plies = common;
    if (common === entry.moves.length && common > nameLength) {
      name = entry.name;
      nameLength = common;
    }
  }
  return { plies, name };
}

/**
 * How many leading moves of a game are known opening moves, or 0 when it
 * started from a position of its own.
 */
export function bookPliesOf(moves: { san: string; fenBefore: string }[]): number {
  if (!moves[0] || moves[0].fenBefore !== DEFAULT_POSITION) return 0;
  return matchOpeningBook(moves.map((move) => move.san)).plies;
}
