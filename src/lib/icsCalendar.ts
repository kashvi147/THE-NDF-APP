import type {BatchRecord, BatchSlot} from '../types';
import {getCurrentSchedule, getNowIST, getWeekdayISO, parseDateUTC, formatDateUTC} from './calendar';

const ICS_WEEKDAYS: Record<number, string> = {
  1: 'MO',
  2: 'TU',
  3: 'WE',
  4: 'TH',
  5: 'FR',
  6: 'SA',
  7: 'SU',
};

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toIcsLocalDateTime(dateStr: string, hhmm: string): string {
  const [y, m, d] = dateStr.split('-');
  const [hh, mm] = hhmm.split(':');
  return `${y}${m}${d}T${hh}${mm}00`;
}

function toIcsUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function findNextMatchingDate(startFrom: string, weekdays: number[]): string {
  const daySet = new Set(weekdays);
  const dt = parseDateUTC(startFrom);
  for (let i = 0; i < 14; i += 1) {
    const candidate = formatDateUTC(dt);
    if (daySet.has(getWeekdayISO(candidate))) {
      return candidate;
    }
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return startFrom;
}

function slugifyFilename(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'ndf-class'
  );
}

/**
 * Generates an RFC 5545 .ics calendar file containing repeating weekly events
 * (with Asia/Kolkata timezone and a 30-minute display reminder) for one student's batch.
 */
export function buildBatchIcsContent(params: {
  studentName: string;
  batch: BatchRecord;
}): string {
  const {studentName, batch} = params;
  const schedule = getCurrentSchedule(batch);
  if (!schedule || !schedule.slots || schedule.slots.length === 0) {
    throw new Error('This batch does not have a weekly schedule yet.');
  }

  // Group slots sharing the same start/end time into a single weekly RRULE event
  const grouped = new Map<string, number[]>();
  schedule.slots.forEach((slot: BatchSlot) => {
    const key = `${slot.start}-${slot.end}`;
    const list = grouped.get(key) ?? [];
    if (!list.includes(slot.weekday)) list.push(slot.weekday);
    grouped.set(key, list);
  });

  const todayIST = getNowIST().date;
  const baseStartDate = schedule.from > todayIST ? schedule.from : todayIST;
  const dtStamp = toIcsUtcStamp(new Date());
  const summary = `${batch.name} (${studentName.trim()})`;
  const description = `Neha Dance and Fitness (NDF) repeating class for ${studentName.trim()} — ${batch.name}.`;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Neha Dance and Fitness//NDF Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Neha Dance and Fitness',
    'X-WR-TIMEZONE:Asia/Kolkata',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Kolkata',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0530',
    'TZOFFSETTO:+0530',
    'TZNAME:IST',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  grouped.forEach((weekdays, timeKey) => {
    const sortedDays = [...weekdays].sort((a, b) => a - b);
    const byDay = sortedDays.map((d) => ICS_WEEKDAYS[d]).filter(Boolean).join(',');
    const [start, end] = timeKey.split('-');
    const firstDate = findNextMatchingDate(baseStartDate, sortedDays);
    const uid = `ndf-${slugifyFilename(batch.id)}-${slugifyFilename(studentName)}-${start.replace(':', '')}-${sortedDays.join('')}@ndf`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=Asia/Kolkata:${toIcsLocalDateTime(firstDate, start)}`,
      `DTEND;TZID=Asia/Kolkata:${toIcsLocalDateTime(firstDate, end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      'LOCATION:Neha Dance and Fitness',
      'BEGIN:VALARM',
      'TRIGGER:-PT30M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`${summary} starts in 30 minutes`)}`,
      'END:VALARM',
      'END:VEVENT',
    );
  });

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export function downloadBatchCalendarFile(params: {
  studentName: string;
  batch: BatchRecord;
}): string {
  const content = buildBatchIcsContent(params);
  const filename = `${slugifyFilename(params.studentName)}-${slugifyFilename(params.batch.name)}.ics`;
  const blob = new Blob([content], {type: 'text/calendar;charset=utf-8'});
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
