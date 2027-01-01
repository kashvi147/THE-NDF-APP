import {Clock, Edit3, RefreshCw, Shield} from 'lucide-react';
import {useState} from 'react';
import type {BatchRecord, StudentRecord, UserProfile} from '../types';
import {calculateAge, formatBirthdayDisplay, formatPhoneDisplay, relationLabel} from '../lib/helpers';
import {OwnerSetupGuideModal} from './OwnerSetupGuideModal';
import {PushNotificationsCard} from './PushNotificationsCard';
import {PWAInstallButton} from './PWAInstallButton';
import {MinimalAuthHeader} from './SignInScreen';

interface PendingApprovalScreenProps {
  user: UserProfile;
  students: StudentRecord[];
  batches: BatchRecord[];
  onRefresh: () => Promise<void>;
  onSignOut: () => void;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function PendingApprovalScreen({
  user,
  students,
  batches,
  onRefresh,
  onSignOut,
  showToast,
}: PendingApprovalScreenProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [ownerGuideOpen, setOwnerGuideOpen] = useState(false);

  const batchMap = new Map(batches.map((b) => [b.id, b.name]));

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MinimalAuthHeader onSignOut={onSignOut} />

      <main className="mx-auto w-full max-w-lg flex-1 space-y-5 px-5 py-7 pb-12">
        <div className="ndf-card p-6">
          <div className="inline-flex items-center rounded-full bg-pending-bg px-3 py-1 text-[13px] font-semibold text-pending-fg">
            Waiting for approval
          </div>
          <h1 className="mt-4 text-[24px] font-bold tracking-tight text-ink">
            Almost there, {user.name.split(/\s+/)[0]}
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">
            We will let you know as soon as your registration is approved.
          </p>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="ndf-btn-primary mt-6 w-full"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? 'Checking status...' : 'Check approval status'}</span>
          </button>
        </div>

        <PushNotificationsCard uid={user.uid} role="client" showToast={showToast} />

        <div className="ndf-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ink">Your registration</h2>
            <span className="inline-flex items-center gap-1 text-[12px] text-muted">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Read only
            </span>
          </div>

          <dl className="space-y-2.5 text-[14px]">
            <div className="flex justify-between gap-4 border-b border-line pb-2.5">
              <dt className="text-muted">Name</dt>
              <dd className="font-semibold text-ink text-right">{user.name}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-line pb-2.5">
              <dt className="text-muted">Phone</dt>
              <dd className="font-semibold text-ink tabular-nums text-right">
                {formatPhoneDisplay(user.phone, user.countryCode)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Email</dt>
              <dd className="font-medium text-ink text-right truncate">{user.email}</dd>
            </div>
          </dl>

          {students.filter((s) => s.active).length > 0 && (
            <div className="border-t border-line pt-4 space-y-3">
              <h3 className="text-[14px] font-semibold text-muted">Student</h3>
              {students
                .filter((s) => s.active)
                .map((student) => {
                  const age = calculateAge(student.birthday);
                  return (
                    <div key={student.id} className="rounded-[14px] bg-canvas p-3.5">
                      <div className="text-[15px] font-semibold text-ink">{student.name}</div>
                      <div className="mt-0.5 text-[13px] text-muted">
                        {relationLabel(student.relation)}
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">
                          {formatBirthdayDisplay(student.birthday)}
                          {age !== null ? ` (${age} yrs)` : ''}
                        </span>
                      </div>
                      <div className="mt-2 text-[13px] text-ink">
                        {student.batchIds.map((id) => batchMap.get(id) || 'Batch').join(' · ')}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          <p className="text-[13px] leading-relaxed text-muted">
            You can add or edit students once your account is approved.
          </p>
        </div>

        <PWAInstallButton variant="card" />

        <div className="text-center">
          <button
            type="button"
            onClick={() => setOwnerGuideOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-plum"
          >
            <Shield className="h-4 w-4" aria-hidden="true" />
            <span>Are you the studio owner? Setup steps</span>
          </button>
        </div>
      </main>

      <OwnerSetupGuideModal
        open={ownerGuideOpen}
        uid={user.uid}
        email={user.email}
        onClose={() => setOwnerGuideOpen(false)}
        onCheckAccess={onRefresh}
      />
    </div>
  );
}

interface RejectedScreenProps {
  user: UserProfile;
  onEditAndResubmit: () => void;
  onSignOut: () => void;
}

export function RejectedScreen({user, onEditAndResubmit, onSignOut}: RejectedScreenProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MinimalAuthHeader onSignOut={onSignOut} />

      <main className="mx-auto w-full max-w-lg flex-1 space-y-5 px-5 py-10">
        <div className="ndf-card p-6">
          <div className="inline-flex items-center rounded-full bg-late-bg px-3 py-1 text-[13px] font-semibold text-late-fg">
            Needs update
          </div>
          <h1 className="mt-4 text-[24px] font-bold tracking-tight text-ink">
            Registration could not be approved
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">
            Hi {user.name.split(/\s+/)[0]}, NDF asked for a quick update before approving your
            registration. Please review your details and resubmit.
          </p>

          {user.phone && (
            <div className="mt-4 flex items-center justify-between rounded-[12px] bg-canvas px-3.5 py-2.5 text-[14px]">
              <span className="text-muted">Phone</span>
              <span className="font-semibold text-ink tabular-nums">
                {formatPhoneDisplay(user.phone, user.countryCode)}
              </span>
            </div>
          )}

          {user.rejectionReason && (
            <div className="mt-4 rounded-[14px] bg-canvas p-4 text-[14px] leading-relaxed text-ink border border-line">
              <div className="text-[12px] font-semibold text-muted">Note from NDF</div>
              <p className="mt-1">{user.rejectionReason}</p>
            </div>
          )}

          <button type="button" onClick={onEditAndResubmit} className="ndf-btn-primary mt-6 w-full">
            <Edit3 className="h-4 w-4" aria-hidden="true" />
            <span>Edit and resubmit</span>
          </button>
        </div>
      </main>
    </div>
  );
}
