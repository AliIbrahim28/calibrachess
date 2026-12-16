import { useMemo, useState } from 'react';
import type { SavedPosition } from '../editor/positions';
import { Icon } from './Icons';
import { MiniBoardPreview } from './PiecePalette';

interface MyPositionsProps {
  positions: SavedPosition[];
  onLoad: (pos: SavedPosition) => void;
  onRename: (id: string, name: string, note: string) => void;
  onDelete: (id: string) => void;
  onClose?: () => void;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function MyPositions({
  positions,
  onLoad,
  onRename,
  onDelete,
  onClose,
}: MyPositionsProps) {
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editNote, setEditNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return positions;
    return positions.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.note.toLowerCase().includes(q) ||
        p.fen.toLowerCase().includes(q),
    );
  }, [positions, query]);

  return (
    <section
      id="editor-my-positions-panel"
      className="my-positions-panel"
      aria-label="My saved positions"
    >
      <div className="my-positions-panel__head">
        <h3 className="my-positions-panel__title">
          My positions ({positions.length})
        </h3>
        {onClose && (
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Close My positions"
            onClick={onClose}
          >
            <Icon name="x" size={14} />
          </button>
        )}
      </div>

      <div className="puzzle-themes-search">
        <Icon name="search" size={13} />
        <input
          id="my-positions-search"
          type="search"
          className="puzzle-themes-search__input"
          placeholder="Search saved positions…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <p className="my-positions-panel__empty">
          {positions.length === 0
            ? 'No saved positions yet. Click Save to keep any setup.'
            : 'No saved positions match your search.'}
        </p>
      ) : (
        <ul className="my-positions-list">
          {filtered.map((pos) => {
            const isEditing = editingId === pos.id;
            const isConfirmingDelete = confirmDeleteId === pos.id;

            return (
              <li key={pos.id} className="my-position-row">
                <MiniBoardPreview fen={pos.fen} size={50} />
                <div className="my-position-row__body">
                  {isEditing ? (
                    <div className="my-position-row__edit">
                      <input
                        type="text"
                        className="text-input text-input--xs"
                        value={editName}
                        maxLength={80}
                        placeholder="Position name"
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <input
                        type="text"
                        className="text-input text-input--xs"
                        value={editNote}
                        maxLength={280}
                        placeholder="Optional note"
                        onChange={(e) => setEditNote(e.target.value)}
                      />
                      <div className="my-position-row__actions">
                        <button
                          type="button"
                          className="btn btn--accent btn--xs"
                          onClick={() => {
                            onRename(pos.id, editName, editNote);
                            setEditingId(null);
                          }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="my-position-row__top">
                        <strong className="my-position-row__name">
                          {pos.name}
                        </strong>
                        <span className="my-position-row__date">
                          {formatShortDate(pos.dateIso)}
                        </span>
                      </div>
                      {pos.note && (
                        <p className="my-position-row__note">{pos.note}</p>
                      )}
                      <div className="my-position-row__actions">
                        <button
                          type="button"
                          className="btn btn--accent btn--xs"
                          onClick={() => onLoad(pos)}
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--xs"
                          onClick={() => {
                            setEditingId(pos.id);
                            setEditName(pos.name);
                            setEditNote(pos.note);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Rename
                        </button>
                        {isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              className="btn btn--xs confirm-dialog__btn--danger"
                              onClick={() => {
                                onDelete(pos.id);
                                setConfirmDeleteId(null);
                              }}
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--xs"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--ghost btn--xs"
                            onClick={() => setConfirmDeleteId(pos.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
