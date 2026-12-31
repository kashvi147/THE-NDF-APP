import {initializeApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isPermissionDenied(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.toLowerCase().includes('permission') ||
    msg.toLowerCase().includes('insufficient')
  );
}

export function formatReadableError(error: unknown): string {
  if (!error) return 'Something went wrong. Please try again.';
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed.error && parsed.error.toLowerCase().includes('quota')) {
      return 'Daily database limit reached. Please try again later.';
    }
    if (parsed.error && parsed.error.toLowerCase().includes('offline')) {
      return 'You appear to be offline. Please check your connection and try again.';
    }
    if (parsed.error && parsed.error.toLowerCase().includes('permission')) {
      return 'You do not have permission to perform this action.';
    }
  } catch {
    // Plain error string
  }
  if (raw.toLowerCase().includes('quota')) {
    return 'Daily database limit reached. Please try again later.';
  }
  if (raw.toLowerCase().includes('popup-closed-by-user')) {
    return 'Sign-in was cancelled. Tap Continue with Google when you are ready.';
  }
  if (raw.toLowerCase().includes('popup-blocked')) {
    return 'Sign-in window was blocked by the browser. Please allow popups and try again.';
  }
  if (raw.toLowerCase().includes('network-request-failed') || raw.toLowerCase().includes('offline')) {
    return 'You appear to be offline. Please check your internet connection.';
  }
  return 'Something went wrong. Please try again.';
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
