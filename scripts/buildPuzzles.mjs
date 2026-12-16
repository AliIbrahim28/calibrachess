#!/usr/bin/env node
/**
 * One-time build script for Chess Coach Puzzles.
 *
 * Source: Lichess Puzzle Database (CC0 1.0 Universal)
 * URL: https://database.lichess.org/lichess_db_puzzle.csv.zst
 *
 * Usage:
 *   npm run build:puzzles
 *
 * If `scripts/data/lichess_db_puzzle.csv.zst` exists locally, reads from it.
 * Otherwise streams directly from https://database.lichess.org/lichess_db_puzzle.csv.zst.
 * If the network download fails, falls back to writing a clearly-marked 5-puzzle
 * TEST DATA fixture and prints instructions for manual download.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { Chess } from 'chess.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

export const LICHESS_PUZZLE_URL =
  'https://database.lichess.org/lichess_db_puzzle.csv.zst';
export const LOCAL_ZST_PATH = path.join(
  PROJECT_ROOT,
  'scripts',
  'data',
  'lichess_db_puzzle.csv.zst',
);
export const OUTPUT_DIR = path.join(PROJECT_ROOT, 'public', 'puzzles');

export const EXPECTED_COLUMNS = [
  'PuzzleId',
  'FEN',
  'Moves',
  'Rating',
  'RatingDeviation',
  'Popularity',
  'NbPlays',
  'Themes',
  'GameUrl',
  'OpeningTags',
];

export const PUZZLE_LEVEL_DEFS = [
  { id: 'beginner', label: 'Beginner', min: 0, max: 899, targetCount: 600 },
  { id: 'easy', label: 'Easy', min: 900, max: 1199, targetCount: 600 },
  { id: 'medium', label: 'Medium', min: 1200, max: 1599, targetCount: 600 },
  { id: 'hard', label: 'Hard', min: 1600, max: 1999, targetCount: 600 },
  { id: 'expert', label: 'Expert', min: 2000, max: 2399, targetCount: 600 },
  { id: 'master', label: 'Master', min: 2400, max: 9999, targetCount: 400 },
];

export const FILTER_THRESHOLDS = {
  maxRatingDeviation: 100,
  minNbPlays: 500,
  minPopularity: 80,
};

const RESERVOIR_MULTIPLIER = 6;
const SEED = 20261211;

/**
 * Deterministic seeded PRNG (Mulberry32) for reproducible puzzle selection.
 */
export function createSeededRng(seed = SEED) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Splits a single CSV line handling RFC 4180 quoted fields.
 */
export function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

/**
 * Validates the CSV header row and returns a column-index map.
 */
export function parseHeaderRow(headerLine) {
  const clean = headerLine.replace(/^\uFEFF/, '').trim();
  const cols = parseCsvLine(clean).map((c) => c.trim());
  const indexMap = {};
  for (let i = 0; i < cols.length; i += 1) {
    indexMap[cols[i]] = i;
  }
  const required = [
    'PuzzleId',
    'FEN',
    'Moves',
    'Rating',
    'RatingDeviation',
    'Popularity',
    'NbPlays',
    'Themes',
  ];
  for (const col of required) {
    if (indexMap[col] === undefined) {
      throw new Error(`CSV header missing required column "${col}". Found: ${cols.join(', ')}`);
    }
  }
  return indexMap;
}

export function getLevelForRating(rating) {
  for (const lvl of PUZZLE_LEVEL_DEFS) {
    if (rating >= lvl.min && rating <= lvl.max) {
      return lvl.id;
    }
  }
  return null;
}

/**
 * Parses and validates one Lichess CSV puzzle row.
 * Returns a normalized object or null if filtered out / invalid.
 */
