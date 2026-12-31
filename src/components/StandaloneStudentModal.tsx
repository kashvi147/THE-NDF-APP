import {CheckCircle2, MessageCircle, X} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {BatchRecord, Relation, StudentRecord} from '../types';
import {RELATION_OPTIONS} from '../lib/constants';
import {
  buildStudentInviteMessage,
  buildWhatsAppUrl,
  calculateAge,
  formatPhoneDisplay,
  namesMatch,
  validatePhone,
} from '../lib/helpers';
import {BatchPicker} from './BatchPicker';
import {BirthdayInput} from './BirthdayInput';
import {PhoneInput} from './PhoneInput';

export interface StandaloneStudentPayload {
  name: string;
  relation: Relation;
  birthday: string;
  batchIds: string[];
  contactName: string;
  contactCountryCode: string;
  contactPhone: string;
  contactEmail: string;
}

interface StandaloneStudentModalProps {
  open: boolean;
  batches: BatchRecord[];
  initial?: StudentRecord | null;
  busy?: boolean;
  onSave: (data: StandaloneStudentPayload) => Promise<void>;
  onClose: () => void;
}

export function StandaloneStudentModal({
  open,
  batches,
  initial,
  busy = false,
  onSave,
  onClose,
}: StandaloneStudentModalProps) {
  const isEdit = Boolean(initial);

  const [studentName, setStudentName] = useState('');
  const [contactName, setContactName] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [relation, setRelation] = useState<Relation>('other');
  const [relationManual, setRelationManual] = useState(false);
  const [birthday, setBirthday] = useState('');
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Post-save WhatsApp invitation step (for newly added separate students)
  const [inviteStep, setInviteStep] = useState(false);
  const [inviteMessage, setInviteMessage] = useState('');

  useEffect(() => {
    if (!open) return;
    setStudentName(initial?.name || '');
    setContactName(initial?.contactName || '');
    setCountryCode(initial?.contactCountryCode || '+91');
    setPhone(initial?.contactPhone || '');
    setEmail(initial?.contactEmail || '');
    setRelation(initial?.relation || 'other');
    setRelationManual(Boolean(initial?.relation));
    setBirthday(initial?.birthday || '');
    setBatchIds(initial?.batchIds || []);
    setErrors({});
    setInviteStep(false);
    setInviteMessage('');
  }, [open, initial]);

  useEffect(() => {
    if (!open || relationManual) return;
    if (namesMatch(contactName, studentName)) {
      setRelation('me');
    } else if (relation === 'me') {
      setRelation('other');
    }
  }, [open, contactName, studentName, relationManual, relation]);

  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);
  const selectedBatchNames = useMemo(
    () => batchIds.map((id) => batchMap.get(id)?.name || id),
    [batchIds, batchMap],
  );

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};

    if (!studentName.trim()) next.studentName = 'Please enter the student name.';
    if (!contactName.trim()) next.contactName = 'Please enter parent or contact name.';

    const phoneError = validatePhone(phone, countryCode);
    if (phoneError) next.phone = phoneError;

    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      next.email = 'Please enter a valid email address or leave it blank.';
    }

    if (birthday && calculateAge(birthday) === null) {
      next.birthday = 'Please select a valid birthday or leave it blank.';
    }

    if (batchIds.length === 0) next.batches = 'Please pick at least one batch.';

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await onSave({
      name: studentName.trim(),
      relation,
      birthday,
      batchIds,
      contactName: contactName.trim(),
      contactCountryCode: countryCode,
      contactPhone: phone,
      contactEmail: trimmedEmail,
    });

    if (!isEdit) {
      setInviteMessage(
        buildStudentInviteMessage({
          contactName: contactName.trim(),
          studentName: studentName.trim(),
          batchNames: selectedBatchNames,
        }),
      );
      setInviteStep(true);
    }
  };

  const whatsappUrl = buildWhatsAppUrl(phone, countryCode, inviteMessage);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="standalone-student-modal-title"
      onClick={busy ? undefined : onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 id="standalone-student-modal-title" className="text-[20px] font-bold text-ink">
            {inviteStep
              ? 'Send WhatsApp invite'
              : isEdit
                ? 'Edit student & contact'
                : 'New separate student'}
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

        {inviteStep ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="flex items-start gap-3 rounded-[16px] bg-paid-bg px-4 py-3.5 text-paid-fg">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="text-[14px] leading-relaxed">
                  <strong>{studentName.trim()}</strong> has been added with contact{' '}
                  <strong>{contactName.trim()}</strong> (
                  <span className="tabular-nums">{formatPhoneDisplay(phone, countryCode)}</span>).
                </div>
              </div>

              <div>
                <label
                  htmlFor="invite-whatsapp-msg"
                  className="mb-1.5 block text-[14px] font-semibold text-ink"
                >
                  WhatsApp invitation message
                </label>
                <textarea
                  id="invite-whatsapp-msg"
                  rows={5}
                  maxLength={700}
                  value={inviteMessage}
                  onChange={(e) => setInviteMessage(e.target.value)}
                  className="ndf-input min-h-[120px] resize-y leading-relaxed"
                />
                <p className="mt-1.5 text-[12px] text-muted">
                  You can customize this message before opening WhatsApp. It includes the app link so
                  they can join right away.
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2.5 border-t border-line p-4 pb-6 sm:flex-row sm:pb-4">
              <button
                type="button"
                onClick={onClose}
                className="ndf-btn-ghost w-full sm:w-auto"
              >
                Done
              </button>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[14px] bg-paid-bg px-5 text-[15px] font-semibold text-paid-fg transition hover:opacity-90"
              >
                <MessageCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Send WhatsApp invite</span>
              </a>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {!isEdit && (
                <p className="rounded-[12px] bg-plum-soft/60 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink">
                  Adds a separate student entry. Email and birthday are optional — when they sign in
                  with the same phone number or email, these details sync automatically.
                </p>
              )}

              <div>
                <label
                  htmlFor="sep-contact-name"
                  className="mb-1.5 block text-[14px] font-semibold text-ink"
                >
                  Parent / guardian / contact name
                </label>
                <input
                  id="sep-contact-name"
                  type="text"
                  maxLength={80}
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Who will receive the WhatsApp invite?"
                  className="ndf-input"
                />
                {errors.contactName && (
                  <p className="mt-1.5 text-[13px] font-medium text-late-fg">
                    {errors.contactName}
                  </p>
                )}
              </div>

              <PhoneInput
                id="sep-contact-phone"
                countryCode={countryCode}
                phone={phone}
                onCountryCodeChange={setCountryCode}
                onPhoneChange={setPhone}
                error={errors.phone}
              />

              <div>
                <label
                  htmlFor="sep-contact-email"
                  className="mb-1.5 block text-[14px] font-semibold text-ink"
                >
                  Email <span className="font-normal text-muted">(optional)</span>
                </label>
                <input
                  id="sep-contact-email"
                  type="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="ndf-input"
                />
                {errors.email && (
                  <p className="mt-1.5 text-[13px] font-medium text-late-fg">{errors.email}</p>
                )}
              </div>

              <div className="border-t border-line pt-4 space-y-5">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="sep-student-name"
                      className="text-[14px] font-semibold text-ink"
                    >
                      Student name
                    </label>
                    {contactName.trim() && !namesMatch(contactName, studentName) && (
                      <button
                        type="button"
                        onClick={() => {
                          setStudentName(contactName.trim());
                          setRelation('me');
                          setRelationManual(true);
                        }}
                        className="text-[12px] font-semibold text-plum hover:underline"
                      >
                        Same as contact
                      </button>
                    )}
                  </div>
                  <input
                    id="sep-student-name"
                    type="text"
                    maxLength={80}
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Enter student name"
                    className="ndf-input"
                  />
                  {errors.studentName && (
                    <p className="mt-1.5 text-[13px] font-medium text-late-fg">
                      {errors.studentName}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="sep-rel" className="mb-1.5 block text-[14px] font-semibold text-ink">
                    Student&apos;s relation to contact
                  </label>
                  <select
                    id="sep-rel"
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
                  idPrefix="sep-bday"
                  value={birthday}
                  onChange={setBirthday}
                  error={errors.birthday}
                  optional
                />

                <div>
                  <h3 className="mb-2.5 text-[14px] font-semibold text-ink">
                    Classes and batches
                  </h3>
                  <BatchPicker
                    batches={batches}
                    selectedIds={batchIds}
                    onChange={setBatchIds}
                    error={errors.batches}
                  />
                </div>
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
              <button
                type="submit"
                disabled={busy || batches.length === 0}
                className="ndf-btn-primary flex-1"
              >
                {busy ? 'Saving...' : isEdit ? 'Save changes' : 'Save & invite on WhatsApp'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
