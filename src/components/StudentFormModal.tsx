import {X} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {BatchRecord, Relation, StudentRecord} from '../types';
import {RELATION_OPTIONS} from '../lib/constants';
import {calculateAge, namesMatch} from '../lib/helpers';
import {BatchPicker} from './BatchPicker';
import {BirthdayInput} from './BirthdayInput';

interface StudentFormModalProps {
  open: boolean;
  title: string;
  submitLabel: string;
  accountHolderName: string;
  batches: BatchRecord[];
  initial?: StudentRecord | null;
  busy?: boolean;
  onSave: (data: {
    name: string;
    relation: Relation;
    birthday: string;
    batchIds: string[];
  }) => Promise<void>;
  onClose: () => void;
}

export function StudentFormModal({
  open,
  title,
  submitLabel,
  accountHolderName,
  batches,
  initial,
  busy = false,
  onSave,
  onClose,
}: StudentFormModalProps) {
  const [name, setName] = useState('');
  const [relation, setRelation] = useState<Relation>('other');
  const [relationManual, setRelationManual] = useState(false);
  const [birthday, setBirthday] = useState('');
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setName(initial?.name || '');
    setRelation(initial?.relation || 'other');
    setRelationManual(Boolean(initial?.relation));
    setBirthday(initial?.birthday || '');
    setBatchIds(initial?.batchIds || []);
    setErrors({});
  }, [open, initial]);

  useEffect(() => {
    if (!open || relationManual) return;
    if (namesMatch(accountHolderName, name)) {
      setRelation('me');
    } else if (relation === 'me') {
      setRelation('other');
    }
  }, [open, accountHolderName, name, relationManual, relation]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Please enter the student name.';
    if (!birthday || calculateAge(birthday) === null) {
      next.birthday = 'Please select a valid birthday.';
    }
    if (batchIds.length === 0) next.batches = 'Please pick at least one batch.';

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await onSave({
      name: name.trim(),
      relation,
      birthday,
      batchIds,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-modal-title"
      onClick={busy ? undefined : onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 id="student-modal-title" className="text-[20px] font-bold text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            <div>
              <label htmlFor="st-name" className="mb-1.5 block text-[14px] font-semibold text-ink">
                Student name
              </label>
              <input
                id="st-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter student name"
                className="ndf-input"
              />
              {errors.name && <p className="mt-1.5 text-[13px] font-medium text-late-fg">{errors.name}</p>}
            </div>

            <div>
              <label htmlFor="st-rel" className="mb-1.5 block text-[14px] font-semibold text-ink">
                Student&apos;s relation to account holder
              </label>
              <select
                id="st-rel"
                value={relation}
                onChange={(e) => {
                  setRelation(e.target.value as Relation);
                  setRelationManual(true);
                }}
                className="ndf-input"
              >
                {RELATION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <BirthdayInput
              idPrefix="st-bday"
              value={birthday}
              onChange={setBirthday}
              error={errors.birthday}
            />

            <div>
              <h3 className="mb-2.5 text-[14px] font-semibold text-ink">Classes and batches</h3>
              <BatchPicker
                batches={batches}
                selectedIds={batchIds}
                onChange={setBatchIds}
                error={errors.batches}
              />
            </div>
          </div>

          <div className="flex gap-3 border-t border-line p-4 pb-6 sm:pb-4">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="ndf-btn-ghost shrink-0"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy || batches.length === 0} className="ndf-btn-primary flex-1">
              {busy ? 'Saving...' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
