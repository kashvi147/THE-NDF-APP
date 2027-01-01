import type {Timestamp} from 'firebase/firestore';
import type {BatchRecord, BatchSlot, Relation} from '../types';
import {COUNTRY_CODES, RELATION_OPTIONS, WEEKDAY_SHORT} from './constants';

export function getTodayIST(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export function calculateAge(birthday: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return null;
  const [by, bm, bd] = birthday.split('-').map(Number);
  if (!by || !bm || !bd) return null;

  const today = getTodayIST();
  const [ty, tm, td] = today.split('-').map(Number);

  const birthDate = new Date(Date.UTC(by, bm - 1, bd));
  if (
    birthDate.getUTCFullYear() !== by ||
    birthDate.getUTCMonth() !== bm - 1 ||
    birthDate.getUTCDate() !== bd
  ) {
    return null;
  }

  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) {
    age -= 1;
  }
  if (age < 0 || age > 120) return null;
  return age;
}

export function namesMatch(a: string, b: string): boolean {
  const clean = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const ca = clean(a);
  const cb = clean(b);
  return ca.length > 0 && ca === cb;
}

export function sanitizePhoneDigits(input: string, countryCode: string): string {
  let digits = input.replace(/\D/g, '');
  const codeDigits = countryCode.replace(/\D/g, '');
  if (codeDigits && digits.startsWith(codeDigits) && digits.length > (countryCode === '+91' ? 10 : 11)) {
    digits = digits.slice(codeDigits.length);
  }
  return digits.slice(0, 15);
}

export function validatePhone(digits: string, countryCode: string): string | null {
  const clean = digits.replace(/\D/g, '');
  const option = COUNTRY_CODES.find((c) => c.code === countryCode);
  if (!clean) return 'Please enter your phone number.';
  if (option?.exactLength) {
    if (clean.length !== option.exactLength) {
      return `Please enter a ${option.exactLength}-digit mobile number.`;
    }
    return null;
  }
  if (clean.length < 6 || clean.length > 15) {
    return 'Please enter a valid phone number (6–15 digits).';
  }
  return null;
}

export function formatPhoneDisplay(phone: string, countryCode?: string): string {
  const cc = countryCode || '+91';
  if (cc === '+91' && phone.length === 10) {
    return `${cc} ${phone.slice(0, 5)} ${phone.slice(5)}`;
  }
  return `${cc} ${phone}`;
}

export function formatRupees(amount: number): string {
  return `Rs ${amount.toLocaleString('en-IN')}`;
}

export function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatBatchSchedule(batch: BatchRecord): string {
  const activeSchedule = batch.schedules.find((s) => s.to === null) ?? batch.schedules[batch.schedules.length - 1];
  if (!activeSchedule || activeSchedule.slots.length === 0) return 'Schedule to be announced';

  const grouped = new Map<string, number[]>();
  activeSchedule.slots.forEach((slot: BatchSlot) => {
    const key = `${slot.start}-${slot.end}`;
    const existing = grouped.get(key) ?? [];
    if (!existing.includes(slot.weekday)) existing.push(slot.weekday);
    grouped.set(key, existing);
  });

  const parts: string[] = [];
  grouped.forEach((days, timeKey) => {
    days.sort((a, b) => a - b);
    const [start, end] = timeKey.split('-');
    let dayText = '';
    if (days.length === 5 && days[0] === 1 && days[4] === 5) {
      dayText = 'Mon–Fri';
    } else if (days.length === 7) {
      dayText = 'Every day';
    } else {
      dayText = days.map((d) => WEEKDAY_SHORT[d] || '').join(', ');
    }
    parts.push(`${dayText}, ${formatTime12h(start)}–${formatTime12h(end)}`);
  });

  return parts.join(' · ');
}

export function formatTimestampIST(ts: Timestamp | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(ts.toDate());
}

export function firstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'there';
  return trimmed.split(/\s+/)[0];
}

export function relationLabel(relation: Relation): string {
  return RELATION_OPTIONS.find((r) => r.value === relation)?.label ?? relation;
}