export function parseAndFilterPuzzleRow(line, colIndex, validateMoves = true) {
  if (!line || !line.trim()) return null;
  const cols = parseCsvLine(line);
  const id = (cols[colIndex.PuzzleId] ?? '').trim();
  const fen = (cols[colIndex.FEN] ?? '').trim();
  const movesStr = (cols[colIndex.Moves] ?? '').trim();
  const rating = Number.parseInt(cols[colIndex.Rating] ?? '', 10);
  const rd = Number.parseInt(cols[colIndex.RatingDeviation] ?? '', 10);
  const popularity = Number.parseInt(cols[colIndex.Popularity] ?? '', 10);
  const nbPlays = Number.parseInt(cols[colIndex.NbPlays] ?? '', 10);
  const themesRaw = (cols[colIndex.Themes] ?? '').trim();
  const openingRaw =
    colIndex.OpeningTags !== undefined
      ? (cols[colIndex.OpeningTags] ?? '').trim()
      : '';

  if (!id || !fen || !movesStr) return null;
  if (!Number.isFinite(rating) || !Number.isFinite(rd)) return null;
  if (!Number.isFinite(popularity) || !Number.isFinite(nbPlays)) return null;

  if (rd > FILTER_THRESHOLDS.maxRatingDeviation) return null;
  if (nbPlays < FILTER_THRESHOLDS.minNbPlays) return null;
  if (popularity < FILTER_THRESHOLDS.minPopularity) return null;

  const moves = movesStr.split(/\s+/).filter(Boolean);
  // Must have opponent's setup move + at least 1 player solution move (even ply count >= 2)
  if (moves.length < 2) return null;

  const themes = themesRaw ? themesRaw.split(/\s+/).filter(Boolean) : [];
  // Keep standard chess only (reject any variant theme tags if present)
  const lowerThemes = themes.map((t) => t.toLowerCase());
  if (
    lowerThemes.some((t) =>
      [
        'chess960',
        'crazyhouse',
        'antichess',
        'atomic',
        'horde',
        'kingofthehill',
        'racingkings',
        'threecheck',
      ].includes(t),
    )
  ) {
    return null;
  }

  const level = getLevelForRating(rating);
  if (!level) return null;

  if (validateMoves) {
    try {
      const chess = new Chess(fen);
      for (const uci of moves) {
        if (uci.length < 4) return null;
        const moveObj = {
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length >= 5 ? uci[4] : undefined,
        };
        const res = chess.move(moveObj);
        if (!res) return null;
      }
    } catch {
      return null;
    }
  }

  const openingTag = openingRaw ? openingRaw.split(/\s+/)[0] : '';

  return {
    id,
    fen,
    moves: movesStr,
    rating,
    themes,
    openingTag,
    level,
  };
}

/**
 * Deterministic theme-balanced selection from a level's candidate pool.
 * Ensures no single tactical theme dominates a level while preserving variety.
 */
export function selectBalancedPuzzles(candidates, targetCount, seed = SEED) {
  if (candidates.length <= targetCount) {
    return [...candidates].sort((a, b) => a.id.localeCompare(b.id));
  }

  const rng = createSeededRng(seed);
  // Deterministic Fisher-Yates shuffle on ID-sorted candidates
  const shuffled = [...candidates].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  // Primary tactical themes for balancing (ignore length/phase meta tags for capping)
  const META_TAGS = new Set([
    'short',
    'long',
    'veryLong',
    'oneMove',
    'opening',
    'middlegame',
    'endgame',
    'crushing',
    'advantage',
    'equality',
    'master',
    'masterVsMaster',
    'superGM',
  ]);

  const getPrimaryTheme = (p) =>
    p.themes.find((t) => !META_TAGS.has(t)) ?? p.themes[0] ?? 'other';

  const maxPerTheme = Math.max(12, Math.ceil(targetCount * 0.14));
  const themeCounts = new Map();
  const picked = [];
  const overflow = [];

  for (const p of shuffled) {
    if (picked.length >= targetCount) break;
    const primary = getPrimaryTheme(p);
    const count = themeCounts.get(primary) ?? 0;
    if (count < maxPerTheme) {
      picked.push(p);
      themeCounts.set(primary, count + 1);
    } else {
      overflow.push(p);
    }
  }

  // Top up from overflow if capped themes left remaining slots
  for (const p of overflow) {
    if (picked.length >= targetCount) break;
    picked.push(p);
  }

  return picked;
}

/**
 * Compact tuple record: [id, fen, moves, rating, themes, openingTag]
 */
export function toCompactRecord(p) {
  return [p.id, p.fen, p.moves, p.rating, p.themes, p.openingTag || ''];
}

/**
 * Writes public/puzzles/index.json and per-level JSON files.
 */
