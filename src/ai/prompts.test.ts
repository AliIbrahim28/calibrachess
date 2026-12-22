import { describe, expect, it } from 'vitest';
import {
  buildMovePrompt,
  buildReviewSummaryPrompt,
  buildValidationContext,
  REVIEW_SUMMARY_INSTRUCTIONS,
  SYSTEM_COACH_INSTRUCTIONS,
} from './prompts';

describe('prompts.ts — structured engine prompts', () => {
  it('builds mistake prompt with all structured engine data and caps PV to 6 plies', () => {
    const prompt = buildMovePrompt({
      variant: 'mistake',
      fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
      myMoveSan: 'g4',
      moveClass: 'blunder',
      evalBeforePawns: -0.7,
      evalAfterPawns: -100,
      mateBefore: null,
      mateAfter: -1,
      bestMoveSan: 'e3',
      bestLineSan: ['e3', 'Nc6', 'c4', 'Nf6', 'Nc3', 'Bb4', 'EXTRA7'],
      alternatives: [
        { moveSan: 'Nh3', evalPawns: -0.9, mate: null },
        { moveSan: 'd4', evalPawns: -1.0, mate: null },
        { moveSan: 'a3', evalPawns: -1.4, mate: null },
      ],
      flags: {
        hungPiece: false,
        missedMate: false,
        allowedMate: true,
        missedOpportunity: false,
      },
      patternName: 'Checkmate threat',
      threatMoveSan: 'Qh4#',
      gamePhase: 'opening',
      style: 'detailed',
    });

    expect(prompt).toContain(SYSTEM_COACH_INSTRUCTIONS);
    expect(prompt).toContain('- Player move (SAN): g4');
    expect(prompt).toContain('- Classification: blunder');
    expect(prompt).toContain('- Evaluation before (pawns, player perspective): -0.7');
    expect(prompt).toContain('- Evaluation after (pawns, player perspective): -M1');
    expect(prompt).toContain('- Engine best move (SAN): e3');
    expect(prompt).toContain('e3 Nc6 c4 Nf6 Nc3 Bb4');
    expect(prompt).not.toContain('EXTRA7');
    expect(prompt).toContain('2) Nh3 (-0.9), 3) d4 (-1.0)');
    expect(prompt).not.toContain('a3');
    expect(prompt).toContain('- Flags: allowed mate');
    expect(prompt).toContain('- Detected tactical pattern: Checkmate threat');
    expect(prompt).toContain('- Opponent threat/refutation move (SAN): Qh4#');
    expect(prompt).toContain('- Explanation style: Detailed');
    expect(prompt).toContain('- Player level: beginner to intermediate');
  });

  it('builds best-move prompt requesting whyBestMoveIsBetter, whereTheLineLeads, and strategyTip', () => {
    const prompt = buildMovePrompt({
      variant: 'best-move',
      fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      evalBeforePawns: 0.4,
      bestMoveSan: 'e4',
      bestLineSan: ['e4', 'e5', 'Nf3', 'Nc6'],
      alternatives: [{ moveSan: 'd4', evalPawns: 0.3, mate: null }],
      gamePhase: 'opening',
      style: 'simple',
    });

    expect(prompt).toContain('Fill whyBestMoveIsBetter, whereTheLineLeads, and strategyTip');
    expect(prompt).toContain('- Engine best move (SAN): e4');
    expect(prompt).toContain('- Explanation style: Simple');
  });

  it('never leaks best move or alternatives in the threat prompt or its validation allowlist ("Ask first" safety)', () => {
    const threatData = {
      variant: 'threat' as const,
      fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      evalBeforePawns: 0.2,
      bestMoveSan: 'Bb5',
      bestLineSan: ['Bb5', 'a6', 'Ba4'],
      alternatives: [{ moveSan: 'Bc4', evalPawns: 0.2, mate: null }],
      threatMoveSan: 'Nxe4',
      threatMoveUci: 'c6e4',
      threatTargetSquare: 'e4',
      threatSummary: 'Threat: Nxe4 wins your pawn on e4',
      gamePhase: 'opening' as const,
      style: 'simple' as const,
    };

    const prompt = buildMovePrompt(threatData);
    expect(prompt).toContain('Nxe4');
    expect(prompt).not.toContain('Bb5');
    expect(prompt).not.toContain('Bc4');
    expect(prompt).not.toContain('Ba4');

    const validationCtx = buildValidationContext(threatData);
    expect(validationCtx.allowedMoves).toContain('Nxe4');
    expect(validationCtx.allowedMoves).not.toContain('Bb5');
    expect(validationCtx.allowedMoves).not.toContain('Bc4');
  });

  it('builds praise prompt and review-summary prompt with fixed inputs', () => {
    const praisePrompt = buildMovePrompt({
      variant: 'praise',
      fenBefore: '8/8/8/8/8/8/4K3/4R2k w - - 0 1',
      myMoveSan: 'Re8',
      moveClass: 'great',
      evalBeforePawns: 5.0,
      evalAfterPawns: 5.0,
      bestMoveSan: 'Re8',
      gamePhase: 'endgame',
      style: 'simple',
    });
    expect(praisePrompt).toContain('one short encouraging sentence in "whyBestMoveIsBetter"');
    expect(praisePrompt).toContain('- Player move (SAN): Re8');

    const summaryPrompt = buildReviewSummaryPrompt({
      resultMessage: 'Checkmate — Black wins!',
      accuracy: 64.2,
      totalPlayerMoves: 12,
      counts: {
        brilliant: 0,
        great: 1,
        excellent: 0,
        best: 4,
        good: 3,
        inaccuracies: 2,
        mistakes: 1,
        blunders: 1,
        takeBacks: 1,
        longestCleanStreak: 4,
      },
      mistakePatterns: ['Fork', 'Loose piece'],
      flagCounts: {
        hungPiece: 1,
        missedMate: 0,
        allowedMate: 1,
        missedOpportunity: 0,
      },
      style: 'simple',
    });
    expect(summaryPrompt).toContain(REVIEW_SUMMARY_INSTRUCTIONS);
    expect(summaryPrompt).toContain('- Average accuracy: 64%');
    expect(summaryPrompt).toContain('- Detected mistake patterns: Fork, Loose piece');
  });
});
