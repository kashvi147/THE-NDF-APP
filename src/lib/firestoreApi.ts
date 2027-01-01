import {
  arrayUnion,
  collection,
  deleteDoc,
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
import type {
  AnnouncementRecord,
  AnnouncementStatus,
  AppSettings,
  BatchGroup,
  BatchRecord,
  BatchSchedule,
  ContentDoc,
  ExtraClassRecord,
  FeeItem,
  FeeMethod,
  FeeRecord,
  HolidayRecord,
  NotificationRecord,
  Relation,
  StudentRecord,
  UserProfile,
} from '../types';
import {
  buildStartingBatches,
  DEFAULT_RULES_TEXT,
  DEFAULT_SETTINGS,
  DEFAULT_TERMS_TEXT,
  DEFAULT_TEST_LAUNCH_DATE,
} from './constants';
import {db, handleFirestoreError, OperationType} from './firebase';
import {buildInvitePhoneKey} from './helpers';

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

export async function addStandaloneStudent(data: {
  name: string;
  relation: Relation;
  birthday: string;
  batchIds: string[];
  contactName: string;
  contactCountryCode: string;
  contactPhone: string;
  contactEmail?: string;
}): Promise<string> {
  const path = 'students';
  try {
    const ref = doc(collection(db, path));
    const invitePhoneKey = buildInvitePhoneKey(data.contactCountryCode, data.contactPhone);
    const payload: Record<string, unknown> = {
      userId: `invite_${ref.id}`,
      name: data.name.trim().slice(0, 80),
      relation: data.relation,
      birthday: data.birthday || '',
      batchIds: data.batchIds,
      active: true,
      standalone: true,
      contactName: data.contactName.trim().slice(0, 80),
      contactCountryCode: data.contactCountryCode,
      contactPhone: data.contactPhone,
      invitePhoneKey,
      createdAt: serverTimestamp(),
    };
    const trimmedEmail = data.contactEmail?.trim().toLowerCase().slice(0, 160);
    if (trimmedEmail) {
      payload.contactEmail = trimmedEmail;
    }

    const batch = writeBatch(db);
    batch.set(ref, payload);
    batch.set(
      doc(db, 'invites', invitePhoneKey),
      {
        phoneKey: invitePhoneKey,
        studentIds: arrayUnion(ref.id),
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStandaloneStudent(
  student: StudentRecord,
  data: {
    name: string;
    relation: Relation;
    birthday: string;
    batchIds: string[];
    contactName: string;
    contactCountryCode: string;
    contactPhone: string;
    contactEmail?: string;
  },
): Promise<void> {
  const path = `students/${student.id}`;
  try {
    const nextPhoneKey = buildInvitePhoneKey(data.contactCountryCode, data.contactPhone);
    const prevPhoneKey = student.invitePhoneKey || '';
    const trimmedEmail = data.contactEmail?.trim().toLowerCase().slice(0, 160) ?? '';

    const batch = writeBatch(db);
    batch.update(doc(db, 'students', student.id), {
      name: data.name.trim().slice(0, 80),
      relation: data.relation,
      birthday: data.birthday || '',
      batchIds: data.batchIds,
      contactName: data.contactName.trim().slice(0, 80),
      contactCountryCode: data.contactCountryCode,
      contactPhone: data.contactPhone,
      contactEmail: trimmedEmail,
      invitePhoneKey: nextPhoneKey,
    });

    if (student.standalone) {
      batch.set(
        doc(db, 'invites', nextPhoneKey),
        {
          phoneKey: nextPhoneKey,
          studentIds: arrayUnion(student.id),
          updatedAt: serverTimestamp(),
        },
        {merge: true},
      );

      if (prevPhoneKey && prevPhoneKey !== nextPhoneKey) {
        const oldInviteRef = doc(db, 'invites', prevPhoneKey);
        const oldSnap = await getDoc(oldInviteRef);
        if (oldSnap.exists()) {
          const oldIds = Array.isArray(oldSnap.data().studentIds)
            ? (oldSnap.data().studentIds as string[])
            : [];
          const remaining = oldIds.filter((id) => id !== student.id);
          if (remaining.length === 0) {
            batch.delete(oldInviteRef);
          } else {
            batch.set(oldInviteRef, {
              phoneKey: prevPhoneKey,
              studentIds: remaining,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeStandaloneInviteEntry(student: StudentRecord): Promise<void> {
  if (!student.standalone || !student.invitePhoneKey) return;
  const invitePath = `invites/${student.invitePhoneKey}`;
  try {
    const inviteRef = doc(db, 'invites', student.invitePhoneKey);
    const snap = await getDoc(inviteRef);
    if (!snap.exists()) return;
    const ids = Array.isArray(snap.data().studentIds)
      ? (snap.data().studentIds as string[])
      : [];
    const remaining = ids.filter((id) => id !== student.id);
    if (remaining.length === 0) {
      await deleteDoc(inviteRef);
    } else {
      await setDoc(inviteRef, {
        phoneKey: student.invitePhoneKey,
        studentIds: remaining,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, invitePath);
  }
}

export async function fetchInvitedStudentsByEmail(email: string): Promise<StudentRecord[]> {
  const raw = email.trim();
  const lower = raw.toLowerCase();
  if (!lower) return [];
  const path = 'students';
  try {
    const queries = [
      getDocs(
        query(
          collection(db, path),
          where('standalone', '==', true),
          where('contactEmail', '==', lower),
          limit(10),
        ),
      ),
    ];
    if (raw !== lower) {
      queries.push(
        getDocs(
          query(
            collection(db, path),
            where('standalone', '==', true),
            where('contactEmail', '==', raw),
            limit(10),
          ),
        ),
      );
    }
    const snaps = await Promise.all(queries);
    const seen = new Set<string>();
    const results: StudentRecord[] = [];
    for (const snap of snaps) {
      for (const d of snap.docs) {
        if (seen.has(d.id)) continue;
        seen.add(d.id);
        results.push({id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>)});
      }
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchInviteByPhone(
  countryCode: string,
  phone: string,
): Promise<{phoneKey: string; studentIds: string[]} | null> {
  const phoneKey = buildInvitePhoneKey(countryCode, phone);
  if (!/^[0-9]{7,19}$/.test(phoneKey)) return null;
  const path = `invites/${phoneKey}`;
  try {
    const snap = await getDoc(doc(db, 'invites', phoneKey));
    if (!snap.exists()) return null;
    const data = snap.data() as {studentIds?: unknown};
    const studentIds = Array.isArray(data.studentIds)
      ? data.studentIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
    if (studentIds.length === 0) return null;
    return {phoneKey, studentIds};
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function claimInviteByEmail(params: {
  uid: string;
  email: string;
  displayName: string;
  matchedStudents: StudentRecord[];
}): Promise<void> {
  const {uid, email, displayName, matchedStudents} = params;
  if (matchedStudents.length === 0) return;
  const primary = matchedStudents[0];
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    const userPayload: Record<string, unknown> = {
      name: (primary.contactName || displayName || 'Client').trim().slice(0, 80),
      countryCode: primary.contactCountryCode || '+91',
      phone: primary.contactPhone || '',
      email: email.trim(),
      role: 'client',
      status: 'approved',
      guardianConsent: false,
      termsVersion: 0,
      termsAcceptedAt: serverTimestamp(),
      rulesVersionAccepted: null,
      welcomeShown: true,
      approvedGreetingShown: true,
      needsInfo: true,
      claimedStudentId: primary.id,
      rejectionReason: null,
      createdAt: serverTimestamp(),
    };

    const claimedSet = new Set(matchedStudents.map((s) => s.id));
    const inviteKeys = Array.from(
      new Set(
        matchedStudents
          .map((s) => s.invitePhoneKey)
          .filter((k): k is string => Boolean(k)),
      ),
    );
    for (const inviteKey of inviteKeys) {
      const inviteRef = doc(db, 'invites', inviteKey);
      const inviteSnap = await getDoc(inviteRef);
      if (inviteSnap.exists()) {
        const ids = Array.isArray(inviteSnap.data().studentIds)
          ? (inviteSnap.data().studentIds as string[])
          : [];
        if (ids.length > 0 && ids.every((id) => claimedSet.has(id))) {
          if (!userPayload.claimedInviteKey) {
            userPayload.claimedInviteKey = inviteKey;
            batch.delete(inviteRef);
          }
        }
      }
    }

    batch.set(doc(db, 'users', uid), userPayload);
    for (const st of matchedStudents) {
      batch.update(doc(db, 'students', st.id), {
        userId: uid,
        standalone: false,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function claimInviteByPhone(params: {
  uid: string;
  email: string;
  name: string;
  countryCode: string;
  phone: string;
  invite: {phoneKey: string; studentIds: string[]};
}): Promise<void> {
  const {uid, email, name, countryCode, phone, invite} = params;
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), {
      name: name.trim().slice(0, 80) || 'Client',
      countryCode,
      phone,
      email: email.trim(),
      role: 'client',
      status: 'approved',
      guardianConsent: false,
      termsVersion: 0,
      termsAcceptedAt: serverTimestamp(),
      rulesVersionAccepted: null,
      welcomeShown: true,
      approvedGreetingShown: true,
      needsInfo: true,
      claimedInviteKey: invite.phoneKey,
      rejectionReason: null,
      createdAt: serverTimestamp(),
    });

    for (const studentId of invite.studentIds) {
      batch.update(doc(db, 'students', studentId), {
        userId: uid,
        standalone: false,
      });
    }

    batch.delete(doc(db, 'invites', invite.phoneKey));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Syncs newly added standalone invites to an ALREADY-existing client account
 * (whether pending, rejected, or approved) matching by email or phone.
 */
export async function syncInvitesToExistingUser(params: {
  uid: string;
  matchedEmailStudents: StudentRecord[];
  phoneInvite: {phoneKey: string; studentIds: string[]} | null;
}): Promise<boolean> {
  const {uid, matchedEmailStudents, phoneInvite} = params;
  const studentIdSet = new Set<string>();
  matchedEmailStudents.forEach((s) => studentIdSet.add(s.id));
  if (phoneInvite) {
    phoneInvite.studentIds.forEach((id) => studentIdSet.add(id));
  }
  if (studentIdSet.size === 0) return false;

  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    const userPatch: Record<string, unknown> = {
      status: 'approved',
      needsInfo: true,
      rejectionReason: null,
    };
    if (phoneInvite) {
      userPatch.claimedInviteKey = phoneInvite.phoneKey;
      batch.delete(doc(db, 'invites', phoneInvite.phoneKey));
    } else if (matchedEmailStudents.length > 0) {
      userPatch.claimedStudentId = matchedEmailStudents[0].id;
    }

    batch.update(doc(db, 'users', uid), userPatch);

    for (const studentId of studentIdSet) {
      batch.update(doc(db, 'students', studentId), {
        userId: uid,
        standalone: false,
      });
    }

    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Owner-only: When adding a "separate student" whose phone or email already
 * belongs to an existing client account, link directly to that account and
 * auto-approve with needsInfo=true so their profile reflects it immediately.
 */
export async function addStudentForExistingClient(params: {
  targetUserId: string;
  name: string;
  relation: Relation;
  birthday: string;
  batchIds: string[];
}): Promise<string> {
  const path = 'students';
  try {
    const ref = doc(collection(db, path));
    const batch = writeBatch(db);
    batch.set(ref, {
      userId: params.targetUserId,
      name: params.name.trim().slice(0, 80),
      relation: params.relation,
      birthday: params.birthday || '',
      batchIds: params.batchIds,
      active: true,
      standalone: false,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', params.targetUserId), {
      status: 'approved',
      needsInfo: true,
      rejectionReason: null,
    });
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Owner-only: Links an existing standalone student directly to a matched user account
 * and removes it from /invites/{phoneKey}.
 */
export async function linkStandaloneStudentToUser(
  student: StudentRecord,
  targetUserId: string,
): Promise<void> {
  const path = `students/${student.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'students', student.id), {
      userId: targetUserId,
      standalone: false,
    });
    batch.update(doc(db, 'users', targetUserId), {
      status: 'approved',
      needsInfo: true,
      rejectionReason: null,
    });

    if (student.invitePhoneKey) {
      const inviteRef = doc(db, 'invites', student.invitePhoneKey);
      const snap = await getDoc(inviteRef);
      if (snap.exists()) {
        const ids = Array.isArray(snap.data().studentIds)
          ? (snap.data().studentIds as string[])
          : [];
        const remaining = ids.filter((id) => id !== student.id);
        if (remaining.length === 0) {
          batch.delete(inviteRef);
        } else {
          batch.set(inviteRef, {
            phoneKey: student.invitePhoneKey,
            studentIds: remaining,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Owner-only: Repairs missing /invites/{phoneKey} lookup docs and lowercases contactEmail
 * for any standalone students created before phone-sync was enabled.
 */
export async function repairStandaloneInviteDocs(
  standaloneStudents: StudentRecord[],
): Promise<number> {
  const path = 'invites';
  try {
    const batch = writeBatch(db);
    const byPhoneKey = new Map<string, string[]>();
    let updated = 0;

    for (const st of standaloneStudents) {
      if (!st.active || !st.standalone || !st.contactPhone) continue;
      const phoneKey = buildInvitePhoneKey(st.contactCountryCode, st.contactPhone);
      if (!/^[0-9]{7,19}$/.test(phoneKey)) continue;

      const list = byPhoneKey.get(phoneKey) ?? [];
      list.push(st.id);
      byPhoneKey.set(phoneKey, list);

      const lowerEmail = st.contactEmail ? st.contactEmail.trim().toLowerCase() : undefined;
      const needsStudentFix =
        st.invitePhoneKey !== phoneKey ||
        (typeof lowerEmail === 'string' && lowerEmail !== st.contactEmail);

      if (needsStudentFix) {
        const patch: Record<string, unknown> = {invitePhoneKey: phoneKey};
        if (typeof lowerEmail === 'string') patch.contactEmail = lowerEmail;
        batch.update(doc(db, 'students', st.id), patch);
        updated += 1;
      }
    }

    for (const [phoneKey, ids] of byPhoneKey.entries()) {
      batch.set(
        doc(db, 'invites', phoneKey),
        {
          phoneKey,
          studentIds: arrayUnion(...ids),
          updatedAt: serverTimestamp(),
        },
        {merge: true},
      );
    }

    if (byPhoneKey.size > 0 || updated > 0) {
      await batch.commit();
    }
    return byPhoneKey.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function completeInvitedProfile(params: {
  uid: string;
  name: string;
  countryCode: string;
  phone: string;
  termsVersion: number;
  studentUpdates: {
    id: string;
    name: string;
    relation: Relation;
    birthday: string;
    batchIds: string[];
  }[];
}): Promise<void> {
  const {uid, name, countryCode, phone, termsVersion, studentUpdates} = params;
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      name: name.trim().slice(0, 80),
      countryCode,
      phone,
      termsVersion,
      termsAcceptedAt: serverTimestamp(),
      guardianConsent: true,
      needsInfo: false,
    });

    for (const st of studentUpdates) {
      batch.update(doc(db, 'students', st.id), {
        name: st.name.trim().slice(0, 80),
        relation: st.relation,
        birthday: st.birthday,
        batchIds: st.batchIds,
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStudent(
  studentId: string,
  data: {
    name: string;
    relation: Relation;
    birthday: string;
    batchIds: string[];
    active?: boolean;
    contactName?: string;
    contactCountryCode?: string;
    contactPhone?: string;
    contactEmail?: string;
  },
): Promise<void> {
  const path = `students/${studentId}`;
  try {
    const payload: Record<string, unknown> = {
      name: data.name.trim().slice(0, 80),
      relation: data.relation,
      birthday: data.birthday,
      batchIds: data.batchIds,
    };
    if (typeof data.active === 'boolean') {
      payload.active = data.active;
    }
    if (typeof data.contactName === 'string') {
      payload.contactName = data.contactName.trim().slice(0, 80);
    }
    if (typeof data.contactCountryCode === 'string') {
      payload.contactCountryCode = data.contactCountryCode;
    }
    if (typeof data.contactPhone === 'string') {
      payload.contactPhone = data.contactPhone;
    }
    if (typeof data.contactEmail === 'string') {
      payload.contactEmail = data.contactEmail.trim().toLowerCase().slice(0, 160);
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
    const startingBatches = buildStartingBatches(DEFAULT_TEST_LAUNCH_DATE);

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
    const startingBatches = buildStartingBatches(DEFAULT_TEST_LAUNCH_DATE);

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

// ==========================================
// Stage 2: Batch Editing, Holidays, Extra Classes
// ==========================================

export async function createBatch(
  batchId: string,
  data: {
    name: string;
    className: string;
    group: BatchGroup;
    fee: number;
    schedules: BatchSchedule[];
    active: boolean;
  },
): Promise<void> {
  const path = `batches/${batchId}`;
  try {
    const ref = doc(db, 'batches', batchId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error(`A batch with ID "${batchId}" already exists. Please choose another ID.`);
    }
    await setDoc(ref, {
      name: data.name.trim(),
      className: data.className.trim(),
      group: data.group,
      fee: Math.max(0, Math.round(data.fee)),
      schedules: data.schedules,
      active: data.active,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('already exists')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBatch(
  batchId: string,
  data: {
    name: string;
    className: string;
    group: BatchGroup;
    fee: number;
    schedules: BatchSchedule[];
    active: boolean;
  },
): Promise<void> {
  const path = `batches/${batchId}`;
  try {
    await updateDoc(doc(db, 'batches', batchId), {
      name: data.name.trim(),
      className: data.className.trim(),
      group: data.group,
      fee: Math.max(0, Math.round(data.fee)),
      schedules: data.schedules,
      active: data.active,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function backdateBatchSchedulesStart(
  batches: BatchRecord[],
  targetStartDate: string,
): Promise<number> {
  const path = 'batches';
  try {
    const batch = writeBatch(db);
    let updatedCount = 0;

    for (const b of batches) {
      if (b.schedules.length === 0) continue;
      const first = b.schedules[0];
      if (first.from > targetStartDate) {
        const nextSchedules = b.schedules.map((s, idx) =>
          idx === 0 ? {...s, from: targetStartDate} : s,
        );
        batch.update(doc(db, 'batches', b.id), {schedules: nextSchedules});
        updatedCount += 1;
      }
    }

    if (updatedCount > 0) {
      await batch.commit();
    }
    return updatedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchHolidays(): Promise<HolidayRecord[]> {
  const path = 'holidays';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<HolidayRecord, 'id'>)}))
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createHoliday(data: {
  date: string;
  allBatches: boolean;
  batchIds: string[];
  note?: string;
}): Promise<string> {
  const path = 'holidays';
  try {
    const ref = doc(collection(db, path));
    const payload: Record<string, unknown> = {
      date: data.date,
      allBatches: data.allBatches,
      batchIds: data.allBatches ? [] : Array.from(new Set(data.batchIds)).slice(0, 50),
      createdAt: serverTimestamp(),
    };
    const cleanNote = data.note?.trim().slice(0, 200);
    if (cleanNote) {
      payload.note = cleanNote;
    }
    await setDoc(ref, payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateHoliday(
  holidayId: string,
  data: {
    date: string;
    allBatches: boolean;
    batchIds: string[];
    note?: string;
  },
): Promise<void> {
  const path = `holidays/${holidayId}`;
  try {
    const ref = doc(db, 'holidays', holidayId);
    const payload: Record<string, unknown> = {
      date: data.date,
      allBatches: data.allBatches,
      batchIds: data.allBatches ? [] : Array.from(new Set(data.batchIds)).slice(0, 50),
      note: data.note?.trim().slice(0, 200) ?? '',
    };
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHoliday(holidayId: string): Promise<void> {
  const path = `holidays/${holidayId}`;
  try {
    await deleteDoc(doc(db, 'holidays', holidayId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchExtraClasses(): Promise<ExtraClassRecord[]> {
  const path = 'extraClasses';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<ExtraClassRecord, 'id'>)}))
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.start.localeCompare(a.start);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createExtraClass(data: {
  batchId: string;
  date: string;
  start: string;
  end: string;
  note?: string;
}): Promise<string> {
  const path = 'extraClasses';
  try {
    const ref = doc(collection(db, path));
    const payload: Record<string, unknown> = {
      batchId: data.batchId,
      date: data.date,
      start: data.start,
      end: data.end,
      createdAt: serverTimestamp(),
    };
    const cleanNote = data.note?.trim().slice(0, 200);
    if (cleanNote) {
      payload.note = cleanNote;
    }
    await setDoc(ref, payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExtraClass(
  extraId: string,
  data: {
    batchId: string;
    date: string;
    start: string;
    end: string;
    note?: string;
  },
): Promise<void> {
  const path = `extraClasses/${extraId}`;
  try {
    await updateDoc(doc(db, 'extraClasses', extraId), {
      batchId: data.batchId,
      date: data.date,
      start: data.start,
      end: data.end,
      note: data.note?.trim().slice(0, 200) ?? '',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExtraClass(extraId: string): Promise<void> {
  const path = `extraClasses/${extraId}`;
  try {
    await deleteDoc(doc(db, 'extraClasses', extraId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// Custom & Scheduled Event Notifications (announcements)
// ==========================================

export async function fetchAnnouncements(): Promise<AnnouncementRecord[]> {
  const path = 'announcements';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<AnnouncementRecord, 'id'>)}))
      .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAnnouncement(data: {
  title: string;
  message: string;
  allBatches: boolean;
  batchIds: string[];
  scheduledDate: string;
  scheduledTime: string;
  status: AnnouncementStatus;
}): Promise<string> {
  const path = 'announcements';
  try {
    const ref = doc(collection(db, path));
    const scheduledAt = `${data.scheduledDate}T${data.scheduledTime}`;
    await setDoc(ref, {
      title: data.title.trim().slice(0, 80),
      message: data.message.trim().slice(0, 500),
      allBatches: data.allBatches,
      batchIds: data.allBatches ? [] : Array.from(new Set(data.batchIds)).slice(0, 50),
      scheduledDate: data.scheduledDate,
      scheduledTime: data.scheduledTime,
      scheduledAt,
      status: data.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAnnouncement(
  announcementId: string,
  data: {
    title: string;
    message: string;
    allBatches: boolean;
    batchIds: string[];
    scheduledDate: string;
    scheduledTime: string;
    status: AnnouncementStatus;
  },
): Promise<void> {
  const path = `announcements/${announcementId}`;
  try {
    const scheduledAt = `${data.scheduledDate}T${data.scheduledTime}`;
    await updateDoc(doc(db, 'announcements', announcementId), {
      title: data.title.trim().slice(0, 80),
      message: data.message.trim().slice(0, 500),
      allBatches: data.allBatches,
      batchIds: data.allBatches ? [] : Array.from(new Set(data.batchIds)).slice(0, 50),
      scheduledDate: data.scheduledDate,
      scheduledTime: data.scheduledTime,
      scheduledAt,
      status: data.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAnnouncement(announcementId: string): Promise<void> {
  const path = `announcements/${announcementId}`;
  try {
    await deleteDoc(doc(db, 'announcements', announcementId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// Stage 3: Monthly Fees (Generate, Paid online/cash, Approve, Reject)
// ==========================================

export async function fetchMyFees(uid: string): Promise<FeeRecord[]> {
  const path = 'fees';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<FeeRecord, 'id'>)}))
      .sort((a, b) => b.month.localeCompare(a.month));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllFeesForOwner(): Promise<FeeRecord[]> {
  const path = 'fees';
  const statusRank: Record<FeeRecord['status'], number> = {
    pending: 0,
    due: 1,
    paid: 2,
  };
  try {
    const q = query(collection(db, path), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<FeeRecord, 'id'>)}))
      .sort((a, b) => {
        if (a.month !== b.month) return b.month.localeCompare(a.month);
        return statusRank[a.status] - statusRank[b.status];
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function generateMonthlyFees(params: {
  month: string;
  approvedClients: UserProfile[];
  students: StudentRecord[];
  batches: BatchRecord[];
}): Promise<{created: number; skipped: number; zeroSkipped: number}> {
  const {month, approvedClients, students, batches} = params;
  if (!/^[0-9]{4}-[0-1][0-9]$/.test(month)) {
    throw new Error('Please choose a valid month (YYYY-MM).');
  }
  const path = 'fees';
  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('month', '==', month), limit(500)),
    );
    const existingIds = new Set<string>();
    const existingUserIds = new Set<string>();
    existingSnap.docs.forEach((d) => {
      existingIds.add(d.id);
      const data = d.data() as {userId?: string};
      if (data.userId) existingUserIds.add(data.userId);
    });

    const batchMap = new Map(batches.map((b) => [b.id, b]));
    const studentsByUser = new Map<string, StudentRecord[]>();
    students.forEach((st) => {
      if (!st.active || st.standalone) return;
      const list = studentsByUser.get(st.userId) ?? [];
      list.push(st);
      studentsByUser.set(st.userId, list);
    });

    const toCreate: {id: string; payload: Record<string, unknown>}[] = [];
    let skipped = 0;
    let zeroSkipped = 0;
    // 3rd of every month is the last day for payment without late fee charges
    const dueDate = `${month}-03`;

    for (const client of approvedClients) {
      if (client.role !== 'client' || client.status !== 'approved') continue;
      const feeId = `${client.uid}_${month}`;
      if (existingIds.has(feeId) || existingUserIds.has(client.uid)) {
        skipped += 1;
        continue;
      }

      const clientStudents = studentsByUser.get(client.uid) ?? [];
      const items: FeeItem[] = [];
      for (const st of clientStudents) {
        for (const batchId of st.batchIds) {
          const batchInfo = batchMap.get(batchId);
          if (!batchInfo) continue;
          items.push({
            studentId: st.id,
            studentName: st.name,
            batchId,
            batchName: batchInfo.name,
            amount: Math.max(0, Math.round(batchInfo.fee)),
          });
        }
      }

      const trimmedItems = items.slice(0, 50);
      const baseAmount = Math.min(
        500000,
        trimmedItems.reduce((sum, item) => sum + item.amount, 0),
      );
      if (trimmedItems.length === 0 || baseAmount <= 0) {
        zeroSkipped += 1;
        continue;
      }

      toCreate.push({
        id: feeId,
        payload: {
          userId: client.uid,
          month,
          items: trimmedItems,
          baseAmount,
          dueDate,
          status: 'due',
          method: null,
          paidTappedAt: null,
          approvedAt: null,
          rejectedAt: null,
          lateFeeOn: false,
          lateFeeAmount: 0,
        },
      });
    }

    // Commit in safe chunks below Firestore's 500-op batch limit
    const chunkSize = 400;
    for (let i = 0; i < toCreate.length; i += chunkSize) {
      const chunk = toCreate.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const entry of chunk) {
        batch.set(doc(db, path, entry.id), entry.payload);
      }
      await batch.commit();
    }

    return {created: toCreate.length, skipped, zeroSkipped};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markFeePaidByClient(feeId: string, method: FeeMethod): Promise<void> {
  const path = `fees/${feeId}`;
  try {
    await updateDoc(doc(db, 'fees', feeId), {
      status: 'pending',
      method,
      paidTappedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveFeePayment(feeId: string): Promise<void> {
  const path = `fees/${feeId}`;
  try {
    await updateDoc(doc(db, 'fees', feeId), {
      status: 'paid',
      approvedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectFeePayment(feeId: string): Promise<void> {
  const path = `fees/${feeId}`;
  try {
    await updateDoc(doc(db, 'fees', feeId), {
      status: 'due',
      method: null,
      paidTappedAt: null,
      rejectedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ==========================================
// Fee & Late-Fee Reminders (notifications collection)
// ==========================================

export async function fetchMyNotifications(uid: string): Promise<NotificationRecord[]> {
  const path = 'notifications';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<NotificationRecord, 'id'>)}))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllNotificationsForOwner(): Promise<NotificationRecord[]> {
  const path = 'notifications';
  try {
    const q = query(collection(db, path), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({id: d.id, ...(d.data() as Omit<NotificationRecord, 'id'>)}))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function sendFeeReminderNotifications(
  entries: {
    id: string;
    userId: string;
    type: 'fee' | 'late';
    message: string;
  }[],
  existingIds: Set<string>,
): Promise<{sent: number; skipped: number}> {
  const path = 'notifications';
  try {
    const toSend = entries.filter((entry) => !existingIds.has(entry.id));
    const skipped = entries.length - toSend.length;
    if (toSend.length === 0) return {sent: 0, skipped};

    const chunkSize = 400;
    for (let i = 0; i < toSend.length; i += chunkSize) {
      const chunk = toSend.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const entry of chunk) {
        batch.set(doc(db, path, entry.id), {
          userId: entry.userId,
          type: entry.type,
          message: entry.message.trim().slice(0, 500),
          read: false,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return {sent: toSend.length, skipped};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createApprovalNotification(
  clientUid: string,
  clientName: string,
): Promise<void> {
  const notifId = `approval_${clientUid}`;
  const path = `notifications/${notifId}`;
  const first = clientName.trim().split(/\s+/)[0] || '';
  const message = first
    ? `Welcome to Neha Dance and Fitness, ${first}! Your registration has been approved. You can now view your class calendar, fees, and studio updates.`
    : 'Welcome to Neha Dance and Fitness! Your registration has been approved. You can now view your class calendar, fees, and studio updates.';
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      userId: clientUid,
      type: 'approval',
      message: message.slice(0, 500),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {read: true});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAppSettings(): Promise<AppSettings> {
  const path = 'settings/app';
  try {
    const snap = await getDoc(doc(db, 'settings', 'app'));
    if (!snap.exists()) {
      return {...DEFAULT_SETTINGS};
    }
    const data = snap.data() as Partial<AppSettings>;
    return {
      lateFeePerDay:
        typeof data.lateFeePerDay === 'number'
          ? data.lateFeePerDay
          : DEFAULT_SETTINGS.lateFeePerDay,
      lateStartDay:
        typeof data.lateStartDay === 'number' ? data.lateStartDay : DEFAULT_SETTINGS.lateStartDay,
      lateEndDay:
        typeof data.lateEndDay === 'number' ? data.lateEndDay : DEFAULT_SETTINGS.lateEndDay,
      reminderMinutes:
        typeof data.reminderMinutes === 'number'
          ? data.reminderMinutes
          : DEFAULT_SETTINGS.reminderMinutes,
      ownerWhatsApp: typeof data.ownerWhatsApp === 'string' ? data.ownerWhatsApp : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveOwnerWhatsApp(
  ownerWhatsApp: string,
  currentSettings: AppSettings,
): Promise<AppSettings> {
  const cleaned = ownerWhatsApp.trim();
  if (cleaned !== '' && !/^91\d{10}$/.test(cleaned)) {
    throw new Error('Please enter the WhatsApp number in the format 91XXXXXXXXXX (12 digits).');
  }
  const next: AppSettings = {
    lateFeePerDay: Math.round(currentSettings.lateFeePerDay ?? DEFAULT_SETTINGS.lateFeePerDay),
    lateStartDay: Math.round(currentSettings.lateStartDay ?? DEFAULT_SETTINGS.lateStartDay),
    lateEndDay: Math.round(currentSettings.lateEndDay ?? DEFAULT_SETTINGS.lateEndDay),
    reminderMinutes: Math.round(
      currentSettings.reminderMinutes ?? DEFAULT_SETTINGS.reminderMinutes,
    ),
    ownerWhatsApp: cleaned,
  };
  const path = 'settings/app';
  try {
    await setDoc(doc(db, 'settings', 'app'), next);
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
