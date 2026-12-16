import type { Square } from 'chess.js';
import type {
  PositionValidationResult,
  ValidationIssue,
} from '../editor/validate';
import { Icon } from './Icons';

interface ValidationPanelProps {
  validation: PositionValidationResult;
  transientMessage: string | null;
  focusedIssueId: string | null;
  onFocusIssue: (issue: ValidationIssue) => void;
  onApplyFix: (issue: ValidationIssue) => void;
  onHighlightSquares?: (squares: Square[]) => void;
}

export function ValidationPanel({
  validation,
  transientMessage,
  focusedIssueId,
  onFocusIssue,
  onApplyFix,
}: ValidationPanelProps) {
  const errCount = validation.errors.length;
  const isLegalPlayable = validation.isLegal && validation.isPlayable;
  const isLegalTerminal = validation.isLegal && !validation.isPlayable;

  return (
    <section
      id="editor-validation-panel"
      className="validation-panel"
      aria-label="Position legality status"
      aria-live="polite"
    >
      {/* Status header bar (always present — reserved height prevents layout shift) */}
      <div
        id="editor-validation-status"
        className={`validation-status ${
          errCount > 0
            ? 'validation-status--error'
            : isLegalTerminal
              ? 'validation-status--notice'
              : 'validation-status--legal'
        }`}
      >
        <Icon
          name={
            errCount > 0 ? 'alert' : isLegalTerminal ? 'flag' : 'check'
          }
          size={14}
        />
        <span className="validation-status__text">
          {errCount > 0
            ? `${errCount} ${errCount === 1 ? 'problem' : 'problems'} to fix`
            : isLegalTerminal
              ? validation.terminalReason === 'checkmate'
                ? 'Legal position · Checkmate'
                : validation.terminalReason === 'stalemate'
                  ? 'Legal position · Stalemate'
                  : 'Legal position · Draw'
              : 'Legal position'}
        </span>
      </div>

      {/* Reserved transient feedback strip (e.g. blocked rank-1/8 pawn) */}
      {transientMessage && (
        <div
          id="editor-transient-notice"
          className="validation-transient"
          role="status"
        >
          <Icon name="alert" size={12} />
          <span>{transientMessage}</span>
        </div>
      )}

      {/* Issue rows */}
      {validation.issues.length > 0 ? (
        <ul className="validation-issue-list">
          {validation.issues.map((issue) => {
            const isSelected = focusedIssueId === issue.id;
            return (
              <li
                key={issue.id}
                className={`validation-issue validation-issue--${issue.severity} ${
                  isSelected ? 'validation-issue--focused' : ''
                }`}
              >
                <button
                  type="button"
                  className="validation-issue__main"
                  onClick={() => onFocusIssue(issue)}
                  title={
                    issue.squares.length > 0
                      ? `Highlight squares: ${issue.squares.join(', ')}`
                      : undefined
                  }
                >
                  <Icon
                    name={issue.severity === 'error' ? 'alert' : 'compass'}
                    size={13}
                  />
                  <span className="validation-issue__msg">{issue.message}</span>
                </button>
                {issue.fixKind && issue.fixLabel && (
                  <button
                    id={`editor-fix-${issue.code}`}
                    type="button"
                    className="btn btn--xs validation-issue__fix"
                    onClick={() => onApplyFix(issue)}
                  >
                    {issue.fixLabel}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        isLegalPlayable && (
          <p className="validation-ready-note">
            Position is legal and ready to play, analyze, or save.
          </p>
        )
      )}
    </section>
  );
}