export function writePuzzleOutputFiles(byLevel, { isTestData = false } = {}) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const levelSummary = {};
  const globalThemeCounts = new Map();
  let totalCount = 0;

  for (const def of PUZZLE_LEVEL_DEFS) {
    const list = byLevel[def.id] ?? [];
    const compact = list.map(toCompactRecord);
    const filename = `puzzles-${def.id}.json`;
    const filePath = path.join(OUTPUT_DIR, filename);
    fs.writeFileSync(filePath, JSON.stringify(compact), 'utf8');

    levelSummary[def.id] = {
      id: def.id,
      label: def.label,
      minRating: def.min,
      maxRating: def.max,
      count: compact.length,
      file: `/puzzles/${filename}`,
    };
    totalCount += compact.length;

    for (const p of list) {
      for (const theme of p.themes) {
        globalThemeCounts.set(theme, (globalThemeCounts.get(theme) ?? 0) + 1);
      }
    }
  }

  const themesObj = {};
  const sortedThemes = [...globalThemeCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  for (const [theme, count] of sortedThemes) {
    themesObj[theme] = count;
  }

  const indexPayload = {
    version: 1,
    source: isTestData
      ? 'TEST DATA fixture (run npm run build:puzzles with Lichess DB)'
      : 'Lichess Puzzle Database (https://database.lichess.org/#puzzles)',
    license: 'CC0 1.0 Universal',
    isTestData,
    generatedAt: new Date().toISOString(),
    totalCount,
    levels: levelSummary,
    themes: themesObj,
  };

  fs.writeFileSync(
    path.join(OUTPUT_DIR, 'index.json'),
    JSON.stringify(indexPayload, null, 2),
    'utf8',
  );

  // Measure total size
  let totalBytes = 0;
  for (const entry of fs.readdirSync(OUTPUT_DIR)) {
    if (entry.endsWith('.json')) {
      totalBytes += fs.statSync(path.join(OUTPUT_DIR, entry)).size;
    }
  }

  return { totalCount, totalBytes, indexPayload };
}

/**
 * Tiny 5-puzzle TEST DATA fallback used ONLY when network is blocked and
 * scripts/data/lichess_db_puzzle.csv.zst is absent. Clearly marked TEST DATA.
 */
function buildTestDataFallback() {
  const rawFixture = [
    // 1. Beginner (~700): Back-rank mate in 1 (opponent moves Kh8->g8? Let's use 1...Kg8 2. Re8#)
    {
      id: 'TEST_001',
      fen: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1',
      moves: 'g8f8 e1e8',
      rating: 680,
      themes: ['mate', 'mateIn1', 'backRankMate', 'oneMove', 'endgame'],
      openingTag: '',
      level: 'beginner',
    },
    // 2. Easy (~1020): Scholar's Mate finish
    {
      id: 'TEST_002',
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
      moves: 'a7a6 h5f7',
      rating: 1020,
      themes: ['mate', 'mateIn1', 'attackingF2F7', 'oneMove', 'opening'],
      openingTag: 'Italian_Game',
      level: 'easy',
    },
    // 3. Medium (~1350): Knight fork winning queen/rook
    {
      id: 'TEST_003',
      fen: 'r3k2r/ppp2ppp/2n5/3q4/3P4/2N5/PPP2PPP/R2Q1RK1 b kq - 0 1',
      moves: 'd5d4 d1d4 c6d4',
      rating: 1350,
      themes: ['advantage', 'short', 'middlegame'],
      openingTag: '',
      level: 'medium',
    },
    // 4. Hard (~1720): Simple mate in 2 (Queen + Rook)
    {
      id: 'TEST_004',
      fen: '5rk1/5ppp/8/8/8/8/5PPP/3QR1K1 b - - 0 1',
      moves: 'f8d8 d1d8',
      rating: 1720,
      themes: ['mate', 'mateIn1', 'backRankMate', 'crushing', 'endgame'],
      openingTag: '',
      level: 'hard',
    },
    // 5. Expert (~2150): Promotion tactic
    {
      id: 'TEST_005',
      fen: '8/4P1k1/8/8/8/8/6K1/8 b - - 0 1',
      moves: 'g7f7 e7e8q',
      rating: 2150,
      themes: ['promotion', 'pawnEndgame', 'endgame', 'crushing'],
      openingTag: '',
      level: 'expert',
    },
  ];

  // Validate every test fixture move with chess.js
  const byLevel = {
    beginner: [],
    easy: [],
    medium: [],
    hard: [],
    expert: [],
    master: [],
  };

  for (const item of rawFixture) {
    const chess = new Chess(item.fen);
    let ok = true;
    for (const uci of item.moves.split(' ')) {
      try {
        const res = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length >= 5 ? uci[4] : undefined,
        });
        if (!res) ok = false;
      } catch {
        ok = false;
      }
    }
    if (ok) {
      byLevel[item.level].push(item);
    }
  }

  return writePuzzleOutputFiles(byLevel, { isTestData: true });
}

