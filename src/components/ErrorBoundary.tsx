import React from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('STARKAR ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09090B] text-neutral-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full border border-neutral-800 bg-[#111114] rounded-2xl p-8 text-center">
            <ShieldAlert className="w-10 h-10 text-[#C9A24B] mx-auto mb-4" />
            <h1 className="font-display text-3xl font-semibold mb-2">Something Interrupted Your Session</h1>
            <p className="text-sm text-neutral-400 mb-6 break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg gold-gradient-bg text-[#09090B] text-sm font-semibold hover:opacity-95 transition-opacity"
            >
              <RefreshCw className="w-4 h-4" />
              Reload STARKAR
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
