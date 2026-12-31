import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {BatchRecord, ContentDoc, Relation, StudentRecord, UserProfile} from '../types';
import {
  buildStartingBatches,
  DEFAULT_RULES_TEXT,
  DEFAULT_SETTINGS,
  DEFAULT_TERMS_TEXT,
} from './constants';
import {db, handleFirestoreError, OperationType} from './firebase';
import {getTodayIST} from './helpers';

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return {uid: snap.id, ...(snap.data() as Omit<UserProfile, 'uid'>)};
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchBatches(): Promise<BatchRecord[]> {
  const path = 'batches';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<BatchRecord, 'id'>)}))
      .sort((a, b) => {
        if (a.group !== b.group) return a.group === 'adult' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchContentDoc(id: 'rules' | 'terms'): Promise<ContentDoc | null> {
  const path = `content/${id}`;
  try {
    const snap = await getDoc(doc(db, 'content', id));
    if (!snap.exists()) return null;
    return {id, ...(snap.data() as Omit<ContentDoc, 'id'>)};
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchMyStudents(uid: string): Promise<StudentRecord[]> {
  const path = 'students';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>)}))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllUsersForOwner(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({uid: d.id, ...(d.data() as Omit<UserProfile, 'uid'>)}))
      .sort((a, b) => {
        const at = a.createdAt?.toMillis?.() ?? 0;
        const bt = b.createdAt?.toMillis?.() ?? 0;
        return bt - at;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllStudentsForOwner(): Promise<StudentRecord[]> {
  const path = 'students';
  try {
    const q = query(collection(db, path), limit(300));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>)}))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface RegistrationPayload {
  uid: string;
  email: string;
  name: string;
  countryCode: string;
  phone: string;
  termsVersion: number;
  studentName: string;
  relation: Relation;
  birthday: string;
  batchIds: string[];
  existingStudentId?: string;
}

export async function submitRegistration(payload: RegistrationPayload): Promise<void> {
  const path = `users/${payload.uid}`;
  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', payload.uid);
    batch.set(userRef, {
      name: payload.name.trim(),
      countryCode: payload.countryCode,
      phone: payload.phone,
      email: payload.email,
      role: 'client',
      status: 'pending',
      guardianConsent: true,
      termsVersion: payload.termsVersion,
      termsAcceptedAt: serverTimestamp(),
      rulesVersionAccepted: null,
      welcomeShown: false,
      approvedGreetingShown: false,
      rejectionReason: null,
      createdAt: serverTimestamp(),
    });

    const studentRef = doc(collection(db, 'students'));
    batch.set(studentRef, {
      userId: payload.uid,
      name: payload.studentName.trim(),
      relation: payload.relation,
      birthday: payload.birthday,
      batchIds: payload.batchIds,
      active: true,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resubmitRegistration(payload: RegistrationPayload): Promise<void> {
  const path = `users/${payload.uid}`;
  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', payload.uid);
    batch.update(userRef, {
      name: payload.name.trim(),
      countryCode: payload.countryCode,
      phone: payload.phone,
      termsVersion: payload.termsVersion,
      termsAcceptedAt: serverTimestamp(),
      guardianConsent: true,
      status: 'pending',
      rejectionReason: null,
    });

    if (payload.existingStudentId) {
      const studentRef = doc(db, 'students', payload.existingStudentId);
      batch.update(studentRef, {
        name: payload.studentName.trim(),
        relation: payload.relation,
        birthday: payload.birthday,
        batchIds: payload.batchIds,
        active: true,
      });
    } else {
      const studentRef = doc(collection(db, 'students'));
      batch.set(studentRef, {
        userId: payload.uid,
        name: payload.studentName.trim(),
        relation: payload.relation,
        birthday: payload.birthday,
        batchIds: payload.batchIds,
        active: true,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markWelcomeShown(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {welcomeShown: true});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markApprovedGreetingShown(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {approvedGreetingShown: true});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function acknowledgeRules(uid: string, version: number): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {rulesVersionAccepted: version});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateMyProfile(
  uid: string,
  name: string,
  countryCode: string,
  phone: string,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      name: name.trim(),
      countryCode,
      phone,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addStudent(
  userId: string,
  data: {name: string; relation: Relation; birthday: string; batchIds: string[]},
): Promise<void> {
  const path = 'students';
  try {
    const ref = doc(collection(db, path));
    await setDoc(ref, {
      userId,
      name: data.name.trim(),
      relation: data.relation,
      birthday: data.birthday,
      batchIds: data.batchIds,
      active: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudent(
  studentId: string,
  data: {name: string; relation: Relation; birthday: string; batchIds: string[]; active?: boolean},
): Promise<void> {
  const path = `students/${studentId}`;
  try {
    const payload: Record<string, unknown> = {
      name: data.name.trim(),
      relation: data.relation,
      birthday: data.birthday,
      batchIds: data.batchIds,
    };
    if (typeof data.active === 'boolean') {
      payload.active = data.active;
    }
    await updateDoc(doc(db, 'students', studentId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function softRemoveStudent(studentId: string): Promise<void> {
  const path = `students/${studentId}`;
  try {
    await updateDoc(doc(db, 'students', studentId), {active: false});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveUser(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      status: 'approved',
      rejectionReason: null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectUser(uid: string, reason: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      status: 'rejected',
      rejectionReason: reason.trim() ? reason.trim().slice(0, 300) : null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveContentDoc(
  id: 'rules' | 'terms',
  text: string,
  nextVersion: number,
): Promise<void> {
  const path = `content/${id}`;
  try {
    await setDoc(doc(db, 'content', id), {
      text: text.trim(),
      version: nextVersion,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadStartingBatches(): Promise<{created: number; skipped: number}> {
  const path = 'batches';
  try {
    const existingSnap = await getDocs(query(collection(db, path), limit(50)));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const startingBatches = buildStartingBatches(getTodayIST());

    const batch = writeBatch(db);
    let created = 0;
    let skipped = 0;

    for (const item of startingBatches) {
      if (existingIds.has(item.id)) {
        skipped += 1;
      } else {
        const {id, ...data} = item;
        batch.set(doc(db, path, id), data);
        created += 1;
      }
    }

    if (created > 0) {
      await batch.commit();
    }

    return {created, skipped};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedStartingData(
  existingBatches: BatchRecord[],
  hasRules: boolean,
  hasTerms: boolean,
): Promise<{batchesCreated: number; contentCreated: number}> {
  const path = 'batches';
  try {
    const batch = writeBatch(db);
    let batchesCreated = 0;
    let contentCreated = 0;

    const existingIds = new Set(existingBatches.map((b) => b.id));
    const startingBatches = buildStartingBatches(getTodayIST());

    for (const item of startingBatches) {
      if (!existingIds.has(item.id)) {
        const {id, ...data} = item;
        batch.set(doc(db, 'batches', id), data);
        batchesCreated += 1;
      }
    }

    if (!hasRules) {
      batch.set(doc(db, 'content', 'rules'), {
        text: DEFAULT_RULES_TEXT,
        version: 1,
        updatedAt: serverTimestamp(),
      });
      contentCreated += 1;
    }

    if (!hasTerms) {
      batch.set(doc(db, 'content', 'terms'), {
        text: DEFAULT_TERMS_TEXT,
        version: 1,
        updatedAt: serverTimestamp(),
      });
      contentCreated += 1;
    }

    const settingsSnap = await getDoc(doc(db, 'settings', 'app'));
    if (!settingsSnap.exists()) {
      batch.set(doc(db, 'settings', 'app'), DEFAULT_SETTINGS);
    }

    await batch.commit();
    return {batchesCreated, contentCreated};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
