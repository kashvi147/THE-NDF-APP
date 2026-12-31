import {CalendarClock, Check} from 'lucide-react';
import type {BatchRecord} from '../types';
import {formatBatchSchedule, formatRupees} from '../lib/helpers';

interface BatchPickerProps {
  batches: BatchRecord[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  error?: string | null;
}

export function BatchPicker({batches, selectedIds, onChange, error}: BatchPickerProps) {
  const activeBatches = batches.filter((b) => b.active);
  const adultBatches = activeBatches.filter((b) => b.group === 'adult');
  const kidsBatches = activeBatches.filter((b) => b.group === 'kids');

  const toggleBatch = (batchId: string) => {
    if (selectedIds.includes(batchId)) {
      onChange(selectedIds.filter((id) => id !== batchId));
      return;
    }
    if (selectedIds.length >= 10) return;
    onChange([...selectedIds, batchId]);
  };

  if (activeBatches.length === 0) {
    return (
      <div className="rounded-[16px] border border-line bg-canvas p-5 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-plum-soft text-plum">
          <CalendarClock className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className="mt-3 text-[16px] font-semibold text-ink">
          Classes are being set up
        </h3>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
          Our class batches are not ready just yet. Please check back in a little while or tap
          Refresh once NDF adds them.
        </p>
      </div>
    );
  }

  const renderGroup = (title: string, items: BatchRecord[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2.5">
        <h4 className="text-[13px] font-semibold text-muted">{title}</h4>
        <div className="space-y-2">
          {items.map((batch) => {
            const selected = selectedIds.includes(batch.id);
            const disabled = !selected && selectedIds.length >= 10;
            return (
              <button
                key={batch.id}
                type="button"
                onClick={() => toggleBatch(batch.id)}
                disabled={disabled}
                aria-pressed={selected}
                className={`flex w-full min-h-[56px] items-start justify-between gap-3 rounded-[16px] border p-3.5 text-left transition ${
                  selected
                    ? 'border-plum bg-plum-soft/75'
                    : 'border-line bg-surface hover:border-plum/40'
                } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold text-ink">{batch.name}</div>
                  <div className="mt-0.5 text-[13px] text-muted">
                    <span>{formatBatchSchedule(batch)}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums font-medium text-ink">
                      {formatRupees(batch.fee)}/mo
                    </span>
                  </div>
                </div>
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
                    selected
                      ? 'border-plum bg-plum text-white'
                      : 'border-[#CFC7D4] bg-surface'
                  }`}
                  aria-hidden="true"
                >
                  {selected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {renderGroup('Adult batches', adultBatches)}
      {renderGroup('Kids batches', kidsBatches)}
      <div className="flex items-center justify-between text-[13px] text-muted">
        <span>Select 1 to 10 batches</span>
        <span className="tabular-nums font-semibold text-plum">
          {selectedIds.length} selected
        </span>
      </div>
      {error && <p className="text-[13px] font-medium text-late-fg">{error}</p>}
    </div>
  );
}
