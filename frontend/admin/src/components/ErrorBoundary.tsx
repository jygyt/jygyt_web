import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
    console.error('Admin UI uncaught error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-sm">
            <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="size-5" />
            </span>
            <h1 className="text-base font-semibold">控制台页面渲染异常</h1>
            <p className="mt-1.5 break-words text-xs text-muted-foreground">
              {this.state.error.message || '发生了未预期的客户端错误'}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <Button
                size="sm"
                onClick={() => {
                  this.setState({ error: null });
                  window.location.reload();
                }}
              >
                <RefreshCw className="size-3.5" />
                刷新重试
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
