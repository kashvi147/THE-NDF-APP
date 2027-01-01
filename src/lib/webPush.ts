import {deleteDoc, doc, serverTimestamp, setDoc} from 'firebase/firestore';
import {auth, db, handleFirestoreError, OperationType} from './firebase';

export type DevicePlatform = 'android' | 'ios' | 'web';

export function detectPlatform(): DevicePlatform {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'web';
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function endpointToDeviceId(endpoint: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(endpoint);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashHex = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `wp_${hashHex.slice(0, 32)}`;
  }
  // Safe fallback for environments without SubtleCrypto
  let hash = 0;
  for (let i = 0; i < endpoint.length; i += 1) {
    hash = (hash * 31 + endpoint.charCodeAt(i)) | 0;
  }
  return `wp_${Math.abs(hash).toString(36)}`;
}

async function getReadyServiceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing && existing.active) return existing;
  return navigator.serviceWorker.ready;
}

export interface PublicVapidResponse {
  configured: boolean;
  valid?: boolean;
  publicKey: string | null;
  issue?: string;
}

export async function fetchPublicVapidKey(): Promise<PublicVapidResponse> {
  const res = await fetch('/api/push/public-key');
  if (!res.ok) {
    throw new Error('Could not reach notification server.');
  }
  return (await res.json()) as PublicVapidResponse;
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function enableWebPush(uid: string): Promise<void> {
  if (!isWebPushSupported()) {
    throw new Error('Push notifications are not supported on this browser.');
  }

  const {configured, valid, publicKey, issue} = await fetchPublicVapidKey();
  if (!configured || !publicKey) {
    throw new Error(
      'Push notifications are not configured on the server yet. Please add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT to Secrets.',
    );
  }
  if (valid === false) {
    throw new Error(issue || 'Server VAPID keys are invalid.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error('Notifications are blocked in your browser settings.');
  }

  const desiredKey = urlBase64ToUint8Array(publicKey);
  const reg = await getReadyServiceWorker();
  let subscription = await reg.pushManager.getSubscription();
  if (subscription?.options?.applicationServerKey) {
    const existingBytes = new Uint8Array(subscription.options.applicationServerKey);
    const matches =
      existingBytes.length === desiredKey.length &&
      existingBytes.every((b, i) => b === desiredKey[i]);
    if (!matches) {
      await subscription.unsubscribe().catch(() => false);
      subscription = null;
    }
  }
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: desiredKey,
    });
  }

  const json = subscription.toJSON();
  const endpoint = json.endpoint || subscription.endpoint;
  const p256dh = json.keys?.p256dh || '';
  const authKey = json.keys?.auth || '';
  if (!endpoint || !p256dh || !authKey) {
    throw new Error('Browser did not return a complete push subscription.');
  }

  const deviceId = await endpointToDeviceId(endpoint);
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'devices', deviceId), {
      endpoint,
      p256dh,
      auth: authKey,
      platform: detectPlatform(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function disableWebPush(uid: string): Promise<void> {
  const subscription = await getActivePushSubscription();
  if (!subscription) return;

  const deviceId = await endpointToDeviceId(subscription.endpoint);
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await subscription.unsubscribe();
}

export interface PushSendResult {
  sent: number;
  failed: number;
  expired: number;
  errors?: string[];
  total?: number;
  recipients?: number;
  devices?: number;
  matched?: number;
  classReminders?: number;
  holidayReminders?: number;
  extraReminders?: number;
}

async function callOwnerPushApi(
  url: string,
  body: Record<string, unknown>,
): Promise<PushSendResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again.');
  }
  const idToken = await currentUser.getIdToken();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as PushSendResult & {error?: string};
  if (!res.ok) {
    throw new Error(data.error || 'Could not send push notification.');
  }
  return data;
}

export function sendTestPushNotification(): Promise<PushSendResult> {
  return callOwnerPushApi('/api/push/test', {});
}

export type PushEventPayload =
  | {kind: 'holiday'; holidayId: string}
  | {kind: 'extra'; extraId: string}
  | {kind: 'announcement'; announcementId: string}
  | {kind: 'approval'; clientUid: string}
  | {kind: 'class_reminders'; windowMinutes?: number; minMinutes?: number}
  | {kind: 'late_fee'; feeId: string}
  | {kind: 'fee_reminders'; month: string};

export function sendPushEvent(payload: PushEventPayload): Promise<PushSendResult> {
  return callOwnerPushApi('/api/push/send-event', payload);
}
