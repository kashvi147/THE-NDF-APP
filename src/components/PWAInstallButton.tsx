import {Download, MoreVertical, PlusSquare, Share, X} from 'lucide-react';
import {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'button' | 'card';
  label?: string;
  onInstalled?: () => void;
}

export function PWAInstallButton({
  variant = 'button',
  label = 'Add to Home Screen',
  onInstalled,
}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, isAndroid, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState<'ios' | 'manual' | null>(null);
  const [busy, setBusy] = useState(false);

  // Hide completely when already opened from the home screen
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isIOS) {
      setShowGuide('ios');
      return;
    }
    if (isInstallable) {
      setBusy(true);
      try {
        const result = await install();
        if (result === 'accepted') {
          onInstalled?.();
        }
      } finally {
        setBusy(false);
      }
      return;
    }
    setShowGuide('manual');
  };

  return (
    <>
      {variant === 'card' ? (
        <div className="ndf-card p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-ink">Open NDF like an app</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-muted">
                {isIOS
                  ? 'Add NDF to your iPhone home screen from Safari for quick, full-screen access.'
                  : 'Add NDF to your phone home screen for one-tap access and full-screen view.'}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-plum-soft text-plum">
              <Download className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            disabled={busy}
            className="ndf-btn-secondary mt-4 w-full whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{busy ? 'Opening prompt...' : label}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          disabled={busy}
          className="ndf-btn-secondary w-full whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{busy ? 'Opening prompt...' : label}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuide(null)}
        >
          <div
            className="w-full max-w-md rounded-t-[24px] bg-surface p-6 pb-8 sm:rounded-[20px] sm:pb-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="pwa-guide-title" className="text-[20px] font-bold text-ink">
                {showGuide === 'ios' ? 'Add NDF on iPhone' : 'Add NDF to Home Screen'}
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(null)}
                aria-label="Close instructions"
                className="flex min-h-[44px] min-w-[44px] -mt-2 -mr-2 items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {showGuide === 'ios' ? (
              <ol className="mt-4 space-y-4 text-[15px] leading-relaxed text-ink">
                <li className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[13px] font-bold text-plum">
                    1
                  </span>
                  <span>
                    Make sure this page is open in <strong>Safari</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[13px] font-bold text-plum">
                    2
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    Tap the <strong>Share</strong> button
                    <Share className="inline h-4 w-4 text-plum" aria-hidden="true" />
                    at the bottom of Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[13px] font-bold text-plum">
                    3
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    Scroll down and tap <strong>Add to Home Screen</strong>
                    <PlusSquare className="inline h-4 w-4 text-plum" aria-hidden="true" />
                    , then tap <strong>Add</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-4 text-[15px] leading-relaxed text-ink">
                <li className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[13px] font-bold text-plum">
                    1
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    {isAndroid ? (
                      <>
                        Open the browser menu
                        <MoreVertical className="inline h-4 w-4 text-plum" aria-hidden="true" />
                        in Chrome.
                      </>
                    ) : (
                      <>Open your browser menu or look for the install icon in the address bar.</>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[13px] font-bold text-plum">
                    2
                  </span>
                  <span>
                    Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[13px] font-bold text-plum">
                    3
                  </span>
                  <span>Open NDF anytime from your home screen.</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(null)}
              className="ndf-btn-primary mt-6 w-full"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
