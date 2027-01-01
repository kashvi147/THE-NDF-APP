import {useEffect, useRef} from 'react';
import type {
  AnnouncementRecord,
  BatchRecord,
  ExtraClassRecord,
  FeeRecord,
  HolidayRecord,
  NotificationRecord,
} from '../types';
import {
  formatMonthTitle,
  getNowIST,
  getScheduleForDate,
  getWeekdayISO,
  holidayAppliesToBatch,
} from './calendar';
import {sendFeeReminderNotifications} from './firestoreApi';
import {
  buildFeeReminderDocId,
  getFeeReminderInfo,
  isActionableFeeReminderStage,
} from './helpers';
import {sendPushEvent} from './webPush';

const STORAGE_KEY_PREFIX = 'ndf_autopush_v1_';
const MAX_STORED_KEYS = 200;

function readSentKeys(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function writeSentKeys(uid: string, keys: Set<string>): void {
  try {
    const trimmed = Array.from(keys).slice(-MAX_STORED_KEYS);
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${uid}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function markAnnouncementAutoPushSent(uid: string, announcementId: string): void {
  const keys = readSentKeys(uid);
  keys.add(`ann:${announcementId}`);
  writeSentKeys(uid, keys);
}

function hhmmToMinutes(hhmm: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

interface UseOwnerAutoPushParams {
  ownerUid: string;
  batches: BatchRecord[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  announcements: AnnouncementRecord[];
  fees: FeeRecord[];
  notifications: NotificationRecord[];
  onRefreshData: () => Promise<void>;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

/**
 * Checks already-loaded in-memory studio data once per minute while the owner
 * app is open (zero extra Firestore reads) and dispatches due Web Push alerts:
 * - 30-min reminders for regular classes, holidays (at class timing), and extra classes
 * - Scheduled owner event announcements when their IST time arrives
 * - Monthly fee reminders (month-end eve, days 1-3, day 4, day 5) — both in-app & push
 */
export function useOwnerAutoPush({
  ownerUid,
  batches,
  holidays,
  extraClasses,
  announcements,
  fees,
  notifications,
  onRefreshData,
  showToast,
}: UseOwnerAutoPushParams): void {
  const dataRef = useRef({
    batches,
    holidays,
    extraClasses,
    announcements,
    fees,
    notifications,
    onRefreshData,
    showToast,
  });
  const runningRef = useRef(false);

  useEffect(() => {
    dataRef.current = {
      batches,
      holidays,
      extraClasses,
      announcements,
      fees,
      notifications,
      onRefreshData,
      showToast,
    };
  }, [batches, holidays, extraClasses, announcements, fees, notifications, onRefreshData, showToast]);

  useEffect(() => {
    if (!ownerUid) return;

    const runTick = async () => {
      if (runningRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      runningRef.current = true;

      try {
        const current = dataRef.current;
        const now = getNowIST();
        const nowMinutes = hhmmToMinutes(now.time);
        if (nowMinutes === null) return;
        const nowKey = `${now.date}T${now.time}`;
        const weekday = getWeekdayISO(now.date);

        const sentKeys = readSentKeys(ownerUid);
        let dirty = false;

        // 1) 30-minute class, holiday (at class timing), and extra class reminders
        const pendingClassKeys: string[] = [];
        const todayHolidays = current.holidays.filter((h) => h.date === now.date);

        for (const batch of current.batches) {
          if (!batch.active) continue;
          const schedule = getScheduleForDate(batch, now.date);
          if (!schedule) continue;
          const hasHoliday = todayHolidays.some((h) => holidayAppliesToBatch(h, batch.id));

          for (const slot of schedule.slots) {
            if (slot.weekday !== weekday) continue;
            const slotMins = hhmmToMinutes(slot.start);
            if (slotMins === null) continue;
            const diff = slotMins - nowMinutes;
            if (diff >= 26 && diff <= 34) {
              const key = `${hasHoliday ? 'holrem' : 'clsrem'}:${now.date}:${batch.id}:${slot.start}`;
              if (!sentKeys.has(key)) pendingClassKeys.push(key);
            }
          }
        }

        for (const extra of current.extraClasses) {
          if (extra.date !== now.date) continue;
          const startMins = hhmmToMinutes(extra.start);
          if (startMins === null) continue;
          const diff = startMins - nowMinutes;
          if (diff >= 26 && diff <= 34) {
            const key = `extrem:${extra.id}`;
            if (!sentKeys.has(key)) pendingClassKeys.push(key);
          }
        }

        if (pendingClassKeys.length > 0) {
          try {
            const res = await sendPushEvent({
              kind: 'class_reminders',
              minMinutes: 25,
              windowMinutes: 35,
            });
            pendingClassKeys.forEach((k) => sentKeys.add(k));
            dirty = true;
            if (res.sent > 0) {
              current.showToast(
                `Sent ${res.sent} automatic 30-min reminder ${res.sent === 1 ? 'push' : 'pushes'}.`,
              );
            }
          } catch {
            // Do not mark sent on transient network error
          }
        }

        // 2) Scheduled owner events arriving at their IST time today
        for (const ann of current.announcements) {
          if (ann.status !== 'scheduled') continue;
          if (ann.scheduledDate !== now.date) continue;
          if (ann.scheduledAt > nowKey) continue;
          const key = `ann:${ann.id}`;
          if (sentKeys.has(key)) continue;

          const schedMins = hhmmToMinutes(ann.scheduledTime);
          // Only auto-dispatch events whose scheduled time arrived recently (past 30 mins)
          if (schedMins !== null && nowMinutes - schedMins > 30) {
            sentKeys.add(key);
            dirty = true;
            continue;
          }

          try {
            const res = await sendPushEvent({kind: 'announcement', announcementId: ann.id});
            sentKeys.add(key);
            dirty = true;
            if (res.sent > 0) {
              current.showToast(`Sent scheduled event push: ${ann.title}.`);
            }
          } catch {
            // Retry next tick
          }
        }

        // 3) Daily fee reminders (last day of previous month, 1st-3rd, 4th, exact 5th)
        const monthsToCheck = new Set<string>();
        for (const fee of current.fees) {
          if (fee.status !== 'due') continue;
          const info = getFeeReminderInfo({
            month: fee.month,
            monthTitle: formatMonthTitle(fee.month),
            amount: fee.baseAmount,
            todayIST: now.date,
          });
          if (!isActionableFeeReminderStage(info.stage)) continue;
          // Auto-fire on the exact target days (month-end eve, 1, 2, 3, 4, 5)
          if (info.stage === 'day5' && now.date !== `${fee.month}-05`) continue;
          const key = `fee:${fee.month}:${info.stage}:${now.date}`;
          if (!sentKeys.has(key)) {
            monthsToCheck.add(fee.month);
          }
        }

        const existingNotifIds = new Set(current.notifications.map((n) => n.id));
        let inAppFeeCreated = false;

        for (const month of monthsToCheck) {
          const dueForMonth = current.fees.filter((f) => f.month === month && f.status === 'due');
          if (dueForMonth.length === 0) continue;
          const monthTitle = formatMonthTitle(month);
          const sampleInfo = getFeeReminderInfo({
            month,
            monthTitle,
            amount: dueForMonth[0].baseAmount,
            todayIST: now.date,
          });
          if (!isActionableFeeReminderStage(sampleInfo.stage)) continue;
          const key = `fee:${month}:${sampleInfo.stage}:${now.date}`;

          try {
            const entries = dueForMonth
              .map((fee) => {
                const info = getFeeReminderInfo({
                  month,
                  monthTitle,
                  amount: fee.baseAmount,
                  todayIST: now.date,
                });
                if (!isActionableFeeReminderStage(info.stage)) return null;
                return {
                  id: buildFeeReminderDocId(fee.id, info.stage),
                  userId: fee.userId,
                  type: info.notificationType,
                  message: info.message,
                };
              })
              .filter(
                (entry): entry is {id: string; userId: string; type: 'fee' | 'late'; message: string} =>
                  entry !== null,
              );

            if (entries.length > 0) {
              const inAppRes = await sendFeeReminderNotifications(entries, existingNotifIds);
              if (inAppRes.sent > 0) inAppFeeCreated = true;
            }

            const res = await sendPushEvent({kind: 'fee_reminders', month});
            sentKeys.add(key);
            dirty = true;
            if (res.sent > 0) {
              current.showToast(
                `Sent ${res.sent} automatic fee reminder ${res.sent === 1 ? 'push' : 'pushes'}.`,
              );
            }
          } catch {
            // Retry next tick
          }
        }

        if (inAppFeeCreated) {
          void current.onRefreshData();
        }

        if (dirty) {
          writeSentKeys(ownerUid, sentKeys);
        }
      } finally {
        runningRef.current = false;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runTick();
    }, 3000);
    const interval = window.setInterval(() => {
      void runTick();
    }, 60_000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [ownerUid]);
}
