import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let displayMessage = error.message || 'An unexpected interface error occurred.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        displayMessage = `${parsed.error} (Action: ${parsed.operationType || 'request'})`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: displayMessage };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Cashbook boundary caught:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#111317] text-[#111318] dark:text-[#F4F6F9] flex items-center justify-center p-6">
          <div className="cb-chrome-card max-w-md w-full rounded-3xl p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] border border-[#0E8FA8]/20 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="font-display text-xl font-bold text-[#111318] dark:text-white mb-2">
              Something went wrong
            </h2>
            <p className="text-sm text-[#5E6673] dark:text-[#A6B0BE] mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="cb-glacier-btn inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm transition-all whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
