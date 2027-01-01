import {
  ArrowLeft,
  Bell,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckSquare,
  ChevronRight,
  Database,
  FileText,
  HelpCircle,
  Home,
  Layers,
  Link2,
  LogOut,
  Menu,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {
  AnnouncementRecord,
  AppSettings,
  BatchGroup,
  BatchRecord,
  BatchSchedule,
  ContentDoc,
  ExtraClassRecord,
  FeeRecord,
  HolidayRecord,
  NotificationRecord,
  OwnerMoreView,
  OwnerTab,
  Relation,
  StudentRecord,
  UserProfile,
} from '../types';
import {buildDaySessions, getCurrentSchedule, getNowIST} from '../lib/calendar';
import {
  DEFAULT_RULES_TEXT,
  DEFAULT_SETTINGS,
  DEFAULT_TERMS_TEXT,
  DEFAULT_TEST_LAUNCH_DATE,
} from '../lib/constants';
import {
  addStandaloneStudent,
  addStudent,
  addStudentForExistingClient,
  approveUser,
  backdateBatchSchedulesStart,
  createApprovalNotification,
  createBatch,
  linkStandaloneStudentToUser,
  loadStartingBatches,
  markWelcomeShown,
  rejectUser,
  removeStandaloneInviteEntry,
  repairStandaloneInviteDocs,
  saveContentDoc,
  saveOwnerWhatsApp,
  seedStartingData,
  softRemoveStudent,
  updateBatch,
  updateStandaloneStudent,
  updateStudent,
} from '../lib/firestoreApi';
import {sendPushEvent} from '../lib/webPush';
import {formatReadableError} from '../lib/firebase';
import {
  buildInvitePhoneKey,
  buildStudentInviteMessage,
  buildWhatsAppUrl,
  calculateAge,
  firstName,
  formatBatchSchedule,
  formatBirthdayDisplay,
  formatPhoneDisplay,
  formatRupees,
  formatTime12h,
  formatTimestampIST,
  relationLabel,
} from '../lib/helpers';
import {useOwnerAutoPush} from '../lib/useOwnerAutoPush';
import {BatchEditModal} from './BatchEditModal';
import {ConfirmDialog} from './ConfirmDialog';
import {GuidedTour, type TourStep} from './GuidedTour';
import {OwnerFeesManager} from './OwnerFeesManager';
import {OwnerNotificationsManager} from './OwnerNotificationsManager';
import {OwnerScheduleManager, type ScheduleSubTab} from './OwnerScheduleManager';
import {PushNotificationsCard} from './PushNotificationsCard';
import {PWAInstallButton} from './PWAInstallButton';
import {
  StandaloneStudentModal,
  type StandaloneStudentPayload,
} from './StandaloneStudentModal';
import {StudentFormModal} from './StudentFormModal';

interface OwnerAppProps {
  user: UserProfile;
  allUsers: UserProfile[];
  allStudents: StudentRecord[];
  batches: BatchRecord[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  announcements: AnnouncementRecord[];
  fees: FeeRecord[];
  notifications: NotificationRecord[];
  rules: ContentDoc | null;
  terms: ContentDoc | null;
  settings?: AppSettings;
  onSettingsUpdated?: (next: AppSettings) => void;
  onRefreshData: () => Promise<void>;
  onUserUpdated?: (patch: Partial<UserProfile>) => void;
  onSignOut: () => void;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function OwnerApp({
  user,
  allUsers,
  allStudents,
  batches,
  holidays,
  extraClasses,
  announcements,
  fees,
  notifications,
  rules,
  terms,
  settings,
  onSettingsUpdated,
  onRefreshData,
  onUserUpdated,
  onSignOut,
  showToast,
}: OwnerAppProps) {
  const [tab, setTab] = useState<OwnerTab>('home');
  const [moreView, setMoreView] = useState<OwnerMoreView>('menu');
  const [tourOpen, setTourOpen] = useState(false);
  const [waNumberInput, setWaNumberInput] = useState(settings?.ownerWhatsApp || '');
  const [waError, setWaError] = useState<string | null>(null);
  const [waBusy, setWaBusy] = useState(false);
  const [approvalFilter, setApprovalFilter] = useState<'pending' | 'rejected' | 'approved'>(
    'pending',
  );
  const [studentSearch, setStudentSearch] = useState('');

  // Seeding
  const [seeding, setSeeding] = useState(false);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [batchLoadError, setBatchLoadError] = useState<string | null>(null);
  const [batchLoadNotice, setBatchLoadNotice] = useState<string | null>(null);

  // Approvals
  const [approvingUid, setApprovingUid] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<UserProfile | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectBusy, setRejectBusy] = useState(false);

  // Students CRUD
  const [addStudentOwnerPick, setAddStudentOwnerPick] = useState<string>('');
  const [pickClientModalOpen, setPickClientModalOpen] = useState(false);
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [standaloneModalOpen, setStandaloneModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [editingStandaloneStudent, setEditingStandaloneStudent] =
    useState<StudentRecord | null>(null);
  const [removingStudent, setRemovingStudent] = useState<StudentRecord | null>(null);
  const [studentBusy, setStudentBusy] = useState(false);
  const [linkingStudentId, setLinkingStudentId] = useState<string | null>(null);
  const [syncRepairBusy, setSyncRepairBusy] = useState(false);

  // Rules & Terms editor
  const [editingDoc, setEditingDoc] = useState<'rules' | 'terms'>('rules');
  const [draftText, setDraftText] = useState(rules?.text || DEFAULT_RULES_TEXT);
  const [docBusy, setDocBusy] = useState(false);

  // Stage 2: Batches & schedule manager
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchModalMode, setBatchModalMode] = useState<'create' | 'edit'>('edit');
  const [editingBatch, setEditingBatch] = useState<BatchRecord | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [backdatingBatches, setBackdatingBatches] = useState(false);
  const [scheduleInitTab, setScheduleInitTab] = useState<ScheduleSubTab>('calendar');
  const [scheduleOpenAction, setScheduleOpenAction] = useState<'holiday' | 'extra' | null>(null);

  useOwnerAutoPush({
    ownerUid: user.uid,
    batches,
    holidays,
    extraClasses,
    announcements,
    fees,
    notifications,
    onRefreshData,
    showToast,
  });

  useEffect(() => {
    const openFromPath = (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl, window.location.origin);
        if (parsed.searchParams.get('open') === 'fees') {
          setTab('more');
          setMoreView('fees');
          return true;
        }
      } catch {
        // Ignore malformed URL
      }
      return false;
    };

    if (openFromPath(window.location.href)) {
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as {type?: string; url?: string} | undefined;
      if (data?.type === 'ndf-navigate' && typeof data.url === 'string') {
        openFromPath(data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);

  useEffect(() => {
    setWaNumberInput(settings?.ownerWhatsApp || '');
  }, [settings?.ownerWhatsApp]);

  const handleSaveWhatsAppSettings = async () => {
    setWaError(null);
    const cleaned = waNumberInput.trim();
    if (cleaned !== '' && !/^91\d{10}$/.test(cleaned)) {
      setWaError('Use the format 91XXXXXXXXXX (12 digits, no + or spaces).');
      return;
    }
    setWaBusy(true);
    try {
      const saved = await saveOwnerWhatsApp(cleaned, settings ?? DEFAULT_SETTINGS);
      onSettingsUpdated?.(saved);
      showToast(
        cleaned
          ? 'Owner WhatsApp number saved.'
          : 'Owner WhatsApp number cleared.',
      );
    } catch (error) {
      setWaError(formatReadableError(error));
    } finally {
      setWaBusy(false);
    }
  };

  const ownerTourStorageKey = `ndf_tour_seen_owner_${user.uid}`;

  useEffect(() => {
    if (tab !== 'home') return;
    if (user.welcomeShown) return;
    try {
      if (window.localStorage.getItem(ownerTourStorageKey) === '1') return;
    } catch {
      // Ignore storage access errors
    }
    const timer = window.setTimeout(() => {
      setTourOpen(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [tab, user.welcomeShown, ownerTourStorageKey]);

  const completeOwnerTour = async () => {
    setTourOpen(false);
    setTab('home');
    setMoreView('menu');
    try {
      window.localStorage.setItem(ownerTourStorageKey, '1');
    } catch {
      // Ignore storage errors
    }
    if (!user.welcomeShown) {
      onUserUpdated?.({welcomeShown: true});
      try {
        await markWelcomeShown(user.uid);
      } catch {
        // Non-critical UI flag
      }
    }
  };

  const replayOwnerTour = () => {
    setTab('home');
    setMoreView('menu');
    setTourOpen(true);
  };

  const ownerTourSteps = useMemo<TourStep[]>(
    () => [
      {
        id: 'approvals',
        target: 'owner-approvals',
        title: 'Approvals',
        description: 'Review and approve new client registrations right here.',
        onEnter: () => {
          setTab('home');
          setMoreView('menu');
        },
      },
      {
        id: 'students',
        target: 'owner-students',
        title: 'Students',
        description: 'View, add, edit, or link students across all batches.',
        onEnter: () => {
          setTab('home');
          setMoreView('menu');
        },
      },
      {
        id: 'mark-holiday',
        target: 'owner-mark-holiday',
        title: 'Mark holiday',
        description: 'Declare a studio or batch holiday and notify affected families.',
        onEnter: () => {
          setTab('home');
          setMoreView('menu');
        },
      },
      {
        id: 'add-extra',
        target: 'owner-add-extra',
        title: 'Add extra class',
        description: 'Schedule a make-up or extra class with an instant alert.',
        onEnter: () => {
          setTab('home');
          setMoreView('menu');
        },
      },
      {
        id: 'batches',
        target: 'owner-more-batches',
        title: 'Batches',
        description: 'Manage batch fees, status, and weekly timetables here.',
        onEnter: () => {
          setTab('more');
          setMoreView('menu');
        },
      },
      {
        id: 'fees',
        target: 'owner-more-fees',
        title: 'Fees',
        description: 'Approve payments, track late fees, and send reminders.',
        onEnter: () => {
          setTab('more');
          setMoreView('menu');
        },
      },
    ],
    [],
  );

  const clientUsers = useMemo(() => allUsers.filter((u) => u.role === 'client'), [allUsers]);
  const approvedClients = useMemo(
    () => clientUsers.filter((u) => u.status === 'approved'),
    [clientUsers],
  );
  const pendingClients = useMemo(
    () => clientUsers.filter((u) => u.status === 'pending'),
    [clientUsers],
  );
  const rejectedClients = useMemo(
    () => clientUsers.filter((u) => u.status === 'rejected'),
    [clientUsers],
  );
  const pendingFees = useMemo(
    () => fees.filter((f) => f.status === 'pending'),
    [fees],
  );
  const dueFees = useMemo(
    () => fees.filter((f) => f.status === 'due'),
    [fees],
  );

  const userMap = useMemo(() => new Map(allUsers.map((u) => [u.uid, u])), [allUsers]);
  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);
  const activeStudents = useMemo(() => allStudents.filter((s) => s.active), [allStudents]);

  const studentsByUser = useMemo(() => {
    const map = new Map<string, StudentRecord[]>();
    allStudents.forEach((s) => {
      if (!s.active) return;
      const list = map.get(s.userId) ?? [];
      list.push(s);
      map.set(s.userId, list);
    });
    return map;
  }, [allStudents]);

  const findMatchingClient = (
    countryCode: string | undefined,
    phone: string | undefined,
    email: string | undefined,
  ): UserProfile | undefined => {
    const phoneKey = phone ? buildInvitePhoneKey(countryCode || '+91', phone) : '';
    const lowerEmail = email?.trim().toLowerCase() || '';
    return clientUsers.find((u) => {
      if (phoneKey && u.phone && buildInvitePhoneKey(u.countryCode || '+91', u.phone) === phoneKey) {
        return true;
      }
      if (lowerEmail && u.email && u.email.trim().toLowerCase() === lowerEmail) {
        return true;
      }
      return false;
    });
  };

  const unlinkedMatches = useMemo(() => {
    const list: {student: StudentRecord; user: UserProfile}[] = [];
    for (const s of activeStudents) {
      if (!s.standalone) continue;
      const matched = findMatchingClient(s.contactCountryCode, s.contactPhone, s.contactEmail);
      if (matched) list.push({student: s, user: matched});
    }
    return list;
  }, [activeStudents, clientUsers]);

  const unlinkedMatchMap = useMemo(
    () => new Map(unlinkedMatches.map((m) => [m.student.id, m.user])),
    [unlinkedMatches],
  );

  const missingInviteKeys = useMemo(() => {
    return activeStudents.filter((s) => {
      if (!s.standalone || !s.contactPhone) return false;
      const expectedKey = buildInvitePhoneKey(s.contactCountryCode || '+91', s.contactPhone);
      const emailNeedsLower = Boolean(s.contactEmail && s.contactEmail !== s.contactEmail.trim().toLowerCase());
      return s.invitePhoneKey !== expectedKey || emailNeedsLower;
    });
  }, [activeStudents]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return activeStudents;
    return activeStudents.filter((s) => {
      const parent = userMap.get(s.userId);
      return (
        s.name.toLowerCase().includes(q) ||
        (parent?.name.toLowerCase().includes(q) ?? false) ||
        (parent?.phone.includes(q) ?? false) ||
        (s.contactName?.toLowerCase().includes(q) ?? false) ||
        (s.contactPhone?.includes(q) ?? false) ||
        (s.contactEmail?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [activeStudents, studentSearch, userMap]);

  const needsSeed = batches.length < 10 || !rules || !terms;
  const missingBatches = batches.length < 10;
  const batchesAfterTestDate = useMemo(
    () =>
      batches.some(
        (b) => b.schedules.length > 0 && b.schedules[0].from > DEFAULT_TEST_LAUNCH_DATE,
      ),
    [batches],
  );
  const todayIST = getNowIST();
  const todaySessions = useMemo(
    () =>
      buildDaySessions({
        dateStr: todayIST.date,
        batches,
        batchIds: batches.map((b) => b.id),
        holidays,
        extraClasses,
        nowIST: todayIST,
      }),
    [todayIST, batches, holidays, extraClasses],
  );

  const extractDetailedError = (error: unknown): string => {
    const friendly = formatReadableError(error);
    const raw = error instanceof Error ? error.message : String(error);
    try {
      const parsed = JSON.parse(raw) as {error?: string; operationType?: string; path?: string};
      if (parsed.error && parsed.error !== friendly) {
        return `${friendly} (${parsed.error})`;
      }
    } catch {
      if (raw && raw !== friendly) {
        return `${friendly} (${raw})`;
      }
    }
    return friendly;
  };

  const handleLoadStartingBatches = async () => {
    if (user.role !== 'owner') {
      setBatchLoadError('Only the studio owner can load starting batches.');
      return;
    }
    setLoadingBatches(true);
    setBatchLoadError(null);
    setBatchLoadNotice(null);
    try {
      const result = await loadStartingBatches();
      await onRefreshData();
      const msg =
        result.created === 0
          ? 'All 10 starting batches are already loaded. No duplicates created.'
          : `Added ${result.created} starting ${result.created === 1 ? 'batch' : 'batches'}${
              result.skipped > 0 ? ` (${result.skipped} already existed, skipped).` : '.'
            }`;
      setBatchLoadNotice(msg);
      showToast(msg);
    } catch (error) {
      const detail = extractDetailedError(error);
      setBatchLoadError(detail);
      showToast(formatReadableError(error), 'error');
    } finally {
      setLoadingBatches(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    setBatchLoadError(null);
    setBatchLoadNotice(null);
    try {
      const result = await seedStartingData(batches, Boolean(rules), Boolean(terms));
      await onRefreshData();
      const msg = `Loaded ${result.batchesCreated} batches and ${result.contentCreated} starting docs.`;
      setBatchLoadNotice(msg);
      showToast(msg);
    } catch (error) {
      const detail = extractDetailedError(error);
      setBatchLoadError(detail);
      showToast(formatReadableError(error), 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateBatch = async (
    batchId: string,
    data: {
      name: string;
      className: string;
      group: BatchGroup;
      fee: number;
      schedules: BatchSchedule[];
      active: boolean;
    },
  ) => {
    setBatchBusy(true);
    try {
      await createBatch(batchId, data);
      showToast(`${data.name} created.`);
      setBatchModalOpen(false);
      setEditingBatch(null);
      await onRefreshData();
    } catch (error) {
      const msg = formatReadableError(error);
      showToast(msg, 'error');
      throw error;
    } finally {
      setBatchBusy(false);
    }
  };

  const handleSaveBatch = async (
    batchId: string,
    data: {
      name: string;
      className: string;
      group: BatchGroup;
      fee: number;
      schedules: BatchSchedule[];
      active: boolean;
    },
  ) => {
    setBatchBusy(true);
    try {
      await updateBatch(batchId, data);
      showToast(`${data.name} saved.`);
      setBatchModalOpen(false);
      setEditingBatch(null);
      await onRefreshData();
    } catch (error) {
      const msg = formatReadableError(error);
      showToast(msg, 'error');
      throw error;
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBackdateToDec1 = async () => {
    setBackdatingBatches(true);
    setBatchLoadError(null);
    setBatchLoadNotice(null);
    try {
      const updated = await backdateBatchSchedulesStart(batches, DEFAULT_TEST_LAUNCH_DATE);
      await onRefreshData();
      const msg =
        updated === 0
          ? `All batch schedules already start on or before ${DEFAULT_TEST_LAUNCH_DATE}.`
          : `Updated ${updated} ${updated === 1 ? 'batch' : 'batches'} to start from ${DEFAULT_TEST_LAUNCH_DATE}.`;
      setBatchLoadNotice(msg);
      showToast(msg);
    } catch (error) {
      const detail = extractDetailedError(error);
      setBatchLoadError(detail);
      showToast(formatReadableError(error), 'error');
    } finally {
      setBackdatingBatches(false);
    }
  };

  const handleApprove = async (target: UserProfile) => {
    setApprovingUid(target.uid);
    try {
      await approveUser(target.uid);
      try {
        await createApprovalNotification(target.uid, target.name);
      } catch {
        // Non-fatal if approval notice write fails
      }
      let pushCount = 0;
      try {
        const pushRes = await sendPushEvent({kind: 'approval', clientUid: target.uid});
        pushCount = pushRes.sent;
      } catch {
        // Non-fatal if push cannot be delivered
      }
      showToast(
        pushCount > 0
          ? `${target.name} approved. Confirmation push sent to ${pushCount} ${pushCount === 1 ? 'device' : 'devices'}.`
          : `${target.name} approved. In-app confirmation notice saved.`,
      );
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setApprovingUid(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    setRejectBusy(true);
    try {
      await rejectUser(rejectTarget.uid, rejectReason);
      showToast(`${rejectTarget.name} marked as needing update.`);
      setRejectTarget(null);
      setRejectReason('');
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setRejectBusy(false);
    }
  };

  const openRulesEditor = (docType: 'rules' | 'terms') => {
    setEditingDoc(docType);
    setDraftText(
      docType === 'rules'
        ? rules?.text || DEFAULT_RULES_TEXT
        : terms?.text || DEFAULT_TERMS_TEXT,
    );
    setTab('more');
    setMoreView('rules');
  };

  const handleSaveDoc = async () => {
    const trimmed = draftText.trim();
    if (!trimmed) {
      showToast('Text cannot be empty.', 'error');
      return;
    }
    const currentVersion =
      editingDoc === 'rules' ? rules?.version ?? 0 : terms?.version ?? 0;
    const nextVersion = currentVersion + 1;
    setDocBusy(true);
    try {
      await saveContentDoc(editingDoc, trimmed, nextVersion);
      await onRefreshData();
      showToast(
        `${editingDoc === 'rules' ? 'Class rules' : 'Terms and Conditions'} saved (v${nextVersion}).`,
      );
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setDocBusy(false);
    }
  };

  const handleSaveStudent = async (data: {
    name: string;
    relation: Relation;
    birthday: string;
    batchIds: string[];
  }) => {
    setStudentBusy(true);
    try {
      if (editingStudent) {
        await updateStudent(editingStudent.id, data);
        showToast(`${data.name} updated.`);
      } else if (addStudentOwnerPick) {
        await addStudent(addStudentOwnerPick, data);
        showToast(`${data.name} added.`);
      }
      setStudentModalOpen(false);
      setEditingStudent(null);
      setAddStudentOwnerPick('');
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setStudentBusy(false);
    }
  };

  const handleSaveStandaloneStudent = async (data: StandaloneStudentPayload) => {
    setStudentBusy(true);
    try {
      if (editingStandaloneStudent) {
        await updateStandaloneStudent(editingStandaloneStudent, {
          name: data.name,
          relation: data.relation,
          birthday: data.birthday,
          batchIds: data.batchIds,
          contactName: data.contactName,
          contactCountryCode: data.contactCountryCode,
          contactPhone: data.contactPhone,
          contactEmail: data.contactEmail,
        });
        showToast(`${data.name} updated.`);
        setStandaloneModalOpen(false);
        setEditingStandaloneStudent(null);
      } else {
        const matched = findMatchingClient(
          data.contactCountryCode,
          data.contactPhone,
          data.contactEmail,
        );
        if (matched) {
          await addStudentForExistingClient({
            targetUserId: matched.uid,
            name: data.name,
            relation: data.relation,
            birthday: data.birthday,
            batchIds: data.batchIds,
          });
          showToast(`Synced directly to ${matched.name}'s account!`);
        } else {
          await addStandaloneStudent({
            name: data.name,
            relation: data.relation,
            birthday: data.birthday,
            batchIds: data.batchIds,
            contactName: data.contactName,
            contactCountryCode: data.contactCountryCode,
            contactPhone: data.contactPhone,
            contactEmail: data.contactEmail || undefined,
          });
          showToast(`${data.name} added. Send the WhatsApp invite below.`);
        }
      }
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
      throw error;
    } finally {
      setStudentBusy(false);
    }
  };

  const handleLinkStudent = async (student: StudentRecord, targetUser: UserProfile) => {
    setLinkingStudentId(student.id);
    try {
      await linkStandaloneStudentToUser(student, targetUser.uid);
      showToast(`${student.name} linked to ${targetUser.name}'s account!`);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setLinkingStudentId(null);
    }
  };

  const handleLinkAllMatched = async () => {
    if (unlinkedMatches.length === 0) return;
    setSyncRepairBusy(true);
    try {
      for (const match of unlinkedMatches) {
        await linkStandaloneStudentToUser(match.student, match.user.uid);
      }
      showToast(
        `Linked ${unlinkedMatches.length} matched ${unlinkedMatches.length === 1 ? 'student' : 'students'} to existing accounts.`,
      );
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setSyncRepairBusy(false);
    }
  };

  const handleRepairInviteDocs = async () => {
    setSyncRepairBusy(true);
    try {
      const count = await repairStandaloneInviteDocs(activeStudents.filter((s) => s.standalone));
      showToast(
        count === 0
          ? 'All invited students are already ready for phone sync.'
          : `Phone sync enabled for ${count} ${count === 1 ? 'invite' : 'invites'}.`,
      );
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setSyncRepairBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removingStudent) return;
    setStudentBusy(true);
    try {
      await softRemoveStudent(removingStudent.id);
      if (removingStudent.standalone) {
        await removeStandaloneInviteEntry(removingStudent);
      }
      showToast(`${removingStudent.name} removed. Fee history is kept.`);
      setRemovingStudent(null);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setStudentBusy(false);
    }
  };

  const openMoreSubView = (view: OwnerMoreView) => {
    if (view === 'rules') {
      openRulesEditor(editingDoc);
      return;
    }
    setTab('more');
    setMoreView(view);
  };

  const approvalList =
    approvalFilter === 'pending'
      ? pendingClients
      : approvalFilter === 'rejected'
        ? rejectedClients
        : approvedClients;

  const navItems: {id: OwnerTab; label: string; icon: typeof Home; badge?: number}[] = [
    {id: 'home', label: 'Home', icon: Home},
    {
      id: 'approvals',
      label: 'Approvals',
      icon: CheckSquare,
      badge: pendingClients.length > 0 ? pendingClients.length : undefined,
    },
    {id: 'students', label: 'Students', icon: Users},
    {id: 'more', label: 'More', icon: Menu},
  ];

  const targetAccountName = editingStudent
    ? userMap.get(editingStudent.userId)?.name || ''
    : userMap.get(addStudentOwnerPick)?.name || '';

  return (
    <div className="flex min-h-dvh flex-col bg-canvas lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-line bg-surface lg:flex lg:flex-col lg:justify-between">
        <div>
          <div className="flex h-16 items-center gap-3 border-b border-line px-6">
            <img src="/logo-plum.png" alt="NDF" className="h-6 w-auto object-contain" />
            <span className="text-[15px] font-bold text-ink whitespace-nowrap">NDF Owner</span>
          </div>
          <nav className="space-y-1 p-3" aria-label="Owner navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === 'more') setMoreView('menu');
                  }}
                  className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[14px] px-3.5 text-[15px] font-semibold transition ${
                    active ? 'bg-plum-soft text-plum' : 'text-muted hover:bg-canvas hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-plum px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mt-2 space-y-1 border-t border-line p-3">
            <button
              type="button"
              onClick={() => openMoreSubView('batches')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'batches'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <Layers className="h-4 w-4" aria-hidden="true" />
              <span>Batches</span>
            </button>
            <button
              type="button"
              onClick={() => openMoreSubView('holidays')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'holidays'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              <span>Holidays &amp; extra</span>
            </button>
            <button
              type="button"
              onClick={() => openMoreSubView('notifications')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'notifications'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span>Event notices</span>
            </button>
            <button
              type="button"
              onClick={() => openMoreSubView('fees')}
              className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'fees'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <span className="flex items-center gap-3">
                <Wallet className="h-4 w-4" aria-hidden="true" />
                <span>Fees</span>
              </span>
              {pendingFees.length > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-plum px-1.5 text-[11px] font-bold text-white tabular-nums">
                  {pendingFees.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => openMoreSubView('rules')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'rules'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>Rules and terms</span>
            </button>
            <button
              type="button"
              onClick={() => openMoreSubView('settings')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'settings'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </div>

        <div className="border-t border-line p-4 space-y-3">
          <div className="px-1">
            <div className="truncate text-[14px] font-semibold text-ink">{user.name}</div>
            <div className="truncate text-[12px] text-muted">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="flex min-h-[44px] w-full items-center gap-2 rounded-[12px] px-3 text-[14px] font-semibold text-muted hover:bg-plum-soft hover:text-plum"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-md pt-safe lg:hidden">
        <div className="flex h-14 items-center justify-between px-5">
          <img src="/logo-plum.png" alt="NDF" className="h-6 w-auto object-contain" />
          <span className="text-[13px] font-semibold text-plum">Owner</span>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 pb-28 lg:px-10 lg:py-8 lg:pb-12">
        {tab === 'home' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">
                Hi {firstName(user.name)}
              </h1>
              <p className="mt-1 text-[14px] text-muted">Neha Dance and Fitness · Studio overview</p>
            </div>

            {needsSeed && (
              <div className="ndf-card border-plum/30 bg-plum-soft/55 p-5 sm:p-6 space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-plum text-white">
                      <Database className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h2 className="text-[17px] font-bold text-ink">
                        {missingBatches ? 'Load starting batches' : 'Load starting data'}
                      </h2>
                      <p className="mt-1 text-[14px] leading-relaxed text-muted">
                        Adds the 10 starting batches from the Backend Schema (using the same IDs,
                        without creating duplicates) so clients can register.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row shrink-0">
                    {missingBatches && (
                      <button
                        type="button"
                        onClick={() => void handleLoadStartingBatches()}
                        disabled={loadingBatches || seeding}
                        className="ndf-btn-primary whitespace-nowrap"
                      >
                        {loadingBatches ? 'Loading...' : 'Load starting batches'}
                      </button>
                    )}
                    {(!rules || !terms) && (
                      <button
                        type="button"
                        onClick={() => void handleSeed()}
                        disabled={seeding || loadingBatches}
                        className={
                          missingBatches
                            ? 'ndf-btn-secondary whitespace-nowrap'
                            : 'ndf-btn-primary whitespace-nowrap'
                        }
                      >
                        {seeding ? 'Loading...' : 'Load starting data'}
                      </button>
                    )}
                  </div>
                </div>

                {batchLoadError && (
                  <div
                    role="alert"
                    className="rounded-[12px] border border-late-fg/20 bg-late-bg px-4 py-3 text-[13px] leading-relaxed text-late-fg"
                  >
                    <strong className="font-semibold">Could not load batches:</strong>{' '}
                    {batchLoadError}
                  </div>
                )}

                {batchLoadNotice && !batchLoadError && (
                  <div
                    role="status"
                    className="rounded-[12px] bg-paid-bg px-4 py-3 text-[13px] font-semibold text-paid-fg"
                  >
                    {batchLoadNotice}
                  </div>
                )}
              </div>
            )}

            {/* Quick KPI row */}
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <button
                type="button"
                data-tour="owner-approvals"
                onClick={() => {
                  setApprovalFilter('pending');
                  setTab('approvals');
                }}
                className="ndf-card p-4 text-left transition hover:border-plum/40"
              >
                <div className="text-[13px] text-muted">Pending approvals</div>
                <div className="mt-1 text-[26px] font-bold text-plum tabular-nums">
                  {pendingClients.length}
                </div>
              </button>
              <button
                type="button"
                data-tour="owner-students"
                onClick={() => setTab('students')}
                className="ndf-card p-4 text-left transition hover:border-plum/40"
              >
                <div className="text-[13px] text-muted">Active students</div>
                <div className="mt-1 text-[26px] font-bold text-ink tabular-nums">
                  {activeStudents.length}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setApprovalFilter('approved');
                  setTab('approvals');
                }}
                className="ndf-card p-4 text-left transition hover:border-plum/40"
              >
                <div className="text-[13px] text-muted">Approved families</div>
                <div className="mt-1 text-[26px] font-bold text-ink tabular-nums">
                  {approvedClients.length}
                </div>
              </button>
              <button
                type="button"
                onClick={() => openMoreSubView('fees')}
                className="ndf-card p-4 text-left transition hover:border-plum/40"
              >
                <div className="text-[13px] text-muted">Due fees</div>
                <div className="mt-1 text-[26px] font-bold text-ink tabular-nums">
                  {dueFees.length}
                </div>
                {pendingFees.length > 0 && (
                  <div className="mt-0.5 text-[11px] font-semibold text-plum tabular-nums">
                    {pendingFees.length} to approve
                  </div>
                )}
              </button>
            </div>

            {/* Two large owner quick buttons per UI/UX doc */}
            <div className="grid gap-3.5 sm:grid-cols-2">
              <button
                type="button"
                data-tour="owner-mark-holiday"
                onClick={() => {
                  setScheduleInitTab('holidays');
                  setScheduleOpenAction('holiday');
                  openMoreSubView('holidays');
                }}
                className="ndf-btn-primary min-h-[60px] w-full text-[16px]"
              >
                <CalendarDays className="h-5 w-5" aria-hidden="true" />
                <span>Mark holiday</span>
              </button>
              <button
                type="button"
                data-tour="owner-add-extra"
                onClick={() => {
                  setScheduleInitTab('extra');
                  setScheduleOpenAction('extra');
                  openMoreSubView('holidays');
                }}
                className="ndf-btn-secondary min-h-[60px] w-full text-[16px]"
              >
                <CalendarPlus className="h-5 w-5" aria-hidden="true" />
                <span>Add extra class</span>
              </button>
            </div>

            {/* Today's classes preview (Stage 2 automatic schedule) */}
            <div className="ndf-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[17px] font-semibold text-ink">Today&apos;s classes</h2>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleInitTab('calendar');
                    setScheduleOpenAction(null);
                    openMoreSubView('holidays');
                  }}
                  className="text-[14px] font-semibold text-plum hover:underline"
                >
                  Open calendar
                </button>
              </div>
              {todaySessions.length === 0 ? (
                <p className="mt-3 text-[14px] text-muted">No classes scheduled today.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {todaySessions.map((session) => (
                    <li
                      key={session.key}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-ink truncate">
                          {session.batchName}
                        </div>
                        <div className="text-[13px] text-muted tabular-nums">
                          {formatTime12h(session.start)}–{formatTime12h(session.end)}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                          session.kind === 'holiday'
                            ? 'bg-late-bg text-late-fg'
                            : session.isHeld
                              ? 'bg-paid-bg text-paid-fg'
                              : session.kind === 'extra'
                                ? 'bg-plum-soft text-plum'
                                : 'bg-pending-bg text-pending-fg'
                        }`}
                      >
                        {session.kind === 'holiday'
                          ? 'Holiday'
                          : session.kind === 'extra'
                            ? session.isHeld
                              ? 'Extra · Held'
                              : 'Extra'
                            : session.isHeld
                              ? 'Held'
                              : 'Upcoming'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Pending preview */}
            <div className="ndf-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[17px] font-semibold text-ink">Waiting for approval</h2>
                <button
                  type="button"
                  onClick={() => {
                    setApprovalFilter('pending');
                    setTab('approvals');
                  }}
                  className="text-[14px] font-semibold text-plum hover:underline"
                >
                  View all
                </button>
              </div>
              {pendingClients.length === 0 ? (
                <p className="mt-3 text-[14px] text-muted">No pending registrations right now.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {pendingClients.slice(0, 3).map((client) => {
                    const stList = studentsByUser.get(client.uid) ?? [];
                    return (
                      <li
                        key={client.uid}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div>
                          <div className="text-[15px] font-semibold text-ink">{client.name}</div>
                          <div className="text-[13px] text-muted">
                            {formatPhoneDisplay(client.phone, client.countryCode)}
                            {stList.length > 0
                              ? ` · ${stList.map((s) => s.name).join(', ')}`
                              : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleApprove(client)}
                          disabled={approvingUid === client.uid}
                          className="ndf-btn-primary min-h-[40px] px-4 text-[14px]"
                        >
                          {approvingUid === client.uid ? 'Approving...' : 'Approve'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="ndf-card p-5 space-y-3">
              <h2 className="text-[17px] font-semibold text-ink">How to add data</h2>
              <ul className="space-y-2 text-[14px] leading-relaxed text-muted">
                <li>
                  <strong className="text-ink">1. Starting batches &amp; text:</strong> Tap{' '}
                  <button
                    type="button"
                    onClick={() => openMoreSubView('batches')}
                    className="font-semibold text-plum underline underline-offset-2"
                  >
                    Batches
                  </button>{' '}
                  (or Load starting data above) once to load the 10 batches, default Rules, Terms,
                  and settings.
                </li>
                <li>
                  <strong className="text-ink">2. Rules &amp; Terms:</strong> Open{' '}
                  <button
                    type="button"
                    onClick={() => openMoreSubView('rules')}
                    className="font-semibold text-plum underline underline-offset-2"
                  >
                    Rules and terms
                  </button>{' '}
                  to replace placeholder text and publish new versions.
                </li>
                <li>
                  <strong className="text-ink">3. Clients &amp; students:</strong> Approve new
                  sign-ups in{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setApprovalFilter('pending');
                      setTab('approvals');
                    }}
                    className="font-semibold text-plum underline underline-offset-2"
                  >
                    Approvals
                  </button>
                  , then add or edit students in{' '}
                  <button
                    type="button"
                    onClick={() => setTab('students')}
                    className="font-semibold text-plum underline underline-offset-2"
                  >
                    Students
                  </button>
                  .
                </li>
              </ul>
            </div>

            <PushNotificationsCard uid={user.uid} role="owner" showToast={showToast} />

            <PWAInstallButton variant="card" />
          </div>
        )}

        {tab === 'approvals' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">Approvals</h1>
              <p className="mt-1 text-[14px] text-muted">
                Registrations below.{' '}
                <button
                  type="button"
                  onClick={() => openMoreSubView('fees')}
                  className="font-semibold text-plum hover:underline"
                >
                  {pendingFees.length > 0
                    ? `${pendingFees.length} payment ${pendingFees.length === 1 ? 'request' : 'requests'} waiting in Fees`
                    : 'Manage payment requests in Fees'}
                </button>
                .
              </p>
            </div>

            {/* Segmented filter */}
            <div className="inline-flex rounded-[14px] bg-plum-soft/70 p-1">
              {(
                [
                  {id: 'pending', label: `Pending (${pendingClients.length})`},
                  {id: 'rejected', label: `Needs update (${rejectedClients.length})`},
                  {id: 'approved', label: `Approved (${approvedClients.length})`},
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setApprovalFilter(item.id)}
                  className={`min-h-[40px] rounded-[10px] px-3.5 text-[13px] font-semibold whitespace-nowrap transition ${
                    approvalFilter === item.id
                      ? 'bg-surface text-plum'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {approvalList.length === 0 ? (
              <div className="ndf-card p-6 text-center text-[15px] text-muted">
                Nothing here yet.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {approvalList.map((client) => {
                  const stList = studentsByUser.get(client.uid) ?? [];
                  return (
                    <div key={client.uid} className="ndf-card flex flex-col justify-between p-5">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className="text-[17px] font-bold text-ink truncate">
                              {client.name}
                            </h2>
                            <p className="mt-0.5 text-[13px] text-muted tabular-nums">
                              {formatPhoneDisplay(client.phone, client.countryCode)}
                            </p>
                            <p className="text-[13px] text-muted truncate">{client.email}</p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold ${
                              client.status === 'approved'
                                ? 'bg-paid-bg text-paid-fg'
                                : client.status === 'rejected'
                                  ? 'bg-late-bg text-late-fg'
                                  : 'bg-pending-bg text-pending-fg'
                            }`}
                          >
                            {client.status === 'approved'
                              ? 'Approved'
                              : client.status === 'rejected'
                                ? 'Needs update'
                                : 'Pending'}
                          </span>
                        </div>

                        {stList.length > 0 && (
                          <div className="mt-4 space-y-2 border-t border-line pt-3">
                            {stList.map((st) => {
                              const age = calculateAge(st.birthday);
                              return (
                                <div key={st.id} className="rounded-[12px] bg-canvas p-3">
                                  <div className="text-[14px] font-semibold text-ink">
                                    {st.name}
                                  </div>
                                  <div className="text-[13px] text-muted">
                                    {relationLabel(st.relation)}
                                    <span aria-hidden="true"> · </span>
                                    <span className="tabular-nums">
                                      {formatBirthdayDisplay(st.birthday)}
                                      {age !== null ? ` (${age} yrs)` : ''}
                                    </span>
                                  </div>
                                  <div className="mt-1.5 text-[13px] text-ink">
                                    {st.batchIds
                                      .map((id) => batchMap.get(id)?.name || id)
                                      .join(' · ')}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {client.status === 'rejected' && client.rejectionReason && (
                          <p className="mt-3 rounded-[10px] bg-late-bg/60 px-3 py-2 text-[13px] text-late-fg">
                            Note: {client.rejectionReason}
                          </p>
                        )}
                      </div>

                      {client.status === 'pending' && (
                        <div className="mt-5 space-y-2.5 border-t border-line pt-4">
                          <a
                            href={`https://wa.me/${(client.countryCode || '+91').replace(/\D/g, '')}${client.phone.replace(/\D/g, '')}?text=${encodeURIComponent('Hello! Please reply YES to confirm your NDF registration.')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[14px] bg-paid-bg px-4 text-[14px] font-semibold text-paid-fg transition hover:opacity-90"
                          >
                            <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                          <div className="flex gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setRejectTarget(client);
                                setRejectReason('');
                              }}
                              className="ndf-btn-ghost flex-1 min-h-[44px] text-[14px] text-late-fg hover:bg-late-bg hover:border-late-fg/20"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleApprove(client)}
                              disabled={approvingUid === client.uid}
                              className="ndf-btn-primary flex-1 min-h-[44px] text-[14px]"
                            >
                              {approvingUid === client.uid ? 'Approving...' : 'Approve'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'students' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-[24px] font-bold tracking-tight text-ink">
                  Students &amp; clients
                </h1>
                <p className="mt-1 text-[14px] text-muted">
                  {activeStudents.length} active {activeStudents.length === 1 ? 'student' : 'students'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickClientModalOpen(true)}
                className="ndf-btn-primary whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add student</span>
              </button>
            </div>

            {(unlinkedMatches.length > 0 || missingInviteKeys.length > 0) && (
              <div className="ndf-card border-plum/30 bg-plum-soft/55 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-[14px] font-bold text-ink">Sync updates available</div>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
                    {unlinkedMatches.length > 0
                      ? `${unlinkedMatches.length} invited ${unlinkedMatches.length === 1 ? 'student matches' : 'students match'} an existing account. `
                      : ''}
                    {missingInviteKeys.length > 0
                      ? `${missingInviteKeys.length} older ${missingInviteKeys.length === 1 ? 'invite needs' : 'invites need'} phone sync enabled.`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {unlinkedMatches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleLinkAllMatched()}
                      disabled={syncRepairBusy}
                      className="ndf-btn-primary min-h-[40px] px-3.5 text-[13px] whitespace-nowrap"
                    >
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {syncRepairBusy
                          ? 'Syncing...'
                          : `Link matched (${unlinkedMatches.length})`}
                      </span>
                    </button>
                  )}
                  {missingInviteKeys.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRepairInviteDocs()}
                      disabled={syncRepairBusy}
                      className="ndf-btn-secondary min-h-[40px] px-3.5 text-[13px] whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${syncRepairBusy ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Enable phone sync</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search student, parent name, or phone"
                className="ndf-input pl-10"
              />
            </div>

            {filteredStudents.length === 0 ? (
              <div className="ndf-card p-6 text-center text-[15px] text-muted">
                Nothing here yet.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredStudents.map((student) => {
                  const account = userMap.get(student.userId);
                  const isStandalone = Boolean(student.standalone);
                  const displayContactName = isStandalone
                    ? student.contactName || 'Invited contact'
                    : account?.name || 'Account';
                  const displayPhone = isStandalone
                    ? student.contactPhone
                    : account?.phone;
                  const displayCC = isStandalone
                    ? student.contactCountryCode
                    : account?.countryCode;
                  const age = calculateAge(student.birthday);
                  const studentBatchNames = student.batchIds.map(
                    (id) => batchMap.get(id)?.name || id,
                  );
                  const inviteUrl =
                    isStandalone && student.contactPhone
                      ? buildWhatsAppUrl(
                          student.contactPhone,
                          student.contactCountryCode,
                          buildStudentInviteMessage({
                            contactName: student.contactName || '',
                            studentName: student.name,
                            batchNames: studentBatchNames,
                          }),
                        )
                      : null;

                  return (
                    <div key={student.id} className="ndf-card flex flex-col justify-between p-5">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="text-[17px] font-bold text-ink">{student.name}</h2>
                              {isStandalone && (
                                <span className="rounded-full bg-pending-bg px-2.5 py-0.5 text-[11px] font-semibold text-pending-fg">
                                  Invited
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[13px] text-muted">
                              {relationLabel(student.relation)}
                              <span aria-hidden="true"> · </span>
                              <span className="tabular-nums">
                                {student.birthday
                                  ? age !== null
                                    ? `${age} yrs`
                                    : formatBirthdayDisplay(student.birthday)
                                  : 'Birthday not added'}
                              </span>
                            </p>
                          </div>
                          <span className="text-right text-[12px] font-semibold text-muted shrink-0">
                            {displayContactName}
                          </span>
                        </div>

                        {displayPhone && (
                          <p className="mt-1 text-[13px] text-muted tabular-nums">
                            {formatPhoneDisplay(displayPhone, displayCC)}
                          </p>
                        )}
                        {isStandalone && student.contactEmail && (
                          <p className="text-[13px] text-muted truncate">{student.contactEmail}</p>
                        )}

                        <div className="mt-3 border-t border-line pt-3 text-[14px] text-ink">
                          {studentBatchNames.join(' · ')}
                        </div>
                      </div>

                      <div className="mt-5 space-y-2.5 border-t border-line pt-4">
                        {isStandalone && unlinkedMatchMap.get(student.id) && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleLinkStudent(student, unlinkedMatchMap.get(student.id)!)
                            }
                            disabled={linkingStudentId === student.id || syncRepairBusy}
                            className="ndf-btn-primary w-full min-h-[42px] text-[13px]"
                          >
                            <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                              {linkingStudentId === student.id
                                ? 'Linking...'
                                : `Link to ${unlinkedMatchMap.get(student.id)!.name}`}
                            </span>
                          </button>
                        )}
                        {inviteUrl && (
                          <a
                            href={inviteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[12px] bg-paid-bg px-4 text-[13px] font-semibold text-paid-fg transition hover:opacity-90"
                          >
                            <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>WhatsApp invite</span>
                          </a>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (isStandalone) {
                                setEditingStandaloneStudent(student);
                                setStandaloneModalOpen(true);
                              } else {
                                setEditingStudent(student);
                                setStudentModalOpen(true);
                              }
                            }}
                            className="ndf-btn-secondary flex-1 min-h-[44px] text-[14px]"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemovingStudent(student)}
                            className="ndf-btn-ghost min-h-[44px] px-3.5 text-[14px] text-late-fg hover:bg-late-bg hover:border-late-fg/20"
                            aria-label={`Remove ${student.name}`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'more' && moreView === 'menu' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">More</h1>
              <p className="mt-1 text-[14px] text-muted">{user.email}</p>
            </div>

            <div className="ndf-card divide-y divide-line overflow-hidden">
              {(
                [
                  {
                    id: 'batches',
                    label: 'Batches',
                    sub: `${batches.length} loaded · edit fees & timetables`,
                    icon: Layers,
                  },
                  {
                    id: 'holidays',
                    label: 'Holidays and extra classes',
                    sub: `${holidays.length} holidays · ${extraClasses.length} extra · calendar`,
                    icon: CalendarDays,
                  },
                  {
                    id: 'notifications',
                    label: 'Event notifications',
                    sub: `${announcements.length} messages · customize & schedule`,
                    icon: Bell,
                  },
                  {
                    id: 'fees',
                    label: 'Fees',
                    sub: `${dueFees.length} due · ${pendingFees.length} to approve · reminders`,
                    icon: Wallet,
                  },
                  {
                    id: 'rules',
                    label: 'Rules and terms',
                    sub: 'Edit and publish new versions',
                    icon: FileText,
                  },
                  {
                    id: 'settings',
                    label: 'Settings',
                    sub: settings?.ownerWhatsApp
                      ? `WhatsApp: ${settings.ownerWhatsApp}`
                      : 'Set owner WhatsApp number for Help',
                    icon: Settings,
                  },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-tour={
                      item.id === 'batches'
                        ? 'owner-more-batches'
                        : item.id === 'fees'
                          ? 'owner-more-fees'
                          : undefined
                    }
                    onClick={() => openMoreSubView(item.id)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-canvas"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-plum-soft text-plum">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-semibold leading-snug text-ink">{item.label}</div>
                        <div className="text-[13px] leading-snug text-muted tabular-nums">{item.sub}</div>
                      </div>
                    </div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
                  </button>
                );
              })}
              <button
                type="button"
                onClick={replayOwnerTour}
                className="flex min-h-[64px] w-full items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-canvas"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-plum-soft text-plum">
                    <HelpCircle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold leading-snug text-ink">Replay tour</div>
                    <div className="text-[13px] leading-snug text-muted">
                      Walk through owner tools again
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
              </button>
            </div>

            <PWAInstallButton variant="card" />

            <button type="button" onClick={onSignOut} className="ndf-btn-ghost w-full">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        )}

        {tab === 'more' && moreView === 'batches' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMoreView('menu')}
                  aria-label="Back to More"
                  className="flex min-h-[44px] min-w-[44px] -ml-2 items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink lg:hidden"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div>
                  <h1 className="text-[24px] font-bold tracking-tight text-ink">Batches</h1>
                  <p className="text-[13px] text-muted">
                    Edit fees, status, and weekly timetables without changing past months
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBatch(null);
                    setBatchModalMode('create');
                    setBatchModalOpen(true);
                  }}
                  className="ndf-btn-primary whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add batch</span>
                </button>
                {batchesAfterTestDate && (
                  <button
                    type="button"
                    onClick={() => void handleBackdateToDec1()}
                    disabled={backdatingBatches || loadingBatches || seeding}
                    className="ndf-btn-secondary whitespace-nowrap text-[13px]"
                  >
                    {backdatingBatches ? 'Updating...' : `Start from ${DEFAULT_TEST_LAUNCH_DATE}`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLoadStartingBatches()}
                  disabled={loadingBatches || seeding || backdatingBatches}
                  className="ndf-btn-ghost whitespace-nowrap text-[13px]"
                >
                  {loadingBatches ? 'Loading...' : 'Load starting batches'}
                </button>
              </div>
            </div>

            {batchLoadError && (
              <div
                role="alert"
                className="rounded-[14px] border border-late-fg/20 bg-late-bg px-4 py-3 text-[14px] leading-relaxed text-late-fg"
              >
                <strong className="font-semibold">Could not load batches:</strong>{' '}
                {batchLoadError}
              </div>
            )}

            {batchLoadNotice && !batchLoadError && (
              <div
                role="status"
                className="rounded-[14px] bg-paid-bg px-4 py-3 text-[14px] font-semibold text-paid-fg"
              >
                {batchLoadNotice}
              </div>
            )}

            {batches.length === 0 ? (
              <div className="ndf-card p-6">
                <p className="text-[15px] text-muted">
                  No batches loaded yet. Tap <strong>Load starting batches</strong> above to add all
                  10 batches from the Backend Schema (starting {DEFAULT_TEST_LAUNCH_DATE}) without
                  creating duplicates.
                </p>
              </div>
            ) : (
              <div className="grid gap-3.5 md:grid-cols-2">
                {batches.map((b) => {
                  const current = getCurrentSchedule(b);
                  return (
                    <div key={b.id} className="ndf-card flex flex-col justify-between p-4">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[16px] font-bold text-ink">{b.name}</span>
                              {!b.active && (
                                <span className="rounded-full bg-late-bg px-2.5 py-0.5 text-[11px] font-semibold text-late-fg">
                                  Inactive
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-[13px] text-muted">
                              {formatBatchSchedule(b)}
                            </div>
                            <div className="mt-1 text-[12px] text-muted tabular-nums">
                              From {current?.from || '—'}
                              {b.schedules.length > 1
                                ? ` · ${b.schedules.length} schedule versions`
                                : ''}
                            </div>
                          </div>
                          <span className="text-[14px] font-semibold text-plum tabular-nums shrink-0">
                            {formatRupees(b.fee)}/mo
                          </span>
                        </div>
                      </div>

                      <div className="mt-3.5 flex justify-end border-t border-line pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBatch(b);
                            setBatchModalMode('edit');
                            setBatchModalOpen(true);
                          }}
                          className="ndf-btn-secondary min-h-[40px] px-4 text-[13px]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit batch</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'more' && moreView === 'holidays' && (
          <OwnerScheduleManager
            batches={batches}
            holidays={holidays}
            extraClasses={extraClasses}
            initialTab={scheduleInitTab}
            initialOpenAction={scheduleOpenAction}
            onConsumeOpenAction={() => setScheduleOpenAction(null)}
            onBack={() => setMoreView('menu')}
            onRefreshData={onRefreshData}
            showToast={showToast}
          />
        )}

        {tab === 'more' && moreView === 'notifications' && (
          <div className="space-y-5">
            <PushNotificationsCard uid={user.uid} role="owner" showToast={showToast} />
            <OwnerNotificationsManager
              ownerUid={user.uid}
              batches={batches}
              announcements={announcements}
              onBack={() => setMoreView('menu')}
              onRefreshData={onRefreshData}
              showToast={showToast}
            />
          </div>
        )}

        {tab === 'more' && moreView === 'fees' && (
          <OwnerFeesManager
            fees={fees}
            notifications={notifications}
            approvedClients={approvedClients}
            allUsers={allUsers}
            students={allStudents}
            batches={batches}
            onBack={() => setMoreView('menu')}
            onRefreshData={onRefreshData}
            showToast={showToast}
          />
        )}

        {tab === 'more' && moreView === 'rules' && (
          <div className="space-y-5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMoreView('menu')}
                aria-label="Back to More"
                className="flex min-h-[44px] min-w-[44px] -ml-2 items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink lg:hidden"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">Rules and terms</h1>
            </div>

            <div className="inline-flex rounded-[14px] bg-plum-soft/70 p-1">
              <button
                type="button"
                onClick={() => openRulesEditor('rules')}
                className={`min-h-[40px] rounded-[10px] px-4 text-[14px] font-semibold transition ${
                  editingDoc === 'rules' ? 'bg-surface text-plum' : 'text-muted hover:text-ink'
                }`}
              >
                Class rules
              </button>
              <button
                type="button"
                onClick={() => openRulesEditor('terms')}
                className={`min-h-[40px] rounded-[10px] px-4 text-[14px] font-semibold transition ${
                  editingDoc === 'terms' ? 'bg-surface text-plum' : 'text-muted hover:text-ink'
                }`}
              >
                Terms &amp; conditions
              </button>
            </div>

            <div className="ndf-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
                <span>
                  Current version:{' '}
                  <strong className="text-ink tabular-nums">
                    v{editingDoc === 'rules' ? rules?.version ?? 0 : terms?.version ?? 0}
                  </strong>
                </span>
                <span>
                  Updated:{' '}
                  {formatTimestampIST(
                    editingDoc === 'rules' ? rules?.updatedAt : terms?.updatedAt,
                  )}
                </span>
              </div>

              <textarea
                rows={12}
                maxLength={20000}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                aria-label={
                  editingDoc === 'rules' ? 'Class rules text' : 'Terms and Conditions text'
                }
                className="ndf-input min-h-[260px] resize-y leading-relaxed"
              />

              <p className="text-[13px] text-muted">
                Saving creates a new version. Clients will be prompted to read updated class rules.
              </p>

              <button
                type="button"
                onClick={() => void handleSaveDoc()}
                disabled={docBusy}
                className="ndf-btn-primary w-full"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>
                  {docBusy
                    ? 'Saving...'
                    : `Save new version (v${(editingDoc === 'rules' ? rules?.version ?? 0 : terms?.version ?? 0) + 1})`}
                </span>
              </button>
            </div>
          </div>
        )}

        {tab === 'more' && moreView === 'settings' && (
          <div className="space-y-5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMoreView('menu')}
                aria-label="Back to More"
                className="flex min-h-[44px] min-w-[44px] -ml-2 items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink lg:hidden"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div>
                <h1 className="text-[24px] font-bold tracking-tight text-ink">Settings</h1>
                <p className="text-[13px] text-muted">
                  Manage your WhatsApp contact for the Help button
                </p>
              </div>
            </div>

            <div className="ndf-card space-y-4 p-5 sm:p-6">
              <div>
                <label
                  htmlFor="owner-whatsapp-input"
                  className="mb-1.5 block text-[15px] font-semibold text-ink"
                >
                  Owner WhatsApp number
                </label>
                <p className="mb-3 text-[13px] leading-relaxed text-muted">
                  Used by the &ldquo;Ask the owner on WhatsApp&rdquo; button in Help. Enter 12
                  digits with country code and no + or spaces, like{' '}
                  <span className="font-semibold text-ink tabular-nums">919876543210</span>.
                </p>
                <input
                  id="owner-whatsapp-input"
                  type="tel"
                  inputMode="numeric"
                  maxLength={12}
                  placeholder="91XXXXXXXXXX"
                  value={waNumberInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
                    setWaNumberInput(digits);
                    if (waError) setWaError(null);
                  }}
                  className="ndf-input tabular-nums"
                />
                {waError && (
                  <p className="mt-2 text-[13px] font-medium text-late-fg">{waError}</p>
                )}
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void handleSaveWhatsAppSettings()}
                  disabled={waBusy}
                  className="ndf-btn-primary"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>{waBusy ? 'Saving...' : 'Save WhatsApp number'}</span>
                </button>
                {/^91\d{10}$/.test(waNumberInput.trim()) && (
                  <a
                    href={`https://wa.me/${waNumberInput.trim()}?text=${encodeURIComponent('Hi, testing the NDF Help WhatsApp link.')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] bg-paid-bg px-4 text-[14px] font-semibold text-paid-fg transition hover:opacity-90"
                  >
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    <span>Test link</span>
                  </a>
                )}
              </div>
            </div>

            <PushNotificationsCard uid={user.uid} role="owner" showToast={showToast} />

            <div className="ndf-card space-y-2 p-5">
              <h2 className="text-[16px] font-semibold text-ink">Current studio defaults</h2>
              <p className="text-[14px] text-muted tabular-nums">
                Late fee: ₹{(settings ?? DEFAULT_SETTINGS).lateFeePerDay}/day from day{' '}
                {(settings ?? DEFAULT_SETTINGS).lateStartDay} to{' '}
                {(settings ?? DEFAULT_SETTINGS).lateEndDay} · Class reminder:{' '}
                {(settings ?? DEFAULT_SETTINGS).reminderMinutes} minutes before class.
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Owner bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-16 grid-cols-4 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'more') setMoreView('menu');
                }}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 transition ${
                  active ? 'text-plum' : 'text-muted'
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                  {item.badge !== undefined && (
                    <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-plum px-1 text-[10px] font-bold text-white tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-semibold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Add student options: new separate student OR link to existing approved client */}
      {pickClientModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPickClientModalOpen(false)}
        >
          <div
            className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <h2 className="text-[19px] font-bold text-ink">Add student</h2>
              <button
                type="button"
                onClick={() => setPickClientModalOpen(false)}
                aria-label="Close"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Option 1: New separate student + WhatsApp invite */}
              <button
                type="button"
                onClick={() => {
                  setEditingStandaloneStudent(null);
                  setPickClientModalOpen(false);
                  setStandaloneModalOpen(true);
                }}
                className="flex w-full items-start gap-3.5 rounded-[16px] border border-plum/30 bg-plum-soft/55 p-4 text-left transition hover:border-plum"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-plum text-white">
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-bold text-ink">
                    New separate student
                  </div>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
                    Add completely new contact &amp; student details and send a WhatsApp invitation to
                    join the app.
                  </p>
                </div>
              </button>

              {/* Option 2: Existing approved client account */}
              <div className="space-y-2.5">
                <div className="px-1 text-[13px] font-semibold text-muted">
                  Or add to an existing client account
                </div>
                {approvedClients.length === 0 ? (
                  <p className="rounded-[12px] bg-canvas px-4 py-3 text-[13px] text-muted">
                    No approved client accounts yet. You can add a new separate student above.
                  </p>
                ) : (
                  <div className="divide-y divide-line rounded-[16px] border border-line bg-surface">
                    {approvedClients.map((client) => (
                      <button
                        key={client.uid}
                        type="button"
                        onClick={() => {
                          setAddStudentOwnerPick(client.uid);
                          setEditingStudent(null);
                          setPickClientModalOpen(false);
                          setStudentModalOpen(true);
                        }}
                        className="flex min-h-[56px] w-full flex-col items-start justify-center px-4 py-2 text-left first:rounded-t-[16px] last:rounded-b-[16px] hover:bg-plum-soft/50"
                      >
                        <span className="text-[15px] font-semibold text-ink">{client.name}</span>
                        <span className="text-[13px] text-muted tabular-nums">
                          {formatPhoneDisplay(client.phone, client.countryCode)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject registration dialog */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={rejectBusy ? undefined : () => setRejectTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-t-[24px] bg-surface p-6 pb-8 sm:rounded-[20px] sm:pb-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[20px] font-bold text-ink">Reject registration?</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">
              <strong>{rejectTarget.name}</strong> will be able to edit their details and resubmit.
            </p>
            <label
              htmlFor="reject-reason"
              className="mt-4 mb-1.5 block text-[14px] font-semibold text-ink"
            >
              Optional note for client
            </label>
            <textarea
              id="reject-reason"
              rows={3}
              maxLength={300}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="For example: Please double-check your phone number."
              className="ndf-input min-h-[84px] resize-none"
            />
            <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                disabled={rejectBusy}
                className="ndf-btn-ghost w-full sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReject()}
                disabled={rejectBusy}
                className="inline-flex min-h-[48px] w-full items-center justify-center rounded-[14px] bg-late-fg px-5 text-[15px] font-semibold text-white hover:opacity-90 disabled:opacity-55 sm:w-auto"
              >
                {rejectBusy ? 'Rejecting...' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      <StudentFormModal
        open={studentModalOpen}
        title={editingStudent ? 'Edit student' : 'Add student'}
        submitLabel={editingStudent ? 'Save student' : 'Add student'}
        accountHolderName={targetAccountName}
        batches={batches}
        initial={editingStudent}
        busy={studentBusy}
        onSave={handleSaveStudent}
        onClose={() => {
          setStudentModalOpen(false);
          setEditingStudent(null);
          setAddStudentOwnerPick('');
        }}
      />

      <StandaloneStudentModal
        open={standaloneModalOpen}
        batches={batches}
        initial={editingStandaloneStudent}
        busy={studentBusy}
        onSave={handleSaveStandaloneStudent}
        onClose={() => {
          setStandaloneModalOpen(false);
          setEditingStandaloneStudent(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(removingStudent)}
        title="Remove student?"
        message={
          <>
            Remove <strong>{removingStudent?.name}</strong> from active students? Past fee history
            will be kept.
          </>
        }
        confirmLabel="Remove student"
        destructive
        busy={studentBusy}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setRemovingStudent(null)}
      />

      <BatchEditModal
        open={batchModalOpen}
        mode={batchModalMode}
        batch={editingBatch}
        existingBatchIds={batches.map((b) => b.id)}
        busy={batchBusy}
        onSave={handleSaveBatch}
        onCreate={handleCreateBatch}
        onClose={() => {
          setBatchModalOpen(false);
          setEditingBatch(null);
        }}
      />

      <GuidedTour
        open={tourOpen}
        steps={ownerTourSteps}
        onFinish={() => void completeOwnerTour()}
        onSkip={() => void completeOwnerTour()}
      />
    </div>
  );
}
