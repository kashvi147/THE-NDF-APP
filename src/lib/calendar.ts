import type {
  BatchRecord,
  BatchSchedule,
  BatchSlot,
  CalendarDayData,
  CalendarMonthSummary,
  CalendarSession,
  ExtraClassRecord,
  HolidayRecord,
} from '../types';

export function getNowIST(): {date: string; time: string} {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const rawTime = timeFmt.format(now);
  // Normalize rare "24:xx" output to "00:xx"
  const time = rawTime.startsWith('24:') ? `00:${rawTime.slice(3)}` : rawTime;
  return {date: dateFmt.format(now), time};
}

export function getCurrentMonthIST(): string {
  return getNowIST().date.slice(0, 7);
}

export function parseDateUTC(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, delta: number): string {
  const dt = parseDateUTC(dateStr);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatDateUTC(dt);
}

/** ISO weekday: 1 = Monday ... 7 = Sunday */
export function getWeekdayISO(dateStr: string): number {
  const day = parseDateUTC(dateStr).getUTCDay();
  return day === 0 ? 7 : day;
}

export function getDaysInMonth(monthStr: string): number {
  const [y, m] = monthStr.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthTitle(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function formatDateLong(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parseDateUTC(dateStr));
}

export function formatDateShort(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(parseDateUTC(dateStr));
}

export function getCurrentSchedule(batch: BatchRecord): BatchSchedule {
  return (
    batch.schedules.find((s) => s.to === null) ??
    batch.schedules[batch.schedules.length - 1]
  );
}

export function getScheduleForDate(
  batch: BatchRecord,
  dateStr: string,
): BatchSchedule | null {
  const matching = batch.schedules.filter(
    (s) => s.from <= dateStr && (s.to === null || dateStr <= s.to),
  );
  if (matching.length === 0) return null;
  matching.sort((a, b) => a.from.localeCompare(b.from));
  return matching[matching.length - 1];
}

export function sortSlots(slots: BatchSlot[]): BatchSlot[] {
  return [...slots].sort((a, b) => {
    if (a.weekday !== b.weekday) return a.weekday - b.weekday;
    if (a.start !== b.start) return a.start.localeCompare(b.start);
    return a.end.localeCompare(b.end);
  });
}

export function slotsEqual(a: BatchSlot[], b: BatchSlot[]): boolean {
  const sa = sortSlots(a);
  const sb = sortSlots(b);
  if (sa.length !== sb.length) return false;
  return sa.every(
    (slot, i) =>
      slot.weekday === sb[i].weekday &&
      slot.start === sb[i].start &&
      slot.end === sb[i].end,
  );
}

export function holidayAppliesToBatch(
  holiday: HolidayRecord,
  batchId: string,
): boolean {
  return holiday.allBatches || holiday.batchIds.includes(batchId);
}

export function isSessionHeld(
  dateStr: string,
  endHHMM: string,
  nowIST: {date: string; time: string},
): boolean {
  if (dateStr < nowIST.date) return true;
  if (dateStr > nowIST.date) return false;
  return endHHMM <= nowIST.time;
}

export function getScheduleForMonth(
  batch: BatchRecord,
  month: string,
): BatchSchedule | null {
  const numDays = getDaysInMonth(month);
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(numDays).padStart(2, '0')}`;
  const activeAtEnd = getScheduleForDate(batch, monthEnd);
  if (activeAtEnd) return activeAtEnd;
  const overlapping = batch.schedules.filter(
    (s) => s.from <= monthEnd && (s.to === null || s.to >= monthStart),
  );
  if (overlapping.length === 0) return null;
  overlapping.sort((a, b) => a.from.localeCompare(b.from));
  return overlapping[overlapping.length - 1];
}

export function getWeeklyDayCount(schedule: BatchSchedule | null): number {
  if (!schedule || schedule.slots.length === 0) return 0;
  return new Set(schedule.slots.map((s) => s.weekday)).size;
}

/**
 * Pure dynamic calendar calculation per TRD 5.1 with monthly cap rule:
 * - Each batch's regular monthly cap = (unique running days per week) * 4.
 * - Any scheduled class beyond that cap is counted & marked separately as an extra class.
 * - Owner-added extra classes are always marked as extra classes.
 */
export function buildCalendarMonth(params: {
  month: string;
  batches: BatchRecord[];
  batchIds: string[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  nowIST?: {date: string; time: string};
}): CalendarMonthSummary {
  const {month, batches, batchIds, holidays, extraClasses} = params;
  const nowIST = params.nowIST ?? getNowIST();

  const batchMap = new Map(batches.map((b) => [b.id, b]));
  const uniqueBatchIds = Array.from(new Set(batchIds)).filter((id) =>
    batchMap.has(id),
  );

  const monthHolidays = holidays.filter((h) => h.date.startsWith(`${month}-`));
  const holidaysByDate = new Map<string, HolidayRecord[]>();
  for (const h of monthHolidays) {
    const list = holidaysByDate.get(h.date) ?? [];
    list.push(h);
    holidaysByDate.set(h.date, list);
  }

  const batchIdSet = new Set(uniqueBatchIds);
  const monthExtras = extraClasses.filter(
    (ex) => ex.date.startsWith(`${month}-`) && batchIdSet.has(ex.batchId),
  );
  const extrasByDate = new Map<string, ExtraClassRecord[]>();
  for (const ex of monthExtras) {
    const list = extrasByDate.get(ex.date) ?? [];
    list.push(ex);
    extrasByDate.set(ex.date, list);
  }

  // Monthly regular cap per batch = unique weekdays per week * 4
  const monthlyLimitByBatch = new Map<string, number | null>();
  const daysPerWeekByBatch = new Map<string, number>();
  for (const batchId of uniqueBatchIds) {
    const batch = batchMap.get(batchId)!;
    const sched = getScheduleForMonth(batch, month);
    const weeklyDays = getWeeklyDayCount(sched);
    daysPerWeekByBatch.set(batchId, weeklyDays);
    monthlyLimitByBatch.set(batchId, weeklyDays > 0 ? weeklyDays * 4 : null);
  }
  const regularSeqByBatch = new Map<string, number>();

  const days = new Map<string, CalendarDayData>();
  const numDays = getDaysInMonth(month);

  let heldCount = 0;
  let upcomingCount = 0;
  let holidayCount = 0;
  let extraCount = 0;
  let extraHeldCount = 0;
  let overflowExtraCount = 0;
  let overflowExtraHeldCount = 0;
  const extraDates: string[] = [];

  for (let dayNum = 1; dayNum <= numDays; dayNum += 1) {
    const dateStr = `${month}-${String(dayNum).padStart(2, '0')}`;
    const weekday = getWeekdayISO(dateStr);
    const dayHolidays = holidaysByDate.get(dateStr) ?? [];
    const dayExtras = extrasByDate.get(dateStr) ?? [];
    const sessions: CalendarSession[] = [];

    for (const batchId of uniqueBatchIds) {
      const batch = batchMap.get(batchId);
      if (!batch) continue;
      const schedule = getScheduleForDate(batch, dateStr);
      if (!schedule) continue;

      const daySlots = sortSlots(
        schedule.slots.filter((slot) => slot.weekday === weekday),
      );
      if (daySlots.length === 0) continue;

      const matchingHoliday = dayHolidays.find((h) =>
        holidayAppliesToBatch(h, batchId),
      );
      const batchLimit = monthlyLimitByBatch.get(batchId) ?? null;

      for (const slot of daySlots) {
        if (matchingHoliday) {
          sessions.push({
            key: `hol-${batchId}-${dateStr}-${slot.start}-${slot.end}`,
            kind: 'holiday',
            date: dateStr,
            batchId,
            batchName: batch.name,
            start: slot.start,
            end: slot.end,
            isHeld: false,
            note: matchingHoliday.note || undefined,
            sourceId: matchingHoliday.id,
          });
        } else {
          const seq = (regularSeqByBatch.get(batchId) ?? 0) + 1;
          regularSeqByBatch.set(batchId, seq);
          const isHeld = isSessionHeld(dateStr, slot.end, nowIST);

          if (batchLimit !== null && seq > batchLimit) {
            sessions.push({
              key: `reg-${batchId}-${dateStr}-${slot.start}-${slot.end}`,
              kind: 'extra',
              date: dateStr,
              batchId,
              batchName: batch.name,
              start: slot.start,
              end: slot.end,
              isHeld,
              isOverflowExtra: true,
              classNumber: seq,
              note: `Class #${seq} — beyond monthly limit of ${batchLimit}`,
            });
          } else {
            sessions.push({
              key: `reg-${batchId}-${dateStr}-${slot.start}-${slot.end}`,
              kind: 'regular',
              date: dateStr,
              batchId,
              batchName: batch.name,
              start: slot.start,
              end: slot.end,
              isHeld,
              classNumber: seq,
            });
          }
        }
      }
    }

    for (const ex of dayExtras) {
      const batch = batchMap.get(ex.batchId);
      if (!batch) continue;
      sessions.push({
        key: `ext-${ex.id}`,
        kind: 'extra',
        date: dateStr,
        batchId: ex.batchId,
        batchName: batch.name,
        start: ex.start,
        end: ex.end,
        isHeld: isSessionHeld(dateStr, ex.end, nowIST),
        isOverflowExtra: false,
        note: ex.note || undefined,
        sourceId: ex.id,
      });
    }

    sessions.sort((a, b) => {
      if (a.start !== b.start) return a.start.localeCompare(b.start);
      return a.batchName.localeCompare(b.batchName);
    });

    const dayRegHeld = sessions.filter((s) => s.kind === 'regular' && s.isHeld).length;
    const dayRegUpcoming = sessions.filter((s) => s.kind === 'regular' && !s.isHeld).length;
    const dayHol = sessions.filter((s) => s.kind === 'holiday').length;
    const dayExtrasList = sessions.filter((s) => s.kind === 'extra');
    const dayExt = dayExtrasList.length;
    const dayExtHeld = dayExtrasList.filter((s) => s.isHeld).length;
    const dayOverflow = dayExtrasList.filter((s) => s.isOverflowExtra).length;
    const dayOverflowHeld = dayExtrasList.filter(
      (s) => s.isOverflowExtra && s.isHeld,
    ).length;

    for (let i = 0; i < dayExt; i += 1) {
      extraDates.push(dateStr);
    }

    heldCount += dayRegHeld;
    upcomingCount += dayRegUpcoming;
    holidayCount += dayHol;
    extraCount += dayExt;
    extraHeldCount += dayExtHeld;
    overflowExtraCount += dayOverflow;
    overflowExtraHeldCount += dayOverflowHeld;

    if (sessions.length > 0 || dayHolidays.length > 0) {
      days.set(dateStr, {
        date: dateStr,
        sessions,
        heldCount: dayRegHeld + dayExtHeld,
        upcomingCount: dayRegUpcoming + (dayExt - dayExtHeld),
        holidayCount: dayHol,
        extraCount: dayExt,
      });
    }
  }

  const singleBatchId = uniqueBatchIds.length === 1 ? uniqueBatchIds[0] : null;
  const daysPerWeek = singleBatchId
    ? daysPerWeekByBatch.get(singleBatchId) || null
    : null;
  const monthlyLimit = singleBatchId
    ? monthlyLimitByBatch.get(singleBatchId) ?? null
    : null;

  const totalPlannedCount = heldCount + upcomingCount;
  const extraUpcomingCount = extraCount - extraHeldCount;

  return {
    month,
    days,
    heldCount,
    upcomingCount,
    holidayCount,
    extraCount,
    extraHeldCount,
    extraUpcomingCount,
    overflowExtraCount,
    overflowExtraHeldCount,
    extraDates,
    totalPlannedCount,
    totalAllHeldCount: heldCount + extraHeldCount,
    totalAllPlannedCount: totalPlannedCount + extraCount,
    daysPerWeek,
    monthlyLimit,
  };
}

export function buildDaySessions(params: {
  dateStr: string;
  batches: BatchRecord[];
  batchIds: string[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  nowIST?: {date: string; time: string};
}): CalendarSession[] {
  const month = params.dateStr.slice(0, 7);
  const summary = buildCalendarMonth({...params, month});
  return summary.days.get(params.dateStr)?.sessions ?? [];
}
