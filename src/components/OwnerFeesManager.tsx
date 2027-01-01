import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageCircle,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {
  BatchRecord,
  FeeRecord,
  NotificationRecord,
  StudentRecord,
  UserProfile,
} from '../types';
import {
  formatDateShort,
  formatMonthTitle,
  getCurrentMonthIST,
  getNowIST,
  shiftMonth,
} from '../lib/calendar';
import {formatReadableError} from '../lib/firebase';
import {
  approveFeePayment,
  generateMonthlyFees,
  rejectFeePayment,
  sendFeeReminderNotifications,
} from '../lib/firestoreApi';
import {
  buildFeeReminderDocId,
  buildWhatsAppShareUrl,
  buildWhatsAppUrl,
  formatPhoneDisplay,
  formatRupees,
  formatTimestampIST,
  getFeeReminderInfo,
  isActionableFeeReminderStage,
} from '../lib/helpers';
import {sendPushEvent} from '../lib/webPush';
import {ConfirmDialog} from './ConfirmDialog';

interface OwnerFeesManagerProps {
  fees: FeeRecord[];
  notifications: NotificationRecord[];
  approvedClients: UserProfile[];
  allUsers: UserProfile[];
  students: StudentRecord[];
  batches: BatchRecord[];
  onBack: () => void;
  onRefreshData: () => Promise<void>;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function OwnerFeesManager({
  fees,
  notifications,
  approvedClients,
  allUsers,
  students,
  batches,
  onBack,
  onRefreshData,
  showToast,
}: OwnerFeesManagerProps) {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthIST());
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'due' | 'paid'>('all');
  const [generating, setGenerating] = useState(false);
  const [generateNotice, setGenerateNotice] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [busyFeeId, setBusyFeeId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<FeeRecord | null>(null);

  const todayIST = getNowIST().date;
  const userMap = useMemo(() => new Map(allUsers.map((u) => [u.uid, u])), [allUsers]);
  const existingNotifIds = useMemo(
    () => new Set(notifications.map((n) => n.id)),
    [notifications],
  );

  const monthFees = useMemo(
    () => fees.filter((f) => f.month === selectedMonth),
    [fees, selectedMonth],
  );

  const otherMonthsPending = useMemo(
    () => fees.filter((f) => f.status === 'pending' && f.month !== selectedMonth),
    [fees, selectedMonth],
  );

  const counts = useMemo(() => {
    let pending = 0;
    let pendingAmount = 0;
    let due = 0;
    let dueAmount = 0;
    let paid = 0;
    let paidAmount = 0;
    monthFees.forEach((f) => {
      if (f.status === 'pending') {
        pending += 1;
        pendingAmount += f.baseAmount;
      } else if (f.status === 'due') {
        due += 1;
        dueAmount += f.baseAmount;
      } else {
        paid += 1;
        paidAmount += f.baseAmount;
      }
    });
    return {pending, pendingAmount, due, dueAmount, paid, paidAmount};
  }, [monthFees]);

  const dueReminderMeta = useMemo(() => {
    const dueFees = monthFees.filter((f) => f.status === 'due');
    const monthTitle = formatMonthTitle(selectedMonth);
    const items = dueFees.map((fee) => {
      const info = getFeeReminderInfo({
        month: fee.month,
        monthTitle,
        amount: fee.baseAmount,
        todayIST,
      });
      const notifId = isActionableFeeReminderStage(info.stage)
        ? buildFeeReminderDocId(fee.id, info.stage)
        : null;
      const alreadySent = notifId ? existingNotifIds.has(notifId) : false;
      return {fee, info, notifId, alreadySent};
    });
    const eligible = items.filter((i) => isActionableFeeReminderStage(i.info.stage));
    const unsent = eligible.filter((i) => !i.alreadySent);
    const stageOrder = ['day5', 'day4', 'day3', 'day2', 'day1', 'last_day', 'upcoming'] as const;
    const sampleStage =
      stageOrder.find((st) => items.some((i) => i.info.stage === st)) ?? 'upcoming';
    return {items, eligible, unsent, sampleStage};
  }, [monthFees, selectedMonth, todayIST, existingNotifIds]);

  const visibleFees = useMemo(() => {
    const base =
      statusFilter === 'all' ? monthFees : monthFees.filter((f) => f.status === statusFilter);
    return [...base].sort((a, b) => {
      const rank = {due: 0, pending: 1, paid: 2};
      if (statusFilter === 'all') {
        const allRank = {pending: 0, due: 1, paid: 2};
        if (allRank[a.status] !== allRank[b.status]) return allRank[a.status] - allRank[b.status];
      } else if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      const nameA = userMap.get(a.userId)?.name || '';
      const nameB = userMap.get(b.userId)?.name || '';
      return nameA.localeCompare(nameB);
    });
  }, [monthFees, statusFilter, userMap]);

  const handleGenerate = async () => {
    setGenerating(true);
    setGenerateNotice(null);
    setGenerateError(null);
    try {
      const result = await generateMonthlyFees({
        month: selectedMonth,
        approvedClients,
        students,
        batches,
      });
      const label = formatMonthTitle(selectedMonth);
      let msg = '';
      if (result.created === 0 && result.skipped > 0) {
        msg = `All ${result.skipped} ${result.skipped === 1 ? 'fee' : 'fees'} for ${label} already exist. No duplicates created.`;
      } else if (result.created === 0) {
        msg = `No new fees to generate for ${label}. Make sure approved clients have active students and batches.`;
      } else {
        const parts = [
          `Generated ${result.created} ${result.created === 1 ? 'fee' : 'fees'} for ${label}`,
        ];
        if (result.skipped > 0) parts.push(`${result.skipped} already existed, skipped`);
        if (result.zeroSkipped > 0)
          parts.push(`${result.zeroSkipped} with no active classes skipped`);
        msg = `${parts.join(' · ')}.`;
      }
      setGenerateNotice(msg);
      showToast(msg);
      await onRefreshData();
    } catch (error) {
      const msg = formatReadableError(error);
      setGenerateError(msg);
      showToast(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleSendAllReminders = async () => {
    if (counts.due === 0) return;
    setSendingReminders(true);
    try {
      let inAppSent = 0;
      if (dueReminderMeta.unsent.length > 0) {
        const entries = dueReminderMeta.unsent
          .filter((i) => i.notifId)
          .map((i) => ({
            id: i.notifId!,
            userId: i.fee.userId,
            type: i.info.notificationType,
            message: i.info.message,
          }));
        const result = await sendFeeReminderNotifications(entries, existingNotifIds);
        inAppSent = result.sent;
      }

      let pushSent = 0;
      let pushError = '';
      try {
        const pushRes = await sendPushEvent({kind: 'fee_reminders', month: selectedMonth});
        pushSent = pushRes.sent;
      } catch (err) {
        pushError = err instanceof Error ? err.message : 'Push could not be sent.';
      }

      const parts: string[] = [];
      if (inAppSent > 0) parts.push(`${inAppSent} in-app`);
      if (pushSent > 0) parts.push(`${pushSent} push ${pushSent === 1 ? 'alert' : 'alerts'}`);
      if (parts.length > 0) {
        showToast(`Sent fee reminders (${parts.join(' · ')}).`);
      } else if (pushError) {
        showToast(pushError, 'error');
      } else {
        showToast('Fee reminders checked — no new subscribed devices found for unpaid accounts.');
      }
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setSendingReminders(false);
    }
  };

  const handleSendSingleReminder = async (fee: FeeRecord) => {
    const info = getFeeReminderInfo({
      month: fee.month,
      monthTitle: formatMonthTitle(fee.month),
      amount: fee.baseAmount,
      todayIST,
    });
    const clientName = userMap.get(fee.userId)?.name || 'Client';
    setBusyFeeId(fee.id);
    try {
      let inAppSent = 0;
      if (isActionableFeeReminderStage(info.stage)) {
        const notifId = buildFeeReminderDocId(fee.id, info.stage);
        const result = await sendFeeReminderNotifications(
          [
            {
              id: notifId,
              userId: fee.userId,
              type: info.notificationType,
              message: info.message,
            },
          ],
          existingNotifIds,
        );
        inAppSent = result.sent;
      }

      let pushSent = 0;
      let pushError = '';
      try {
        const pushRes = await sendPushEvent({kind: 'late_fee', feeId: fee.id});
        pushSent = pushRes.sent;
      } catch (err) {
        pushError = err instanceof Error ? err.message : 'Push could not be sent.';
      }

      if (inAppSent > 0 || pushSent > 0) {
        const details: string[] = [];
        if (inAppSent > 0) details.push('in-app');
        if (pushSent > 0) details.push(`${pushSent} push`);
        showToast(`Reminder sent to ${clientName} (${details.join(' · ')}).`);
      } else if (pushError) {
        showToast(pushError, 'error');
      } else {
        showToast(`No push subscription found for ${clientName}.`);
      }
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setBusyFeeId(null);
    }
  };

  const handleApprove = async (fee: FeeRecord) => {
    const clientName = userMap.get(fee.userId)?.name || 'Client';
    setBusyFeeId(fee.id);
    try {
      await approveFeePayment(fee.id);
      showToast(`Approved ${formatMonthTitle(fee.month)} payment from ${clientName}.`);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setBusyFeeId(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    const clientName = userMap.get(rejectTarget.userId)?.name || 'Client';
    setBusyFeeId(rejectTarget.id);
    try {
      await rejectFeePayment(rejectTarget.id);
      showToast(`Rejected payment from ${clientName}. Fee is marked Due again.`);
      setRejectTarget(null);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setBusyFeeId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to More"
            className="flex min-h-[44px] min-w-[44px] -ml-2 items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink lg:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-[24px] font-bold tracking-tight text-ink">Fees</h1>
            <p className="text-[13px] text-muted">
              Last day to pay: 3rd of every month · Late fee Rs 100/day from the 5th
            </p>
          </div>
        </div>
      </div>

      {/* Month picker & Generate fees action */}
      <div className="ndf-card p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedMonth((m) => shiftMonth(m, -1));
                setGenerateNotice(null);
                setGenerateError(null);
              }}
              aria-label="Previous month"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-line bg-surface text-ink hover:bg-plum-soft"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                if (/^\d{4}-\d{2}$/.test(e.target.value)) {
                  setSelectedMonth(e.target.value);
                  setGenerateNotice(null);
                  setGenerateError(null);
                }
              }}
              aria-label="Select fee month"
              className="ndf-input min-h-[44px] w-auto min-w-[165px] font-semibold"
            />
            <button
              type="button"
              onClick={() => {
                setSelectedMonth((m) => shiftMonth(m, 1));
                setGenerateNotice(null);
                setGenerateError(null);
              }}
              aria-label="Next month"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-line bg-surface text-ink hover:bg-plum-soft"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={generating || approvedClients.length === 0}
            className="ndf-btn-primary whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${generating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{generating ? 'Generating...' : 'Generate fees'}</span>
          </button>
        </div>

        <p className="text-[13px] text-muted">
          Creates one fee record per approved family for{' '}
          <strong className="text-ink">{formatMonthTitle(selectedMonth)}</strong> (last day: 3rd).
          Safe to tap again — existing records are skipped so no duplicates are created.
        </p>

        {generateError && (
          <div
            role="alert"
            className="rounded-[12px] bg-late-bg px-4 py-3 text-[13px] font-medium text-late-fg"
          >
            {generateError}
          </div>
        )}
        {generateNotice && !generateError && (
          <div
            role="status"
            className="rounded-[12px] bg-paid-bg px-4 py-3 text-[13px] font-semibold text-paid-fg"
          >
            {generateNotice}
          </div>
        )}
      </div>

      {otherMonthsPending.length > 0 && (
        <div className="ndf-card border-plum/30 bg-plum-soft/55 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[14px] text-ink">
            <Clock className="h-4 w-4 shrink-0 text-plum" aria-hidden="true" />
            <span>
              <strong>{otherMonthsPending.length}</strong> payment{' '}
              {otherMonthsPending.length === 1 ? 'request' : 'requests'} waiting in another month (
              {Array.from(new Set(otherMonthsPending.map((f) => formatMonthTitle(f.month)))).join(
                ', ',
              )}
              )
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedMonth(otherMonthsPending[0].month);
              setStatusFilter('pending');
            }}
            className="text-[13px] font-semibold text-plum hover:underline"
          >
            View
          </button>
        </div>
      )}

      {/* Monthly KPI summary (explicitly showing Due count) */}
      <div className="grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('due')}
          className="ndf-card p-3.5 sm:p-4 text-left transition hover:border-pending-fg/40"
        >
          <div className="text-[12px] font-medium text-muted">Due</div>
          <div className="mt-1 text-[20px] sm:text-[24px] font-bold text-pending-fg tabular-nums">
            {counts.due}
          </div>
          <div className="mt-0.5 text-[12px] text-muted tabular-nums">
            {formatRupees(counts.dueAmount)}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          className="ndf-card p-3.5 sm:p-4 text-left transition hover:border-plum/40"
        >
          <div className="text-[12px] font-medium text-muted">Pending</div>
          <div className="mt-1 text-[20px] sm:text-[24px] font-bold text-plum tabular-nums">
            {counts.pending}
          </div>
          <div className="mt-0.5 text-[12px] text-muted tabular-nums">
            {formatRupees(counts.pendingAmount)}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('paid')}
          className="ndf-card p-3.5 sm:p-4 text-left transition hover:border-paid-fg/40"
        >
          <div className="text-[12px] font-medium text-muted">Paid</div>
          <div className="mt-1 text-[20px] sm:text-[24px] font-bold text-paid-fg tabular-nums">
            {counts.paid}
          </div>
          <div className="mt-0.5 text-[12px] text-muted tabular-nums">
            {formatRupees(counts.paidAmount)}
          </div>
        </button>
      </div>

