import {onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser} from 'firebase/auth';
import {useCallback, useEffect, useRef, useState} from 'react';
import {ClientApp} from './components/ClientApp';
import {ErrorBoundary} from './components/ErrorBoundary';
import {OfflineBanner} from './components/OfflineBanner';
import {OwnerApp} from './components/OwnerApp';
import {PendingApprovalScreen, RejectedScreen} from './components/RegistrationStatusScreens';
import {RegistrationWizard} from './components/RegistrationWizard';
import {SignInScreen} from './components/SignInScreen';
import {Toast, type ToastMessage} from './components/Toast';
import {WelcomeOverlay} from './components/WelcomeOverlay';
import {auth, formatReadableError, googleProvider} from './lib/firebase';
import {
  claimInviteByEmail,
  fetchAllFeesForOwner,
  fetchAllNotificationsForOwner,
  fetchAllStudentsForOwner,
  fetchAllUsersForOwner,
  fetchAnnouncements,
  fetchBatches,
  fetchContentDoc,
  fetchExtraClasses,
  fetchHolidays,
  fetchInviteByPhone,
  fetchInvitedStudentsByEmail,
  fetchMyFees,
  fetchMyNotifications,
  fetchMyStudents,
  fetchUserProfile,
  markWelcomeShown,
  syncInvitesToExistingUser,
} from './lib/firestoreApi';
import {subscribeForegroundPush} from './lib/pushNotifications';
import type {
  AnnouncementRecord,
  BatchRecord,
  ContentDoc,
  ExtraClassRecord,
  FeeRecord,
  HolidayRecord,
  NotificationRecord,
  StudentRecord,
  UserProfile,
} from './types';

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [signInLoading, setSignInLoading] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  const [dataLoading, setDataLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [rules, setRules] = useState<ContentDoc | null>(null);
  const [terms, setTerms] = useState<ContentDoc | null>(null);
  const [myStudents, setMyStudents] = useState<StudentRecord[]>([]);
  const [holidays, setHolidays] = useState<HolidayRecord[]>([]);
  const [extraClasses, setExtraClasses] = useState<ExtraClassRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [myFees, setMyFees] = useState<FeeRecord[]>([]);
  const [myNotifications, setMyNotifications] = useState<NotificationRecord[]>([]);

  // Owner-only collections
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allStudents, setAllStudents] = useState<StudentRecord[]>([]);
  const [allFees, setAllFees] = useState<FeeRecord[]>([]);
  const [allNotifications, setAllNotifications] = useState<NotificationRecord[]>([]);

  // UI state
  const [welcomeName, setWelcomeName] = useState<string | null>(null);
  const [isResubmitting, setIsResubmitting] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastCounter = useRef(0);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    toastCounter.current += 1;
    setToast({id: toastCounter.current, text, tone});
  }, []);

  const loadAppData = useCallback(async (fbUser: FirebaseUser) => {
    setDataLoading(true);
    setLoadError(null);
    try {
      let [userDoc, batchList, rulesDoc, termsDoc] = await Promise.all([
        fetchUserProfile(fbUser.uid),
        fetchBatches(),
        fetchContentDoc('rules'),
        fetchContentDoc('terms'),
      ]);

      // Case 1: New user whose Google email matches an owner-added standalone student
      if (!userDoc && fbUser.email && fbUser.emailVerified) {
        try {
          const invitedMatches = await fetchInvitedStudentsByEmail(fbUser.email);
          if (invitedMatches.length > 0) {
            await claimInviteByEmail({
              uid: fbUser.uid,
              email: fbUser.email,
              displayName: fbUser.displayName || '',
              matchedStudents: invitedMatches,
            });
            userDoc = await fetchUserProfile(fbUser.uid);
            showToast('Welcome! Your details from NDF have been synced.');
          }
        } catch (err) {
          showToast(formatReadableError(err), 'error');
        }
      }

      // Case 2: Existing client account (pending, rejected, or approved) — check if NDF later added invites matching email or phone
      if (userDoc && userDoc.role !== 'owner' && fbUser.emailVerified) {
        try {
          const [emailMatches, phoneInvite] = await Promise.all([
            fbUser.email ? fetchInvitedStudentsByEmail(fbUser.email) : Promise.resolve([]),
            userDoc.phone
              ? fetchInviteByPhone(userDoc.countryCode || '+91', userDoc.phone)
              : Promise.resolve(null),
          ]);
          if (emailMatches.length > 0 || phoneInvite) {
            const synced = await syncInvitesToExistingUser({
              uid: fbUser.uid,
              matchedEmailStudents: emailMatches,
              phoneInvite,
            });
            if (synced) {
              userDoc = await fetchUserProfile(fbUser.uid);
              showToast('New class details from NDF have been synced to your profile!');
            }
          }
        } catch (err) {
          showToast(formatReadableError(err), 'error');
        }
      }

      setProfile(userDoc);
      setBatches(batchList);
      setRules(rulesDoc);
      setTerms(termsDoc);

      if (userDoc?.role === 'owner') {
        const [usersList, studentsList, holidaysList, extrasList, annList, feesList, notifsList] =
          await Promise.all([
            fetchAllUsersForOwner(),
            fetchAllStudentsForOwner(),
            fetchHolidays(),
            fetchExtraClasses(),
            fetchAnnouncements(),
            fetchAllFeesForOwner(),
            fetchAllNotificationsForOwner(),
          ]);
        setAllUsers(usersList);
        setAllStudents(studentsList);
        setHolidays(holidaysList);
        setExtraClasses(extrasList);
        setAnnouncements(annList);
        setAllFees(feesList);
        setAllNotifications(notifsList);
        setMyStudents([]);
        setMyFees([]);
        setMyNotifications([]);
      } else if (userDoc?.status === 'approved') {
        const [ownStudents, holidaysList, extrasList, annList, ownFees, ownNotifs] =
          await Promise.all([
            fetchMyStudents(fbUser.uid),
            fetchHolidays(),
            fetchExtraClasses(),
            fetchAnnouncements(),
            fetchMyFees(fbUser.uid),
            fetchMyNotifications(fbUser.uid),
          ]);
        setMyStudents(ownStudents);
        setHolidays(holidaysList);
        setExtraClasses(extrasList);
        setAnnouncements(annList);
        setMyFees(ownFees);
        setMyNotifications(ownNotifs);
        setAllUsers([]);
        setAllStudents([]);
        setAllFees([]);
        setAllNotifications([]);
      } else if (userDoc) {
        const ownStudents = await fetchMyStudents(fbUser.uid);
        setMyStudents(ownStudents);
        setHolidays([]);
        setExtraClasses([]);
        setAnnouncements([]);
        setMyFees([]);
        setMyNotifications([]);
        setAllUsers([]);
        setAllStudents([]);
        setAllFees([]);
        setAllNotifications([]);
      } else {
        setMyStudents([]);
        setHolidays([]);
        setExtraClasses([]);
        setAnnouncements([]);
        setMyFees([]);
        setMyNotifications([]);
        setAllUsers([]);
        setAllStudents([]);
        setAllFees([]);
        setAllNotifications([]);
      }
    } catch (error) {
      setLoadError(formatReadableError(error));
    } finally {
      setDataLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setAuthUser(fbUser);
      setAuthReady(true);
      setIsResubmitting(false);
      setWelcomeName(null);
      if (fbUser) {
        void loadAppData(fbUser);
      } else {
        setProfile(null);
        setMyStudents([]);
        setHolidays([]);
        setExtraClasses([]);
        setAnnouncements([]);
        setMyFees([]);
        setMyNotifications([]);
        setAllUsers([]);
        setAllStudents([]);
        setAllFees([]);
        setAllNotifications([]);
        setLoadError(null);
      }
    });
    return unsubscribe;
  }, [loadAppData]);

  useEffect(() => {
    if (!authUser) return;
    let cancelled = false;
    let unsub: (() => void) | null = null;
    void subscribeForegroundPush((title, body) => {
      if (!cancelled) {
        showToast(body ? `${title}: ${body}` : title);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unsub = fn;
    });
    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [authUser, showToast]);

  const handleSignIn = async () => {
    setSignInError(null);
    setSignInLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setSignInError(formatReadableError(error));
    } finally {
      setSignInLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      showToast('Signed out.');
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    }
  };

  const handleRefresh = useCallback(async () => {
    if (!authUser) return;
    await loadAppData(authUser);
  }, [authUser, loadAppData]);

  const handleRefreshBatchesOnly = useCallback(async () => {
    try {
      const [batchList, termsDoc] = await Promise.all([
        fetchBatches(),
        fetchContentDoc('terms'),
      ]);
      setBatches(batchList);
      setTerms(termsDoc);
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    }
  }, [showToast]);

  const handleWelcomeContinue = useCallback(async () => {
    setWelcomeName(null);
    if (!authUser) return;
    try {
      await markWelcomeShown(authUser.uid);
    } catch {
      // Non-critical UI flag
    }
  }, [authUser]);

  const handleUserUpdated = useCallback((patch: Partial<UserProfile>) => {
    setProfile((prev) => (prev ? {...prev, ...patch} : prev));
  }, []);

  if (!authReady || (authUser && dataLoading && !profile && !loadError)) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 text-center">
        <img src="/logo-plum.png" alt="NDF" className="h-10 w-auto object-contain" />
        <p className="mt-4 text-[14px] font-medium text-muted">Loading...</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <OfflineBanner />
        <SignInScreen onSignIn={handleSignIn} loading={signInLoading} error={signInError} />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="ndf-card w-full max-w-md p-6 text-center">
          <img src="/logo-plum.png" alt="NDF" className="mx-auto h-9 w-auto object-contain" />
          <h1 className="mt-5 text-[20px] font-bold text-ink">Unable to load data</h1>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">{loadError}</p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              className="ndf-btn-primary w-full"
            >
              Try again
            </button>
            <button type="button" onClick={() => void handleSignOut()} className="ndf-btn-ghost w-full">
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (welcomeName) {
    return <WelcomeOverlay name={welcomeName} onContinue={() => void handleWelcomeContinue()} />;
  }

  // New user -> 3-step registration
  if (!profile) {
    return (
      <>
        <OfflineBanner />
        <RegistrationWizard
          uid={authUser.uid}
          email={authUser.email || ''}
          displayName={authUser.displayName || ''}
          batches={batches}
          terms={terms}
          mode="create"
          onSubmitted={async (submittedName) => {
            setWelcomeName(submittedName);
            await loadAppData(authUser);
          }}
          onInviteClaimed={async () => {
            showToast('Welcome! Your details from NDF have been synced.');
            await loadAppData(authUser);
          }}
          onRefreshBatches={handleRefreshBatchesOnly}
          onCheckOwnerAccess={handleRefresh}
          onSignOut={() => void handleSignOut()}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  // Owner role
  if (profile.role === 'owner') {
    return (
      <>
        <OfflineBanner />
        <OwnerApp
          user={profile}
          allUsers={allUsers}
          allStudents={allStudents}
          batches={batches}
          holidays={holidays}
          extraClasses={extraClasses}
          announcements={announcements}
          fees={allFees}
          notifications={allNotifications}
          rules={rules}
          terms={terms}
          onRefreshData={handleRefresh}
          onSignOut={() => void handleSignOut()}
          showToast={showToast}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  // Rejected client -> edit & resubmit
  if (profile.status === 'rejected') {
    if (isResubmitting) {
      return (
        <>
          <OfflineBanner />
          <RegistrationWizard
            uid={authUser.uid}
            email={authUser.email || profile.email}
            displayName={profile.name}
            batches={batches}
            terms={terms}
            mode="resubmit"
            existingUser={profile}
            existingStudent={myStudents.find((s) => s.active) || myStudents[0] || null}
            onSubmitted={async (submittedName) => {
              setIsResubmitting(false);
              setWelcomeName(submittedName);
              await loadAppData(authUser);
            }}
            onRefreshBatches={handleRefreshBatchesOnly}
            onSignOut={() => void handleSignOut()}
          />
          <Toast toast={toast} onDismiss={() => setToast(null)} />
        </>
      );
    }
    return (
      <>
        <OfflineBanner />
        <RejectedScreen
          user={profile}
          onEditAndResubmit={() => setIsResubmitting(true)}
          onSignOut={() => void handleSignOut()}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  // Pending client -> read-only waiting screen
  if (profile.status === 'pending') {
    return (
      <>
        <OfflineBanner />
        <PendingApprovalScreen
          user={profile}
          students={myStudents}
          batches={batches}
          onRefresh={handleRefresh}
          onSignOut={() => void handleSignOut()}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  // Approved client
  return (
    <>
      <OfflineBanner />
      <ClientApp
        user={profile}
        students={myStudents}
        batches={batches}
        holidays={holidays}
        extraClasses={extraClasses}
        announcements={announcements}
        fees={myFees}
        notifications={myNotifications}
        rules={rules}
        terms={terms}
        onRefreshData={handleRefresh}
        onUserUpdated={handleUserUpdated}
        onSignOut={() => void handleSignOut()}
        showToast={showToast}
      />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