export function formatBirthdayDisplay(birthday: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return birthday;
  const [y, m, d] = birthday.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function buildInvitePhoneKey(
  countryCode: string | undefined,
  phone: string,
): string {
  const cc = (countryCode || '+91').replace(/\D/g, '');
  const digits = phone.replace(/\D/g, '');
  return `${cc}${digits}`;
}

export function buildWhatsAppUrl(
  phone: string,
  countryCode: string | undefined,
  message: string,
): string {
  const phoneKey = buildInvitePhoneKey(countryCode, phone);
  return `https://wa.me/${phoneKey}?text=${encodeURIComponent(message)}`;
}

export function buildStudentInviteMessage(params: {
  contactName: string;
  studentName: string;
  batchNames: string[];
  appUrl?: string;
}): string {
  const greeting = params.contactName.trim()
    ? `Hello ${firstName(params.contactName)}!`
    : 'Hello!';
  const batchText =
    params.batchNames.length > 0 ? ` (${params.batchNames.join(', ')})` : '';
  const url =
    params.appUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  return `${greeting} You have been added to Neha Dance and Fitness (NDF) for ${params.studentName.trim()}${batchText}. Please join the app using this link to complete registration and view your schedule: ${url}`;
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildHolidayShareMessage(params: {
  dateLabel: string;
  targetLabel: string;
  note?: string;
}): string {
  const lines = [
    'Holiday Notice - Neha Dance and Fitness (NDF)',
    `Date: ${params.dateLabel}`,
    `Batches: ${params.targetLabel}`,
  ];
  if (params.note && params.note.trim()) {
    lines.push(`Note: ${params.note.trim()}`);
  }
  lines.push('There will be no class on this day. See you in the next session!');
  return lines.join('\n');
}

export function buildExtraClassShareMessage(params: {
  batchName: string;
  dateLabel: string;
  timeLabel: string;
  note?: string;
}): string {
  const lines = [
    'Extra Class Notice - Neha Dance and Fitness (NDF)',
    `Batch: ${params.batchName}`,
    `Date: ${params.dateLabel}`,
    `Time: ${params.timeLabel}`,
  ];
  if (params.note && params.note.trim()) {
    lines.push(`Note: ${params.note.trim()}`);
  }
  lines.push('Please be on time. See you in class!');
  return lines.join('\n');
}

export type FeeReminderStage =
  | 'upcoming'
  | 'last_day'
  | 'day1'
  | 'day2'
  | 'day3'
  | 'day4'
  | 'day5';

export type ActionableFeeReminderStage = Exclude<FeeReminderStage, 'upcoming'>;

export interface FeeReminderInfo {
  stage: FeeReminderStage;
  dueDate: string;
  label: string;
  message: string;
  notificationType: 'fee' | 'late';
}

export function isActionableFeeReminderStage(
  stage: FeeReminderStage,
): stage is ActionableFeeReminderStage {
  return stage !== 'upcoming';
}

export function getPreviousMonthLastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1, 0));
  const py = lastDay.getUTCFullYear();
  const pm = String(lastDay.getUTCMonth() + 1).padStart(2, '0');
  const pd = String(lastDay.getUTCDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

/**
 * Payment deadline is the 3rd of every month.
 * - Last day of previous month: reminder that fee will be due from tomorrow (1st).
 * - 1st to 3rd: daily due reminders leading up to the 3rd deadline.
 * - 4th: reminder that Rs 100/day late fee applies from tomorrow (5th).
 * - 5th & after: reminder that Rs 100/day late fee applies from today / the 5th of the month.
 */
export function getFeeReminderInfo(params: {
  month: string;
  monthTitle: string;
  amount: number;
  todayIST: string;
}): FeeReminderInfo {
  const {month, monthTitle, amount, todayIST} = params;
  const prevMonthLastDay = getPreviousMonthLastDay(month);
  const day1Date = `${month}-01`;
  const day2Date = `${month}-02`;
  const dueDate = `${month}-03`;
  const day4Date = `${month}-04`;
  const day5Date = `${month}-05`;
  const formattedAmt = formatRupees(amount);

  if (todayIST < prevMonthLastDay) {
    return {
      stage: 'upcoming',
      dueDate,
      label: `Last day: 3rd (${monthTitle})`,
      message: `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due by the 3rd of the month.`,
      notificationType: 'fee',
    };
  }

  if (todayIST === prevMonthLastDay) {
    return {
      stage: 'last_day',
      dueDate,
      label: 'Month-end reminder · Due from tomorrow',
      message: `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} will be due from tomorrow (1st). Last day to pay without late fee charges is the 3rd.`,
      notificationType: 'fee',
    };
  }

  if (todayIST === day1Date) {
    return {
      stage: 'day1',
      dueDate,
      label: '1st reminder · Due by 3rd',
      message: `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due. Last day to pay without late fee charges is the 3rd.`,
      notificationType: 'fee',
    };
  }

  if (todayIST === day2Date) {
    return {
      stage: 'day2',
      dueDate,
      label: '2nd reminder · Due tomorrow',
      message: `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due tomorrow (3rd is the last day without late fee charges).`,
      notificationType: 'fee',
    };
  }

  if (todayIST === dueDate) {
    return {
      stage: 'day3',
      dueDate,
      label: '3rd reminder · Last day today',
      message: `Reminder: Today (3rd) is the last day to pay your NDF fee of ${formattedAmt} for ${monthTitle} without late fee charges.`,
      notificationType: 'fee',
    };
  }

  if (todayIST === day4Date) {
    return {
      stage: 'day4',
      dueDate,
      label: '4th reminder · Late fee from tomorrow',
      message: `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due (last day was the 3rd). Late fee charges of Rs 100 per day are applicable from tomorrow (5th).`,
      notificationType: 'fee',
    };
  }

  const isExact5th = todayIST === day5Date;
  return {
    stage: 'day5',
    dueDate,
    label: isExact5th
      ? '5th reminder · Late fee from today'
      : 'Overdue · Late fee from 5th',
    message: isExact5th
      ? `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due. Late fee charges of Rs 100 per day are applicable from today (5th of the month).`
      : `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due. Late fee charges of Rs 100 per day are applicable from the 5th of the month.`,
    notificationType: 'late',
  };
}

export function buildFeeReminderDocId(
  feeId: string,
  stage: ActionableFeeReminderStage,
): string {
  const codeMap: Record<ActionableFeeReminderStage, string> = {
    last_day: 'ld',
    day1: 'd1',
    day2: 'd2',
    day3: 'd3',
    day4: 'd4',
    day5: 'd5',
  };
  return `fee_rem_${feeId}_${codeMap[stage]}`;
}

