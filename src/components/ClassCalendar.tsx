import {CalendarDays, CalendarPlus, ChevronLeft, ChevronRight} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {BatchRecord, ExtraClassRecord, HolidayRecord, StudentRecord} from '../types';
import {
  buildCalendarMonth,
  formatDateLong,
  formatDateShort,
  formatMonthTitle,
  getCurrentMonthIST,
  getDaysInMonth,
  getNowIST,
  getWeekdayISO,
  shiftMonth,
} from '../lib/calendar';
import {formatBatchSchedule, formatTime12h} from '../lib/helpers';

interface ClassCalendarProps {
  mode: 'client' | 'owner';
  batches: BatchRecord[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  /** Client mode: active students on the account */
  students?: StudentRecord[];
  /** Owner mode: optional callbacks for quick actions on selected date */
  onMarkHolidayOnDate?: (dateStr: string) => void;
  onAddExtraOnDate?: (dateStr: string) => void;
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface CalendarBodyProps {
  month: string;
  calendarCells: (string | null)[];
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  batches: BatchRecord[];
  batchIds: string[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  nowIST: {date: string; time: string};
  headerTitle?: string;
  headerSubtitle?: string;
  headerBadge?: string;
  ownerActions?: {
    onMarkHolidayOnDate?: (dateStr: string) => void;
    onAddExtraOnDate?: (dateStr: string) => void;
  };
}

function CalendarSection({
  month,
  calendarCells,
  selectedDate,
  onSelectDate,
  batches,
  batchIds,
  holidays,
  extraClasses,
  nowIST,
  headerTitle,
  headerSubtitle,
  headerBadge,
  ownerActions,
}: CalendarBodyProps) {
  const summary = useMemo(
    () =>
      buildCalendarMonth({
        month,
        batches,
        batchIds,
        holidays,
        extraClasses,
        nowIST,
      }),
    [month, batches, batchIds, holidays, extraClasses, nowIST],
  );

  const selectedDayData = summary.days.get(selectedDate);

  return (
    <section className="space-y-4">
      {headerTitle && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[19px] font-bold tracking-tight text-ink">
              {headerTitle}
            </h3>
            {headerSubtitle && (
              <p className="mt-0.5 text-[13px] text-muted">{headerSubtitle}</p>
            )}
          </div>
          {headerBadge && (
            <span className="shrink-0 rounded-full bg-plum-soft px-3 py-1 text-[12px] font-semibold text-plum">
              {headerBadge}
            </span>
          )}
        </div>
      )}

      {/* Individual monthly summary strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="ndf-card p-3.5">
          <div className="text-[12px] text-muted">Classes held</div>
          <div className="mt-0.5 text-[24px] font-bold text-plum tabular-nums">
            {summary.heldCount}
          </div>
          <div className="text-[11px] text-muted">
            {summary.monthlyLimit !== null
              ? `of ${summary.totalPlannedCount} regular (limit ${summary.monthlyLimit})`
              : `of ${summary.totalPlannedCount} regular`}
          </div>
        </div>
        <div className="ndf-card p-3.5">
          <div className="text-[12px] text-muted">Upcoming</div>
          <div className="mt-0.5 text-[24px] font-bold text-ink tabular-nums">
            {summary.upcomingCount}
          </div>
          <div className="text-[11px] text-muted">regular remaining</div>
        </div>
        <div className="ndf-card p-3.5">
          <div className="text-[12px] text-muted">Holidays</div>
          <div className="mt-0.5 text-[24px] font-bold text-late-fg tabular-nums">
            {summary.holidayCount}
          </div>
          <div className="text-[11px] text-muted">
            {summary.holidayCount === 1 ? 'class removed' : 'classes removed'}
          </div>
        </div>
        <div
          className={`ndf-card p-3.5 ${
            summary.extraCount > 0 ? 'border-gold/70 bg-gold/10' : ''
          }`}
        >
          <div className="text-[12px] text-muted">Extra classes</div>
          <div className="mt-0.5 text-[24px] font-bold text-ink tabular-nums">
            {summary.extraCount}
          </div>
          <div className="text-[11px] text-muted">
            {summary.extraHeldCount > 0 && summary.extraUpcomingCount > 0
              ? `${summary.extraHeldCount} held · ${summary.extraUpcomingCount} upcoming`
              : `${summary.extraHeldCount} held`}
          </div>
        </div>
      </div>

      {/* Dedicated extra-classes callout when monthly cap is exceeded or extras are scheduled */}
      {summary.extraCount > 0 && (
        <div className="rounded-[16px] border border-gold/60 bg-gold/10 px-4 py-3">
          <div className="text-[14px] font-bold text-ink">
            {summary.extraHeldCount > 0 && summary.extraUpcomingCount === 0
              ? `${summary.extraHeldCount} extra ${
                  summary.extraHeldCount === 1 ? 'class was' : 'classes were'
                } taken this month`
              : summary.extraHeldCount > 0 && summary.extraUpcomingCount > 0
                ? `${summary.extraHeldCount} extra ${
                    summary.extraHeldCount === 1 ? 'class' : 'classes'
                  } taken · ${summary.extraUpcomingCount} upcoming this month`
                : `${summary.extraUpcomingCount} extra ${
                    summary.extraUpcomingCount === 1 ? 'class' : 'classes'
                  } scheduled this month`}
          </div>
          <p className="mt-0.5 text-[12px] text-muted">
            {summary.monthlyLimit !== null && summary.daysPerWeek !== null ? (
              <>
                {summary.totalAllHeldCount} total held ({summary.heldCount} regular +{' '}
                {summary.extraHeldCount} extra) · {summary.daysPerWeek} days/week × 4 ={' '}
                {summary.monthlyLimit} regular classes/month
                {summary.extraDates.length > 0 && summary.extraDates.length <= 6
                  ? ` · Dates: ${Array.from(new Set(summary.extraDates))
                      .map((d) => formatDateShort(d))
                      .join(', ')}`
                  : ''}
              </>
            ) : (
              <>
                {summary.totalAllHeldCount} total held ({summary.heldCount} regular +{' '}
                {summary.extraHeldCount} extra) across selected batches.
              </>
            )}
          </p>
        </div>
      )}

      {/* Month grid card */}
      <div className="ndf-card p-3.5 sm:p-5">
        <div className="grid grid-cols-7 gap-1 pb-2 text-center text-[12px] font-semibold text-muted">
          {WEEKDAY_HEADERS.map((wd) => (
            <div key={wd} className="py-1">
              {wd}
            </div>
          ))}
        </div>

        <div
          className="grid grid-cols-7 gap-1"
          role="grid"
          aria-label={headerTitle ? `${headerTitle} — ${formatMonthTitle(month)}` : formatMonthTitle(month)}
        >
          {calendarCells.map((dateStr, idx) => {
            if (!dateStr) {
              return <div key={`blank-${idx}`} className="min-h-[52px]" aria-hidden="true" />;
            }
            const dayNum = Number(dateStr.slice(8, 10));
            const data = summary.days.get(dateStr);
            const isToday = dateStr === nowIST.date;
            const isSelected = dateStr === selectedDate;
            const hasHeld = (data?.heldCount ?? 0) > 0;
            const hasUpcoming = (data?.upcomingCount ?? 0) > 0;
            const hasHoliday = (data?.holidayCount ?? 0) > 0;
            const hasExtra = (data?.extraCount ?? 0) > 0;

            const descParts: string[] = [formatDateLong(dateStr)];
            if (hasHeld) descParts.push(`${data?.heldCount} held`);
            if (hasUpcoming) descParts.push(`${data?.upcomingCount} upcoming`);
            if (hasHoliday) descParts.push(`${data?.holidayCount} holiday`);
            if (hasExtra) descParts.push(`${data?.extraCount} extra`);

            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => onSelectDate(dateStr)}
                aria-label={descParts.join(', ')}
                aria-pressed={isSelected}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-[12px] border text-[14px] transition ${
                  isSelected
                    ? 'border-plum bg-plum-soft/80 font-bold text-plum'
                    : isToday
                      ? 'border-plum/35 bg-canvas font-bold text-plum'
                      : 'border-transparent bg-transparent font-medium text-ink hover:bg-canvas'
                }`}
              >
                <span className="tabular-nums leading-none">{dayNum}</span>
                {/* UI/UX §8: dot = class held, ring = holiday, diamond = extra */}
                <span className="flex min-h-[10px] items-center justify-center gap-1" aria-hidden="true">
                  {hasHeld && <span className="h-2 w-2 rounded-full bg-plum" />}
                  {!hasHeld && hasUpcoming && (
                    <span className="h-2 w-2 rounded-full bg-[#CFC7D4]" />
                  )}
                  {hasHoliday && (
                    <span className="h-2.5 w-2.5 rounded-full border-2 border-late-fg bg-transparent" />
                  )}
                  {hasExtra && (
                    <span className="h-2 w-2 rotate-45 border border-plum bg-gold" />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3.5 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-plum" aria-hidden="true" />
            Held
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#CFC7D4]" aria-hidden="true" />
            Upcoming
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full border-2 border-late-fg"
              aria-hidden="true"
            />
            Holiday
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rotate-45 border border-plum bg-gold"
              aria-hidden="true"
            />
            Extra class
          </span>
        </div>

        {/* Selected day detail inline within this calendar card */}
        <div className="mt-4 space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="text-[15px] font-bold text-ink">
                {formatDateLong(selectedDate)}
                {selectedDate === nowIST.date && (
                  <span className="ml-2 text-[12px] font-semibold text-plum">Today</span>
                )}
              </h4>
              <p className="mt-0.5 text-[12px] text-muted">
                {selectedDayData
                  ? `${selectedDayData.sessions.length} ${
                      selectedDayData.sessions.length === 1 ? 'entry' : 'entries'
                    }`
                  : 'No class scheduled'}
              </p>
            </div>

            {ownerActions && (ownerActions.onMarkHolidayOnDate || ownerActions.onAddExtraOnDate) && (
              <div className="flex flex-wrap gap-2">
                {ownerActions.onMarkHolidayOnDate && (
                  <button
                    type="button"
                    onClick={() => ownerActions.onMarkHolidayOnDate?.(selectedDate)}
                    className="ndf-btn-ghost min-h-[40px] px-3 text-[13px]"
                  >
                    <CalendarDays className="h-4 w-4" aria-hidden="true" />
                    <span>Mark holiday</span>
                  </button>
                )}
                {ownerActions.onAddExtraOnDate && (
                  <button
                    type="button"
                    onClick={() => ownerActions.onAddExtraOnDate?.(selectedDate)}
                    className="ndf-btn-secondary min-h-[40px] px-3 text-[13px]"
                  >
                    <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Extra class</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {!selectedDayData || selectedDayData.sessions.length === 0 ? (
            <p className="rounded-[12px] bg-canvas p-3 text-[13px] text-muted">
              {batchIds.length === 0
                ? 'No active batches selected yet.'
                : 'No class scheduled on this day.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {selectedDayData.sessions.map((session) => {
                const badgeLabel =
                  session.kind === 'holiday'
                    ? 'Holiday'
                    : session.kind === 'extra'
                      ? session.isHeld
                        ? 'Extra · Held'
                        : 'Extra'
                      : session.isHeld
                        ? 'Held'
                        : 'Upcoming';

                const badgeClass =
                  session.kind === 'holiday'
                    ? 'bg-late-bg text-late-fg'
                    : session.isHeld
                      ? 'bg-paid-bg text-paid-fg'
                      : session.kind === 'extra'
                        ? 'bg-plum-soft text-plum'
                        : 'bg-pending-bg text-pending-fg';

                return (
                  <li
                    key={session.key}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-[12px] border border-line bg-canvas p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-ink">
                        {session.batchName}
                      </div>
                      <div className="mt-0.5 text-[12px] text-muted tabular-nums">
                        {formatTime12h(session.start)}–{formatTime12h(session.end)}
                      </div>
                      {session.kind === 'holiday' && (
                        <p className="mt-1 text-[12px] text-late-fg">
                          No class today. {session.note || 'Enjoy your break.'}
                        </p>
                      )}
                      {session.kind === 'extra' && session.note && (
                        <p className="mt-1 text-[12px] text-muted">{session.note}</p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold whitespace-nowrap ${badgeClass}`}
                    >
                      {badgeLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

export function ClassCalendar({
  mode,
  batches,
  holidays,
  extraClasses,
  students = [],
  onMarkHolidayOnDate,
  onAddExtraOnDate,
}: ClassCalendarProps) {
  const nowIST = getNowIST();
  const currentMonth = getCurrentMonthIST();

  const [month, setMonth] = useState(currentMonth);
  const [selectedDate, setSelectedDate] = useState(nowIST.date);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('all');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('all');

  const maxMonth = shiftMonth(currentMonth, 2);

  const activeStudents = useMemo(
    () => students.filter((s) => s.active),
    [students],
  );
  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);

  // Client mode: build individual registered batch entries with enrolled student names
  const clientRegisteredBatches = useMemo(() => {
    if (mode !== 'client') return [];
    const scopedStudents =
      selectedStudentId === 'all'
        ? activeStudents
        : activeStudents.filter((s) => s.id === selectedStudentId);

    const studentsPerBatch = new Map<string, string[]>();
    for (const st of scopedStudents) {
      for (const bId of st.batchIds) {
        if (!batchMap.has(bId)) continue;
        const list = studentsPerBatch.get(bId) ?? [];
        if (!list.includes(st.name)) list.push(st.name);
        studentsPerBatch.set(bId, list);
      }
    }

    return Array.from(studentsPerBatch.entries())
      .map(([batchId, studentNames]) => ({
        batch: batchMap.get(batchId)!,
        studentNames,
      }))
      .sort((a, b) => a.batch.name.localeCompare(b.batch.name));
  }, [mode, activeStudents, selectedStudentId, batchMap]);

  const visibleClientBatches = useMemo(() => {
    if (selectedBatchId === 'all') return clientRegisteredBatches;
    return clientRegisteredBatches.filter((entry) => entry.batch.id === selectedBatchId);
  }, [clientRegisteredBatches, selectedBatchId]);

  const ownerBatchIds = useMemo(() => {
    if (mode !== 'owner') return [];
    if (selectedBatchId !== 'all') return [selectedBatchId];
    return batches.map((b) => b.id);
  }, [mode, selectedBatchId, batches]);

  // Build calendar grid cells aligned Mon (1) .. Sun (7)
  const calendarCells = useMemo(() => {
    const firstDateStr = `${month}-01`;
    const leadingBlanks = getWeekdayISO(firstDateStr) - 1;
    const totalDays = getDaysInMonth(month);
    const cells: (string | null)[] = [];
    for (let i = 0; i < leadingBlanks; i += 1) cells.push(null);
    for (let d = 1; d <= totalDays; d += 1) {
      cells.push(`${month}-${String(d).padStart(2, '0')}`);
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [month]);

  const goMonth = (delta: number) => {
    const next = shiftMonth(month, delta);
    if (delta > 0 && next > maxMonth) return;
    setMonth(next);
    if (next === currentMonth) {
      setSelectedDate(nowIST.date);
    } else {
      setSelectedDate(`${next}-01`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Shared header & month navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-bold tracking-tight text-ink">
            {formatMonthTitle(month)}
          </h2>
          <p className="text-[13px] text-muted">
            {mode === 'client'
              ? clientRegisteredBatches.length > 1
                ? 'Each registered class has its own calendar and count below.'
                : 'Classes are marked held automatically after they end.'
              : 'Holidays remove classes from the count automatically.'}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-[14px] border border-line bg-surface p-1">
          <button
            type="button"
            onClick={() => goMonth(-1)}
            aria-label="Previous month"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[10px] text-ink hover:bg-plum-soft"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMonth(currentMonth);
              setSelectedDate(nowIST.date);
            }}
            className="min-h-[40px] rounded-[10px] px-3 text-[13px] font-semibold text-plum hover:bg-plum-soft"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => goMonth(1)}
            disabled={month >= maxMonth}
            aria-label="Next month"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[10px] text-ink hover:bg-plum-soft disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Client filters */}
      {mode === 'client' && (activeStudents.length > 1 || clientRegisteredBatches.length > 1) && (
        <div className="space-y-2.5">
          {activeStudents.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by student">
              <button
                type="button"
                onClick={() => {
                  setSelectedStudentId('all');
                  setSelectedBatchId('all');
                }}
                className={`min-h-[40px] rounded-full px-4 text-[13px] font-semibold transition ${
                  selectedStudentId === 'all'
                    ? 'bg-plum text-white'
                    : 'border border-line bg-surface text-muted hover:text-ink'
                }`}
              >
                All students
              </button>
              {activeStudents.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setSelectedStudentId(st.id);
                    setSelectedBatchId('all');
                  }}
                  className={`min-h-[40px] rounded-full px-4 text-[13px] font-semibold transition ${
                    selectedStudentId === st.id
                      ? 'bg-plum text-white'
                      : 'border border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  {st.name}
                </button>
              ))}
            </div>
          )}

          {clientRegisteredBatches.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by class">
              <button
                type="button"
                onClick={() => setSelectedBatchId('all')}
                className={`min-h-[38px] rounded-[12px] px-3.5 text-[13px] font-semibold transition ${
                  selectedBatchId === 'all'
                    ? 'bg-plum-soft text-plum border border-plum/30'
                    : 'border border-line bg-surface text-muted hover:text-ink'
                }`}
              >
                All classes ({clientRegisteredBatches.length})
              </button>
              {clientRegisteredBatches.map(({batch}) => (
                <button
                  key={batch.id}
                  type="button"
                  onClick={() => setSelectedBatchId(batch.id)}
                  className={`min-h-[38px] rounded-[12px] px-3.5 text-[13px] font-semibold transition ${
                    selectedBatchId === batch.id
                      ? 'bg-plum-soft text-plum border border-plum/30'
                      : 'border border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  {batch.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Owner filter */}
      {mode === 'owner' && batches.length > 0 && (
        <div>
          <label
            htmlFor="cal-batch-filter"
            className="mb-1.5 block text-[13px] font-semibold text-muted"
          >
            Filter by batch
          </label>
          <select
            id="cal-batch-filter"
            value={selectedBatchId}
            onChange={(e) => setSelectedBatchId(e.target.value)}
            className="ndf-input max-w-sm"
          >
            <option value="all">All batches ({batches.length})</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {!b.active ? ' (Inactive)' : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Client: separate calendar & individual count per registered class */}
      {mode === 'client' ? (
        visibleClientBatches.length === 0 ? (
          <div className="ndf-card p-6 text-center text-[15px] text-muted">
            No active classes registered yet.
          </div>
        ) : (
          <div className="space-y-8">
            {visibleClientBatches.map(({batch, studentNames}) => (
              <div
                key={batch.id}
                className="rounded-[22px] border border-line bg-canvas/60 p-4 sm:p-5"
              >
                <CalendarSection
                  month={month}
                  calendarCells={calendarCells}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  batches={batches}
                  batchIds={[batch.id]}
                  holidays={holidays}
                  extraClasses={extraClasses}
                  nowIST={nowIST}
                  headerTitle={batch.name}
                  headerSubtitle={`${formatBatchSchedule(batch)} · ${studentNames.join(', ')}`}
                  headerBadge={batch.className}
                />
              </div>
            ))}
          </div>
        )
      ) : (
        <CalendarSection
          month={month}
          calendarCells={calendarCells}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          batches={batches}
          batchIds={ownerBatchIds}
          holidays={holidays}
          extraClasses={extraClasses}
          nowIST={nowIST}
          ownerActions={{onMarkHolidayOnDate, onAddExtraOnDate}}
        />
      )}
    </div>
  );
}
