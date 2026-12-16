interface CoachAvatarProps {
  size?: number;
}

/**
 * The coach's small mark in the feed: an original, simple shape (a rounded
 * tile with a pawn-like head and a speech notch), drawn in the panel's accent
 * colour. Decorative only.
 */
export function CoachAvatar({ size = 26 }: CoachAvatarProps) {
  return (
    <svg
      className="coach-avatar"
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        className="coach-avatar__tile"
        x="1"
        y="1"
        width="26"
        height="26"
        rx="8"
      />
      <circle className="coach-avatar__head" cx="14" cy="10" r="4.2" />
      <path
        className="coach-avatar__body"
        d="M8.5 21.5c0-3.6 2.5-6.3 5.5-6.3s5.5 2.7 5.5 6.3z"
      />
      <path className="coach-avatar__base" d="M7.5 21.5h13" />
    </svg>
  );
}
