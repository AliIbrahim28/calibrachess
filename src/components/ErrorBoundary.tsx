import { Component, type ErrorInfo, type ReactNode } from 'react';
import { exportAllDataToFile } from '../data/exportImport';
import { Icon } from './Icons';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  exportedNotice: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, exportedNotice: false };
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Recovery UI handles crash gracefully without blanking the screen
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleExport = () => {
    try {
      exportAllDataToFile();
      this.setState({ exportedNotice: true });
    } catch {
      // Ignore export errors inside recovery UI
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="crash-screen" role="alert">
        <div className="crash-card">
          <div className="crash-card__icon" aria-hidden="true">
            <Icon name="alert" size={20} />
          </div>
          <h1 className="crash-card__title">Something went wrong</h1>
          <p className="crash-card__text">
            calibrachess ran into an unexpected error. Your saved games and
            settings are safe in browser storage.
          </p>

          <div className="crash-card__actions">
            <button
              type="button"
              className="btn btn--accent btn--sm"
              onClick={this.handleReload}
            >
              <Icon name="replay" size={14} />
              <span>Reload app</span>
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={this.handleExport}
            >
              <Icon name="download" size={14} />
              <span>Export my data</span>
            </button>
          </div>

          {this.state.exportedNotice && (
            <p className="crash-card__note" role="status">
              Backup file downloaded (API keys excluded).
            </p>
          )}
        </div>
      </div>
    );
  }
}
