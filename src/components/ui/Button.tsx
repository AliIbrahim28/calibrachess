import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

import { buttonClassName, type ButtonSize, type ButtonVariant } from './buttonClass';

export type { ButtonSize, ButtonVariant };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary = the --ivory key, secondary = plain key, link = text link, icon = square key. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows the key held down (a toggle that is on). */
  active?: boolean;
  /** Keyboard shortcut chip shown after the label, e.g. "H". */
  kbd?: string;
  children?: ReactNode;
}

/** The one button used across the app: a physical key that presses down. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', active = false, kbd, className, type, children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={buttonClassName(variant, size, active, className)}
      aria-pressed={active ? true : rest['aria-pressed']}
      {...rest}
    >
      {children}
      {kbd && <kbd className="btn__kbd">{kbd}</kbd>}
    </button>
  );
});
