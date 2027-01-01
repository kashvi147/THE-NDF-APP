import {Bell, BellOff, Clock, Send} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {
  disableWebPush,
  enableWebPush,
  fetchPublicVapidKey,
  getActivePushSubscription,
  getNotificationPermission,
  isWebPushSupported,
  sendPushEvent,
  sendTestPushNotification,
} from '../lib/webPush';

interface PushNotificationsCardProps {
  uid: string;
  role: 'client' | 'owner';
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function PushNotificationsCard({uid, role, showToast}: PushNotificationsCardProps) {
  const [supported] = useState(() => isWebPushSupported());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission(),
  );
  const [subscribed, setSubscribed] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [serverIssue, setServerIssue] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sendingClassRem, setSendingClassRem] = useState(false);

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    try {
      setPermission(getNotificationPermission());
      const [sub, serverCfg] = await Promise.all([
        getActivePushSubscription(),
        fetchPublicVapidKey().catch(() => ({
          configured: false,
          valid: false,
          publicKey: null,
          issue: undefined,
        })),
      ]);
      setSubscribed(Boolean(sub));
      setConfigured(serverCfg.configured);
      setServerIssue(serverCfg.valid === false ? serverCfg.issue || null : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleEnable = async () => {
    setBusy(true);
    try {
      await enableWebPush(uid);
      setSubscribed(true);
      setPermission(getNotificationPermission());
      showToast('Notifications enabled on this device.');
    } catch (error) {
      setPermission(getNotificationPermission());
      showToast(error instanceof Error ? error.message : 'Could not enable notifications.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    try {
      await disableWebPush(uid);
      setSubscribed(false);
      showToast('Notifications turned off on this device.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not turn off notifications.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setLastError(null);
    try {
      const result = await sendTestPushNotification();
      if (result.sent > 0) {
        showToast(
          `Test notification sent to ${result.sent} ${result.sent === 1 ? 'device' : 'devices'}.`,
        );
      } else {
        const detail =
          result.errors?.[0] ||
          'Could not deliver the test notification. Try turning notifications off and back on.';
        setLastError(detail);
        showToast(detail, 'error');
      }
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : 'Failed to send test notification.';
      setLastError(detail);
      showToast(detail, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleSendClassReminders = async () => {
    setSendingClassRem(true);
    setLastError(null);
    try {
      const result = await sendPushEvent({kind: 'class_reminders', windowMinutes: 60});
      if ((result.matched ?? 0) === 0) {
        showToast('No regular classes, extra classes, or holidays starting in the next 60 minutes.');
      } else if (result.sent > 0) {
        const parts: string[] = [];
        if ((result.classReminders ?? 0) > 0) parts.push(`${result.classReminders} class`);
        if ((result.holidayReminders ?? 0) > 0) parts.push(`${result.holidayReminders} holiday`);
        if ((result.extraReminders ?? 0) > 0) parts.push(`${result.extraReminders} extra`);
        showToast(
          `Sent ${result.sent} push ${result.sent === 1 ? 'alert' : 'alerts'}${parts.length ? ` (${parts.join(' · ')})` : ''}.`,
        );
      } else if (result.errors?.[0]) {
        setLastError(result.errors[0]);
        showToast(result.errors[0], 'error');
      } else {
        showToast('No subscribed devices found for classes starting in the next 60 minutes.');
      }
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : 'Failed to send class reminders.';
      setLastError(detail);
      showToast(detail, 'error');
    } finally {
      setSendingClassRem(false);
    }
  };

  return (
    <div className="ndf-card p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-plum-soft text-plum">
          {subscribed ? (
            <Bell className="h-5 w-5" aria-hidden="true" />
          ) : (
            <BellOff className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-bold text-ink">Push notifications</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
            {!supported
              ? 'This browser does not support Web Push notifications. You will still see all updates inside the app.'
              : permission === 'denied'
                ? 'Notifications are blocked in your browser settings. Allow notifications for this site to receive alerts.'
                : subscribed
                  ? role === 'owner'
                    ? 'Enabled on this device. Send yourself a test notification below to verify delivery.'
                    : "You're all set — 30-min class reminders, holidays, extra classes, and fee updates come right here."
                  : role === 'owner'
                    ? 'Turn on notifications on this device to receive and test studio alerts.'
                    : "Never miss a class! Allow notifications for timely class reminders, holidays, extra classes, and fee updates."}
          </p>
          {!loading && configured === false && (
            <p className="mt-2 rounded-[10px] bg-pending-bg px-3 py-2 text-[12px] font-medium text-pending-fg">
              Server push keys are not set yet. Add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and
              VAPID_SUBJECT to Secrets and restart the server.
            </p>
          )}
          {!loading && serverIssue && (
            <p className="mt-2 rounded-[10px] bg-late-bg px-3 py-2 text-[12px] font-medium text-late-fg">
              {serverIssue}
            </p>
          )}
          {lastError && !serverIssue && (
            <p className="mt-2 rounded-[10px] bg-late-bg px-3 py-2 text-[12px] font-medium text-late-fg">
              {lastError}
            </p>
          )}
        </div>
      </div>

      {supported && permission !== 'denied' && (
        <div className="flex flex-wrap gap-2.5">
          {subscribed ? (
            <button
              type="button"
              onClick={() => void handleDisable()}
              disabled={busy || testing}
              className="ndf-btn-ghost min-h-[42px] px-4 text-[13px]"
            >
              <BellOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{busy ? 'Turning off...' : 'Turn off'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleEnable()}
              disabled={busy || loading}
              className="ndf-btn-primary min-h-[42px] px-4 text-[13px]"
            >
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{busy ? 'Enabling...' : 'Enable notifications'}</span>
            </button>
          )}

          {role === 'owner' && (
            <>
              <button
                type="button"
                onClick={() => void handleSendTest()}
                disabled={testing || busy || loading || sendingClassRem}
                className="ndf-btn-secondary min-h-[42px] px-4 text-[13px]"
              >
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{testing ? 'Sending...' : 'Send test notification'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSendClassReminders()}
                disabled={sendingClassRem || testing || busy || loading}
                className="ndf-btn-secondary min-h-[42px] px-4 text-[13px]"
              >
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{sendingClassRem ? 'Checking...' : 'Send 30-min reminders'}</span>
              </button>
            </>
          )}
        </div>
      )}

      {role === 'owner' && (
        <p className="border-t border-line pt-3 text-[12px] leading-relaxed text-muted">
          Holidays, extra classes, fee reminders, and live events send push alerts immediately.
          30-minute class/holiday reminders, month-end/1st–5th fee reminders, and scheduled events
          also trigger automatically while this app is open.
        </p>
      )}
    </div>
  );
}
