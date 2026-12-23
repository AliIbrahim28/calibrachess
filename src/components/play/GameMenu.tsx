import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { ModeRow, type RailMode } from '../shell/ModeRail';

export type GameMenuItem =
  | {
      kind: 'action';
      id: string;
      label: string;
      onSelect: () => void;
      disabled?: boolean;
      kbd?: string;
      danger?: boolean;
    }
  | {
      kind: 'toggle';
      id: string;
      label: string;
      checked: boolean;
      onToggle: () => void;
      disabled?: boolean;
    }
  | {
      kind: 'stepper';
      id: string;
      label: string;
      value: number;
      /** Shown in place of the number. */
      display?: string;
      min: number;
      max: number;
      onChange: (value: number) => void;
      disabled?: boolean;
    }
  | { kind: 'divider'; id: string };

interface GameMenuProps {
  items: GameMenuItem[];
  /** Where the list opens: above the trigger, below it, or as a sheet from the bottom (phones). */
  placement: 'up' | 'down' | 'sheet';
  triggerLabel: string;
  triggerClassName?: string;
  triggerContent: ReactNode;
  /** Buttons for the other modes at the top: phones have no mode rail. */
  modes?: { current: RailMode; onSelect: (mode: RailMode) => void };
}

/**
 * The small game menu (new game, resign, flip, coach and sound switches,
 * opponent level). Actions close the menu; switches and the level stepper
 * keep it open so several quick changes take one visit.
 */
export function GameMenu({
  items,
  placement,
  triggerLabel,
  triggerClassName = 'tool',
  triggerContent,
  modes,
}: GameMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey, true);
    listRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const onListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
    );
    if (buttons.length === 0) return;
    event.preventDefault();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(at + step + buttons.length) % buttons.length].focus();
  };

  return (
    <div className={`gmenu gmenu--${placement}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        {triggerContent}
      </button>
      {open && placement === 'sheet' && (
        <div className="gmenu__scrim" aria-hidden="true" onClick={() => setOpen(false)} />
      )}
      {open && (
        <div
          ref={listRef}
          id={listId}
          className="gmenu__list"
          role="menu"
          aria-label={triggerLabel}
          onKeyDown={onListKeyDown}
        >
          {modes && (
            <ModeRow
              current={modes.current}
              onSelect={(mode) => {
                setOpen(false);
                if (mode !== modes.current) modes.onSelect(mode);
              }}
            />
          )}
          {items.map((item) => {
            if (item.kind === 'divider') {
              return <div key={item.id} className="gmenu__divider" role="separator" />;
            }
            if (item.kind === 'toggle') {
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={item.checked}
                  className="gmenu__item gmenu__item--toggle"
                  disabled={item.disabled}
                  onClick={item.onToggle}
                >
                  <span>{item.label}</span>
                  <span className={`gmenu__switch ${item.checked ? 'gmenu__switch--on' : ''}`} aria-hidden="true" />
                </button>
              );
            }
            if (item.kind === 'stepper') {
              return (
                <div key={item.id} className="gmenu__item gmenu__item--stepper" role="group" aria-label={item.label}>
                  <span>{item.label}</span>
                  <span className="gmenu__stepper">
                    <button
                      type="button"
                      role="menuitem"
                      aria-label={`Lower ${item.label.toLowerCase()}`}
                      disabled={item.disabled || item.value <= item.min}
                      onClick={() => item.onChange(item.value - 1)}
                    >
                      −
                    </button>
                    <output aria-live="polite">{item.display ?? item.value}</output>
                    <button
                      type="button"
                      role="menuitem"
                      aria-label={`Raise ${item.label.toLowerCase()}`}
                      disabled={item.disabled || item.value >= item.max}
                      onClick={() => item.onChange(item.value + 1)}
                    >
                      +
                    </button>
                  </span>
                </div>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className={`gmenu__item ${item.danger ? 'gmenu__item--danger' : ''}`}
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                <span>{item.label}</span>
                {item.kbd && <kbd className="gmenu__kbd">{item.kbd}</kbd>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MoreDots() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="6" cy="12" r="1.4" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <circle cx="18" cy="12" r="1.4" fill="currentColor" />
    </svg>
  );
}
