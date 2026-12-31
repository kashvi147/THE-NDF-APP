import {LogOut, RefreshCw, X} from 'lucide-react';
import {useState} from 'react';
import {PWAInstallButton} from './PWAInstallButton';

interface SignInScreenProps {
  onSignIn: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

export function SignInScreen({onSignIn, loading, error}: SignInScreenProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-10">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-20 w-28 items-center justify-center rounded-[22px] bg-plum px-5">
            <img
              src="/logo-white.png"
              alt="Neha Dance and Fitness logo"
              className="h-9 w-auto object-contain"
            />
          </div>

          <h1 className="mt-7 text-[26px] font-bold tracking-tight text-ink text-balance">
            Neha Dance and Fitness
          </h1>
          <p className="mt-2.5 max-w-xs text-[15px] leading-relaxed text-muted">
            Your classes, calendar, fees, and studio notices in one calm place.
          </p>
        </div>

        <div className="ndf-card mt-8 p-6">
          <button
            type="button"
            onClick={() => void onSignIn()}
            disabled={loading}
            className="ndf-btn-primary w-full"
          >
            {loading ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.18v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
            )}
            <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          {error && (
            <p className="mt-4 rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg">
              {error}
            </p>
          )}

          <p className="mt-4 text-center text-[13px] leading-relaxed text-muted">
            Clients sign in with Google to register. The studio owner signs in here with the same
            button.
          </p>
        </div>

        <div className="mt-5">
          <PWAInstallButton variant="card" />
        </div>
      </main>
    </div>
  );
}

interface PendingHeaderProps {
  onSignOut: () => void;
}

export function MinimalAuthHeader({onSignOut}: PendingHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-md pt-safe">
      <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-5">
        <img src="/logo-plum.png" alt="NDF" className="h-6 w-auto object-contain" />
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 text-[14px] font-semibold text-muted hover:bg-plum-soft hover:text-plum"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </header>
  );
}

interface TextSheetProps {
  open: boolean;
  title: string;
  version: number;
  text: string;
  onClose: () => void;
}

export function TextSheet({open, title, version, text, onClose}: TextSheetProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="text-sheet-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h2 id="text-sheet-title" className="text-[19px] font-bold text-ink">
              {title}
            </h2>
            <p className="text-[13px] text-muted">Version {version}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 text-[15px] leading-relaxed whitespace-pre-line text-ink">
          {text}
        </div>
        <div className="border-t border-line p-4 pb-6 sm:pb-4">
          <button type="button" onClick={onClose} className="ndf-btn-primary w-full">
            Done reading
          </button>
        </div>
      </div>
    </div>
  );
}
