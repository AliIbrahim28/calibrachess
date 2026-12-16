import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { edgeIndex, matchIndex, readOptions, stepIndex } from './selectModel';

/** Matches what callers read from a native select's change event. */
export interface SelectChange {
  target: { value: string };
  currentTarget: { value: string };
}

export interface SelectProps {
  id?: string;
  name?: string;
  value: string | number;
  onChange?: (event: SelectChange) => void;
  disabled?: boolean;
  className?: string;
  title?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  /** Native-style <option> elements. */
  children?: ReactNode;
}

interface MenuPosition {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  above: boolean;
}

const MENU_GAP = 6;
const MENU_MAX = 320;

/**
 * Custom select: a key-style trigger and a listbox menu, replacing native
 * <select>. Takes <option> children and calls onChange with { target: { value } }.
 */
export function Select({
  id,
  name,
  value,
  onChange,
  disabled,
  className,
  title,
  children,
  ...aria
}: SelectProps) {
  const options = useMemo(() => readOptions(children), [children]);
  const current = String(value);
  const selectedIndex = options.findIndex((o) => o.value === current);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const baseId = useId();
  const listId = `${baseId}-list`;

  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - MENU_GAP - 8;
    const aboveSpace = r.top - MENU_GAP - 8;
    const above = below < 160 && aboveSpace > below;
    const maxHeight = Math.max(120, Math.min(MENU_MAX, above ? aboveSpace : below));
    setPos({
      left: Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8),
      top: above ? r.top - MENU_GAP : r.bottom + MENU_GAP,
      width: Math.max(r.width, 180),
      maxHeight,
      above,
    });
  }, []);

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) return;
    place();
    setActive(selectedIndex >= 0 ? selectedIndex : edgeIndex(options, 'first'));
    setOpen(true);
  }, [disabled, options, place, selectedIndex]);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const choose = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option || option.disabled) return;
      if (option.value !== current) {
        onChange?.({ target: { value: option.value }, currentTarget: { value: option.value } });
      }
      close();
    },
    [close, current, onChange, options],
  );

  // Close on outside press, scroll of anything but the menu, or resize.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || listRef.current?.contains(t)) return;
      close(false);
    };
    const onScroll = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) return;
      close(false);
    };
    const onResize = () => close(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [close, open]);

  // Keep the active option in view.
  useLayoutEffect(() => {
    if (!open || active < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const key = e.key;
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (key === 'Tab') {
      close(false);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => stepIndex(options, a < 0 ? -1 : a, key === 'ArrowDown' ? 1 : -1));
    } else if (key === 'Home' || key === 'End') {
      e.preventDefault();
      setActive(edgeIndex(options, key === 'Home' ? 'first' : 'last'));
    } else if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      choose(active);
    } else if (key.length === 1 && /\S/.test(key)) {
      const now = Date.now();
      const text = now - typed.current.at < 700 ? typed.current.text + key : key;
      typed.current = { text, at: now };
      setActive((a) => matchIndex(options, text, text.length > 1 ? a - 1 : a));
    }
  };

  const label = selectedIndex >= 0 ? options[selectedIndex].label : '';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        name={name}
        type="button"
        role="combobox"
        className={`cselect${className ? ` ${className}` : ''}`}
        title={title}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${baseId}-o${active}` : undefined}
        data-value={current}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
        {...aria}
      >
        <span className="cselect__value">{label}</span>
        <svg className="cselect__chev" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open &&
        pos &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            className={`cselect__menu${pos.above ? ' cselect__menu--above' : ''}`}
            aria-labelledby={aria['aria-labelledby']}
            aria-label={aria['aria-labelledby'] ? undefined : aria['aria-label'] ?? label}
            style={{
              left: pos.left,
              top: pos.top,
              minWidth: pos.width,
              maxHeight: pos.maxHeight,
            }}
          >
            {options.map((o, i) => (
              <li
                key={`${o.value}-${i}`}
                id={`${baseId}-o${i}`}
                role="option"
                data-index={i}
                aria-selected={i === selectedIndex}
                aria-disabled={o.disabled || undefined}
                className={`cselect__option${i === active ? ' cselect__option--active' : ''}`}
                onMouseEnter={() => !o.disabled && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
              >
                {o.label}
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
}
