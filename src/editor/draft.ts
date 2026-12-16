import { parseFenStrict } from './fen';

export const EDITOR_DRAFT_STORAGE_KEY = 'chess-coach-editor-draft-v1';

export interface EditorDraft {
  fen: string;
  savedAtIso: string;
}

export function loadEditorDraft(
  storageKey: string = EDITOR_DRAFT_STORAGE_KEY,
): EditorDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EditorDraft>;
    if (typeof parsed.fen !== 'string' || !parseFenStrict(parsed.fen).ok) {
      return null;
    }
    return {
      fen: parsed.fen.trim(),
      savedAtIso:
        typeof parsed.savedAtIso === 'string'
          ? parsed.savedAtIso
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveEditorDraft(
  fen: string,
  storageKey: string = EDITOR_DRAFT_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: EditorDraft = {
      fen: fen.trim(),
      savedAtIso: new Date().toISOString(),
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function clearEditorDraft(
  storageKey: string = EDITOR_DRAFT_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors
  }
}
