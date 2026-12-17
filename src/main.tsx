import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/tokens.css';
import './styles/app.css';
import './styles/buttons.css';
import './styles/select.css';
import './styles/play-layout.css';
import './styles/play-panel.css';
import './styles/board-picker.css';
import './styles/shell.css';
import './styles/play-shell.css';
import './styles/puzzles.css';
import './styles/dialogs.css';
import './styles/settings-screen.css';
import App from './App.tsx';

if (
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Non-fatal if service worker registration is blocked
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
