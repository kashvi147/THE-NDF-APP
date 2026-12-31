import {History, Plus, Trash2, X} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {BatchGroup, BatchRecord, BatchSchedule, BatchSlot} from '../types';
import {
  addDays,
  formatDateShort,
  getCurrentSchedule,
  getNowIST,
  slotsEqual,
  sortSlots,
} from '../lib/calendar';
import {CLASS_NAME_OPTIONS, WEEKDAY_SHORT} from '../lib/constants';
import {formatTime12h} from '../lib/helpers';

interface BatchEditModalProps {
  open: boolean;
  mode?: 'edit' | 'create';
  batch: BatchRecord | null;
  existingBatchIds?: string[];
  busy: boolean;
  onSave: (
    batchId: string,
    data: {
      name: string;
      className: string;
      group: BatchGroup;
      fee: number;
      schedules: BatchSchedule[];
      active: boolean;
    },
  ) => Promise<void>;
  onCreate?: (
    batchId: string,
    data: {
      name: string;
      className: string;
      group: BatchGroup;
      fee: number;
      schedules: BatchSchedule[];
      active: boolean;
    },
  ) => Promise<void>;
  onClose: () => void;
}

const WEEKDAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7];

function slugifyBatchId(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean;
}

export function BatchEditModal({
  open,
  mode = 'edit',
  batch,
  existingBatchIds = [],
  busy,
  onSave,
  onCreate,
  onClose,
}: BatchEditModalProps) {
  const isCreate = mode === 'create';

  const [customId, setCustomId] = useState('');
  const [idManuallyEdited, setIdManuallyEdited] = useState(false);
  const [name, setName] = useState('');
  const [className, setClassName] = useState('Yoga');
  const [useCustomClass, setUseCustomClass] = useState(false);
  const [group, setGroup] = useState<BatchGroup>('adult');
  const [feeStr, setFeeStr] = useState('1500');
  const [active, setActive] = useState(true);
  const [slots, setSlots] = useState<BatchSlot[]>([]);
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentSchedule = useMemo(
    () => (!isCreate && batch ? getCurrentSchedule(batch) : null),
    [isCreate, batch],
  );

  useEffect(() => {
    if (!open) return;
    const today = getNowIST().date;
    setError(null);
    setShowHistory(false);

    if (isCreate) {
      setCustomId('');
      setIdManuallyEdited(false);
      setName('');
      setClassName('Yoga');
      setUseCustomClass(false);
      setGroup('adult');
      setFeeStr('1500');
      setActive(true);
      setSlots([{weekday: 1, start: '17:00', end: '18:00'}]);
      setEffectiveFrom(today);
      return;
    }

    if (!batch) return;
    const current = getCurrentSchedule(batch);
    const isPreset = CLASS_NAME_OPTIONS.includes(
      batch.className as (typeof CLASS_NAME_OPTIONS)[number],
    );
    setName(batch.name);
    setClassName(batch.className);
    setUseCustomClass(!isPreset);
    setGroup(batch.group);
    setFeeStr(String(batch.fee));
    setActive(batch.active);
    setSlots(sortSlots(current ? current.slots.map((s) => ({...s})) : []));
    setEffectiveFrom(current && current.from > today ? current.from : today);
  }, [open, isCreate, batch]);

  if (!open) return null;
  if (!isCreate && (!batch || !currentSchedule)) return null;

  const scheduleChanged = isCreate
    ? true
    : !slotsEqual(slots, currentSchedule!.slots);

  const updateSlot = (index: number, patch: Partial<BatchSlot>) => {
    setSlots((prev) =>
      prev.map((slot, i) => (i === index ? {...slot, ...patch} : slot)),
    );
  };

  const addSlot = () => {
    const last = slots[slots.length - 1];
    const nextDay = last ? Math.min(7, last.weekday + 1) : 1;
    setSlots((prev) => [
      ...prev,
      {
        weekday: nextDay,
        start: last?.start || '07:00',
        end: last?.end || '08:00',
      },
    ]);
  };

  const removeSlot = (index: number) => {
    setSlots((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 80) {
      setError('Batch name must be between 1 and 80 characters.');
      return;
    }

    const trimmedClass = className.trim();
    if (!trimmedClass || trimmedClass.length > 40) {
      setError('Class type must be between 1 and 40 characters.');
      return;
    }

    const parsedFee = Number(feeStr);
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 100000) {
      setError('Monthly fee must be a whole number between Rs 0 and Rs 1,00,000.');
      return;
    }
    const fee = Math.round(parsedFee);

    if (slots.length === 0) {
      setError('Please add at least one weekly class slot.');
      return;
    }

    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      if (!/^\d{2}:\d{2}$/.test(slot.start) || !/^\d{2}:\d{2}$/.test(slot.end)) {
        setError(`Please enter valid start and end times for slot ${i + 1}.`);
        return;
      }
      if (slot.end <= slot.start) {
        setError(
          `Slot ${i + 1} (${WEEKDAY_SHORT[slot.weekday]}): end time must be after start time.`,
        );
        return;
      }
    }

    const sortedNextSlots = sortSlots(slots);
    const seen = new Set<string>();
    for (const s of sortedNextSlots) {
      const key = `${s.weekday}-${s.start}-${s.end}`;
      if (seen.has(key)) {
        setError(
          `Duplicate slot found for ${WEEKDAY_SHORT[s.weekday]} (${formatTime12h(s.start)}–${formatTime12h(s.end)}).`,
        );
        return;
      }
      seen.add(key);
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
      setError('Please pick a start date for the timetable.');
      return;
    }

    try {
      if (isCreate) {
        const finalId = (customId.trim() || slugifyBatchId(trimmedName)).trim();
        if (!/^[a-zA-Z0-9_-]{2,40}$/.test(finalId)) {
          setError(
            'Batch ID must be 2–40 characters using only letters, numbers, hyphens, or underscores.',
          );
          return;
        }
        if (existingBatchIds.includes(finalId)) {
          setError(
            `Batch ID "${finalId}" is already used. Please enter a different ID.`,
          );
          return;
        }
        if (!onCreate) return;
        await onCreate(finalId, {
          name: trimmedName,
          className: trimmedClass,
          group,
          fee,
          schedules: [{from: effectiveFrom, to: null, slots: sortedNextSlots}],
          active,
        });
        return;
      }

      if (!batch || !currentSchedule) return;

      let nextSchedules = batch.schedules.map((s) => ({
        ...s,
        slots: s.slots.map((sl) => ({...sl})),
      }));

      if (scheduleChanged) {
        if (effectiveFrom < currentSchedule.from) {
          setError(
            `Effective date cannot be earlier than the current schedule start (${currentSchedule.from}).`,
          );
          return;
        }

        const activeIdx = nextSchedules.findIndex((s) => s.to === null);
        const targetIdx = activeIdx >= 0 ? activeIdx : nextSchedules.length - 1;

        if (effectiveFrom === currentSchedule.from) {
          nextSchedules[targetIdx] = {
            ...nextSchedules[targetIdx],
            slots: sortedNextSlots,
          };
        } else {
          if (nextSchedules.length >= 50) {
            setError('Maximum schedule history reached for this batch.');
            return;
          }
          nextSchedules[targetIdx] = {
            ...nextSchedules[targetIdx],
            to: addDays(effectiveFrom, -1),
          };
          nextSchedules.push({
            from: effectiveFrom,
            to: null,
            slots: sortedNextSlots,
          });
        }
      }

      await onSave(batch.id, {
        name: trimmedName,
        className: trimmedClass,
        group,
        fee,
        schedules: nextSchedules,
        active,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save batch. Please try again.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-edit-title"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id="batch-edit-title" className="truncate text-[18px] font-bold text-ink">
              {isCreate ? 'Add new batch' : 'Edit batch'}
            </h2>
            {!isCreate && batch && (
              <p className="text-[12px] text-muted">ID: {batch.id}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 space-y-5 overflow-y-auto px-5 py-5 pb-safe"
        >
          <div>
            <label htmlFor="batch-name" className="mb-1.5 block text-[14px] font-semibold text-ink">
              Batch name
            </label>
            <input
              id="batch-name"
              type="text"
              maxLength={80}
              placeholder="e.g. Adult Yoga (6 PM)"
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (isCreate && !idManuallyEdited) {
                  setCustomId(slugifyBatchId(next));
                }
              }}
              className="ndf-input"
            />
          </div>

          {isCreate && (
            <div>
              <label htmlFor="batch-id" className="mb-1.5 block text-[14px] font-semibold text-ink">
                Batch ID
              </label>
              <input
                id="batch-id"
                type="text"
                maxLength={40}
                placeholder="e.g. ay18"
                value={customId}
                onChange={(e) => {
                  setCustomId(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''));
                  setIdManuallyEdited(true);
                }}
                className="ndf-input font-mono text-[14px]"
              />
              <p className="mt-1 text-[12px] text-muted">
                Auto-filled from the name. Cannot be changed after creating the batch.
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="batch-class"
                className="mb-1.5 block text-[14px] font-semibold text-ink"
              >
                Class type
              </label>
              <select
                id="batch-class"
                value={useCustomClass ? '__other__' : className}
                onChange={(e) => {
                  if (e.target.value === '__other__') {
                    setUseCustomClass(true);
                    if (
                      CLASS_NAME_OPTIONS.includes(
                        className as (typeof CLASS_NAME_OPTIONS)[number],
                      )
                    ) {
                      setClassName('');
                    }
                  } else {
                    setUseCustomClass(false);
                    setClassName(e.target.value);
                  }
                }}
                className="ndf-input"
              >
                {CLASS_NAME_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
                <option value="__other__">Other…</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="batch-group"
                className="mb-1.5 block text-[14px] font-semibold text-ink"
              >
                Group
              </label>
              <select
                id="batch-group"
                value={group}
                onChange={(e) => setGroup(e.target.value as BatchGroup)}
                className="ndf-input"
              >
                <option value="adult">Adult</option>
                <option value="kids">Kids</option>
              </select>
            </div>
          </div>

          {useCustomClass && (
            <div>
              <label
                htmlFor="batch-class-custom"
                className="mb-1.5 block text-[14px] font-semibold text-ink"
              >
                Custom class type
              </label>
              <input
                id="batch-class-custom"
                type="text"
                maxLength={40}
                placeholder="e.g. Pilates, Kathak, Aerobics"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="ndf-input"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label
                htmlFor="batch-fee"
                className="mb-1.5 block text-[14px] font-semibold text-ink"
              >
                Monthly fee (Rs)
              </label>
              <input
                id="batch-fee"
                type="number"
                inputMode="numeric"
                min={0}
                max={100000}
                step={1}
                value={feeStr}
                onChange={(e) => setFeeStr(e.target.value)}
                className="ndf-input tabular-nums"
              />
            </div>

            <label className="flex min-h-[48px] cursor-pointer items-center justify-between rounded-[14px] border border-line bg-canvas px-3.5">
              <span className="text-[14px] font-semibold text-ink">Active</span>
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="h-5 w-5 accent-plum"
              />
            </label>
          </div>

          <div className="border-t border-line pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-semibold text-ink">Weekly timetable</h3>
                {!isCreate && currentSchedule && (
                  <p className="text-[12px] text-muted">
                    Current schedule started {formatDateShort(currentSchedule.from)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={addSlot}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-[12px] bg-plum-soft px-3 text-[13px] font-semibold text-plum hover:bg-[#E5DCE8]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add slot</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {slots.map((slot, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-[88px_1fr_1fr_40px] items-center gap-2 rounded-[14px] border border-line bg-canvas p-2.5"
                >
                  <select
                    aria-label={`Day for slot ${idx + 1}`}
                    value={slot.weekday}
                    onChange={(e) => updateSlot(idx, {weekday: Number(e.target.value)})}
                    className="ndf-input min-h-[42px] px-2 text-[13px] font-semibold"
                  >
                    {WEEKDAY_OPTIONS.map((wd) => (
                      <option key={wd} value={wd}>
                        {WEEKDAY_SHORT[wd]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    aria-label={`Start time for slot ${idx + 1}`}
                    value={slot.start}
                    onChange={(e) => updateSlot(idx, {start: e.target.value})}
                    className="ndf-input min-h-[42px] px-2 text-[13px] tabular-nums"
                  />
                  <input
                    type="time"
                    aria-label={`End time for slot ${idx + 1}`}
                    value={slot.end}
                    onChange={(e) => updateSlot(idx, {end: e.target.value})}
                    className="ndf-input min-h-[42px] px-2 text-[13px] tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => removeSlot(idx)}
                    aria-label={`Remove slot ${idx + 1}`}
                    className="flex h-[40px] w-[40px] items-center justify-center rounded-full text-muted hover:bg-late-bg hover:text-late-fg"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            {scheduleChanged && (
              <div className="rounded-[14px] border border-plum/25 bg-plum-soft/45 p-3.5 space-y-2.5">
                <label
                  htmlFor="batch-effective-from"
                  className="block text-[13px] font-semibold text-ink"
                >
                  {isCreate ? 'Schedule starts from' : 'Apply new timetable from'}
                </label>
                <input
                  id="batch-effective-from"
                  type="date"
                  min={isCreate ? undefined : currentSchedule?.from}
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="ndf-input min-h-[44px] tabular-nums"
                />
                <p className="text-[12px] leading-relaxed text-muted">
                  {isCreate
                    ? 'The automatic calendar starts counting classes from this date.'
                    : `Past dates keep their old timetable. Choosing a date after ${currentSchedule?.from} closes the old schedule automatically.`}
                </p>
              </div>
            )}
          </div>

          {!isCreate && batch && batch.schedules.length > 0 && (
            <div className="border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-plum"
              >
                <History className="h-4 w-4" aria-hidden="true" />
                <span>
                  {showHistory ? 'Hide' : 'View'} schedule history ({batch.schedules.length})
                </span>
              </button>

              {showHistory && (
                <div className="mt-2 space-y-2">
                  {[...batch.schedules].reverse().map((sch, i) => (
                    <div key={`${sch.from}-${i}`} className="rounded-[12px] bg-canvas p-3 text-[13px]">
                      <div className="font-semibold text-ink tabular-nums">
                        {sch.from} → {sch.to ?? 'Current'}
                      </div>
                      <ul className="mt-1 space-y-0.5 text-muted">
                        {sortSlots(sch.slots).map((s, si) => (
                          <li key={si}>
                            {WEEKDAY_SHORT[s.weekday]} · {formatTime12h(s.start)}–
                            {formatTime12h(s.end)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg"
            >
              {error}
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="ndf-btn-ghost flex-1"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className="ndf-btn-primary flex-1">
              {busy ? 'Saving...' : isCreate ? 'Create batch' : 'Save batch'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
