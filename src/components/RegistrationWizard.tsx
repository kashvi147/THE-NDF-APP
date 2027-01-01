import {ArrowLeft, ArrowRight, Bell, Check, CheckCircle2, FileText, RefreshCw, Shield} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {BatchRecord, ContentDoc, Relation, StudentRecord, UserProfile} from '../types';
import {DEFAULT_TERMS_TEXT, RELATION_OPTIONS} from '../lib/constants';
import {calculateAge, namesMatch, validatePhone} from '../lib/helpers';
import {formatReadableError} from '../lib/firebase';
import {
  claimInviteByPhone,
  fetchInviteByPhone,
  resubmitRegistration,
  submitRegistration,
} from '../lib/firestoreApi';
import {
  enableWebPush,
  getActivePushSubscription,
  getNotificationPermission,
  isWebPushSupported,
} from '../lib/webPush';
import {BatchPicker} from './BatchPicker';
import {BirthdayInput} from './BirthdayInput';
import {OwnerSetupGuideModal} from './OwnerSetupGuideModal';
import {PhoneInput} from './PhoneInput';
import {MinimalAuthHeader, TextSheet} from './SignInScreen';

interface RegistrationWizardProps {
  uid: string;
  email: string;
  displayName: string;
  batches: BatchRecord[];
  terms: ContentDoc | null;
  mode: 'create' | 'resubmit';
  existingUser?: UserProfile | null;
  existingStudent?: StudentRecord | null;
  onSubmitted: (submittedName: string) => void;
  onInviteClaimed?: () => Promise<void>;
  onRefreshBatches: () => Promise<void>;
  onCheckOwnerAccess?: () => Promise<void>;
  onSignOut: () => void;
}