      {/* 4th & 5th Reminder Banner for Due fees */}
      {counts.due > 0 && (
        <div
          className={`rounded-[16px] border p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
            dueReminderMeta.sampleStage === 'day5'
              ? 'border-late-fg/30 bg-late-bg'
              : dueReminderMeta.sampleStage === 'day4'
                ? 'border-pending-fg/30 bg-pending-bg'
                : 'border-line bg-surface'
          }`}
        >
          <div className="flex items-start gap-3">
            {dueReminderMeta.sampleStage === 'upcoming' ? (
              <Bell className="mt-0.5 h-5 w-5 shrink-0 text-plum" aria-hidden="true" />
            ) : (
              <AlertTriangle
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  dueReminderMeta.sampleStage === 'day5' ? 'text-late-fg' : 'text-pending-fg'
                }`}
                aria-hidden="true"
              />
            )}
            <div className="text-[13px] leading-relaxed text-ink">
              <div className="font-bold">
                {counts.due} {counts.due === 1 ? 'family is' : 'families are'} due for{' '}
                {formatMonthTitle(selectedMonth)}
              </div>
              {dueReminderMeta.sampleStage === 'last_day' && (
                <p className="mt-0.5">
                  Month-end reminder: send notice that{' '}
                  <strong>{formatMonthTitle(selectedMonth)} fees are due from tomorrow (1st)</strong>.
                </p>
              )}
              {(dueReminderMeta.sampleStage === 'day1' ||
                dueReminderMeta.sampleStage === 'day2' ||
                dueReminderMeta.sampleStage === 'day3') && (
                <p className="mt-0.5">
                  Due window (1st–3rd):{' '}
                  <strong>
                    {dueReminderMeta.sampleStage === 'day3'
                      ? 'Today (3rd) is the last day without late fee charges'
                      : dueReminderMeta.sampleStage === 'day2'
                        ? 'Due tomorrow (3rd is the last day without late fee charges)'
                        : 'Last day to pay without late fee charges is the 3rd'}
                  </strong>
                  .
                </p>
              )}
              {dueReminderMeta.sampleStage === 'day4' && (
                <p className="mt-0.5">
                  Last day was the 3rd. Today (4th), send the reminder that{' '}
                  <strong>Rs 100/day late fee charges apply from tomorrow (5th)</strong>.
                </p>
              )}
              {dueReminderMeta.sampleStage === 'day5' && (
                <p className="mt-0.5">
                  Unpaid past the 4th — send the reminder that{' '}
                  <strong>
                    Rs 100/day late fee charges are applicable from{' '}
                    {todayIST === `${selectedMonth}-05` ? 'today (5th of the month)' : 'the 5th of the month'}
                  </strong>
                  .
                </p>
              )}
              {dueReminderMeta.sampleStage === 'upcoming' && (
                <p className="mt-0.5 text-muted">
                  Reminders cover the month-end eve, 1st–3rd due window, 4th warning (Rs 100/day
                  from tomorrow), and 5th+ late fee notice.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <a
              href={buildWhatsAppShareUrl(
                dueReminderMeta.sampleStage === 'last_day'
                  ? `Reminder from Neha Dance and Fitness (NDF): Monthly fees for ${formatMonthTitle(selectedMonth)} will be due from tomorrow (1st). Last day to pay without late fee charges is the 3rd.`
                  : dueReminderMeta.sampleStage === 'day3'
                    ? `Reminder from Neha Dance and Fitness (NDF): Today (3rd) is the last day to pay your ${formatMonthTitle(selectedMonth)} fee without late fee charges. Please pay today.`
                    : dueReminderMeta.sampleStage === 'day2'
                      ? `Reminder from Neha Dance and Fitness (NDF): Monthly fees for ${formatMonthTitle(selectedMonth)} are due tomorrow (3rd is the last day without late fee charges).`
                      : dueReminderMeta.sampleStage === 'day1'
                        ? `Reminder from Neha Dance and Fitness (NDF): Monthly fees for ${formatMonthTitle(selectedMonth)} are due by the 3rd of the month to avoid Rs 100/day late fee charges from the 5th.`
                        : dueReminderMeta.sampleStage === 'day4'
                          ? `Reminder from Neha Dance and Fitness (NDF): Fees for ${formatMonthTitle(selectedMonth)} are due (last day was the 3rd). Late fee charges of Rs 100 per day are applicable from tomorrow (5th). Please clear your payment at the earliest.`
                          : dueReminderMeta.sampleStage === 'day5'
                            ? `Reminder from Neha Dance and Fitness (NDF): Fees for ${formatMonthTitle(selectedMonth)} are due. Late fee charges of Rs 100 per day are applicable from ${todayIST === `${selectedMonth}-05` ? 'today (5th of the month)' : 'the 5th of the month'}. Please clear your payment at the earliest.`
                            : `Reminder from Neha Dance and Fitness (NDF): Monthly fees for ${formatMonthTitle(selectedMonth)} are due by the 3rd of the month. Please clear your payment on time to avoid Rs 100/day late fee charges from the 5th.`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[12px] bg-paid-bg px-4 text-[13px] font-semibold text-paid-fg whitespace-nowrap transition hover:opacity-90"
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Share on WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => void handleSendAllReminders()}
              disabled={sendingReminders}
              className="ndf-btn-primary shrink-0 whitespace-nowrap min-h-[42px] px-4 text-[13px]"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span>
                {sendingReminders ? 'Sending...' : `Send fee reminders (${counts.due})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Filter pills */}
      <div className="inline-flex flex-wrap rounded-[14px] bg-plum-soft/70 p-1">
        {(
          [
            {id: 'all', label: `All (${monthFees.length})`},
            {id: 'due', label: `Due (${counts.due})`},
            {id: 'pending', label: `Pending (${counts.pending})`},
            {id: 'paid', label: `Paid (${counts.paid})`},
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStatusFilter(item.id)}
            className={`min-h-[40px] rounded-[10px] px-3.5 text-[13px] font-semibold whitespace-nowrap transition ${
              statusFilter === item.id ? 'bg-surface text-plum' : 'text-muted hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {visibleFees.length === 0 ? (
        <div className="ndf-card p-8 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-plum-soft text-plum">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-[15px] text-muted">
            {monthFees.length === 0
              ? `No fees generated for ${formatMonthTitle(selectedMonth)} yet.`
              : `No ${statusFilter} fees for ${formatMonthTitle(selectedMonth)}.`}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleFees.map((fee) => {
            const client = userMap.get(fee.userId);
            const isDue = fee.status === 'due';
            const isPending = fee.status === 'pending';
            const isPaid = fee.status === 'paid';
            const isBusy = busyFeeId === fee.id;
            const reminderInfo = getFeeReminderInfo({
              month: fee.month,
              monthTitle: formatMonthTitle(fee.month),
              amount: fee.baseAmount,
              todayIST,
            });
            const notifId =
              isDue && isActionableFeeReminderStage(reminderInfo.stage)
                ? buildFeeReminderDocId(fee.id, reminderInfo.stage)
                : null;
            const reminderSent = notifId ? existingNotifIds.has(notifId) : false;
            const whatsappHref = isDue
              ? client?.phone
                ? buildWhatsAppUrl(client.phone, client.countryCode, reminderInfo.message)
                : buildWhatsAppShareUrl(reminderInfo.message)
              : null;

            return (
              <div key={fee.id} className="ndf-card flex flex-col justify-between p-5 space-y-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-[17px] font-bold text-ink truncate">
                        {client?.name || 'Client'}
                      </h2>
                      {client?.phone && (
                        <p className="mt-0.5 text-[13px] text-muted tabular-nums">
                          {formatPhoneDisplay(client.phone, client.countryCode)}
                        </p>
                      )}
                      <p className="text-[12px] text-muted tabular-nums">
                        Last day: {formatDateShort(`${fee.month}-03`)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[18px] font-bold text-ink tabular-nums">
                        {formatRupees(fee.baseAmount)}
                      </div>
                      <span
                        className={`mt-1 inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                          isPaid
                            ? 'bg-paid-bg text-paid-fg'
                            : isPending
                              ? 'bg-plum-soft text-plum'
                              : reminderInfo.stage === 'day5'
                                ? 'bg-late-bg text-late-fg'
                                : 'bg-pending-bg text-pending-fg'
                        }`}
                      >
                        {isPaid ? 'Paid' : isPending ? 'Pending' : 'Due'}
                      </span>
                    </div>
                  </div>

                  {fee.items.length > 0 && (
                    <ul className="divide-y divide-line border-t border-line">
                      {fee.items.map((item, idx) => (
                        <li
                          key={`${item.studentId}-${item.batchId}-${idx}`}
                          className="flex items-center justify-between gap-2 py-2 text-[13px]"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-semibold text-ink">{item.studentName}</span>
                            <span className="text-muted"> · {item.batchName}</span>
                          </div>
                          <span className="shrink-0 text-muted tabular-nums">
                            {formatRupees(item.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {isDue && isActionableFeeReminderStage(reminderInfo.stage) && (
                    <div
                      className={`rounded-[12px] px-3 py-2.5 text-[12px] leading-relaxed ${
                        reminderInfo.stage === 'day5'
                          ? 'bg-late-bg text-late-fg'
                          : 'bg-pending-bg text-pending-fg'
                      }`}
                    >
                      <div className="font-bold">
                        {reminderInfo.label}
                        {reminderSent ? ' · Sent' : ''}
                      </div>
                      <p className="mt-0.5 text-ink/90">{reminderInfo.message}</p>
                    </div>
                  )}

                  {isPending && (
                    <p className="rounded-[12px] bg-plum-soft/65 px-3 py-2 text-[13px] text-ink">
                      Client tapped{' '}
                      <strong>{fee.method === 'cash' ? 'Paid in cash' : 'Paid online'}</strong>
                      {fee.paidTappedAt ? ` on ${formatTimestampIST(fee.paidTappedAt)}` : ''}.
                    </p>
                  )}

                  {isPaid && (
                    <p className="text-[13px] font-medium text-paid-fg">
                      Approved
                      {fee.method ? ` · ${fee.method === 'cash' ? 'Cash' : 'Online'}` : ''}
                      {fee.approvedAt ? ` · ${formatTimestampIST(fee.approvedAt)}` : ''}
                    </p>
                  )}

                  {isDue && fee.rejectedAt && (
                    <p className="text-[12px] font-medium text-late-fg">
                      Last confirmation rejected on {formatTimestampIST(fee.rejectedAt)}.
                    </p>
                  )}
                </div>

                {isDue && (
                  <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                    <button
                      type="button"
                      onClick={() => void handleSendSingleReminder(fee)}
                      disabled={isBusy || sendingReminders}
                      className="ndf-btn-secondary flex-1 min-h-[42px] px-3 text-[13px]"
                    >
                      <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {isBusy
                          ? 'Sending...'
                          : reminderSent
                            ? 'Send push again'
                            : 'Send reminder'}
                      </span>
                    </button>
                    {whatsappHref && (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-paid-bg px-3 text-[13px] font-semibold text-paid-fg transition hover:opacity-90"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Share on WhatsApp</span>
                      </a>
                    )}
                  </div>
                )}

                {isPending && (
                  <div className="flex gap-2.5 border-t border-line pt-4">
                    <button
                      type="button"
                      onClick={() => setRejectTarget(fee)}
                      disabled={isBusy}
                      className="ndf-btn-ghost flex-1 min-h-[44px] text-[14px] text-late-fg hover:bg-late-bg hover:border-late-fg/20"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleApprove(fee)}
                      disabled={isBusy}
                      className="ndf-btn-primary flex-1 min-h-[44px] text-[14px]"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>{isBusy ? 'Saving...' : 'Approve'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title="Reject payment confirmation?"
        message={
          rejectTarget ? (
            <>
              Mark <strong>{userMap.get(rejectTarget.userId)?.name || 'this client'}</strong>
              &apos;s {formatMonthTitle(rejectTarget.month)} fee (
              <strong>{formatRupees(rejectTarget.baseAmount)}</strong>) as <strong>Due</strong>{' '}
              again? They will see the Paid online and Paid in cash buttons again.
            </>
          ) : (
            ''
          )
        }
        confirmLabel="Reject"
        destructive
        busy={Boolean(busyFeeId)}
        onConfirm={() => void handleConfirmReject()}
        onCancel={() => setRejectTarget(null)}
      />
    </div>
  );
}
