import {Bell, BellOff} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {
  disableWebPushForUser,
  getNotificationPermission,
  getPushSupportStatus,
  isCurrentDeviceRegistered,
  type PushSupportStatus,
} from '../lib/pushNotifications';
import {PushPermissionModal} from './PushPermissionModal';

interface PushSettingsCardProps {
  uid: string;
  role: 'client' | 'owner';
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function PushSettingsCard({uid, role, showToast}: PushSettingsCardProps) {
  const [support, setSupport] = useState<PushSupportStatus>('supported');
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [registered, setRegistered] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const refreshState = useCallback(async () => {
    const [nextSupport, isReg] = await Promise.all([
      getPushSupportStatus(),
      isCurrentDeviceRegistered(uid),
    ]);
    setSupport(nextSupport);
    setPermission(getNotificationPermission());
    setRegistered(isReg);
  }, [uid]);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const handleDisable = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await disableWebPushForUser(uid);
      setRegistered(false);
      showToast('Notifications turned off on this device.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not turn off notifications.';
      setErrorText(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const isEnabledHere = permission === 'granted' && registered;

  return (
    <div className="ndf-card p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-plum-soft text-plum">
            {isEnabledHere ? (
              <Bell className="h-5 w-5" aria-hidden="true" />
            ) : (
              <BellOff className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <h2 className="text-[16px] font-bold text-ink">Phone &amp; browser notifications</h2>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
              {isEnabledHere
                ? 'On for this device. You will get class, holiday, fee, and event alerts.'
                : permission === 'denied'
                  ? 'Blocked in your browser settings. Allow notifications in site settings to enable alerts.'
                  : support === 'ios-needs-install'
                    ? 'On iPhone/iPad, tap Share → Add to Home Screen first to enable web push notifications.'
                    : support === 'missing-vapid'
                      ? 'Web push setup is pending (add VITE_FIREBASE_VAPID_KEY to activate).'
                      : support === 'unsupported'
                        ? 'This browser does not support web push notifications.'
                        : 'Off on this device. Tap below to see why we ask before enabling alerts.'}
            </p>
          </div>
        </div>
      </div>

      {errorText && (
        <p className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg">
          {errorText}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {isEnabledHere ? (
          <button
            type="button"
            onClick={() => void handleDisable()}
            disabled={busy}
            className="ndf-btn-ghost min-h-[42px] px-4 text-[13px]"
          >
            <BellOff className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Turning off...' : 'Turn off on this device'}</span>
          </button>
        ) : support === 'supported' && permission !== 'denied' ? (
          <button
            type="button"
            onClick={() => {
              setErrorText(null);
              setModalOpen(true);
            }}
            className="ndf-btn-primary min-h-[42px] px-4 text-[13px]"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            <span>Turn on notifications</span>
          </button>
        ) : null}
      </div>

      <PushPermissionModal
        open={modalOpen}
        uid={uid}
        role={role}
        onEnabled={() => {
          setModalOpen(false);
          setErrorText(null);
          showToast('Notifications turned on for this device.');
          void refreshState();
        }}
        onDismiss={() => setModalOpen(false)}
        onError={(msg) => {
          setModalOpen(false);
          setErrorText(msg);
          showToast(msg, 'error');
          void refreshState();
        }}
      />
    </div>
  );
}
