import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  /** Changing this key resets the boundary (e.g. when the user switches modules). */
  resetKey?: string;
  compact?: boolean;
}

interface State {
  error: Error | null;
}

/**
 * Catches render-time errors so a single broken module shows a recoverable
 * message instead of unmounting the entire workspace (React has no default UI for this).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[cyberdeck] module crashed:', error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const insecure = typeof window !== 'undefined' && !window.isSecureContext;
    return (
      <div className={this.props.compact ? 'p-4' : 'min-h-[60vh] p-6 flex items-center justify-center'}>
        <div className="max-w-md w-full p-5 rounded-xl border border-[#3B1D22] bg-[#1D1215] text-xs text-[#FECACA] space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-[#FCA5A5]">
            <AlertTriangle className="w-4 h-4" /> This module hit an error
          </div>
          <p className="text-[#9BA8BA] leading-relaxed">
            The rest of Cyberdeck is unaffected. {insecure ? 'This page is not on a secure origin (use http://localhost or HTTPS) — the vault, hashing and clipboard need it. ' : ''}
            You can retry, or reload if the problem persists.
          </p>
          <pre className="p-2 bg-[#06080B] rounded text-[11px] text-[#FCA5A5] whitespace-pre-wrap max-h-32 overflow-auto">{String(this.state.error.message || this.state.error)}</pre>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="px-3 py-1.5 rounded-lg bg-[#22D3EE] text-[#06080B] font-medium inline-flex items-center gap-1.5"
            >
              <RotateCw className="w-3.5 h-3.5" /> Retry
            </button>
            <button type="button" onClick={() => window.location.reload()} className="px-3 py-1.5 rounded-lg bg-[#131922] border border-[#1E2736] text-[#C9D4E0]">
              Reload workspace
            </button>
          </div>
        </div>
      </div>
    );
  }
}
