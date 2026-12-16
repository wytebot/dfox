import React from 'react';

/**
 * Last line of defence. Without it, one render error (or a lazy screen chunk that no longer exists after a deploy)
 * leaves a blank white screen with no way out. This shows a recovery card instead.
 * Errors thrown inside async handlers (exports, recording) do not reach React and are handled by their own toasts.
 */
type State = { error: Error | null };
const RELOAD_KEY = 'dfox-chunk-reload-at';

function isChunkError(e: Error): boolean {
  return /Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(`${e.name} ${e.message}`);
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Onion screen error', error, info.componentStack);
  }

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    if (isChunkError(error)) {
      // A new version was deployed while this page was open, so an old page asked for a file that no longer exists.
      // Reload once. The time guard stops a broken build from reloading forever.
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
        if (Date.now() - last > 60_000) {
          sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
          window.location.reload();
          return null;
        }
      } catch {
        // sessionStorage unavailable: fall through to the recovery card
      }
    }

    return (
      <div role="alert" style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, textAlign: 'center', background: '#0b0d12', color: '#e6e9ef', fontFamily: 'system-ui, sans-serif' }}>
        <b style={{ fontSize: 18 }}>Something went wrong</b>
        <p style={{ maxWidth: 340, margin: 0, fontSize: 14, lineHeight: 1.5, color: '#9aa3b2' }}>
          Onion hit an unexpected problem. Projects you saved stay on this device. Changes made since your last save may be lost.
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" onClick={() => this.setState({ error: null })} style={{ padding: '10px 18px', borderRadius: 10, border: '1px solid #292e38', background: '#2f1932', color: '#fff', fontSize: 14 }}>Try again</button>
          <button type="button" onClick={() => window.location.reload()} style={{ padding: '10px 18px', borderRadius: 10, border: '1px solid #292e38', background: '#090a0d', color: '#d7dce5', fontSize: 14 }}>Reload app</button>
        </div>
      </div>
    );
  }
}
