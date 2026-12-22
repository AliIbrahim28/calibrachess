/** Three animated dots shown while the coach is analysing a move. */
export function TypingDots() {
  return (
    <span className="typing-dots" role="status">
      <span className="typing-dots__dot" aria-hidden="true" />
      <span className="typing-dots__dot" aria-hidden="true" />
      <span className="typing-dots__dot" aria-hidden="true" />
      <span className="sr-only">Coach is thinking about your move</span>
    </span>
  );
}
