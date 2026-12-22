import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isLoadError, reloadOnceForUpdate } from '../../app/loadError';
import { Button } from '../ui/Button';

interface ScreenBoundaryProps {
  children: ReactNode;
  /** Shows "Back to Home" when given. */
  onGoHome?: () => void;
}

/**
 * Keeps a problem on one screen from taking the whole app down with it. The
 * usual cause is a new version going live while a tab is open: the old tab's
 * screen files are gone, and one reload fetches the new ones.
 */
export class ScreenBoundary extends Component<ScreenBoundaryProps, { error: unknown }> {
  state = { error: null as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('Unknown error') };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo) {
    if (isLoadError(error)) reloadOnceForUpdate();
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    const { onGoHome } = this.props;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const failedToLoad = isLoadError(error);
    return (
      <div className="screen-error" role="alert">
        <h2 className="screen-error__title">
          {failedToLoad ? "This screen didn't load." : 'Something broke on this screen.'}
        </h2>
        <p className="screen-error__text">
          {failedToLoad && offline
            ? "You're offline, and this screen isn't saved on this device yet."
            : 'Your games and settings are safe. Reloading usually fixes it.'}
        </p>
        <div className="screen-error__actions">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload
          </Button>
          {onGoHome && <Button onClick={onGoHome}>Back to Home</Button>}
        </div>
      </div>
    );
  }
}
