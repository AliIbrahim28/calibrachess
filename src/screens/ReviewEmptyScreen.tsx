import { ScreenHeader } from '../components/ScreenHeader';
import { Button } from '../components/ui/Button';
import type { UiTheme } from '../hooks/useAppearance';

interface ReviewEmptyScreenProps {
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onPlay: () => void;
  onOpenImport: () => void;
  onOpenHistory: () => void;
}

/** Review from the mode rail when there is no finished game yet (Batch 3 P6). */
export function ReviewEmptyScreen({
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onPlay,
  onOpenImport,
  onOpenHistory,
}: ReviewEmptyScreenProps) {
  return (
    <div className="app-shell review-empty">
      <ScreenHeader
        onGoHome={onGoHome}
        statusMessage="Review"
        isGameOver
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
      />
      <main className="review-empty__stage">
        <section className="review-empty__card" aria-labelledby="review-empty-title">
          <h1 id="review-empty-title" className="review-empty__title">
            No games to review yet.
          </h1>
          <p className="review-empty__text">
            Finish a game against the coach bot, or bring in games you played
            elsewhere, and the latest one opens here.
          </p>
          <div className="review-empty__actions">
            <Button variant="primary" onClick={onPlay}>
              Play a game
            </Button>
            <Button onClick={onOpenImport}>Import games</Button>
            <Button variant="ghost" onClick={onOpenHistory}>
              Game history
            </Button>
          </div>
        </section>
      </main>
    </div>
  );
}

export default ReviewEmptyScreen;