async function processZstdStream(readableStream, abortController) {
  const zstd = zlib.createZstdDecompress();
  // Suppress expected AbortError events when we stop streaming early after filling reservoirs
  readableStream.on('error', () => {});
  zstd.on('error', () => {});
  const rl = readline.createInterface({
    input: readableStream.pipe(zstd),
    crlfDelay: Infinity,
  });

  const reservoirs = {};
  const reservoirCaps = {};
  for (const def of PUZZLE_LEVEL_DEFS) {
    reservoirs[def.id] = [];
    reservoirCaps[def.id] = def.targetCount * RESERVOIR_MULTIPLIER;
  }

  let colIndex = null;
  let scanned = 0;
  let accepted = 0;
  let stoppedEarly = false;

  const isAllReservoirsFull = () =>
    PUZZLE_LEVEL_DEFS.every(
      (def) => reservoirs[def.id].length >= reservoirCaps[def.id],
    );

  try {
    for await (const line of rl) {
      if (colIndex === null) {
        colIndex = parseHeaderRow(line);
        console.log('Verified CSV header columns:', Object.keys(colIndex).join(', '));
        continue;
      }

      scanned += 1;
      const parsed = parseAndFilterPuzzleRow(line, colIndex, false);
      if (!parsed) continue;

      if (reservoirs[parsed.level].length >= reservoirCaps[parsed.level]) {
        if (isAllReservoirsFull()) {
          stoppedEarly = true;
          break;
        }
        continue;
      }

      // Validate moves with chess.js only for rows that pass numeric/theme filters
      const validated = parseAndFilterPuzzleRow(line, colIndex, true);
      if (!validated) continue;

      reservoirs[validated.level].push(validated);
      accepted += 1;

      if (scanned % 100000 === 0) {
        const counts = PUZZLE_LEVEL_DEFS.map(
          (d) => `${d.id}:${reservoirs[d.id].length}`,
        ).join(' ');
        console.log(`Scanned ${scanned.toLocaleString()} rows -> ${counts}`);
      }

      if (isAllReservoirsFull()) {
        stoppedEarly = true;
        break;
      }
    }
  } catch (err) {
    if (!stoppedEarly) {
      throw err;
    }
  } finally {
    rl.close();
    zstd.destroy();
    if (abortController) {
      abortController.abort();
    }
    if (typeof readableStream.destroy === 'function') {
      readableStream.destroy();
    }
  }

  console.log(
    `Finished scanning ${scanned.toLocaleString()} rows (${accepted.toLocaleString()} valid candidates).`,
  );

  const selectedByLevel = {};
  for (let i = 0; i < PUZZLE_LEVEL_DEFS.length; i += 1) {
    const def = PUZZLE_LEVEL_DEFS[i];
    selectedByLevel[def.id] = selectBalancedPuzzles(
      reservoirs[def.id],
      def.targetCount,
      SEED + i * 97,
    );
  }

  return writePuzzleOutputFiles(selectedByLevel, { isTestData: false });
}

async function main() {
  const forceTestFixture = process.argv.includes('--test-fixture');

  if (forceTestFixture) {
    const res = buildTestDataFallback();
    console.log(
      `Wrote TEST DATA fixture: ${res.totalCount} puzzles (${(res.totalBytes / 1024).toFixed(1)} KB).`,
    );
    return;
  }

  if (fs.existsSync(LOCAL_ZST_PATH)) {
    console.log(`Reading local Lichess puzzle DB from ${LOCAL_ZST_PATH}...`);
    const fileStream = fs.createReadStream(LOCAL_ZST_PATH);
    const res = await processZstdStream(fileStream, null);
    console.log(
      `Built ${res.totalCount} puzzles across 6 levels (${(res.totalBytes / 1024).toFixed(1)} KB total).`,
    );
    return;
  }

  console.log(`Downloading Lichess puzzle DB stream from ${LICHESS_PUZZLE_URL}...`);
  const controller = new AbortController();
  const connectTimeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(LICHESS_PUZZLE_URL, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ChessCoach-PuzzleBuilder/1.0',
      },
    });
    clearTimeout(connectTimeout);

    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const nodeStream = Readable.fromWeb(response.body);
    const res = await processZstdStream(nodeStream, controller);
    console.log(
      `Built ${res.totalCount} real Lichess puzzles across 6 levels (${(res.totalBytes / 1024).toFixed(1)} KB total).`,
    );
  } catch (err) {
    clearTimeout(connectTimeout);
    console.warn(
      `\nCould not download Lichess puzzle database (${err instanceof Error ? err.message : String(err)}).`,
    );
    console.warn('Writing clearly-marked 5-puzzle TEST DATA fixture instead.');
    console.warn(
      `To build the full real dataset, download:\n  ${LICHESS_PUZZLE_URL}\nand place it at:\n  scripts/data/lichess_db_puzzle.csv.zst\nthen run:\n  npm run build:puzzles\n`,
    );
    const res = buildTestDataFallback();
    console.log(
      `Wrote TEST DATA fixture: ${res.totalCount} puzzles (${(res.totalBytes / 1024).toFixed(1)} KB).`,
    );
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error('buildPuzzles failed:', err);
    process.exitCode = 1;
  });
}
