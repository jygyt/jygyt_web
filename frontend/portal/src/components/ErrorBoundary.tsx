import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Portal UI uncaught error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
          <div className="portal-glass-panel w-full max-w-sm rounded-2xl p-6 text-center">
            <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-red-500/15 text-red-300">
              <AlertTriangle className="size-5" />
            </span>
            <h1 className="text-base font-semibold text-white">页面渲染出现异常</h1>
            <p className="mt-1.5 break-words text-xs text-zinc-300">
              {this.state.error.message || '请刷新页面后重试'}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ error: null });
                window.location.reload();
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-medium text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <RefreshCw className="size-3.5" />
              刷新重试
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
