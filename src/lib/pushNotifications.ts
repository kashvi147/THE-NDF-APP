import {
  deleteDoc,
  doc,
  getDocs,
  collection,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported as isMessagingSupported,
  onMessage,
  type Messaging,
} from 'firebase/messaging';
import {app, db, handleFirestoreError, OperationType} from './firebase';

const VAPID_KEY = (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined)?.trim() || '';
const DEVICE_ID_STORAGE_KEY = 'ndf_push_device_id';
const PROMPT_DISMISSED_KEY = 'ndf_push_prompt_dismissed';
const PUSH_SW_PATH = '/firebase-messaging-sw.js';
const PUSH_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

export type PushSupportStatus =
  | 'supported'
  | 'unsupported'
  | 'ios-needs-install'
  | 'missing-vapid';

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & {standalone?: boolean}).standalone === true
  );
}

export function detectPushPlatform(): 'android' | 'ios' | 'web' {
  if (typeof navigator === 'undefined') return 'web';
  if (isIOSDevice()) return 'ios';
  if (/Android/i.test(navigator.userAgent)) return 'android';
  return 'web';
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'web_default';
  const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (existing && /^[a-zA-Z0-9_\-]{1,64}$/.test(existing)) {
    return existing;
  }
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const nextId = `web_${rand}`;
  window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, nextId);
  return nextId;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function wasPushPromptDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(PROMPT_DISMISSED_KEY) === '1';
}

export function dismissPushPrompt(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(PROMPT_DISMISSED_KEY, '1');
}

export async function getPushSupportStatus(): Promise<PushSupportStatus> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIOSDevice() && !isStandalonePWA()) return 'ios-needs-install';
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'unsupported';
  }
  try {
    const supported = await isMessagingSupported();
    if (!supported) return 'unsupported';
  } catch {
    return 'unsupported';
  }
  if (!VAPID_KEY) return 'missing-vapid';
  return 'supported';
}

async function getMessagingInstance(): Promise<Messaging | null> {
  const supported = await isMessagingSupported();
  if (!supported) return null;
  return getMessaging(app);
}

/**
 * Call ONLY after the user taps "Allow notifications" inside the explanation modal.
 */
export async function enableWebPushForUser(uid: string): Promise<string> {
  const support = await getPushSupportStatus();
  if (support === 'ios-needs-install') {
    throw new Error('On iPhone or iPad, add NDF to your Home Screen first to turn on notifications.');
  }
  if (support === 'unsupported') {
    throw new Error('This browser does not support web push notifications.');
  }
  if (support === 'missing-vapid') {
    throw new Error(
      'Web push is not configured yet (missing VITE_FIREBASE_VAPID_KEY). Complete the manual setup steps first.',
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked in your browser settings. You can allow them anytime from site settings.'
        : 'Notification permission was not granted.',
    );
  }

  const registration = await navigator.serviceWorker.register(PUSH_SW_PATH, {
    scope: PUSH_SW_SCOPE,
  });
  await navigator.serviceWorker.ready;

  const messaging = await getMessagingInstance();
  if (!messaging) {
    throw new Error('Firebase Messaging is not supported in this browser.');
  }

  const fcmToken = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  });

  if (!fcmToken) {
    throw new Error('Could not obtain a push notification token. Please try again.');
  }

  const deviceId = getOrCreateDeviceId();
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'devices', deviceId), {
      fcmToken: fcmToken.slice(0, 512),
      platform: detectPushPlatform(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return deviceId;
}

export async function disableWebPushForUser(uid: string): Promise<void> {
  try {
    const supported = await isMessagingSupported();
    if (supported) {
      const messaging = getMessaging(app);
      await deleteToken(messaging).catch(() => {
        // Ignore if no token was active
      });
    }
  } catch {
    // Non-fatal
  }

  const deviceId = getOrCreateDeviceId();
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function isCurrentDeviceRegistered(uid: string): Promise<boolean> {
  const path = `users/${uid}/devices`;
  try {
    const deviceId = getOrCreateDeviceId();
    const snap = await getDocs(query(collection(db, 'users', uid, 'devices'), limit(20)));
    return snap.docs.some((d) => d.id === deviceId);
  } catch {
    return false;
  }
}

export async function subscribeForegroundPush(
  onReceive: (title: string, body: string) => void,
): Promise<() => void> {
  try {
    const supported = await isMessagingSupported();
    if (!supported) return () => {};
    const messaging = getMessaging(app);
    return onMessage(messaging, (payload) => {
      const title = payload.notification?.title || payload.data?.title || 'NDF';
      const body = payload.notification?.body || payload.data?.body || payload.data?.message || '';
      onReceive(title, body);
    });
  } catch {
    return () => {};
  }
}