export function RegistrationWizard({
  uid,
  email,
  displayName,
  batches,
  terms,
  mode,
  existingUser,
  existingStudent,
  onSubmitted,
  onInviteClaimed,
  onRefreshBatches,
  onCheckOwnerAccess,
  onSignOut,
}: RegistrationWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Account holder
  const [name, setName] = useState(existingUser?.name || displayName || '');
  const [countryCode, setCountryCode] = useState(existingUser?.countryCode || '+91');
  const [phone, setPhone] = useState(existingUser?.phone || '');

  // Step 2: Student
  const [studentName, setStudentName] = useState(existingStudent?.name || '');
  const [relation, setRelation] = useState<Relation>(existingStudent?.relation || 'other');
  const [relationManuallyChanged, setRelationManuallyChanged] = useState(
    Boolean(existingStudent?.relation),
  );
  const [birthday, setBirthday] = useState(existingStudent?.birthday || '');

  // Step 3: Batches + single consent checkbox
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>(
    existingStudent?.batchIds || [],
  );
  const [accepted, setAccepted] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [ownerGuideOpen, setOwnerGuideOpen] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [checkingInvite, setCheckingInvite] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Optional notification permission opt-in (Step 1)
  const pushSupported = isWebPushSupported();
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission(),
  );
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    if (!pushSupported) return;
    let cancelled = false;
    void getActivePushSubscription().then((sub) => {
      if (cancelled) return;
      const perm = getNotificationPermission();
      setPushPermission(perm);
      setPushEnabled(Boolean(sub) && perm === 'granted');
    });
    return () => {
      cancelled = true;
    };
  }, [pushSupported]);

  const handleEnablePush = async () => {
    setPushError(null);
    setPushBusy(true);
    try {
      await enableWebPush(uid);
      setPushPermission(getNotificationPermission());
      setPushEnabled(true);
    } catch (error) {
      setPushPermission(getNotificationPermission());
      setPushError(formatReadableError(error));
    } finally {
      setPushBusy(false);
    }
  };

  useEffect(() => {
    if (relationManuallyChanged) return;
    if (namesMatch(name, studentName)) {
      setRelation('me');
    } else if (relation === 'me') {
      setRelation('other');
    }
  }, [name, studentName, relationManuallyChanged, relation]);

  const studentAge = calculateAge(birthday);
  const isMinor = studentAge !== null && studentAge < 18;
  const termsText = terms?.text || DEFAULT_TERMS_TEXT;
  const termsVersion = terms?.version || 1;

  const validateStep1 = (): boolean => {
    const next: Record<string, string> = {};
    const trimmed = name.trim();
    if (!trimmed) next.name = 'Please enter your name.';
    else if (trimmed.length > 80) next.name = 'Name must be 80 characters or fewer.';

    const phoneErr = validatePhone(phone, countryCode);
    if (phoneErr) next.phone = phoneErr;

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const validateStep2 = (): boolean => {
    const next: Record<string, string> = {};
    const trimmed = studentName.trim();
    if (!trimmed) next.studentName = 'Please enter the student name.';
    else if (trimmed.length > 80) next.studentName = 'Name must be 80 characters or fewer.';

    if (!birthday || calculateAge(birthday) === null) {
      next.birthday = 'Please enter or scroll a valid Day, Month, and Year.';
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const validateStep3 = (): boolean => {
    const next: Record<string, string> = {};
    if (selectedBatchIds.length === 0) {
      next.batches = 'Please pick at least one batch.';
    }
    if (!accepted) {
      next.accepted = isMinor
        ? 'Please accept the Terms and Conditions and guardian consent to continue.'
        : 'Please accept the Terms and Conditions to continue.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleNext = async () => {
    setSubmitError(null);
    if (step === 1) {
      if (!validateStep1()) return;
      if (mode === 'create' && onInviteClaimed) {
        setCheckingInvite(true);
        try {
          const invite = await fetchInviteByPhone(countryCode, phone);
          if (invite) {
            await claimInviteByPhone({
              uid,
              email,
              name: name.trim(),
              countryCode,
              phone,
              invite,
            });
            await onInviteClaimed();
            return;
          }
        } catch (error) {
          setSubmitError(formatReadableError(error));
          return;
        } finally {
          setCheckingInvite(false);
        }
      }
      setStep(2);
    } else if (step === 2 && validateStep2()) {
      setStep(3);
    }
  };

  const handleBack = () => {
    setErrors({});
    setSubmitError(null);
    if (step === 2) setStep(1);
    else if (step === 3) setStep(2);
  };

  const handleSubmit = async () => {
    setSubmitError(null);
    if (!validateStep3()) return;

    setSubmitting(true);
    try {
      const payload = {
        uid,
        email,
        name: name.trim(),
        countryCode,
        phone,
        termsVersion,
        studentName: studentName.trim(),
        relation,
        birthday,
        batchIds: selectedBatchIds,
        existingStudentId: existingStudent?.id,
      };
      if (mode === 'resubmit') {
        await resubmitRegistration(payload);
      } else {
        await submitRegistration(payload);
      }
      onSubmitted(name.trim());
    } catch (error) {
      setSubmitError(formatReadableError(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshBatches();
    } finally {
      setRefreshing(false);
    }
  };

  const stepMeta = [
    {num: 1, label: 'You'},
    {num: 2, label: 'Student'},
    {num: 3, label: 'Classes & terms'},
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MinimalAuthHeader onSignOut={onSignOut} />

      <main className="mx-auto w-full max-w-lg flex-1 px-5 py-6 pb-12">
        <div className="mb-6">
          <h1 className="text-[24px] font-bold tracking-tight text-ink">
            {mode === 'resubmit' ? 'Update your registration' : 'Join NDF'}
          </h1>
          <p className="mt-1 text-[14px] text-muted">
            {mode === 'resubmit'
              ? 'Update your details below and send your request again.'
              : `Signed in as ${email}`}
          </p>

          {/* Progress indicator */}
          <div className="mt-5 flex items-center gap-2" aria-label={`Step ${step} of 3`}>
            {stepMeta.map((item) => (
              <div key={item.num} className="flex-1">
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    item.num <= step ? 'bg-plum' : 'bg-line'
                  }`}
                />
                <div
                  className={`mt-1.5 text-[12px] font-semibold ${
                    item.num === step ? 'text-plum' : 'text-muted'
                  }`}
                >
                  {item.num}. {item.label}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="ndf-card p-5 sm:p-6">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <label htmlFor="reg-name" className="mb-1.5 block text-[14px] font-semibold text-ink">
                  Your name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="ndf-input"
                />
                {errors.name && (
                  <p className="mt-1.5 text-[13px] font-medium text-late-fg">{errors.name}</p>
                )}
              </div>

              <PhoneInput
                id="reg-phone"
                countryCode={countryCode}
                phone={phone}
                onCountryCodeChange={setCountryCode}
                onPhoneChange={setPhone}
                error={errors.phone}
              />

              <div className="rounded-[14px] border border-line bg-plum-soft/45 p-4">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-surface text-plum">
                    {pushEnabled ? (
                      <CheckCircle2 className="h-4.5 w-4.5 text-paid-fg" aria-hidden="true" />
                    ) : (
                      <Bell className="h-4.5 w-4.5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold text-ink">
                      {pushEnabled ? "You're all set for class alerts!" : 'Never miss a class!'}
                    </div>
                    <p className="mt-0.5 text-[13px] leading-snug text-muted">
                      {pushEnabled
                        ? 'Notifications are on — we will send you timely class reminders, approval alerts, holidays, and fee updates.'
                        : "Turn on notifications to get 30-min class reminders so you don't miss out on a single session — plus instant approval, holiday, extra class, and fee updates."}
                    </p>

                    {!pushEnabled && pushSupported && pushPermission !== 'denied' && (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleEnablePush()}
                          disabled={pushBusy}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] bg-plum px-3.5 text-[13px] font-semibold text-white transition hover:bg-plum/90 disabled:opacity-60"
                        >
                          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{pushBusy ? 'Enabling...' : 'Turn on class reminders'}</span>
                        </button>
                        <span className="text-[12px] text-muted">
                          Optional — you can change this anytime in Settings
                        </span>
                      </div>
                    )}

                    {!pushEnabled && pushSupported && pushPermission === 'denied' && (
                      <p className="mt-2 text-[12px] text-muted">
                        Notifications are blocked in your browser settings. You can still continue registering.
                      </p>
                    )}

                    {!pushEnabled && !pushSupported && (
                      <p className="mt-2 text-[12px] text-muted">
                        Push notifications are not supported on this browser. You can still continue registering.
                      </p>
                    )}

                    {pushError && (
                      <p className="mt-2 text-[12px] font-medium text-late-fg">{pushError}</p>
                    )}
                  </div>
                </div>
              </div>

              {submitError && (
                <p className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg">
                  {submitError}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleNext()}
                disabled={checkingInvite}
                className="ndf-btn-primary mt-2 w-full"
              >
                <span>{checkingInvite ? 'Checking your invite...' : 'Next: Student details'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <label
                  htmlFor="reg-student-name"
                  className="mb-1.5 block text-[14px] font-semibold text-ink"
                >
                  Student name
                </label>
                <input
                  id="reg-student-name"
                  type="text"
                  maxLength={80}
                  placeholder="Who will attend class?"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="ndf-input"
                />
                {errors.studentName && (
                  <p className="mt-1.5 text-[13px] font-medium text-late-fg">
                    {errors.studentName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-relation"
                  className="mb-1.5 block text-[14px] font-semibold text-ink"
                >
                  Student&apos;s relation to you
                </label>
                <select
                  id="reg-relation"
                  value={relation}
                  onChange={(e) => {
                    setRelation(e.target.value as Relation);
                    setRelationManuallyChanged(true);
                  }}
                  className="ndf-input"
                >
                  {RELATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[13px] text-muted">
                  {RELATION_OPTIONS.find((opt) => opt.value === relation)?.hint}
                </p>
              </div>

              <BirthdayInput
                idPrefix="reg-bday"
                value={birthday}
                onChange={setBirthday}
                error={errors.birthday}
              />

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={handleBack} className="ndf-btn-ghost shrink-0">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleNext()}
                  className="ndf-btn-primary flex-1"
                >
                  <span>Next: Classes</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-[16px] font-semibold text-ink">Choose classes and batches</h2>
                  {batches.filter((b) => b.active).length === 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRefresh()}
                      disabled={refreshing}
                      className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-plum"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                <BatchPicker
                  batches={batches}
                  selectedIds={selectedBatchIds}
                  onChange={setSelectedBatchIds}
                  error={errors.batches}
                />
              </div>

              <div className="border-t border-line pt-5">
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className="mb-4 inline-flex min-h-[44px] items-center gap-2 text-[14px] font-semibold text-plum underline underline-offset-4"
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
                    {isMinor
                      ? 'I accept the Terms and Conditions and, as a parent or guardian, give consent for this student.'
                      : 'I accept the Terms and Conditions.'}
                  </span>
                </label>
                {errors.accepted && (
                  <p className="mt-2 text-[13px] font-medium text-late-fg">{errors.accepted}</p>
                )}
              </div>

              {submitError && (
                <p className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg">
                  {submitError}
                </p>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={submitting}
                  className="ndf-btn-ghost shrink-0"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={submitting || batches.filter((b) => b.active).length === 0}
                  className="ndf-btn-primary flex-1"
                >
                  <span>
                    {submitting
                      ? 'Sending...'
                      : mode === 'resubmit'
                        ? 'Resubmit registration'
                        : 'Send registration'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {mode === 'create' && (
          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={() => setOwnerGuideOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-plum"
            >
              <Shield className="h-4 w-4" aria-hidden="true" />
              <span>Are you the studio owner? How to sign in</span>
            </button>
          </div>
        )}
      </main>

      <TextSheet
        open={termsOpen}
        title="Terms and Conditions"
        version={termsVersion}
        text={termsText}
        onClose={() => setTermsOpen(false)}
      />

      <OwnerSetupGuideModal
        open={ownerGuideOpen}
        uid={uid}
        email={email}
        onClose={() => setOwnerGuideOpen(false)}
        onCheckAccess={onCheckOwnerAccess}
      />
    </div>
  );
}
