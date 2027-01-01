import {
  AlertTriangle,
  Banknote,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Wallet,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {FeeMethod, FeeRecord, NotificationRecord} from '../types';
import {formatDateShort, formatMonthTitle, getNowIST} from '../lib/calendar';
import {formatReadableError} from '../lib/firebase';
import {markFeePaidByClient, markNotificationRead} from '../lib/firestoreApi';
import {
  formatRupees,
  formatTimestampIST,
  getFeeReminderInfo,
  isActionableFeeReminderStage,
} from '../lib/helpers';
import {ConfirmDialog} from './ConfirmDialog';

interface ClientFeesViewProps {
  fees: FeeRecord[];
  notifications: NotificationRecord[];
  onRefreshData: () => Promise<void>;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function ClientFeesView({
  fees,
  notifications,
  onRefreshData,
  showToast,
}: ClientFeesViewProps) {
  const [confirmTarget, setConfirmTarget] = useState<{fee: FeeRecord; method: FeeMethod} | null>(
    null,
  );
  const [busyFeeId, setBusyFeeId] = useState<string | null>(null);
  const [busyNotifId, setBusyNotifId] = useState<string | null>(null);

  const todayIST = getNowIST().date;

  const unreadFeeNotifs = useMemo(
    () =>
      notifications.filter(
        (n) => !n.read && (n.type === 'fee' || n.type === 'late'),
      ),
    [notifications],
  );

  const summary = useMemo(() => {
    let dueTotal = 0;
    let dueCount = 0;
    let pendingTotal = 0;
    let pendingCount = 0;
    let paidTotal = 0;
    let paidCount = 0;
    fees.forEach((f) => {
      if (f.status === 'due') {
        dueTotal += f.baseAmount;
        dueCount += 1;
      } else if (f.status === 'pending') {
        pendingTotal += f.baseAmount;
        pendingCount += 1;
      } else {
        paidTotal += f.baseAmount;
        paidCount += 1;
      }
    });
    return {dueTotal, dueCount, pendingTotal, pendingCount, paidTotal, paidCount};
  }, [fees]);

  const handleConfirmPaid = async () => {
    if (!confirmTarget) return;
    const {fee, method} = confirmTarget;
    setBusyFeeId(fee.id);
    try {
      await markFeePaidByClient(fee.id, method);
      showToast(
        `Marked ${formatMonthTitle(fee.month)} fee as paid ${method === 'online' ? 'online' : 'in cash'}. Waiting for owner approval.`,
      );
      setConfirmTarget(null);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setBusyFeeId(null);
    }
  };

  const handleDismissNotif = async (notifId: string) => {
    setBusyNotifId(notifId);
    try {
      await markNotificationRead(notifId);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setBusyNotifId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-ink">Fees</h1>
        <p className="mt-1 text-[14px] text-muted">
          Last day to pay: 3rd of every month · Late fee Rs 100/day applies from the 5th
        </p>
      </div>

      {unreadFeeNotifs.length > 0 && (
        <div className="space-y-2.5">
          {unreadFeeNotifs.map((n) => (
            <div
              key={n.id}
              className={`rounded-[14px] border p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
                n.type === 'late'
                  ? 'border-late-fg/30 bg-late-bg text-late-fg'
                  : 'border-pending-fg/30 bg-pending-bg text-pending-fg'
              }`}
            >
              <div className="flex items-start gap-2.5 text-[13px] leading-relaxed">
                {n.type === 'late' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Bell className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="font-medium text-ink">{n.message}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleDismissNotif(n.id)}
                disabled={busyNotifId === n.id}
                className="ndf-btn-secondary shrink-0 min-h-[38px] px-3.5 text-[12px]"
              >
                {busyNotifId === n.id ? 'Saving...' : 'Got it'}
              </button>
            </div>
          ))}
        </div>
      )}

      {fees.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <div className="ndf-card p-3.5 sm:p-4">
            <div className="text-[12px] font-medium text-muted">Due</div>
            <div className="mt-1 text-[18px] sm:text-[20px] font-bold text-ink tabular-nums">
              {formatRupees(summary.dueTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-muted tabular-nums">
              {summary.dueCount} {summary.dueCount === 1 ? 'month' : 'months'}
            </div>
          </div>
          <div className="ndf-card p-3.5 sm:p-4">
            <div className="text-[12px] font-medium text-muted">Pending</div>
            <div className="mt-1 text-[18px] sm:text-[20px] font-bold text-plum tabular-nums">
              {formatRupees(summary.pendingTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-muted tabular-nums">
              {summary.pendingCount} waiting
            </div>
          </div>
          <div className="ndf-card p-3.5 sm:p-4">
            <div className="text-[12px] font-medium text-muted">Paid</div>
            <div className="mt-1 text-[18px] sm:text-[20px] font-bold text-paid-fg tabular-nums">
              {formatRupees(summary.paidTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-muted tabular-nums">
              {summary.paidCount} {summary.paidCount === 1 ? 'month' : 'months'}
            </div>
          </div>
        </div>
      )}

      {fees.length === 0 ? (
        <div className="ndf-card p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-plum-soft text-plum">
            <Wallet className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-[17px] font-bold text-ink">No fees generated yet</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-[14px] leading-relaxed text-muted">
            Your monthly fee bills will appear here once NDF generates them for the month.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {fees.map((fee) => {
            const isDue = fee.status === 'due';
            const isPending = fee.status === 'pending';
            const isPaid = fee.status === 'paid';
            const isBusy = busyFeeId === fee.id;
            const reminder = getFeeReminderInfo({
              month: fee.month,
              monthTitle: formatMonthTitle(fee.month),
              amount: fee.baseAmount,
              todayIST,
            });

            return (
              <div key={fee.id} className="ndf-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[18px] font-bold text-ink">
                      {formatMonthTitle(fee.month)}
                    </h2>
                    <p className="mt-0.5 text-[13px] text-muted tabular-nums">
                      Last day: {formatDateShort(`${fee.month}-03`)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[20px] font-bold text-ink tabular-nums">
                      {formatRupees(fee.baseAmount)}
                    </div>
                    <span
                      className={`mt-1 inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                        isPaid
                          ? 'bg-paid-bg text-paid-fg'
                          : isPending
                            ? 'bg-plum-soft text-plum'
                            : reminder.stage === 'day5'
                              ? 'bg-late-bg text-late-fg'
                              : 'bg-pending-bg text-pending-fg'
                      }`}
                    >
                      {isPaid ? 'Paid' : isPending ? 'Waiting approval' : 'Due'}
                    </span>
                  </div>
                </div>

                {fee.items.length > 0 && (
                  <ul className="divide-y divide-line border-t border-line">
                    {fee.items.map((item, idx) => (
                      <li
                        key={`${item.studentId}-${item.batchId}-${idx}`}
                        className="flex items-center justify-between gap-3 py-2.5 text-[14px]"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-ink">{item.studentName}</span>
                          <span className="text-muted"> · {item.batchName}</span>
                        </div>
                        <span className="shrink-0 font-medium text-ink tabular-nums">
                          {formatRupees(item.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {isDue && isActionableFeeReminderStage(reminder.stage) && (
                  <div
                    className={`flex items-start gap-2.5 rounded-[12px] px-3.5 py-3 text-[13px] leading-relaxed ${
                      reminder.stage === 'day5'
                        ? 'bg-late-bg text-late-fg'
                        : 'bg-pending-bg text-pending-fg'
                    }`}
                  >
                    {reminder.stage === 'day4' || reminder.stage === 'day5' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Bell className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-medium">{reminder.message}</span>
                  </div>
                )}

                {isDue && fee.rejectedAt && (
                  <p className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg">
                    Your previous payment confirmation was rejected. Once you have paid, please tap
                    below again.
                  </p>
                )}

                {isDue && (
                  <div className="grid gap-2.5 sm:grid-cols-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmTarget({fee, method: 'online'})}
                      disabled={isBusy}
                      className="ndf-btn-primary w-full"
                    >
                      <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Paid online</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget({fee, method: 'cash'})}
                      disabled={isBusy}
                      className="ndf-btn-secondary w-full"
                    >
                      <Banknote className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Paid in cash</span>
                    </button>
                  </div>
                )}

                {isPending && (
                  <div className="flex items-start gap-2.5 rounded-[12px] bg-plum-soft/65 px-3.5 py-3 text-[13px] text-ink">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-plum" aria-hidden="true" />
                    <span>
                      You marked this paid{' '}
                      <strong>{fee.method === 'cash' ? 'in cash' : 'online'}</strong>
                      {fee.paidTappedAt ? ` on ${formatTimestampIST(fee.paidTappedAt)}` : ''}.
                      Waiting for NDF to approve.
                    </span>
                  </div>
                )}

                {isPaid && (
                  <div className="flex items-start gap-2.5 rounded-[12px] bg-paid-bg px-3.5 py-3 text-[13px] text-paid-fg">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Payment approved
                      {fee.method ? ` · Paid ${fee.method === 'cash' ? 'in cash' : 'online'}` : ''}
                      {fee.approvedAt ? ` on ${formatTimestampIST(fee.approvedAt)}` : ''}.
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.method === 'online'
            ? 'Confirm online payment?'
            : 'Confirm cash payment?'
        }
        message={
          confirmTarget ? (
            <>
              Let NDF know that you have paid{' '}
              <strong>{formatRupees(confirmTarget.fee.baseAmount)}</strong> for{' '}
              <strong>{formatMonthTitle(confirmTarget.fee.month)}</strong>{' '}
              {confirmTarget.method === 'online' ? 'online' : 'in cash'}? No upload is needed — the
              owner will verify and approve it.
            </>
          ) : (
            ''
          )
        }
        confirmLabel={
          confirmTarget?.method === 'online' ? 'Yes, paid online' : 'Yes, paid in cash'
        }
        busy={Boolean(busyFeeId)}
        onConfirm={() => void handleConfirmPaid()}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
