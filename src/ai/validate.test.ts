import { describe, expect, it, vi } from 'vitest';
import {
  buildReviewSummaryValidationContext,
  buildValidationContext,
  type MovePromptData,
} from './prompts';
import {
  extractEvalNumbers,
  extractMoveTokens,
  FIELD_MAX_LENGTH_SIMPLE,
  validateMoveExplanationResponse,
  validateReviewSummaryResponse,
} from './validate';

const SAMPLE_MISTAKE_DATA: MovePromptData = {
  variant: 'mistake',
  fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
  myMoveSan: 'g4',
  myMoveUci: 'g2g4',
  moveClass: 'blunder',
  evalBeforePawns: -0.7,
  evalAfterPawns: -100,
  mateBefore: null,
  mateAfter: -1,
  bestMoveSan: 'e3',
  bestMoveUci: 'e2e3',
  bestLineSan: ['e3', 'Nc6', 'c4', 'Nf6', 'O-O', 'e8=Q'],
  alternatives: [
    { moveSan: 'Nh3', moveUci: 'g1h3', evalPawns: -0.9, mate: null },
    { moveSan: 'Qxd5', moveUci: 'd1d5', evalPawns: -1.1, mate: null },
  ],
  flags: {
    hungPiece: false,
    missedMate: false,
    allowedMate: true,
    missedOpportunity: false,
  },
  patternName: 'Checkmate threat',
  threatMoveSan: 'Qh4#',
  threatMoveUci: 'd8h4',
  gamePhase: 'opening',
  style: 'simple',
};

