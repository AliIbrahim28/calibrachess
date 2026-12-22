import { Children, Fragment, isValidElement, type ReactNode } from 'react';

export interface SelectOption {
  value: string;
  label: string;
  disabled: boolean;
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

/** Reads native-style <option> children (also inside fragments and arrays). */
export function readOptions(children: ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  const visit = (nodes: ReactNode) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement<{ children?: ReactNode; value?: unknown; disabled?: boolean }>(child)) return;
      if (child.type === Fragment || child.type === 'optgroup') {
        visit(child.props.children);
        return;
      }
      if (child.type !== 'option') return;
      const label = textOf(child.props.children).trim();
      const value = child.props.value === undefined ? label : String(child.props.value);
      out.push({ value, label, disabled: Boolean(child.props.disabled) });
    });
  };
  visit(children);
  return out;
}

/** Next enabled index from `from` in direction `step` (no wrap). */
export function stepIndex(options: SelectOption[], from: number, step: 1 | -1): number {
  let i = from;
  for (;;) {
    const next = i + step;
    if (next < 0 || next >= options.length) return from;
    i = next;
    if (!options[i].disabled) return i;
  }
}

export function edgeIndex(options: SelectOption[], edge: 'first' | 'last'): number {
  const idx = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  if (idx.length === 0) return -1;
  return edge === 'first' ? idx[0] : idx[idx.length - 1];
}

/** Type-ahead: first enabled option after `from` whose label starts with `query`. */
export function matchIndex(options: SelectOption[], query: string, from: number): number {
  const q = query.toLowerCase();
  if (!q) return from;
  const n = options.length;
  for (let k = 1; k <= n; k += 1) {
    const i = (from + k) % n;
    if (!options[i].disabled && options[i].label.toLowerCase().startsWith(q)) return i;
  }
  return from;
}
