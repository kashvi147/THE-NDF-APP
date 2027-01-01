import {
  ArrowLeft,
  Bell,
  CalendarDays,
  CalendarPlus,
  Check,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {BatchRecord, ExtraClassRecord, HolidayRecord} from '../types';
import {formatDateLong, getNowIST, isSessionHeld} from '../lib/calendar';
import {
  createExtraClass,
  createHoliday,
  deleteExtraClass,
  deleteHoliday,
  updateExtraClass,
  updateHoliday,
} from '../lib/firestoreApi';
import {formatReadableError} from '../lib/firebase';
import {
  buildExtraClassShareMessage,
  buildHolidayShareMessage,
  buildWhatsAppShareUrl,
  formatTime12h,
} from '../lib/helpers';
import {sendPushEvent} from '../lib/webPush';
import {ClassCalendar} from './ClassCalendar';
import {ConfirmDialog} from './ConfirmDialog';

export type ScheduleSubTab = 'calendar' | 'holidays' | 'extra';

interface OwnerScheduleManagerProps {
  batches: BatchRecord[];
  holidays: HolidayRecord[];
  extraClasses: ExtraClassRecord[];
  initialTab?: ScheduleSubTab;
  initialOpenAction?: 'holiday' | 'extra' | null;
  onConsumeOpenAction?: () => void;
  onBack: () => void;
  onRefreshData: () => Promise<void>;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function OwnerScheduleManager({
  batches,
  holidays,
  extraClasses,
  initialTab = 'calendar',
  initialOpenAction = null,
  onConsumeOpenAction,
  onBack,
  onRefreshData,
  showToast,
}: OwnerScheduleManagerProps) {
  const [subTab, setSubTab] = useState<ScheduleSubTab>(initialTab);

  // Holiday form modal
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<HolidayRecord | null>(null);
  const [holDate, setHolDate] = useState(getNowIST().date);
  const [holAllBatches, setHolAllBatches] = useState(true);
  const [holBatchIds, setHolBatchIds] = useState<string[]>([]);
  const [holNote, setHolNote] = useState('');
  const [holError, setHolError] = useState<string | null>(null);
  const [holBusy, setHolBusy] = useState(false);
  const [deletingHoliday, setDeletingHoliday] = useState<HolidayRecord | null>(null);

  // Extra class form modal
  const [extraModalOpen, setExtraModalOpen] = useState(false);
  const [editingExtra, setEditingExtra] = useState<ExtraClassRecord | null>(null);
  const [extBatchId, setExtBatchId] = useState(batches[0]?.id || '');
  const [extDate, setExtDate] = useState(getNowIST().date);
  const [extStart, setExtStart] = useState('17:00');
  const [extEnd, setExtEnd] = useState('18:00');
  const [extNote, setExtNote] = useState('');
  const [extError, setExtError] = useState<string | null>(null);
  const [extBusy, setExtBusy] = useState(false);
  const [deletingExtra, setDeletingExtra] = useState<ExtraClassRecord | null>(null);
  const [pushBusyId, setPushBusyId] = useState<string | null>(null);

  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);
  const nowIST = getNowIST();

  const openNewHoliday = (dateOverride?: string) => {
    setEditingHoliday(null);
    setHolDate(dateOverride || getNowIST().date);
    setHolAllBatches(true);
    setHolBatchIds([]);
    setHolNote('');
    setHolError(null);
    setHolidayModalOpen(true);
  };

  const openEditHoliday = (h: HolidayRecord) => {
    setEditingHoliday(h);
    setHolDate(h.date);
    setHolAllBatches(h.allBatches);
    setHolBatchIds([...h.batchIds]);
    setHolNote(h.note || '');
    setHolError(null);
    setHolidayModalOpen(true);
  };

  const openNewExtra = (dateOverride?: string) => {
    setEditingExtra(null);
    setExtBatchId(batches.find((b) => b.active)?.id || batches[0]?.id || '');
    setExtDate(dateOverride || getNowIST().date);
    setExtStart('17:00');
    setExtEnd('18:00');
    setExtNote('');
    setExtError(null);
    setExtraModalOpen(true);
  };

  const openEditExtra = (ex: ExtraClassRecord) => {
    setEditingExtra(ex);
    setExtBatchId(ex.batchId);
    setExtDate(ex.date);
    setExtStart(ex.start);
    setExtEnd(ex.end);
    setExtNote(ex.note || '');
    setExtError(null);
    setExtraModalOpen(true);
  };

  useEffect(() => {
    if (!initialOpenAction) return;
    if (initialOpenAction === 'holiday') {
      setSubTab('holidays');
      openNewHoliday();
    } else if (initialOpenAction === 'extra') {
      setSubTab('extra');
      openNewExtra();
    }
    onConsumeOpenAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOpenAction]);

  const toggleHolBatch = (batchId: string) => {
    setHolBatchIds((prev) =>
      prev.includes(batchId) ? prev.filter((id) => id !== batchId) : [...prev, batchId],
    );
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    setHolError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holDate)) {
      setHolError('Please choose a valid date.');
      return;
    }
    if (!holAllBatches && holBatchIds.length === 0) {
      setHolError('Please select at least one batch, or choose All batches.');
      return;
    }
    if (holNote.trim().length > 200) {
      setHolError('Note must be 200 characters or fewer.');
      return;
    }

    setHolBusy(true);
    try {
      const payload = {
        date: holDate,
        allBatches: holAllBatches,
        batchIds: holAllBatches ? [] : holBatchIds,
        note: holNote.trim(),
      };
      if (editingHoliday) {
        await updateHoliday(editingHoliday.id, payload);
        showToast('Holiday updated.');
      } else {
        const holidayId = await createHoliday(payload);
        try {
          const pushRes = await sendPushEvent({kind: 'holiday', holidayId});
          showToast(
            pushRes.sent > 0
              ? `Holiday added. Sent push alert to ${pushRes.sent} ${pushRes.sent === 1 ? 'device' : 'devices'}.`
              : 'Holiday added. Calendar updated (no subscribed devices in affected batches yet).',
          );
        } catch {
          showToast('Holiday added. Calendar updated (push alert could not be sent).');
        }
      }
      setHolidayModalOpen(false);
      await onRefreshData();
    } catch (error) {
      setHolError(formatReadableError(error));
    } finally {
      setHolBusy(false);
    }
  };

  const handleConfirmDeleteHoliday = async () => {
    if (!deletingHoliday) return;
    setHolBusy(true);
    try {
      await deleteHoliday(deletingHoliday.id);
      showToast('Holiday removed.');
      setDeletingHoliday(null);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setHolBusy(false);
    }
  };

  const handleSaveExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    setExtError(null);
    if (!extBatchId) {
      setExtError('Please select a batch.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(extDate)) {
      setExtError('Please choose a valid date.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(extStart) || !/^\d{2}:\d{2}$/.test(extEnd)) {
      setExtError('Please enter valid start and end times.');
      return;
    }
    if (extEnd <= extStart) {
      setExtError('End time must be after start time.');
      return;
    }
    if (extNote.trim().length > 200) {
      setExtError('Note must be 200 characters or fewer.');
      return;
    }

    setExtBusy(true);
    try {
      const payload = {
        batchId: extBatchId,
        date: extDate,
        start: extStart,
        end: extEnd,
        note: extNote.trim(),
      };
      if (editingExtra) {
        await updateExtraClass(editingExtra.id, payload);
        showToast('Extra class updated.');
      } else {
        const extraId = await createExtraClass(payload);
        try {
          const pushRes = await sendPushEvent({kind: 'extra', extraId});
          showToast(
            pushRes.sent > 0
              ? `Extra class added. Sent push alert to ${pushRes.sent} ${pushRes.sent === 1 ? 'device' : 'devices'}.`
              : 'Extra class added. Calendar updated (no subscribed devices in this batch yet).',
          );
        } catch {
          showToast('Extra class added. Calendar updated (push alert could not be sent).');
        }
      }
      setExtraModalOpen(false);
      await onRefreshData();
    } catch (error) {
      setExtError(formatReadableError(error));
    } finally {
      setExtBusy(false);
    }
  };

  const handleManualPush = async (kind: 'holiday' | 'extra', id: string) => {
    setPushBusyId(id);
    try {
      const res = await sendPushEvent(
        kind === 'holiday' ? {kind: 'holiday', holidayId: id} : {kind: 'extra', extraId: id},
      );
      showToast(
        res.sent > 0
          ? `Push sent to ${res.sent} ${res.sent === 1 ? 'device' : 'devices'}.`
          : 'No subscribed devices found for the affected batches.',
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to send push.', 'error');
    } finally {
      setPushBusyId(null);
    }
  };

  const handleConfirmDeleteExtra = async () => {
    if (!deletingExtra) return;
    setExtBusy(true);
    try {
      await deleteExtraClass(deletingExtra.id);
      showToast('Extra class removed.');
      setDeletingExtra(null);
      await onRefreshData();
    } catch (error) {
      showToast(formatReadableError(error), 'error');
    } finally {
      setExtBusy(false);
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
            <h1 className="text-[24px] font-bold tracking-tight text-ink">
              Calendar &amp; schedule
            </h1>
            <p className="text-[13px] text-muted">
              Holidays, extra classes, and automatic held counts
            </p>
          </div>
        </div>
      </div>

      {/* Segmented switcher */}
      <div className="inline-flex rounded-[14px] bg-plum-soft/70 p-1">
        {(
          [
            {id: 'calendar', label: 'Calendar'},
            {id: 'holidays', label: `Holidays (${holidays.length})`},
            {id: 'extra', label: `Extra (${extraClasses.length})`},
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubTab(item.id)}
            className={`min-h-[40px] rounded-[10px] px-3.5 text-[13px] font-semibold whitespace-nowrap transition ${
              subTab === item.id ? 'bg-surface text-plum' : 'text-muted hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {subTab === 'calendar' && (
        <ClassCalendar
          mode="owner"
          batches={batches}
          holidays={holidays}
          extraClasses={extraClasses}
          onMarkHolidayOnDate={(dateStr) => openNewHoliday(dateStr)}
          onAddExtraOnDate={(dateStr) => {
            if (batches.length === 0) {
              showToast('Load batches first before adding an extra class.', 'error');
              return;
            }
            openNewExtra(dateStr);
          }}
        />
      )}

      {subTab === 'holidays' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[14px] text-muted">
              Holidays replace scheduled classes (even already held ones) and remove them from the count.
            </p>
            <button
              type="button"
              onClick={() => openNewHoliday()}
              className="ndf-btn-primary whitespace-nowrap"
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              <span>Mark holiday</span>
            </button>
          </div>

          {holidays.length === 0 ? (
            <div className="ndf-card p-6 text-center text-[15px] text-muted">
              No holidays marked yet.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {holidays.map((h) => {
                const targetLabel = h.allBatches
                  ? 'All batches'
                  : h.batchIds.map((id) => batchMap.get(id)?.name || id).join(' · ');
                const shareHref = buildWhatsAppShareUrl(
                  buildHolidayShareMessage({
                    dateLabel: formatDateLong(h.date),
                    targetLabel,
                    note: h.note,
                  }),
                );
                return (
                  <div key={h.id} className="ndf-card flex flex-col justify-between p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[16px] font-bold text-ink">
                          {formatDateLong(h.date)}
                        </div>
                        <span className="shrink-0 rounded-full bg-late-bg px-2.5 py-0.5 text-[12px] font-semibold text-late-fg">
                          Holiday
                        </span>
                      </div>
                      <div className="mt-1.5 text-[13px] font-medium text-ink">
                        {targetLabel}
                      </div>
                      {h.note && (
                        <p className="mt-1 text-[13px] text-muted">{h.note}</p>
                      )}
                    </div>
                    <div className="mt-4 space-y-2 border-t border-line pt-3">
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={shareHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-paid-bg px-3 text-[13px] font-semibold text-paid-fg transition hover:opacity-90"
                        >
                          <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Share on WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleManualPush('holiday', h.id)}
                          disabled={pushBusyId === h.id}
                          className="ndf-btn-secondary min-h-[40px] px-3 text-[13px] whitespace-nowrap"
                        >
                          <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{pushBusyId === h.id ? 'Sending...' : 'Send push'}</span>
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => openEditHoliday(h)}
                          className="ndf-btn-secondary flex-1 min-h-[40px] text-[13px]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingHoliday(h)}
                          className="ndf-btn-ghost min-h-[40px] px-3 text-[13px] text-late-fg hover:bg-late-bg hover:border-late-fg/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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

      {subTab === 'extra' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[14px] text-muted">
              Extra classes appear on the calendar with a diamond and count as held once they end.
            </p>
            <button
              type="button"
              onClick={() => {
                if (batches.length === 0) {
                  showToast('Load batches first before adding an extra class.', 'error');
                  return;
                }
                openNewExtra();
              }}
              className="ndf-btn-primary whitespace-nowrap"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              <span>Add extra class</span>
            </button>
          </div>

          {extraClasses.length === 0 ? (
            <div className="ndf-card p-6 text-center text-[15px] text-muted">
              No extra classes added yet.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {extraClasses.map((ex) => {
                const held = isSessionHeld(ex.date, ex.end, nowIST);
                const batchName = batchMap.get(ex.batchId)?.name || ex.batchId;
                const timeLabel = `${formatTime12h(ex.start)}–${formatTime12h(ex.end)}`;
                const shareHref = buildWhatsAppShareUrl(
                  buildExtraClassShareMessage({
                    batchName,
                    dateLabel: formatDateLong(ex.date),
                    timeLabel,
                    note: ex.note,
                  }),
                );
                return (
                  <div key={ex.id} className="ndf-card flex flex-col justify-between p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[16px] font-bold text-ink">
                          {batchName}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                            held
                              ? 'bg-paid-bg text-paid-fg'
                              : 'bg-plum-soft text-plum'
                          }`}
                        >
                          {held ? 'Extra · Held' : 'Extra'}
                        </span>
                      </div>
                      <div className="mt-1 text-[13px] text-muted tabular-nums">
                        {formatDateLong(ex.date)} · {timeLabel}
                      </div>
                      {ex.note && (
                        <p className="mt-1 text-[13px] text-muted">{ex.note}</p>
                      )}
                    </div>
                    <div className="mt-4 space-y-2 border-t border-line pt-3">
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={shareHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-paid-bg px-3 text-[13px] font-semibold text-paid-fg transition hover:opacity-90"
                        >
                          <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Share on WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleManualPush('extra', ex.id)}
                          disabled={pushBusyId === ex.id}
                          className="ndf-btn-secondary min-h-[40px] px-3 text-[13px] whitespace-nowrap"
                        >
                          <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{pushBusyId === ex.id ? 'Sending...' : 'Send push'}</span>
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => openEditExtra(ex)}
                          className="ndf-btn-secondary flex-1 min-h-[40px] text-[13px]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingExtra(ex)}
                          className="ndf-btn-ghost min-h-[40px] px-3 text-[13px] text-late-fg hover:bg-late-bg hover:border-late-fg/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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

      {/* Add/Edit Holiday Modal */}
      {holidayModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="holiday-modal-title"
        >
          <div className="flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 id="holiday-modal-title" className="text-[18px] font-bold text-ink">
                {editingHoliday ? 'Edit holiday' : 'Mark holiday'}
              </h2>
              <button
                type="button"
                onClick={() => setHolidayModalOpen(false)}
                aria-label="Close"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveHoliday(e)}
              className="flex-1 space-y-5 overflow-y-auto px-5 py-5 pb-safe"
            >
              <div>
                <label htmlFor="hol-date" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Holiday date
                </label>
                <input
                  id="hol-date"
                  type="date"
                  value={holDate}
                  onChange={(e) => setHolDate(e.target.value)}
                  className="ndf-input tabular-nums"
                />
              </div>

              <div className="space-y-2.5">
                <div className="text-[14px] font-semibold text-ink">Applies to</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setHolAllBatches(true)}
                    className={`min-h-[46px] rounded-[12px] border px-3 text-[14px] font-semibold transition ${
                      holAllBatches
                        ? 'border-plum bg-plum-soft text-plum'
                        : 'border-line bg-surface text-muted'
                    }`}
                  >
                    All batches
                  </button>
                  <button
                    type="button"
                    onClick={() => setHolAllBatches(false)}
                    className={`min-h-[46px] rounded-[12px] border px-3 text-[14px] font-semibold transition ${
                      !holAllBatches
                        ? 'border-plum bg-plum-soft text-plum'
                        : 'border-line bg-surface text-muted'
                    }`}
                  >
                    Selected batches
                  </button>
                </div>

                {!holAllBatches && (
                  <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-[14px] border border-line bg-canvas p-2.5">
                    {batches.length === 0 ? (
                      <p className="p-2 text-[13px] text-muted">No batches loaded yet.</p>
                    ) : (
                      batches.map((b) => {
                        const checked = holBatchIds.includes(b.id);
                        return (
                          <label
                            key={b.id}
                            className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-[10px] px-3 transition ${
                              checked ? 'bg-plum-soft/80 text-plum' : 'hover:bg-surface text-ink'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleHolBatch(b.id)}
                              className="sr-only"
                            />
                            <span className="text-[14px] font-medium truncate">{b.name}</span>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border ${
                                checked
                                  ? 'border-plum bg-plum text-white'
                                  : 'border-[#BDB3C3] bg-surface'
                              }`}
                              aria-hidden="true"
                            >
                              {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="hol-note" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Note (optional)
                </label>
                <input
                  id="hol-note"
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Festival holiday"
                  value={holNote}
                  onChange={(e) => setHolNote(e.target.value)}
                  className="ndf-input"
                />
              </div>

              {holError && (
                <p role="alert" className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg">
                  {holError}
                </p>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setHolidayModalOpen(false)}
                  disabled={holBusy}
                  className="ndf-btn-ghost flex-1"
                >
                  Cancel
                </button>
                <button type="submit" disabled={holBusy} className="ndf-btn-primary flex-1">
                  {holBusy ? 'Saving...' : editingHoliday ? 'Save holiday' : 'Mark holiday'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add/Edit Extra Class Modal */}
      {extraModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="extra-modal-title"
        >
          <div className="flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 id="extra-modal-title" className="text-[18px] font-bold text-ink">
                {editingExtra ? 'Edit extra class' : 'Add extra class'}
              </h2>
              <button
                type="button"
                onClick={() => setExtraModalOpen(false)}
                aria-label="Close"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveExtra(e)}
              className="flex-1 space-y-5 overflow-y-auto px-5 py-5 pb-safe"
            >
              <div>
                <label htmlFor="ext-batch" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Batch
                </label>
                <select
                  id="ext-batch"
                  value={extBatchId}
                  onChange={(e) => setExtBatchId(e.target.value)}
                  className="ndf-input"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ext-date" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Date
                </label>
                <input
                  id="ext-date"
                  type="date"
                  value={extDate}
                  onChange={(e) => setExtDate(e.target.value)}
                  className="ndf-input tabular-nums"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ext-start" className="mb-1.5 block text-[14px] font-semibold text-ink">
                    Start time
                  </label>
                  <input
                    id="ext-start"
                    type="time"
                    value={extStart}
                    onChange={(e) => setExtStart(e.target.value)}
                    className="ndf-input tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ext-end" className="mb-1.5 block text-[14px] font-semibold text-ink">
                    End time
                  </label>
                  <input
                    id="ext-end"
                    type="time"
                    value={extEnd}
                    onChange={(e) => setExtEnd(e.target.value)}
                    className="ndf-input tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ext-note" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Note (optional)
                </label>
                <input
                  id="ext-note"
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Makeup session"
                  value={extNote}
                  onChange={(e) => setExtNote(e.target.value)}
                  className="ndf-input"
                />
              </div>

              {extError && (
                <p role="alert" className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg">
                  {extError}
                </p>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setExtraModalOpen(false)}
                  disabled={extBusy}
                  className="ndf-btn-ghost flex-1"
                >
                  Cancel
                </button>
                <button type="submit" disabled={extBusy} className="ndf-btn-primary flex-1">
                  {extBusy ? 'Saving...' : editingExtra ? 'Save class' : (
                    <>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Add class</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingHoliday)}
        title="Remove holiday?"
        message={
          <>
            Remove the holiday on{' '}
            <strong>{deletingHoliday ? formatDateLong(deletingHoliday.date) : ''}</strong>? Regular
            classes on that day will be restored to the calendar count.
          </>
        }
        confirmLabel="Remove holiday"
        destructive
        busy={holBusy}
        onConfirm={() => void handleConfirmDeleteHoliday()}
        onCancel={() => setDeletingHoliday(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingExtra)}
        title="Remove extra class?"
        message={
          <>
            Remove the extra class on{' '}
            <strong>{deletingExtra ? formatDateLong(deletingExtra.date) : ''}</strong>?
          </>
        }
        confirmLabel="Remove class"
        destructive
        busy={extBusy}
        onConfirm={() => void handleConfirmDeleteExtra()}
        onCancel={() => setDeletingExtra(null)}
      />
    </div>
  );
}