describe('validate.ts — Gemini response safety checks', () => {
  it('accepts valid JSON mentioning only allowed SAN, castling, promotion, UCI moves, and accurate evaluations', () => {
    const context = buildValidationContext(SAMPLE_MISTAKE_DATA);
    const raw = JSON.stringify({
      whatWentWrong:
        'Playing g4 opens the diagonal to your king and lets Black deliver Qh4# for mate in 1.',
      whyBestMoveIsBetter:
        'Playing e3 (e2e3) keeps the king safe at around -0.7, and Nh3 or Qxd5 were also better.',
      whereTheLineLeads:
        'After e3, Nc6, c4, Nf6, O-O, and e8=Q your position stays solid.',
      lookForNextTime: 'Check opponent checks before pushing pawns near your king.',
      strategyTip: 'Develop your pieces and keep your king sheltered.',
    });

    const result = validateMoveExplanationResponse(raw, context);
    expect(result.valid).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.value?.whatWentWrong).toContain('Qh4#');
  });

  it('accepts evaluation numbers within +/- 0.3 pawns of real evaluations', () => {
    const context = buildValidationContext({
      ...SAMPLE_MISTAKE_DATA,
      evalBeforePawns: 1.2,
      evalAfterPawns: -1.3,
      mateAfter: null,
      flags: {
        hungPiece: true,
        missedMate: false,
        allowedMate: false,
        missedOpportunity: false,
      },
    });
    const raw = JSON.stringify({
      whatWentWrong:
        'g4 drops from +1.4 to -1.1, losing about 2.5 pawns.',
      whyBestMoveIsBetter: 'e3 keeps your edge.',
      whereTheLineLeads: '',
      lookForNextTime: '',
      strategyTip: '',
    });

    const result = validateMoveExplanationResponse(raw, context);
    expect(result.valid).toBe(true);
  });

  it('rejects responses that invent a move not in the allowed set (SAN or UCI) and logs console.debug', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const context = buildValidationContext(SAMPLE_MISTAKE_DATA);

    const inventedSan = JSON.stringify({
      whatWentWrong: 'g4 is weak.',
      whyBestMoveIsBetter: 'You should play Bb5 instead to pin the knight.',
      whereTheLineLeads: '',
      lookForNextTime: '',
      strategyTip: '',
    });
    const res1 = validateMoveExplanationResponse(inventedSan, context);
    expect(res1.valid).toBe(false);
    expect(res1.value).toBeNull();
    expect(res1.reasons.some((r) => r.includes('Bb5'))).toBe(true);

    const inventedUci = JSON.stringify({
      whatWentWrong: 'Try d2d4 next time.',
      whyBestMoveIsBetter: '',
      whereTheLineLeads: '',
      lookForNextTime: '',
      strategyTip: '',
    });
    const res2 = validateMoveExplanationResponse(inventedUci, context);
    expect(res2.valid).toBe(false);
    expect(res2.reasons.some((r) => r.includes('d2d4'))).toBe(true);

    const inventedPawn = JSON.stringify({
      whatWentWrong: 'Playing d4 was stronger.',
      whyBestMoveIsBetter: '',
      whereTheLineLeads: '',
      lookForNextTime: '',
      strategyTip: '',
    });
    const res3 = validateMoveExplanationResponse(inventedPawn, context);
    expect(res3.valid).toBe(false);
    expect(res3.reasons.some((r) => r.includes('d4'))).toBe(true);

    expect(debugSpy).toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    debugSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('rejects responses with inaccurate evaluation numbers (> 0.3 pawns off)', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const context = buildValidationContext({
      ...SAMPLE_MISTAKE_DATA,
      evalBeforePawns: 0.4,
      evalAfterPawns: -1.2,
      mateAfter: null,
    });

    const wrongSignedEval = JSON.stringify({
      whatWentWrong: 'g4 drops your score to -2.5 immediately.',
      whyBestMoveIsBetter: 'e3 keeps it at +0.4.',
      whereTheLineLeads: '',
      lookForNextTime: '',
      strategyTip: '',
    });
    const res = validateMoveExplanationResponse(wrongSignedEval, context);
    expect(res.valid).toBe(false);
    expect(res.reasons.some((r) => r.includes('-2.5'))).toBe(true);

    const wrongPawnLoss = JSON.stringify({
      whatWentWrong: 'g4 loses 4.2 pawns right away.',
      whyBestMoveIsBetter: '',
      whereTheLineLeads: '',
      lookForNextTime: '',
      strategyTip: '',
    });
    const res2 = validateMoveExplanationResponse(wrongPawnLoss, context);
    expect(res2.valid).toBe(false);
    expect(res2.reasons.some((r) => r.includes('4.2 pawns'))).toBe(true);

    debugSpy.mockRestore();
  });

  it('rejects malformed JSON, missing fields, and over-length text', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const context = buildValidationContext(SAMPLE_MISTAKE_DATA);

    expect(validateMoveExplanationResponse('{bad json', context).valid).toBe(
      false,
    );
    expect(
      validateMoveExplanationResponse('{"whatWentWrong":"only one"}', context)
        .valid,
    ).toBe(false);

    const tooLong = JSON.stringify({
      whatWentWrong: 'a'.repeat(FIELD_MAX_LENGTH_SIMPLE + 20),
      whyBestMoveIsBetter: '',
      whereTheLineLeads: '',
      lookForNextTime: '',
      strategyTip: '',
    });
    const longRes = validateMoveExplanationResponse(tooLong, context);
    expect(longRes.valid).toBe(false);
    expect(longRes.reasons.some((r) => r.includes('max length'))).toBe(true);

    debugSpy.mockRestore();
  });

  it('validates review summaries and rejects invented moves inside them', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const ctx = buildReviewSummaryValidationContext('simple');

    const good = JSON.stringify({
      overview:
        'You played a spirited game with 78% accuracy and only one major mistake.',
      mainHabits:
        'Focus on checking your opponent’s checks and loose pieces before committing to flank pawn moves.',
    });
    expect(validateReviewSummaryResponse(good, ctx).valid).toBe(true);

    const hallucinated = JSON.stringify({
      overview: 'You should have played Nf3 on move two.',
      mainHabits: 'Keep developing your pieces.',
    });
    expect(validateReviewSummaryResponse(hallucinated, ctx).valid).toBe(false);
    debugSpy.mockRestore();
  });

  it('extracts SAN, castling, promotion, and UCI tokens accurately', () => {
    const tokens = extractMoveTokens(
      'After Nf3, Qxd5, O-O, e8=Q+, and e2e4 the evaluation is +1.5.',
    ).map((t) => t.normalized);
    expect(tokens).toEqual(['Nf3', 'Qxd5', 'O-O', 'e8=Q', 'e2e4']);

    const evals = extractEvalNumbers('Drops from +1.5 to -0.8, losing 2.3 pawns.');
    expect(evals.map((e) => e.pawns)).toEqual([1.5, -0.8, 2.3]);
  });
});
