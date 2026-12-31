import {Check, FileText, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {ContentDoc, StudentRecord, UserProfile} from '../types';
import {DEFAULT_TERMS_TEXT} from '../lib/constants';
import {calculateAge, relationLabel, validatePhone} from '../lib/helpers';
import {BirthdayInput} from './BirthdayInput';
import {PhoneInput} from './PhoneInput';
import {TextSheet} from './SignInScreen';

interface CompleteInviteInfoModalProps {
  open: boolean;
  user: UserProfile;
  students: StudentRecord[];
  terms: ContentDoc | null;
  busy?: boolean;
  onSubmit: (data: {
    name: string;
    countryCode: string;
    phone: string;
    termsVersion: number;
    studentBirthdays: Record<string, string>;
  }) => Promise<void>;
  onClose: () => void;
}

export function CompleteInviteInfoModal({
  open,
  user,
  students,
  terms,
  busy = false,
  onSubmit,
  onClose,
}: CompleteInviteInfoModalProps) {
  const [name, setName] = useState(user.name);
  const [countryCode, setCountryCode] = useState(user.countryCode || '+91');
  const [phone, setPhone] = useState(user.phone);
  const [birthdays, setBirthdays] = useState<Record<string, string>>({});
  const [accepted, setAccepted] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setName(user.name);
    setCountryCode(user.countryCode || '+91');
    setPhone(user.phone);
    const initialBdays: Record<string, string> = {};
    for (const st of students) {
      initialBdays[st.id] = st.birthday || '';
    }
    setBirthdays(initialBdays);
    setAccepted(Boolean(user.guardianConsent));
    setErrors({});
  }, [open, user, students]);

  if (!open) return null;

  const termsText = terms?.text || DEFAULT_TERMS_TEXT;
  const termsVersion = terms?.version || 1;
  const hasMinor = students.some((st) => {
    const bday = birthdays[st.id] ?? st.birthday;
    const age = calculateAge(bday);
    return age !== null && age < 18;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Please enter your name.';
    const phoneErr = validatePhone(phone, countryCode);
    if (phoneErr) next.phone = phoneErr;

    for (const st of students) {
      const val = birthdays[st.id] ?? '';
      if (!val || calculateAge(val) === null) {
        next[`bday_${st.id}`] = `Please enter a valid birthday for ${st.name}.`;
      }
    }

    if (!accepted) {
      next.accepted = hasMinor
        ? 'Please accept the Terms and Conditions and guardian consent.'
        : 'Please accept the Terms and Conditions to continue.';
    }

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await onSubmit({
      name: name.trim(),
      countryCode,
      phone,
      termsVersion,
      studentBirthdays: birthdays,
    });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="complete-info-title"
        onClick={busy ? undefined : onClose}
      >
        <div
          className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-line px-6 py-4">
            <h2 id="complete-info-title" className="text-[20px] font-bold text-ink">
              Complete your details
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
              <p className="rounded-[12px] bg-plum-soft/60 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink">
                Your student details were already synced from NDF. Please confirm your information,
                add any missing birthdays, and accept the Terms and Conditions.
              </p>

              <div>
                <label htmlFor="ci-name" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Your name
                </label>
                <input
                  id="ci-name"
                  type="text"
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="ndf-input"
                />
                {errors.name && (
                  <p className="mt-1.5 text-[13px] font-medium text-late-fg">{errors.name}</p>
                )}
              </div>

              <PhoneInput
                id="ci-phone"
                countryCode={countryCode}
                phone={phone}
                onCountryCodeChange={setCountryCode}
                onPhoneChange={setPhone}
                error={errors.phone}
              />

              {students.length > 0 && (
                <div className="space-y-4 border-t border-line pt-4">
                  <h3 className="text-[14px] font-bold text-ink">Synced student details</h3>
                  {students.map((st) => (
                    <div key={st.id} className="rounded-[14px] border border-line bg-canvas p-4 space-y-3">
                      <div>
                        <div className="text-[15px] font-bold text-ink">{st.name}</div>
                        <div className="text-[12px] text-muted">{relationLabel(st.relation)}</div>
                      </div>
                      <BirthdayInput
                        idPrefix={`ci-bday-${st.id}`}
                        value={birthdays[st.id] ?? ''}
                        onChange={(val) =>
                          setBirthdays((prev) => ({
                            ...prev,
                            [st.id]: val,
                          }))
                        }
                        error={errors[`bday_${st.id}`]}
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="border-t border-line pt-4">
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className="mb-3 inline-flex min-h-[40px] items-center gap-2 text-[14px] font-semibold text-plum underline underline-offset-4"
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>Read Terms and Conditions (v{termsVersion})</span>
                </button>

                <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-[14px] bg-plum-soft/60 p-3.5">
                  <input
                    type="checkbox"
                    checked={accepted}
                    onChange={(e) => setAccepted(e.target.checked)}
                    className="sr-only"
                  />
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition ${
                      accepted ? 'border-plum bg-plum text-white' : 'border-[#BDB3C3] bg-surface'
                    }`}
                    aria-hidden="true"
                  >
                    {accepted && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                  <span className="text-[14px] leading-snug text-ink">
                    {hasMinor
                      ? 'I accept the Terms and Conditions and, as a parent or guardian, give consent for the enrolled minor student(s).'
                      : 'I accept the Terms and Conditions.'}
                  </span>
                </label>
                {errors.accepted && (
                  <p className="mt-2 text-[13px] font-medium text-late-fg">{errors.accepted}</p>
                )}
              </div>
            </div>

            <div className="flex gap-3 border-t border-line p-4 pb-6 sm:pb-4">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="ndf-btn-ghost shrink-0"
              >
                Later
              </button>
              <button type="submit" disabled={busy} className="ndf-btn-primary flex-1">
                {busy ? 'Saving...' : 'Save & finish'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <TextSheet
        open={termsOpen}
        title="Terms and Conditions"
        version={termsVersion}
        text={termsText}
        onClose={() => setTermsOpen(false)}
      />
    </>
  );
}
