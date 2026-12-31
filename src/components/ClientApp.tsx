import {
  ArrowLeft,
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  ChevronRight,
  FileText,
  Home,
  LogOut,
  Menu,
  Pencil,
  Plus,
  Trash2,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {
  AnnouncementRecord,
  BatchRecord,
  ClientMoreView,
  ClientTab,
  ContentDoc,
  ExtraClassRecord,
  FeeRecord,
  HolidayRecord,
  NotificationRecord,
  Relation,
  StudentRecord,
  UserProfile,
} from '../types';
import {formatDateLong, formatMonthTitle, getNowIST} from '../lib/calendar';
import {DEFAULT_RULES_TEXT} from '../lib/constants';
import {
  acknowledgeRules,
  addStudent,
  completeInvitedProfile,
  markApprovedGreetingShown,
  softRemoveStudent,
  updateMyProfile,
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
  formatTime12h,
  formatTimestampIST,
  getFeeReminderInfo,
  relationLabel,
  validatePhone,
} from '../lib/helpers';
import {downloadBatchCalendarFile} from '../lib/icsCalendar';
import {ClassCalendar} from './ClassCalendar';
import {ClientFeesView} from './ClientFeesView';
import {CompleteInviteInfoModal} from './CompleteInviteInfoModal';
import {ConfirmDialog} from './ConfirmDialog';
import {PhoneInput} from './PhoneInput';
import {PWAInstallButton} from './PWAInstallButton';
import {StudentFormModal} from './StudentFormModal';

interface ClientAppProps {
  user: UserProfile;
  students: StudentRecord[];
  batches: BatchRecord[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  announcements: AnnouncementRecord[];
  fees: FeeRecord[];
  notifications: NotificationRecord[];
  rules: ContentDoc | null;
  terms: ContentDoc | null;
  onRefreshData: () => Promise<void>;
  onUserUpdated: (patch: Partial<UserProfile>) => void;
  onSignOut: () => void;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function ClientApp({
  user,
  students,
  batches,
  holidays,
  extraClasses,
  announcements,
  fees,
  notifications,
  rules,
  terms,
  onRefreshData,
  onUserUpdated,
  onSignOut,
  showToast,
}: ClientAppProps) {
  const [tab, setTab] = useState<ClientTab>('home');
  const [moreView, setMoreView] = useState<ClientMoreView>('menu');

  // Student management
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [removingStudent, setRemovingStudent] = useState<StudentRecord | null>(null);
  const [studentBusy, setStudentBusy] = useState(false);

  // Profile editing
  const [profileName, setProfileName] = useState(user.name);
  const [profileCode, setProfileCode] = useState(user.countryCode || '+91');
  const [profilePhone, setProfilePhone] = useState(user.phone);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  // Rules ack
  const [rulesBusy, setRulesBusy] = useState(false);

  // Post-approval greeting & invited-account info completion
  const [showApprovedBanner, setShowApprovedBanner] = useState(!user.approvedGreetingShown);
  const [completeInfoOpen, setCompleteInfoOpen] = useState(false);
  const [completeInfoBusy, setCompleteInfoBusy] = useState(false);

  useEffect(() => {
    setProfileName(user.name);
    setProfileCode(user.countryCode || '+91');
    setProfilePhone(user.phone);
  }, [user.name, user.countryCode, user.phone]);

  const activeStudents = useMemo(() => students.filter((s) => s.active), [students]);
  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);
  const clientBatchIdSet = useMemo(() => {
    const ids = new Set<string>();
    activeStudents.forEach((st) => st.batchIds.forEach((id) => ids.add(id)));
    return ids;
  }, [activeStudents]);
  const visibleNotices = useMemo(() => {
    const now = getNowIST();
    const nowKey = `${now.date}T${now.time}`;
    return announcements.filter((item) => {
      if (item.status !== 'scheduled') return false;
      if (item.scheduledAt > nowKey) return false;
      if (item.allBatches) return true;
      return item.batchIds.some((id) => clientBatchIdSet.has(id));
    });
  }, [announcements, clientBatchIdSet]);

  const rulesVersion = rules?.version ?? 1;
  const rulesText = rules?.text || DEFAULT_RULES_TEXT;
  const needsRulesAck = (user.rulesVersionAccepted ?? 0) < rulesVersion;
  const missingBirthdays = useMemo(
    () => activeStudents.filter((s) => !s.birthday),
    [activeStudents],
  );
  const needsMoreInfo =
    Boolean(user.needsInfo) || missingBirthdays.length > 0 || !user.guardianConsent;

  const estimatedMonthlyTotal = useMemo(() => {
    return activeStudents.reduce((sum, st) => {
      const stTotal = st.batchIds.reduce((acc, id) => acc + (batchMap.get(id)?.fee ?? 0), 0);
      return sum + stTotal;
    }, 0);
  }, [activeStudents, batchMap]);

  const dueOrPendingFees = useMemo(
    () => fees.filter((f) => f.status === 'due' || f.status === 'pending'),
    [fees],
  );

  const activeFeeReminders = useMemo(() => {
    const todayIST = getNowIST().date;
    return fees
      .filter((f) => f.status === 'due')
      .map((f) => ({
        fee: f,
        info: getFeeReminderInfo({
          month: f.month,
          monthTitle: formatMonthTitle(f.month),
          amount: f.baseAmount,
          todayIST,
        }),
      }))
      .filter((entry) => entry.info.stage === 'day4' || entry.info.stage === 'day5');
  }, [fees]);

  const dismissApprovedGreeting = async () => {
    setShowApprovedBanner(false);
    onUserUpdated({approvedGreetingShown: true});
    try {
      await markApprovedGreetingShown(user.uid);
    } catch {
      // Non-critical UI flag
    }
  };

  const handleAckRules = async () => {
    setRulesBusy(true);
    try {
      await acknowledgeRules(user.uid, rulesVersion);
      onUserUpdated({rulesVersionAccepted: rulesVersion});
      showToast('Thank you for reading the class rules.');
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setRulesBusy(false);
    }
  };

  const handleCompleteInviteInfo = async (data: {
    name: string;
    countryCode: string;
    phone: string;
    termsVersion: number;
    studentBirthdays: Record<string, string>;
  }) => {
    setCompleteInfoBusy(true);
    try {
      const studentUpdates = activeStudents
        .filter((st) => data.studentBirthdays[st.id] && data.studentBirthdays[st.id] !== st.birthday)
        .map((st) => ({
          id: st.id,
          name: st.name,
          relation: st.relation,
          birthday: data.studentBirthdays[st.id],
          batchIds: st.batchIds,
        }));
      await completeInvitedProfile({
        uid: user.uid,
        name: data.name,
        countryCode: data.countryCode,
        phone: data.phone,
        termsVersion: data.termsVersion,
        studentUpdates,
      });
      setCompleteInfoOpen(false);
      onUserUpdated({
        name: data.name,
        countryCode: data.countryCode,
        phone: data.phone,
        termsVersion: data.termsVersion,
        guardianConsent: true,
        needsInfo: false,
      });
      showToast('Thank you! Your profile is all set.');
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setCompleteInfoBusy(false);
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
      } else {
        await addStudent(user.uid, data);
        showToast(`${data.name} added.`);
      }
      setStudentModalOpen(false);
      setEditingStudent(null);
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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = profileName.trim();
    if (!trimmed || trimmed.length > 80) {
      setProfileError('Please enter a valid name (1–80 characters).');
      return;
    }
    const phoneErr = validatePhone(profilePhone, profileCode);
    if (phoneErr) {
      setProfileError(phoneErr);
      return;
    }
    setProfileError(null);
    setProfileBusy(true);
    try {
      await updateMyProfile(user.uid, trimmed, profileCode, profilePhone);
      onUserUpdated({name: trimmed, countryCode: profileCode, phone: profilePhone});
      showToast('Profile saved.');
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setProfileBusy(false);
    }
  };

  const openMoreSubView = (view: ClientMoreView) => {
    setTab('more');
    setMoreView(view);
  };

  const handleAddBatchToCalendar = (studentName: string, batch: BatchRecord) => {
    try {
      downloadBatchCalendarFile({studentName, batch});
      showToast(`Calendar file saved for ${batch.name} (repeats weekly with a 30-min reminder).`);
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    }
  };

  const navItems: {id: ClientTab; label: string; icon: typeof Home}[] = [
    {id: 'home', label: 'Home', icon: Home},
    {id: 'calendar', label: 'Calendar', icon: Calendar},
    {id: 'fees', label: 'Fees', icon: Wallet},
    {id: 'more', label: 'More', icon: Menu},
  ];

  // Show Rules acknowledgement gate prominently if client hasn't accepted current rules yet
  const renderRulesCard = () => (
    <div className="ndf-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold text-ink">Class rules</h2>
        <span className="text-[13px] text-muted">
          Version {rulesVersion}
          {rules?.updatedAt ? ` · Updated ${formatTimestampIST(rules.updatedAt)}` : ''}
        </span>
      </div>
      <div className="mt-4 rounded-[14px] bg-canvas p-4 text-[15px] leading-relaxed whitespace-pre-line text-ink">
        {rulesText}
      </div>
      {needsRulesAck ? (
        <button
          type="button"
          onClick={() => void handleAckRules()}
          disabled={rulesBusy}
          className="ndf-btn-primary mt-5 w-full"
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          <span>{rulesBusy ? 'Saving...' : 'I have read these'}</span>
        </button>
      ) : (
        <p className="mt-4 text-[13px] font-semibold text-paid-fg">
          You have read the latest version (v{rulesVersion}).
        </p>
      )}
    </div>
  );

  const renderStudentsList = () => (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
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
            <h1 className="text-[24px] font-bold tracking-tight text-ink">Students</h1>
            <p className="text-[13px] text-muted">
              {activeStudents.length} active {activeStudents.length === 1 ? 'student' : 'students'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingStudent(null);
            setStudentModalOpen(true);
          }}
          className="ndf-btn-primary whitespace-nowrap px-4"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add student</span>
        </button>
      </div>

      {activeStudents.length === 0 ? (
        <div className="ndf-card p-6 text-center">
          <p className="text-[15px] text-muted">Nothing here yet.</p>
          <button
            type="button"
            onClick={() => {
              setEditingStudent(null);
              setStudentModalOpen(true);
            }}
            className="ndf-btn-secondary mt-4"
          >
            Add your first student
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {activeStudents.map((student) => {
            const age = calculateAge(student.birthday);
            const monthly = student.batchIds.reduce(
              (acc, id) => acc + (batchMap.get(id)?.fee ?? 0),
              0,
            );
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
                          {student.birthday
                            ? `${formatBirthdayDisplay(student.birthday)}${age !== null ? ` (${age} yrs)` : ''}`
                            : 'Birthday not added'}
                        </span>
                      </p>
                    </div>
                    <span className="text-[13px] font-semibold text-plum tabular-nums whitespace-nowrap">
                      {formatRupees(monthly)}/mo
                    </span>
                  </div>

                  <ul className="mt-4 divide-y divide-line border-t border-line text-[14px] text-ink">
                    {student.batchIds.map((id) => {
                      const batch = batchMap.get(id);
                      return (
                        <li key={id} className="space-y-2 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium">{batch?.name || id}</span>
                            {batch && (
                              <span className="text-[13px] text-muted tabular-nums shrink-0">
                                {formatRupees(batch.fee)}
                              </span>
                            )}
                          </div>
                          {batch && (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[12px] text-muted">
                                {formatBatchSchedule(batch)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleAddBatchToCalendar(student.name, batch)}
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-plum/25 bg-plum-soft/60 px-2.5 text-[12px] font-semibold text-plum transition hover:bg-plum-soft"
                              >
                                <CalendarPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Add to calendar</span>
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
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
  );

  return (
    <div className="flex min-h-dvh flex-col bg-canvas lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-line bg-surface lg:flex lg:flex-col lg:justify-between">
        <div>
          <div className="flex h-16 items-center gap-3 border-b border-line px-6">
            <img src="/logo-plum.png" alt="NDF" className="h-6 w-auto object-contain" />
            <span className="text-[15px] font-bold text-ink whitespace-nowrap">NDF</span>
          </div>
          <nav className="space-y-1 p-3" aria-label="Client navigation">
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
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-[14px] px-3.5 text-[15px] font-semibold transition ${
                    active ? 'bg-plum-soft text-plum' : 'text-muted hover:bg-canvas hover:text-ink'
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-2 space-y-1 border-t border-line p-3">
            <button
              type="button"
              onClick={() => openMoreSubView('students')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'students'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>Students</span>
            </button>
            <button
              type="button"
              onClick={() => openMoreSubView('notices')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'notices'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span>Notices</span>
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
              <span>Class rules</span>
            </button>
            <button
              type="button"
              onClick={() => openMoreSubView('profile')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3.5 text-[14px] font-medium transition ${
                tab === 'more' && moreView === 'profile'
                  ? 'bg-plum-soft/70 text-plum'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <User className="h-4 w-4" aria-hidden="true" />
              <span>Profile</span>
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
          <span className="text-[14px] font-semibold text-muted truncate max-w-[180px]">
            {firstName(user.name)}
          </span>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-6 pb-28 lg:px-10 lg:py-8 lg:pb-12">
        {tab === 'home' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">
                Hi {firstName(user.name)}
              </h1>
              <p className="mt-1 text-[14px] text-muted">
                Neha Dance and Fitness
                {user.phone ? (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums font-medium text-ink">
                      {formatPhoneDisplay(user.phone, user.countryCode)}
                    </span>
                  </>
                ) : null}
              </p>
            </div>

            {activeFeeReminders.length > 0 && (
              <div
                className={`rounded-[16px] border p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
                  activeFeeReminders.some((r) => r.info.stage === 'day5')
                    ? 'border-late-fg/30 bg-late-bg text-late-fg'
                    : 'border-pending-fg/30 bg-pending-bg text-pending-fg'
                }`}
              >
                <div className="space-y-1">
                  <div className="text-[14px] font-bold">Fee reminder</div>
                  <p className="text-[13px] leading-relaxed text-ink">
                    {activeFeeReminders[0].info.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('fees')}
                  className="ndf-btn-primary shrink-0 min-h-[42px] px-4 text-[13px] whitespace-nowrap"
                >
                  Open fees
                </button>
              </div>
            )}

            {needsMoreInfo && (
              <div className="rounded-[18px] bg-plum p-5 text-white">
                <p className="text-[17px] font-bold">
                  Welcome, {firstName(user.name)}! More information needed
                </p>
                <p className="mt-1 text-[14px] leading-relaxed text-white/85">
                  {activeStudents.length > 0 ? (
                    <>
                      NDF enrolled{' '}
                      {activeStudents.map((st, idx) => {
                        const batchNames = st.batchIds
                          .map((id) => batchMap.get(id)?.name || id)
                          .join(', ');
                        return (
                          <span key={st.id}>
                            {idx > 0 ? (idx === activeStudents.length - 1 ? ' and ' : ', ') : ''}
                            <strong className="font-semibold text-white">{st.name}</strong>
                            {batchNames ? (
                              <>
                                {' '}
                                in <strong className="font-semibold text-white">{batchNames}</strong>
                              </>
                            ) : null}
                          </span>
                        );
                      })}
                      .{' '}
                    </>
                  ) : (
                    <>NDF already synced your class details so you don&apos;t have to fill them again. </>
                  )}
                  Please review your info
                  {missingBirthdays.length > 0 ? ', add any missing birthday,' : ''} and accept the
                  Terms and Conditions.
                </p>
                <button
                  type="button"
                  onClick={() => setCompleteInfoOpen(true)}
                  className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-white px-4 text-[14px] font-semibold text-plum hover:bg-plum-soft"
                >
                  Complete details
                </button>
              </div>
            )}

            {showApprovedBanner && !needsMoreInfo && (
              <div className="rounded-[18px] bg-plum p-5 text-white">
                <p className="text-[17px] font-bold">
                  You&apos;re in, {firstName(user.name)}. See you in class.
                </p>
                <p className="mt-1 text-[14px] text-white/85">
                  Your account is approved. Please review the class rules below when ready.
                </p>
                <button
                  type="button"
                  onClick={() => void dismissApprovedGreeting()}
                  className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-white px-4 text-[14px] font-semibold text-plum hover:bg-plum-soft"
                >
                  Okay
                </button>
              </div>
            )}

            {needsRulesAck && (
              <div className="ndf-card border-plum/30 bg-plum-soft/45 p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-[16px] font-bold text-ink">
                      {user.rulesVersionAccepted
                        ? `Class rules updated (v${rulesVersion})`
                        : 'Please read the class rules'}
                    </h2>
                    <p className="mt-1 text-[14px] text-muted">
                      Take a moment to read and tap &ldquo;I have read these&rdquo;.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openMoreSubView('rules')}
                    className="ndf-btn-primary shrink-0 whitespace-nowrap"
                  >
                    Read rules
                  </button>
                </div>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="ndf-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[17px] font-semibold text-ink">Your students</h2>
                  <button
                    type="button"
                    onClick={() => openMoreSubView('students')}
                    className="text-[14px] font-semibold text-plum hover:underline"
                  >
                    Manage
                  </button>
                </div>
                {activeStudents.length === 0 ? (
                  <p className="mt-3 text-[14px] text-muted">Nothing here yet.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-line">
                    {activeStudents.map((st) => (
                      <li key={st.id} className="space-y-2 py-2.5">
                        <div className="text-[15px] font-semibold text-ink">{st.name}</div>
                        <div className="space-y-1.5">
                          {st.batchIds.map((id) => {
                            const batch = batchMap.get(id);
                            return (
                              <div
                                key={id}
                                className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted"
                              >
                                <span className="truncate">{batch?.name || id}</span>
                                {batch && (
                                  <button
                                    type="button"
                                    onClick={() => handleAddBatchToCalendar(st.name, batch)}
                                    className="inline-flex min-h-[34px] items-center gap-1 rounded-[9px] bg-plum-soft/65 px-2.5 text-[12px] font-semibold text-plum transition hover:bg-plum-soft"
                                  >
                                    <CalendarPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>Add to calendar</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="ndf-card p-5 flex flex-col justify-between">
                <div>
                  <h2 className="text-[17px] font-semibold text-ink">Monthly summary</h2>
                  <div className="mt-3 text-[28px] font-bold text-ink tabular-nums">
                    {formatRupees(estimatedMonthlyTotal)}
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">
                    Combined fee for {activeStudents.length} active{' '}
                    {activeStudents.length === 1 ? 'student' : 'students'}.
                    {dueOrPendingFees.length > 0
                      ? ` ${dueOrPendingFees.length} monthly ${dueOrPendingFees.length === 1 ? 'bill is' : 'bills are'} open.`
                      : fees.length > 0
                        ? ' All generated monthly fees are paid.'
                        : ' Bills appear here once generated by NDF.'}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap gap-4 pt-3 border-t border-line">
                  <button
                    type="button"
                    onClick={() => setTab('fees')}
                    className="text-[13px] font-semibold text-plum hover:underline"
                  >
                    Open fees
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('calendar')}
                    className="text-[13px] font-semibold text-plum hover:underline"
                  >
                    Open class calendar
                  </button>
                </div>
              </div>
            </div>

            {visibleNotices.length > 0 && (
              <div className="ndf-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-plum" aria-hidden="true" />
                    <h2 className="text-[17px] font-semibold text-ink">Latest notices</h2>
                  </div>
                  {visibleNotices.length > 2 && (
                    <button
                      type="button"
                      onClick={() => openMoreSubView('notices')}
                      className="text-[13px] font-semibold text-plum hover:underline"
                    >
                      View all ({visibleNotices.length})
                    </button>
                  )}
                </div>
                <ul className="space-y-2.5">
                  {visibleNotices.slice(0, 2).map((notice) => (
                    <li
                      key={notice.id}
                      className="rounded-[14px] border border-line bg-canvas p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="text-[15px] font-bold text-ink">{notice.title}</div>
                        <span className="shrink-0 rounded-full bg-plum-soft px-2.5 py-0.5 text-[11px] font-semibold text-plum">
                          Event
                        </span>
                      </div>
                      <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-ink">
                        {notice.message}
                      </p>
                      <div className="mt-1.5 text-[12px] text-muted tabular-nums">
                        {formatDateLong(notice.scheduledDate)} · {formatTime12h(notice.scheduledTime)}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <PWAInstallButton variant="card" />
          </div>
        )}

        {tab === 'calendar' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">Calendar</h1>
              <p className="mt-1 text-[14px] text-muted">
                Your students&apos; classes, holidays, and extra sessions
              </p>
            </div>
            <ClassCalendar
              mode="client"
              batches={batches}
              holidays={holidays}
              extraClasses={extraClasses}
              students={activeStudents}
            />
          </div>
        )}

        {tab === 'fees' && (
          <ClientFeesView
            fees={fees}
            notifications={notifications}
            onRefreshData={onRefreshData}
            showToast={showToast}
          />
        )}

        {tab === 'more' && moreView === 'menu' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight text-ink">More</h1>
              <p className="mt-1 text-[14px] text-muted">{user.email}</p>
            </div>

            <div className="ndf-card divide-y divide-line overflow-hidden">
              <button
                type="button"
                onClick={() => setMoreView('students')}
                className="flex min-h-[64px] w-full items-center justify-between px-5 text-left transition hover:bg-canvas"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-plum-soft text-plum">
                    <Users className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold text-ink">Students</div>
                    <div className="text-[13px] text-muted">
                      {activeStudents.length} active {activeStudents.length === 1 ? 'student' : 'students'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setMoreView('notices')}
                className="flex min-h-[64px] w-full items-center justify-between px-5 text-left transition hover:bg-canvas"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-plum-soft text-plum">
                    <Bell className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold text-ink">Notices &amp; events</div>
                    <div className="text-[13px] text-muted">
                      {visibleNotices.length === 0
                        ? 'No notices yet'
                        : `${visibleNotices.length} ${visibleNotices.length === 1 ? 'message' : 'messages'} from NDF`}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setMoreView('rules')}
                className="flex min-h-[64px] w-full items-center justify-between px-5 text-left transition hover:bg-canvas"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-plum-soft text-plum">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold text-ink">Class rules</div>
                    <div className="text-[13px] text-muted">
                      {needsRulesAck ? 'Unread update available' : `Version ${rulesVersion}`}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setMoreView('profile')}
                className="flex min-h-[64px] w-full items-center justify-between px-5 text-left transition hover:bg-canvas"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-plum-soft text-plum">
                    <User className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold text-ink">Profile</div>
                    <div className="text-[13px] text-muted tabular-nums">
                      {formatPhoneDisplay(user.phone, user.countryCode)}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
              </button>
            </div>

            <PWAInstallButton variant="card" />

            <button type="button" onClick={onSignOut} className="ndf-btn-ghost w-full">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        )}

        {tab === 'more' && moreView === 'students' && renderStudentsList()}

        {tab === 'more' && moreView === 'notices' && (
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
              <h1 className="text-[24px] font-bold tracking-tight text-ink">Notices &amp; events</h1>
            </div>

            {visibleNotices.length === 0 ? (
              <div className="ndf-card p-6 text-center text-[15px] text-muted">
                Nothing here yet.
              </div>
            ) : (
              <div className="space-y-3">
                {visibleNotices.map((notice) => (
                  <div key={notice.id} className="ndf-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h2 className="text-[16px] font-bold text-ink">{notice.title}</h2>
                      <span className="shrink-0 rounded-full bg-plum-soft px-2.5 py-0.5 text-[12px] font-semibold text-plum">
                        Event
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-ink">
                      {notice.message}
                    </p>
                    <p className="mt-3 text-[12px] text-muted tabular-nums">
                      {formatDateLong(notice.scheduledDate)} · {formatTime12h(notice.scheduledTime)} IST
                    </p>
                  </div>
                ))}
              </div>
            )}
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
              <h1 className="text-[24px] font-bold tracking-tight text-ink">Class rules</h1>
            </div>
            {renderRulesCard()}
          </div>
        )}

        {tab === 'more' && moreView === 'profile' && (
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
              <h1 className="text-[24px] font-bold tracking-tight text-ink">Profile</h1>
            </div>

            <form onSubmit={(e) => void handleSaveProfile(e)} className="ndf-card p-5 sm:p-6 space-y-5">
              <div>
                <label htmlFor="prof-email" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Google email
                </label>
                <input
                  id="prof-email"
                  type="email"
                  value={user.email}
                  disabled
                  className="ndf-input bg-canvas text-muted"
                />
              </div>

              <div>
                <label htmlFor="prof-name" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Your name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  maxLength={80}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="ndf-input"
                />
              </div>

              <PhoneInput
                id="prof-phone"
                countryCode={profileCode}
                phone={profilePhone}
                onCountryCodeChange={setProfileCode}
                onPhoneChange={setProfilePhone}
              />

              {profileError && (
                <p className="text-[13px] font-medium text-late-fg">{profileError}</p>
              )}

              <button type="submit" disabled={profileBusy} className="ndf-btn-primary w-full">
                {profileBusy ? 'Saving...' : 'Save changes'}
              </button>
            </form>

            <div className="ndf-card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[18px] font-bold text-ink">Enrolled classes</h2>
                <button
                  type="button"
                  onClick={() => setMoreView('students')}
                  className="text-[13px] font-semibold text-plum hover:underline"
                >
                  Manage students
                </button>
              </div>
              {activeStudents.length === 0 ? (
                <p className="text-[14px] text-muted">No active class enrollments yet.</p>
              ) : (
                <div className="space-y-4">
                  {activeStudents.map((st) => {
                    const age = calculateAge(st.birthday);
                    return (
                      <div
                        key={st.id}
                        className="rounded-[14px] border border-line bg-canvas p-4 space-y-3"
                      >
                        <div>
                          <div className="text-[15px] font-bold text-ink">{st.name}</div>
                          <div className="mt-0.5 text-[13px] text-muted">
                            {relationLabel(st.relation)}
                            <span aria-hidden="true"> · </span>
                            <span className="tabular-nums">
                              {st.birthday
                                ? `${formatBirthdayDisplay(st.birthday)}${age !== null ? ` (${age} yrs)` : ''}`
                                : 'Birthday not added'}
                            </span>
                          </div>
                        </div>

                        {st.batchIds.length > 0 && (
                          <ul className="divide-y divide-line border-t border-line">
                            {st.batchIds.map((id) => {
                              const batch = batchMap.get(id);
                              return (
                                <li key={id} className="space-y-2 py-2.5">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <div className="text-[14px] font-semibold text-ink">
                                        {batch?.name || id}
                                      </div>
                                      {batch && (
                                        <div className="mt-0.5 text-[12px] text-muted">
                                          {formatBatchSchedule(batch)}
                                        </div>
                                      )}
                                    </div>
                                    {batch && (
                                      <span className="shrink-0 text-[13px] font-semibold text-plum tabular-nums">
                                        {formatRupees(batch.fee)}/mo
                                      </span>
                                    )}
                                  </div>
                                  {batch && (
                                    <button
                                      type="button"
                                      onClick={() => handleAddBatchToCalendar(st.name, batch)}
                                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-plum/25 bg-plum-soft/60 px-2.5 text-[12px] font-semibold text-plum transition hover:bg-plum-soft"
                                    >
                                      <CalendarPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Add to calendar</span>
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <PWAInstallButton variant="card" />

            <button type="button" onClick={onSignOut} className="ndf-btn-ghost w-full lg:hidden">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        )}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Bottom navigation"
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
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition ${
                  active ? 'text-plum' : 'text-muted'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                <span className="text-[11px] font-semibold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <StudentFormModal
        open={studentModalOpen}
        title={editingStudent ? 'Edit student' : 'Add student'}
        submitLabel={editingStudent ? 'Save student' : 'Add student'}
        accountHolderName={user.name}
        batches={batches}
        initial={editingStudent}
        busy={studentBusy}
        onSave={handleSaveStudent}
        onClose={() => {
          setStudentModalOpen(false);
          setEditingStudent(null);
        }}
      />

      <CompleteInviteInfoModal
        open={completeInfoOpen}
        user={user}
        students={activeStudents}
        terms={terms}
        busy={completeInfoBusy}
        onSubmit={handleCompleteInviteInfo}
        onClose={() => setCompleteInfoOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(removingStudent)}
        title="Remove student?"
        message={
          <>
            Remove <strong>{removingStudent?.name}</strong> from your active students? Past fee
            history will be kept.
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
