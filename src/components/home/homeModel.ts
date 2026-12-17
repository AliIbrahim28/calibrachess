/** Words and small decisions for Home (Batch 3 P11). Pure, so it is tested. */

export interface ReviewEntryGame {
  title: string;
  moveCount: number;
  result: 'win' | 'loss' | 'draw';
  mode: string;
}

const RESULT_WORD: Record<ReviewEntryGame['result'], string> = {
  win: 'won',
  loss: 'lost',
  draw: 'drawn',
};

/** One line under "Review last game": which game it opens. */
export function reviewEntryDetail(game: ReviewEntryGame | null): string {
  if (!game) return 'No finished games yet. Play or import one first.';
  const moves = Math.max(0, Math.floor(Number(game.moveCount) || 0));
  const title = (game.title || '').trim() || 'Last game';
  const parts = [title];
  // Only games against the bot have a result that is the person's own.
  if (game.mode === 'coach' || game.mode === 'custom-bot') {
    const word = RESULT_WORD[game.result];
    if (word) parts.push(word);
  }
  parts.push(`${moves} ${moves === 1 ? 'move' : 'moves'}`);
  return parts.join(' · ');
}

/** True when today's daily puzzle is already done, read defensively. */
export function isDailyDone(dailyDone: unknown, todayKey: string): boolean {
  if (!dailyDone || typeof dailyDone !== 'object') return false;
  return Boolean((dailyDone as Record<string, unknown>)[todayKey]);
}

/** "you play White" / "you play Black". */
export function playerSideWords(color: 'w' | 'b'): string {
  return color === 'w' ? 'you play White' : 'you play Black';
}
