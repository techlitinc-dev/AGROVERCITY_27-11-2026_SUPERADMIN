import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled UI error:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
          <div className="card max-w-md p-6 text-center">
            <h1 className="text-lg font-extrabold text-slate-900">Something went wrong on this page</h1>
            <p className="mt-2 text-sm text-slate-500">
              The page hit an unexpected error instead of loading. You can reload it or return to the dashboard.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button type="button" onClick={() => window.location.reload()} className="btn-primary !px-4 !py-2 text-xs">
                Reload page
              </button>
              <a href="/" className="btn-ghost !py-2 text-xs">Go to Dashboard</a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
