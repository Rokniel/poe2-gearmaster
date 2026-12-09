import React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
  copied: boolean;
}

/**
 * Shows what went wrong, with a way to reload, instead of a blank window when the interface throws
 * while rendering. Errors in event handlers and async code don't reach it (React doesn't route
 * them through error boundaries).
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, copied: false };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('GearMaster crashed while rendering:', error, info.componentStack);
  }

  private details(): string {
    const { error } = this.state;
    if (!error) return '';
    const stack = error.stack ?? '';
    return stack.includes(error.message) ? stack : `${error.name}: ${error.message}\n${stack}`;
  }

  private copyDetails = () => {
    navigator.clipboard.writeText(this.details()).then(
      () => this.setState({ copied: true }),
      () => undefined // the details stay selectable below
    );
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="h-screen w-screen overflow-auto bg-stone-950 p-6 text-stone-200" role="alert">
        <div className="mx-auto max-w-2xl space-y-4">
          <h1 className="text-lg font-semibold text-amber-300">Something went wrong</h1>
          <p className="text-sm text-stone-300">
            GearMaster hit an error while drawing this screen. Your characters, gear and settings are saved; reloading
            usually gets you going again.
          </p>
          <p className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-200">
            {error.message || error.name}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 text-sm font-semibold text-amber-100 hover:bg-amber-400/25"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={this.copyDetails}
              className="rounded-md border border-stone-700 bg-stone-900 px-3 py-1.5 text-sm text-stone-300 hover:border-stone-500"
            >
              {copied ? 'Copied' : 'Copy error details'}
            </button>
          </div>
          <p className="text-xs text-stone-500">
            If it happens again, please report it at github.com/Rokniel/poe2-gearmaster/issues with the error details.
          </p>
          <details className="text-xs text-stone-500">
            <summary className="cursor-pointer select-none">Error details</summary>
            <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-stone-800 bg-stone-900 p-3 font-mono text-[11px] text-stone-400 select-text">
              {this.details()}
            </pre>
          </details>
        </div>
      </div>
    );
  }
}
