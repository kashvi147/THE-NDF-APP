import {Check, Copy, Shield, X} from 'lucide-react';
import {useState} from 'react';
import firebaseConfig from '../../firebase-applet-config.json';

interface OwnerSetupGuideModalProps {
  open: boolean;
  uid: string;
  email: string;
  onClose: () => void;
  onCheckAccess?: () => Promise<void>;
}

export function OwnerSetupGuideModal({
  open,
  uid,
  email,
  onClose,
  onCheckAccess,
}: OwnerSetupGuideModalProps) {
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);

  if (!open) return null;

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in some browsers
    }
  };

  const handleCheck = async () => {
    if (!onCheckAccess) return;
    setChecking(true);
    try {
      await onCheckAccess();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-guide-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-plum-soft text-plum">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 id="owner-guide-title" className="text-[19px] font-bold text-ink">
              Studio owner sign-in &amp; setup
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-[14px] leading-relaxed text-ink">
          <p className="text-muted">
            The studio owner uses the exact same <strong>Continue with Google</strong> button as
            clients. For security, owner access is turned on once from the Firebase Console—never
            from a public button in the app.
          </p>

          <div className="rounded-[14px] border border-line bg-canvas p-4 space-y-2">
            <div className="text-[12px] font-semibold text-muted">Your signed-in account</div>
            <div className="text-[14px] font-semibold text-ink break-all">{email || 'Google account'}</div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <code className="min-w-0 truncate rounded bg-surface px-2 py-1 text-[12px] text-ink border border-line">
                {uid}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyUid()}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[10px] bg-plum-soft px-3 text-[12px] font-semibold text-plum"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy ID'}</span>
              </button>
            </div>
          </div>

          <ol className="space-y-3">
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[12px] font-bold text-plum">
                1
              </span>
              <span>Complete registration once (or create the document below manually).</span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[12px] font-bold text-plum">
                2
              </span>
              <span>
                Open Firebase Console → project <strong>{firebaseConfig.projectId}</strong> →
                Firestore database <strong>{firebaseConfig.firestoreDatabaseId}</strong> →{' '}
                <strong>users</strong> → your document ID above.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[12px] font-bold text-plum">
                3
              </span>
              <span>
                Set <strong>role</strong> to <code>owner</code> and <strong>status</strong> to{' '}
                <code>approved</code>, then tap Save.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-plum-soft text-[12px] font-bold text-plum">
                4
              </span>
              <span>
                Return here and tap <strong>Check owner access</strong>. On the Owner Home screen,
                tap <strong>Load starting data</strong> once to add the 10 batches, Rules, Terms,
                and settings.
              </span>
            </li>
          </ol>
        </div>

        <div className="flex flex-col gap-2.5 border-t border-line p-4 pb-6 sm:flex-row sm:justify-end sm:pb-4">
          {onCheckAccess && (
            <button
              type="button"
              onClick={() => void handleCheck()}
              disabled={checking}
              className="ndf-btn-primary w-full sm:w-auto"
            >
              {checking ? 'Checking...' : 'Check owner access'}
            </button>
          )}
          <button type="button" onClick={onClose} className="ndf-btn-ghost w-full sm:w-auto">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
