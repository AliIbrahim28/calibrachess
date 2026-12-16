import type { Color } from 'chess.js';
import { useMemo, useState } from 'react';
import type { MoveRecord as ClassifiedMoveRecord } from '../../analysis/types';
import type { WarningExplanationText } from '../../coach/explain';
import type { CoachWarning } from '../../coach/types';
import type { MoveRecord as GameMoveRecord } from '../../game/types';
import type { UseLessonPlayerResult } from '../../hooks/useLessonPlayer';
import {
  buildCoachFeed,
  moveEntryId,
  upsertLessonLog,
  type ActiveLessonProgress,
  type FeedEntry,
  type FeedNote,
  type LessonLogItem,
} from './feedModel';

interface UseCoachFeedParams {
  history: GameMoveRecord[];
  playerColor: Color;
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  unclassifiedPlies: number[];
  engineUnavailable: boolean;
  praiseToast: { ply: number; text: string } | null;
  activeWarning: CoachWarning | null;
  warningExplanation: WarningExplanationText | null;
  lesson: Pick<UseLessonPlayerResult, 'transcript' | 'status' | 'stepIndex'>;
}

/**
 * Keeps the live coach feed for the Play screen. Lives in PlayScreen (always
 * mounted) so the feed survives switching side tabs.
 *
 * It only *records* what the coach already decided to say (praise toast,
 * warning text, lesson narration); it never decides anything itself.
 */
export function useCoachFeed({
  history,
  playerColor,
  recordsByPly,
  unclassifiedPlies,
  engineUnavailable,
  praiseToast,
  activeWarning,
  warningExplanation,
  lesson,
}: UseCoachFeedParams): FeedEntry[] {
  const [notes, setNotes] = useState<Record<string, FeedNote>>({});
  const [log, setLog] = useState<{ items: LessonLogItem[]; counter: number }>({
    items: [],
    counter: 0,
  });
  const historyLength = history.length;
  const { transcript } = lesson;

  // All captures below run during render when their source changes (React's
  // "adjust state on prop change" pattern), so the feed never lags a commit.
  const [seen, setSeen] = useState({
    praiseToast,
    activeWarning,
    warningExplanation,
    transcript,
    history,
  });

  if (
    seen.praiseToast !== praiseToast ||
    seen.activeWarning !== activeWarning ||
    seen.warningExplanation !== warningExplanation ||
    seen.transcript !== transcript ||
    seen.history !== history
  ) {
    setSeen({ praiseToast, activeWarning, warningExplanation, transcript, history });

    let nextNotes = notes;
    const setNote = (id: string, note: FeedNote) => {
      const current = nextNotes[id];
      if (current?.text === note.text && current?.detail === note.detail) return;
      nextNotes = { ...nextNotes, [id]: note };
    };

    // Undo / new game: forget notes for moves that no longer exist.
    if (seen.history !== history) {
      const validIds = new Set(history.map((move) => moveEntryId(move)));
      const keys = Object.keys(nextNotes);
      if (!keys.every((key) => validIds.has(key))) {
        const kept: Record<string, FeedNote> = {};
        for (const key of keys) {
          if (validIds.has(key)) kept[key] = nextNotes[key];
        }
        nextNotes = kept;
      }
    }

    // Keep the praise line after the coach clears its short-lived toast.
    if (praiseToast) {
      const move = history[praiseToast.ply - 1];
      if (move && move.ply === praiseToast.ply) {
        setNote(moveEntryId(move), { text: praiseToast.text, detail: null });
      }
    }

    // Keep the warning headline + explanation (also after Gemini rewording).
    if (activeWarning && warningExplanation) {
      const move = history[activeWarning.ply - 1];
      if (move && move.san === activeWarning.moveRecord.san) {
        setNote(moveEntryId(move), {
          text: warningExplanation.headline,
          detail: warningExplanation.body,
        });
      }
    }

    if (nextNotes !== notes) {
      setNotes(nextNotes);
    }

    // Lesson narration (what used to be spoken in the board bubble). Only a
    // new or reworded transcript adds to the log; an undo only prunes it.
    const newId = `lesson-${log.counter + 1}`;
    const items = upsertLessonLog(
      log.items,
      seen.transcript !== transcript
        ? transcript.map((step) => ({ id: step.id, text: step.text }))
        : [],
      historyLength,
      newId,
    );
    if (items !== log.items) {
      const usedNewId = items.some((item) => item.id === newId);
      setLog({ items, counter: usedNewId ? log.counter + 1 : log.counter });
    }
  }

  const lessonLog = log.items;

  const activeLesson = useMemo<ActiveLessonProgress | null>(() => {
    if (
      (lesson.status !== 'playing' && lesson.status !== 'paused') ||
      transcript.length === 0
    ) {
      return null;
    }
    return { firstStepId: transcript[0].id, stepIndex: lesson.stepIndex };
  }, [lesson.status, lesson.stepIndex, transcript]);

  return useMemo(
    () =>
      buildCoachFeed({
        moves: history,
        playerColor,
        recordsByPly,
        unclassifiedPlies,
        engineUnavailable,
        notes,
        lessonLog,
        activeLesson,
      }),
    [
      activeLesson,
      engineUnavailable,
      history,
      lessonLog,
      notes,
      playerColor,
      recordsByPly,
      unclassifiedPlies,
    ],
  );
}
