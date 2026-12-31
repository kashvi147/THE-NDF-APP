import {Component, type ErrorInfo, type ReactNode} from 'react';
import {formatReadableError} from '../lib/firebase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {hasError: false, message: ''};

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: formatReadableError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled app error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
          <div className="ndf-card w-full max-w-md p-6 text-center">
            <img
              src="/logo-plum.png"
              alt="NDF logo"
              className="mx-auto h-10 w-auto object-contain"
            />
            <h1 className="mt-5 text-[22px] font-bold text-ink">Something went wrong</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">
              {this.state.message || 'Please reload the app and try again.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ndf-btn-primary mt-6 w-full"
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
