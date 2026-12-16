export type ButtonVariant = 'primary' | 'secondary' | 'link' | 'icon' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm' | 'xs';

/** Builds the shared button class list (also used by markup that predates this component). */
export function buttonClassName(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  active = false,
  extra?: string,
): string {
  const parts = ['btn'];
  if (variant !== 'secondary') parts.push(`btn--${variant}`);
  if (size !== 'md') parts.push(`btn--${size}`);
  if (active) parts.push('btn--active');
  if (extra) parts.push(extra);
  return parts.join(' ');
}
