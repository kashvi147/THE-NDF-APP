import {
  ArrowLeft,
  Bell,
  Check,
  Clock,
  Pencil,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {AnnouncementRecord, BatchRecord} from '../types';
import {formatDateLong, getNowIST} from '../lib/calendar';
import {
  createAnnouncement,
  deleteAnnouncement,
  updateAnnouncement,
} from '../lib/firestoreApi';
import {formatReadableError} from '../lib/firebase';
import {formatTime12h} from '../lib/helpers';
import {markAnnouncementAutoPushSent} from '../lib/useOwnerAutoPush';
import {sendPushEvent} from '../lib/webPush';
import {ConfirmDialog} from './ConfirmDialog';

interface OwnerNotificationsManagerProps {
  ownerUid: string;
  batches: BatchRecord[];
  announcements: AnnouncementRecord[];
  onBack: () => void;
  onRefreshData: () => Promise<void>;
  showToast: (text: string, tone?: 'success' | 'error') => void;
}

export function OwnerNotificationsManager({
  ownerUid,
  batches,
  announcements,
  onBack,
  onRefreshData,
  showToast,
}: OwnerNotificationsManagerProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AnnouncementRecord | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [allBatches, setAllBatches] = useState(true);
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [sendMode, setSendMode] = useState<'now' | 'schedule'>('schedule');
  const [schedDate, setSchedDate] = useState(getNowIST().date);
  const [schedTime, setSchedTime] = useState('09:00');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pushBusyId, setPushBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AnnouncementRecord | null>(null);

  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);
  const nowIST = getNowIST();
  const nowKey = `${nowIST.date}T${nowIST.time}`;

  const openNew = () => {
    const now = getNowIST();
    setEditing(null);
    setTitle('');
    setMessage('');
    setAllBatches(true);
    setBatchIds([]);
    setSendMode('schedule');
    setSchedDate(now.date);
    setSchedTime(now.time);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (item: AnnouncementRecord) => {
    setEditing(item);
    setTitle(item.title);
    setMessage(item.message);
    setAllBatches(item.allBatches);
    setBatchIds([...item.batchIds]);
    setSendMode(item.scheduledAt <= nowKey ? 'now' : 'schedule');
    setSchedDate(item.scheduledDate);
    setSchedTime(item.scheduledTime);
    setError(null);
    setModalOpen(true);
  };

  const toggleBatch = (batchId: string) => {
    setBatchIds((prev) =>
      prev.includes(batchId) ? prev.filter((id) => id !== batchId) : [...prev, batchId],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    const trimmedMessage = message.trim();

    if (!trimmedTitle || trimmedTitle.length > 80) {
      setError('Please enter a title (1–80 characters).');
      return;
    }
    if (!trimmedMessage || trimmedMessage.length > 500) {
      setError('Please write a message (1–500 characters).');
      return;
    }
    if (!allBatches && batchIds.length === 0) {
      setError('Please pick at least one batch, or select All approved clients.');
      return;
    }

    const now = getNowIST();
    const finalDate = sendMode === 'now' ? now.date : schedDate;
    const finalTime = sendMode === 'now' ? now.time : schedTime;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(finalDate)) {
      setError('Please pick a valid date.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(finalTime)) {
      setError('Please pick a valid time.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        title: trimmedTitle,
        message: trimmedMessage,
        allBatches,
        batchIds: allBatches ? [] : batchIds,
        scheduledDate: finalDate,
        scheduledTime: finalTime,
        status: 'scheduled' as const,
      };
      if (editing) {
        await updateAnnouncement(editing.id, payload);
        if (sendMode === 'now') {
          try {
            const pushRes = await sendPushEvent({kind: 'announcement', announcementId: editing.id});
            markAnnouncementAutoPushSent(ownerUid, editing.id);
            showToast(
              pushRes.sent > 0
                ? `Updated and sent push alert to ${pushRes.sent} ${pushRes.sent === 1 ? 'device' : 'devices'}.`
                : 'Event notification updated (no subscribed devices yet).',
            );
          } catch {
            showToast('Event notification updated (push alert could not be sent).');
          }
        } else {
          showToast('Event notification updated.');
        }
      } else {
        const announcementId = await createAnnouncement(payload);
        if (sendMode === 'now') {
          try {
            const pushRes = await sendPushEvent({kind: 'announcement', announcementId});
            markAnnouncementAutoPushSent(ownerUid, announcementId);
            showToast(
              pushRes.sent > 0
                ? `Published and sent push alert to ${pushRes.sent} ${pushRes.sent === 1 ? 'device' : 'devices'}.`
                : 'Notification published (no subscribed devices yet).',
            );
          } catch {
            showToast('Notification published (push alert could not be sent).');
          }
        } else {
          showToast(
            `Scheduled for ${formatDateLong(finalDate)} at ${formatTime12h(finalTime)} IST. Push will send automatically if this app is open at that time, or tap Send push anytime.`,
          );
        }
      }
      setModalOpen(false);
      await onRefreshData();
    } catch (err) {
      setError(formatReadableError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCancel = async (item: AnnouncementRecord) => {
    setBusy(true);
    try {
      const nextStatus = item.status === 'cancelled' ? 'scheduled' : 'cancelled';
      await updateAnnouncement(item.id, {
        title: item.title,
        message: item.message,
        allBatches: item.allBatches,
        batchIds: item.batchIds,
        scheduledDate: item.scheduledDate,
        scheduledTime: item.scheduledTime,
        status: nextStatus,
      });
      showToast(nextStatus === 'cancelled' ? 'Notification cancelled.' : 'Notification restored.');
      await onRefreshData();
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteAnnouncement(deleting.id);
      showToast('Notification deleted.');
      setDeleting(null);
      await onRefreshData();
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendPush = async (item: AnnouncementRecord) => {
    setPushBusyId(item.id);
    try {
      const res = await sendPushEvent({kind: 'announcement', announcementId: item.id});
      markAnnouncementAutoPushSent(ownerUid, item.id);
      showToast(
        res.sent > 0
          ? `Push sent to ${res.sent} ${res.sent === 1 ? 'device' : 'devices'}.`
          : 'No subscribed devices found for the selected audience.',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send push notification.', 'error');
    } finally {
      setPushBusyId(null);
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
              Event notifications
            </h1>
            <p className="text-[13px] text-muted">
              Customize and schedule announcements for clients
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="ndf-btn-primary whitespace-nowrap"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New notification</span>
        </button>
      </div>

      <p className="rounded-[14px] border border-line bg-surface px-4 py-3 text-[13px] leading-relaxed text-muted">
        Publishing right away sends an instant phone push alert to matching approved clients.
        Scheduled events send automatically at the chosen India time (IST) while the owner app is
        open, and you can tap <strong>Send push</strong> on any card anytime.
      </p>

      {announcements.length === 0 ? (
        <div className="ndf-card p-6 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-plum-soft text-plum">
            <Bell className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-[15px] text-muted">
            No event notifications yet. Tap <strong>New notification</strong> to write and schedule
            one.
          </p>
        </div>
      ) : (
        <div className="grid gap-3.5 md:grid-cols-2">
          {announcements.map((item) => {
            const isCancelled = item.status === 'cancelled';
            const isLive = !isCancelled && item.scheduledAt <= nowKey;
            const badgeLabel = isCancelled
              ? 'Cancelled'
              : isLive
                ? 'Sent'
                : 'Scheduled';
            const badgeClass = isCancelled
              ? 'bg-late-bg text-late-fg'
              : isLive
                ? 'bg-paid-bg text-paid-fg'
                : 'bg-pending-bg text-pending-fg';

            return (
              <div key={item.id} className="ndf-card flex flex-col justify-between p-4 sm:p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-[16px] font-bold text-ink">{item.title}</h2>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${badgeClass}`}
                    >
                      {badgeLabel}
                    </span>
                  </div>

                  <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-ink">
                    {item.message}
                  </p>

                  <div className="mt-3 space-y-1 border-t border-line pt-3 text-[12px] text-muted">
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {formatDateLong(item.scheduledDate)} · {formatTime12h(item.scheduledTime)}{' '}
                        IST
                      </span>
                    </div>
                    <div>
                      To:{' '}
                      <strong className="font-semibold text-ink">
                        {item.allBatches
                          ? 'All approved clients'
                          : item.batchIds.map((id) => batchMap.get(id)?.name || id).join(' · ')}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                  {!isCancelled && (
                    <button
                      type="button"
                      onClick={() => void handleSendPush(item)}
                      disabled={pushBusyId === item.id || busy}
                      className="ndf-btn-primary min-h-[40px] px-3 text-[13px]"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{pushBusyId === item.id ? 'Sending...' : 'Send push'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="ndf-btn-secondary flex-1 min-h-[40px] px-3 text-[13px]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleCancel(item)}
                    disabled={busy}
                    className="ndf-btn-ghost min-h-[40px] px-3 text-[13px]"
                  >
                    {isCancelled ? 'Restore' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(item)}
                    aria-label={`Delete ${item.title}`}
                    className="ndf-btn-ghost min-h-[40px] px-3 text-[13px] text-late-fg hover:bg-late-bg hover:border-late-fg/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Composer modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-notif-title"
        >
          <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[24px] bg-surface sm:rounded-[20px]">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 id="event-notif-title" className="text-[18px] font-bold text-ink">
                {editing ? 'Edit event notification' : 'New event notification'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-muted hover:bg-plum-soft hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSave(e)}
              className="flex-1 space-y-5 overflow-y-auto px-5 py-5 pb-safe"
            >
              <div>
                <label
                  htmlFor="notif-title"
                  className="mb-1.5 block text-[14px] font-semibold text-ink"
                >
                  Event title
                </label>
                <input
                  id="notif-title"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Annual Dance Showcase"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="ndf-input"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="notif-message"
                    className="text-[14px] font-semibold text-ink"
                  >
                    Custom message
                  </label>
                  <span className="text-[12px] text-muted tabular-nums">
                    {message.length}/500
                  </span>
                </div>
                <textarea
                  id="notif-message"
                  rows={4}
                  maxLength={500}
                  placeholder="Write the details clients should know (venue, dress code, timing, etc.)"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="ndf-input min-h-[108px] resize-y leading-relaxed"
                />
              </div>

              <div className="space-y-2.5">
                <div className="text-[14px] font-semibold text-ink">Send to</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAllBatches(true)}
                    className={`min-h-[46px] rounded-[12px] border px-3 text-[13px] font-semibold transition ${
                      allBatches
                        ? 'border-plum bg-plum-soft text-plum'
                        : 'border-line bg-surface text-muted'
                    }`}
                  >
                    All approved clients
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllBatches(false)}
                    className={`min-h-[46px] rounded-[12px] border px-3 text-[13px] font-semibold transition ${
                      !allBatches
                        ? 'border-plum bg-plum-soft text-plum'
                        : 'border-line bg-surface text-muted'
                    }`}
                  >
                    Selected batches
                  </button>
                </div>

                {!allBatches && (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-[14px] border border-line bg-canvas p-2.5">
                    {batches.length === 0 ? (
                      <p className="p-2 text-[13px] text-muted">No batches loaded yet.</p>
                    ) : (
                      batches.map((b) => {
                        const checked = batchIds.includes(b.id);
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
                              onChange={() => toggleBatch(b.id)}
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

              <div className="space-y-3 border-t border-line pt-4">
                <div className="text-[14px] font-semibold text-ink">When to send (IST)</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSendMode('now')}
                    className={`min-h-[46px] rounded-[12px] border px-3 text-[13px] font-semibold transition ${
                      sendMode === 'now'
                        ? 'border-plum bg-plum-soft text-plum'
                        : 'border-line bg-surface text-muted'
                    }`}
                  >
                    Send now
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendMode('schedule')}
                    className={`min-h-[46px] rounded-[12px] border px-3 text-[13px] font-semibold transition ${
                      sendMode === 'schedule'
                        ? 'border-plum bg-plum-soft text-plum'
                        : 'border-line bg-surface text-muted'
                    }`}
                  >
                    Schedule for later
                  </button>
                </div>

                {sendMode === 'schedule' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="notif-date"
                        className="mb-1 block text-[13px] font-semibold text-muted"
                      >
                        Date
                      </label>
                      <input
                        id="notif-date"
                        type="date"
                        value={schedDate}
                        onChange={(e) => setSchedDate(e.target.value)}
                        className="ndf-input tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="notif-time"
                        className="mb-1 block text-[13px] font-semibold text-muted"
                      >
                        Time
                      </label>
                      <input
                        id="notif-time"
                        type="time"
                        value={schedTime}
                        onChange={(e) => setSchedTime(e.target.value)}
                        className="ndf-input tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>

              {(title.trim() || message.trim()) && (
                <div className="rounded-[14px] border border-plum/20 bg-plum-soft/45 p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-plum">
                    Client preview
                  </div>
                  <div className="mt-1.5 text-[15px] font-bold text-ink">
                    {title.trim() || 'Event title'}
                  </div>
                  <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-ink">
                    {message.trim() || 'Your message preview will appear here.'}
                  </p>
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-[12px] bg-late-bg px-3.5 py-2.5 text-[13px] font-medium text-late-fg"
                >
                  {error}
                </p>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={busy}
                  className="ndf-btn-ghost flex-1"
                >
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="ndf-btn-primary flex-1">
                  {busy ? (
                    'Saving...'
                  ) : editing ? (
                    'Save changes'
                  ) : sendMode === 'now' ? (
                    <>
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>Send now</span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-4 w-4" aria-hidden="true" />
                      <span>Schedule</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete notification?"
        message={
          <>
            Delete <strong>{deleting?.title}</strong>? Clients will no longer see it in the app.
          </>
        }
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
