import { Chess, type Color } from 'chess.js';
import {
  createSavedGameId,
  type SavedGame,
  type SavedGameResult,
  type SavedImportMetadata,
} from '../history/storage';
import {
  computeGameFingerprint,
  normalizeUrlForDedup,
  type ImportSideChoice,
  type ParsedImportGame,
} from './pgnParser';

function extractSavedGameFingerprint(game: SavedGame): string | null {
  if (game.importMeta?.fingerprint) return game.importMeta.fingerprint;
  if (!game.pgn.trim()) return null;
  try {
    const chess = new Chess();
    chess.loadPgn(game.pgn);
    const headers = chess.getHeaders();
    const whiteName = game.importMeta?.whiteName ?? headers.White ?? 'White';
    const blackName = game.importMeta?.blackName ?? headers.Black ?? 'Black';
    return computeGameFingerprint({
      whiteName,
      blackName,
      dateIso: game.dateIso,
      movesSan: chess.history(),
    });
  } catch {
    return null;
  }
}

/**
 * Checks whether a candidate parsed game already exists in saved history:
 * matches by game URL first, then by same players + date + move list fingerprint.
 */
export function isDuplicateImportGame(
  candidate: ParsedImportGame,
  existingGames: readonly SavedGame[],
): boolean {
  const candUrl = normalizeUrlForDedup(candidate.url);

  for (const existing of existingGames) {
    const existingUrl = normalizeUrlForDedup(existing.importMeta?.url);
    if (candUrl && existingUrl && candUrl === existingUrl) {
      return true;
    }

    const existingFp = extractSavedGameFingerprint(existing);
    if (existingFp && existingFp === candidate.fingerprint) {
      return true;
    }
  }

  return false;
}

/**
 * Converts a validated ParsedImportGame into the app's SavedGame format
 * (schema v4, mode "imported") ready for History and full-game analysis.
 */
export function convertParsedToSavedGame(params: {
  parsed: ParsedImportGame;
  sideChoice: ImportSideChoice;
  analyzedDepth?: number;
}): SavedGame {
  const { parsed, sideChoice, analyzedDepth } = params;
  const playerColor: Color = sideChoice === 'b' ? 'b' : 'w';

  let result: SavedGameResult = 'draw';
  if (parsed.winner !== null) {
    if (sideChoice === 'neither') {
      result = parsed.winner === 'w' ? 'win' : 'loss';
    } else {
      result = parsed.winner === sideChoice ? 'win' : 'loss';
    }
  }

  const myName =
    sideChoice === 'w'
      ? parsed.whiteName
      : sideChoice === 'b'
        ? parsed.blackName
        : null;
  const opponentName =
    sideChoice === 'w'
      ? parsed.blackName
      : sideChoice === 'b'
        ? parsed.whiteName
        : null;
  const myRating =
    sideChoice === 'w'
      ? parsed.whiteRating
      : sideChoice === 'b'
        ? parsed.blackRating
        : null;
  const opponentRating =
    sideChoice === 'w'
      ? parsed.blackRating
      : sideChoice === 'b'
        ? parsed.whiteRating
        : null;

  const resultMessage =
    sideChoice === 'neither'
      ? parsed.winner === 'w'
        ? `${parsed.whiteName} won (${parsed.resultReason})`
        : parsed.winner === 'b'
          ? `${parsed.blackName} won (${parsed.resultReason})`
          : `Draw (${parsed.resultReason})`
      : result === 'win'
        ? `You won (${parsed.resultReason})`
        : result === 'loss'
          ? `You lost (${parsed.resultReason})`
          : `Draw (${parsed.resultReason})`;

  const importMeta: SavedImportMetadata = {
    source: parsed.source,
    url: parsed.url,
    sideChoice,
    whiteName: parsed.whiteName,
    blackName: parsed.blackName,
    whiteRating: parsed.whiteRating,
    blackRating: parsed.blackRating,
    myName,
    myRating,
    opponentName,
    opponentRating,
    timeClass: parsed.timeClass,
    timeControl: parsed.timeControl,
    resultReason: parsed.resultReason,
    initialFen: parsed.initialFen,
    clockSecondsByPly: parsed.clockSecondsByPly,
    fingerprint: parsed.fingerprint,
    ...(typeof analyzedDepth === 'number' ? { analyzedDepth } : {}),
  };

  return {
    id: createSavedGameId(),
    dateIso: parsed.dateIso,
    title:
      sideChoice === 'neither'
        ? `${parsed.whiteName} vs ${parsed.blackName}`
        : '',
    pgn: parsed.pgn,
    finalFen: parsed.finalFen,
    playerColor,
    skillLevel: 10,
    mode: 'imported',
    result,
    outcome: parsed.outcome,
    resultMessage,
    moveCount: parsed.moveCount,
    opening: parsed.opening,
    accuracy: null,
    blunders: 0,
    mistakes: 0,
    inaccuracies: 0,
    takeBacks: 0,
    moveRecords: [],
    importMeta,
  };
}
