import { useState } from 'react';
import { EDITOR_TEMPLATES } from '../editor/templates';
import { Icon } from './Icons';
import { Select } from './ui/Select';

interface EditorToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  savedPositionsCount: number;
  showingMyPositions: boolean;
  onStartPosition: () => void;
  onClearBoard: () => void;
  onFlipBoard: () => void;
  onMirrorBoard: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onLoadTemplate: (fen: string) => void;
  onCopyFen: () => void;
  onPasteFenOrPgn: (rawText: string) => { ok: boolean; error: string | null };
  onOpenSaveDialog: () => void;
  onToggleMyPositions: () => void;
}

export function EditorToolbar({
  canUndo,
  canRedo,
  savedPositionsCount,
  showingMyPositions,
  onStartPosition,
  onClearBoard,
  onFlipBoard,
  onMirrorBoard,
  onUndo,
  onRedo,
  onLoadTemplate,
  onCopyFen,
  onPasteFenOrPgn,
  onOpenSaveDialog,
  onToggleMyPositions,
}: EditorToolbarProps) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState('');

  const handleCopy = () => {
    onCopyFen();
    setCopiedNotice(true);
    window.setTimeout(() => setCopiedNotice(false), 1600);
  };

  const handleLoadText = () => {
    const res = onPasteFenOrPgn(pasteInput);
    if (res.ok) {
      setPasteError(null);
      setPasteInput('');
      setPasteOpen(false);
    } else {
      setPasteError(res.error ?? 'Invalid FEN or PGN.');
    }
  };

  return (
    <div className="editor-toolbar">
      <div className="editor-toolbar__row" role="toolbar" aria-label="Board editing tools">
        <button
          id="editor-start-pos-btn"
          type="button"
          className="ctrl-btn"
          onClick={onStartPosition}
          title="Reset to standard starting position"
        >
          <Icon name="replay" size={13} />
          <span>Start</span>
        </button>

        <button
          id="editor-clear-btn"
          type="button"
          className="ctrl-btn"
          onClick={onClearBoard}
          title="Clear all pieces from the board"
        >
          <Icon name="trash" size={13} />
          <span>Clear</span>
        </button>

        <button
          id="editor-flip-btn"
          type="button"
          className="ctrl-btn"
          onClick={onFlipBoard}
          title="Flip board orientation"
        >
          <Icon name="flip" size={13} />
          <span>Flip</span>
        </button>

        <button
          id="editor-mirror-btn"
          type="button"
          className="ctrl-btn"
          onClick={onMirrorBoard}
          title="Swap piece colors and flip ranks"
        >
          <Icon name="scale" size={13} />
          <span>Mirror</span>
        </button>

        <button
          id="editor-undo-btn"
          type="button"
          className="ctrl-btn"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo edit (Ctrl+Z)"
        >
          <Icon name="undo" size={13} />
          <span>Undo</span>
        </button>

        <button
          id="editor-redo-btn"
          type="button"
          className="ctrl-btn"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo edit (Ctrl+Y)"
        >
          <Icon name="chevronRight" size={13} />
          <span>Redo</span>
        </button>

        <Select
          id="editor-template-select"
          className="select-input editor-template-select"
          aria-label="Load a template position"
          value={selectedTemplate}
          onChange={(e) => {
            const val = e.target.value;
            setSelectedTemplate('');
            const tpl = EDITOR_TEMPLATES.find((t) => t.id === val);
            if (tpl) onLoadTemplate(tpl.fen);
          }}
        >
          <option value="">Templates…</option>
          {EDITOR_TEMPLATES.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.label}
            </option>
          ))}
        </Select>

        <button
          id="editor-copy-fen-btn"
          type="button"
          className="ctrl-btn"
          onClick={handleCopy}
          title="Copy FEN to clipboard"
        >
          <Icon name={copiedNotice ? 'check' : 'link'} size={13} />
          <span>{copiedNotice ? 'Copied' : 'Copy FEN'}</span>
        </button>

        <button
          id="editor-paste-toggle-btn"
          type="button"
          className={`ctrl-btn ${pasteOpen ? 'ctrl-btn--active' : ''}`}
          aria-expanded={pasteOpen}
          onClick={() => {
            setPasteOpen((v) => !v);
            setPasteError(null);
          }}
          title="Load from FEN or PGN text"
        >
          <Icon name="upload" size={13} />
          <span>Paste FEN/PGN</span>
        </button>

        <button
          id="editor-save-pos-btn"
          type="button"
          className="ctrl-btn"
          onClick={onOpenSaveDialog}
          title="Save this position to My positions"
        >
          <Icon name="star" size={13} />
          <span>Save</span>
        </button>

        <button
          id="editor-my-positions-btn"
          type="button"
          className={`ctrl-btn ${showingMyPositions ? 'ctrl-btn--active' : ''}`}
          aria-pressed={showingMyPositions}
          onClick={onToggleMyPositions}
          title="Open saved positions library"
        >
          <Icon name="book" size={13} />
          <span>
            My positions
            {savedPositionsCount > 0 ? ` (${savedPositionsCount})` : ''}
          </span>
        </button>
      </div>

      {pasteOpen && (
        <div className="editor-paste-drawer" role="region" aria-label="Paste FEN or PGN">
          <div className="editor-paste-drawer__row">
            <textarea
              id="editor-paste-input"
              className="text-input editor-paste-drawer__input"
              rows={2}
              placeholder="Paste a FEN string or PGN moves here…"
              value={pasteInput}
              onChange={(e) => {
                setPasteInput(e.target.value);
                if (pasteError) setPasteError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  handleLoadText();
                }
              }}
            />
            <div className="editor-paste-drawer__btns">
              <button
                id="editor-paste-load-btn"
                type="button"
                className="btn btn--accent btn--xs"
                onClick={handleLoadText}
              >
                Load
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => {
                  setPasteOpen(false);
                  setPasteError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
          {pasteError && (
            <p id="editor-paste-error" className="editor-paste-drawer__error" role="alert">
              <Icon name="alert" size={12} />
              <span>{pasteError}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
