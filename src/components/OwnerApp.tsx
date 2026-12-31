import {
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckSquare,
  ChevronRight,
  Database,
  FileText,
  Home,
  Layers,
  LogOut,
  Menu,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {
  BatchRecord,
  ContentDoc,
  OwnerMoreView,
  OwnerTab,
  Relation,
  StudentRecord,
  UserProfile,
} from '../types';
import {DEFAULT_RULES_TEXT, DEFAULT_TERMS_TEXT} from '../lib/constants';
import {
  addStudent,
  approveUser,
  loadStartingBatches,
  rejectUser,
  saveContentDoc,
  seedStartingData,
  softRemoveStudent,
  updateStudent,
} from '../lib/firestoreApi';
import {formatReadableError} from '../lib/firebase';
import {
  calculateAge,
  firstName,
  formatBatchSchedule,
  formatBirthdayDisplay,
  formatPhoneDisplay,
  formatRupees,
  formatTimestampIST,
  relationLabel,
} from '../lib/helpers';
import {ComingSoonView} from './ComingSoonView';
import {ConfirmDialog} from './ConfirmDialog';
import {PWAInstallButton} from './PWAInstallButton';
import {StudentFormModal} from './StudentFormModal';

interface OwnerAppProps {
  user: UserProfile;
  allUsers: UserProfile[];
  allStudents: StudentRecord[];
  batches: BatchRecord[];
  rules: ContentDoc | null;
  terms: ContentDoc | null;
  onRefreshData: () => Promise<void>;
  onSignOut: () => void;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function OwnerApp({
  user,
  allUsers,
  allStudents,
  batches,
  rules,
  terms,
  onRefreshData,
  onSignOut,
  showToast,
}: OwnerAppProps) {
  const [tab, setTab] = useState<OwnerTab>('home');
  const [moreView, setMoreView] = useState<OwnerMoreView>('menu');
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
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [removingStudent, setRemovingStudent] = useState<StudentRecord | null>(null);
  const [studentBusy, setStudentBusy] = useState(false);

  // Rules & Terms editor
  const [editingDoc, setEditingDoc] = useState<'rules' | 'terms'>('rules');
  const [draftText, setDraftText] = useState(rules?.text || DEFAULT_RULES_TEXT);
  const [docBusy, setDocBusy] = useState(false);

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

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return activeStudents;
    return activeStudents.filter((s) => {
      const parent = userMap.get(s.userId);
      return (
        s.name.toLowerCase().includes(q) ||
        (parent?.name.toLowerCase().includes(q) ?? false) ||
        (parent?.phone.includes(q) ?? false)
      );
    });
  }, [activeStudents, studentSearch, userMap]);

  const needsSeed = batches.length < 10 || !rules || !terms;
  const missingBatches = batches.length < 10;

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

  const handleApprove = async (target: UserProfile) => {
    setApprovingUid(target.uid);
    try {
      await approveUser(target.uid);
      showToast(`${target.name} approved.`);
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

  const handleConfirmRemove = async () => {
    if (!removingStudent) return;
    setStudentBusy(true);
    try {
      await softRemoveStudent(removingStudent.id);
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
              onClick={() => openMoreSubView('fees')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'fees'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              <span>Fees</span>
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
                onClick={() => openMoreSubView('batches')}
                className="ndf-card p-4 text-left transition hover:border-plum/40"
              >
                <div className="text-[13px] text-muted">Starting batches</div>
                <div className="mt-1 text-[26px] font-bold text-ink tabular-nums">
                  {batches.length}
                </div>
              </button>
            </div>

            {/* Two large owner quick buttons per UI/UX doc */}
            <div className="grid gap-3.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => openMoreSubView('holidays')}
                className="ndf-btn-primary min-h-[60px] w-full text-[16px]"
              >
                <CalendarDays className="h-5 w-5" aria-hidden="true" />
                <span>Mark holiday</span>
              </button>
              <button
                type="button"
                onClick={() => openMoreSubView('holidays')}
                className="ndf-btn-secondary min-h-[60px] w-full text-[16px]"
              >
                <CalendarPlus className="h-5 w-5" aria-hidden="true" />
                <span>Add extra class</span>
              </button>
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

            <PWAInstallButton variant="card" />
          </div>
        )}

        {tab === 'approvals' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">Approvals</h1>
              <p className="mt-1 text-[14px] text-muted">
                Registrations now. Payment requests arrive in Stage 3.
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
                onClick={() => {
                  if (approvedClients.length === 0) {
                    showToast('Approve a client first before adding a student.', 'error');
                    return;
                  }
                  setPickClientModalOpen(true);
                }}
                className="ndf-btn-primary whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add student</span>
              </button>
            </div>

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
                  const age = calculateAge(student.birthday);
                  return (
                    <div key={student.id} className="ndf-card flex flex-col justify-between p-5">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h2 className="text-[17px] font-bold text-ink">{student.name}</h2>
                            <p className="mt-0.5 text-[13px] text-muted">
                              {relationLabel(student.relation)}
                              <span aria-hidden="true"> · </span>
                              <span className="tabular-nums">
                                {age !== null ? `${age} yrs` : formatBirthdayDisplay(student.birthday)}
                              </span>
                            </p>
                          </div>
                          <span className="text-[12px] font-semibold text-muted">
                            {account?.name || 'Account'}
                          </span>
                        </div>

                        {account && (
                          <p className="mt-1 text-[13px] text-muted tabular-nums">
                            {formatPhoneDisplay(account.phone, account.countryCode)}
                          </p>
                        )}

                        <div className="mt-3 border-t border-line pt-3 text-[14px] text-ink">
                          {student.batchIds.map((id) => batchMap.get(id)?.name || id).join(' · ')}
                        </div>
                      </div>

                      <div className="mt-5 flex gap-2 border-t border-line pt-4">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStudent(student);
                            setStudentModalOpen(true);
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
                    sub: `${batches.length} loaded · editing in Stage 2`,
                    icon: Layers,
                  },
                  {
                    id: 'holidays',
                    label: 'Holidays and extra classes',
                    sub: 'Coming in Stage 2',
                    icon: CalendarDays,
                  },
                  {
                    id: 'fees',
                    label: 'Fees',
                    sub: 'Coming in Stages 3 & 4',
                    icon: Wallet,
                  },
                  {
                    id: 'rules',
                    label: 'Rules and terms',
                    sub: 'Edit and publish new versions',
                    icon: FileText,
                  },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openMoreSubView(item.id)}
                    className="flex min-h-[64px] w-full items-center justify-between px-5 text-left transition hover:bg-canvas"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-plum-soft text-plum">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="text-[15px] font-semibold text-ink">{item.label}</div>
                        <div className="text-[13px] text-muted">{item.sub}</div>
                      </div>
                    </div>
                    <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
                  </button>
                );
              })}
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
                    Read-only in Stage 1 · Timetable editor arrives in Stage 2
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLoadStartingBatches()}
                disabled={loadingBatches || seeding}
                className="ndf-btn-primary whitespace-nowrap"
              >
                {loadingBatches ? 'Loading...' : 'Load starting batches'}
              </button>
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
                  10 batches from the Backend Schema without creating duplicates.
                </p>
              </div>
            ) : (
              <div className="grid gap-3.5 md:grid-cols-2">
                {batches.map((b) => (
                  <div key={b.id} className="ndf-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[16px] font-bold text-ink">{b.name}</div>
                        <div className="mt-1 text-[13px] text-muted">
                          {formatBatchSchedule(b)}
                        </div>
                      </div>
                      <span className="text-[14px] font-semibold text-plum tabular-nums shrink-0">
                        {formatRupees(b.fee)}/mo
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'more' && moreView === 'holidays' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setMoreView('menu')}
              className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-semibold text-plum lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to More</span>
            </button>
            <ComingSoonView
              title="Holidays and extra classes"
              stageLabel="Stage 2"
              description="Mark holidays for all or selected batches and add extra classes with automatic calendar updates in Stage 2."
            />
          </div>
        )}

        {tab === 'more' && moreView === 'fees' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setMoreView('menu')}
              className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-semibold text-plum lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to More</span>
            </button>
            <ComingSoonView
              title="Fees"
              stageLabel="Stages 3 & 4"
              description="Generate monthly fees, approve or reject payment requests, and apply or waive late fees starting in Stage 3."
            />
          </div>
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

      {/* Pick client account before Owner adds a student */}
      {pickClientModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPickClientModalOpen(false)}
        >
          <div
            className="flex max-h-[80dvh] w-full max-w-md flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <h2 className="text-[19px] font-bold text-ink">Choose client account</h2>
              <button
                type="button"
                onClick={() => setPickClientModalOpen(false)}
                aria-label="Close"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-line px-2 py-2">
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
                  className="flex min-h-[56px] w-full flex-col items-start justify-center rounded-[12px] px-4 text-left hover:bg-plum-soft/60"
                >
                  <span className="text-[15px] font-semibold text-ink">{client.name}</span>
                  <span className="text-[13px] text-muted tabular-nums">
                    {formatPhoneDisplay(client.phone, client.countryCode)}
                  </span>
                </button>
              ))}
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
    </div>
  );
}
