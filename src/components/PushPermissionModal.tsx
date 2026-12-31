import {Bell, Calendar, CreditCard, Megaphone, X} from 'lucide-react';
import {useState} from 'react';
import {enableWebPushForUser} from '../lib/pushNotifications';

interface PushPermissionModalProps {
  open: boolean;
  uid: string;
  role: 'client' | 'owner';
  onEnabled: () => void;
  onDismiss: () => void;
  onError: (message: string) => void;
}

export function PushPermissionModal({
  open,
  uid,
  role,
  onEnabled,
  onDismiss,
  onError,
}: PushPermissionModalProps) {
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const reasons =
    role === 'owner'
      ? [
          {
            icon: CreditCard,
            title: 'Payment confirmations',
            desc: 'Get notified when a family taps Paid online or Paid in cash.',
          },
          {
            icon: Calendar,
            title: 'Upcoming classes & registrations',
            desc: 'Quick heads-up before sessions start and when new clients join.',
          },
          {
            icon: Megaphone,
            title: 'Scheduled event alerts',
            desc: 'Stay in sync when your scheduled notices go out to families.',
          },
        ]
      : [
          {
            icon: Calendar,
            title: 'Class reminders',
            desc: 'A gentle alert before your scheduled batch starts so you never miss class.',
          },
          {
            icon: CreditCard,
            title: 'Fee & due-date reminders',
            desc: 'Helpful reminders before the 3rd, plus 4th & 5th late-fee alerts and approvals.',
          },
          {
            icon: Megaphone,
            title: 'Holidays, extra classes & events',
            desc: 'Instant updates when NDF announces a studio holiday, extra session, or event.',
          },
        ];

  const handleAllow = async () => {
    setBusy(true);
    try {
      await enableWebPushForUser(uid);
      onEnabled();
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Could not enable notifications right now.';
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="push-modal-title"
      onClick={busy ? undefined : onDismiss}
    >
      <div
        className="w-full max-w-md rounded-t-[24px] bg-surface p-6 pb-8 sm:rounded-[20px] sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-plum-soft text-plum">
            <Bell className="h-5 w-5" aria-hidden="true" />
          </div>
          <button
            type="button"
            onClick={onDismiss}
            disabled={busy}
            aria-label="Close"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-muted hover:bg-plum-soft"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <h2 id="push-modal-title" className="mt-4 text-[20px] font-bold text-ink">
          Turn on notifications?
        </h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
          We only ask after explaining why. If you allow notifications, your browser will show a
          quick permission popup next so NDF can send you:
        </p>

        <ul className="mt-4 space-y-3">
          {reasons.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.title} className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-canvas text-plum">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-ink">{item.title}</div>
                  <div className="text-[13px] leading-snug text-muted">{item.desc}</div>
                </div>
              </li>
            );
          })}
        </ul>

        <p className="mt-4 text-[12px] text-muted">
          No spam, and you can turn notifications off anytime from your settings.
        </p>

        <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onDismiss}
            disabled={busy}
            className="ndf-btn-ghost w-full sm:w-auto"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={() => void handleAllow()}
            disabled={busy}
            className="ndf-btn-primary w-full sm:w-auto"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Enabling...' : 'Allow notifications'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
