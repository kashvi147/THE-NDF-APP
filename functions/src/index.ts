import {getApp, getApps, initializeApp} from 'firebase-admin/app';
import {FieldValue, getFirestore} from 'firebase-admin/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {onDocumentCreated} from 'firebase-functions/v2/firestore';
import {onSchedule} from 'firebase-functions/v2/scheduler';

/**
 * Neha Dance and Fitness (NDF) — Stage 5 Scheduled Cloud Functions & Web Push
 *
 * IMPORTANT:
 * - Always pass the named Firestore database ID below so Functions read/write
 *   the exact same database as the web app.
 * - All scheduled jobs run in Asia/Kolkata (IST).
 * - Scheduled jobs write deterministic notification IDs into `/notifications`.
 * - `onNotificationCreated` is the single FCM fan-out engine, so every
 *   notification (scheduled OR owner-sent) pushes cleanly once without duplicates.
 */

const PROJECT_ID = 'secret-haiku-63zd3';
const FIRESTORE_DB_ID = 'ai-studio-ebd6b368-8ef8-4b61-9b7a-b2d1d1f8fa8f';
const TIME_ZONE = 'Asia/Kolkata';

const app = getApps().length ? getApp() : initializeApp({projectId: PROJECT_ID});
const db = getFirestore(app, FIRESTORE_DB_ID);
const messaging = getMessaging(app);

interface BatchSlot {
  weekday: number;
  start: string;
  end: string;
}

interface BatchSchedule {
  from: string;
  to: string | null;
  slots: BatchSlot[];
}

interface BatchDoc {
  name: string;
  active: boolean;
  schedules: BatchSchedule[];
}

interface HolidayDoc {
  date: string;
  allBatches: boolean;
  batchIds: string[];
}

interface ExtraClassDoc {
  batchId: string;
  date: string;
  start: string;
  end: string;
}

interface StudentDoc {
  userId: string;
  active: boolean;
  standalone?: boolean;
  batchIds: string[];
}

interface FeeDoc {
  userId: string;
  month: string;
  baseAmount: number;
  status: 'due' | 'pending' | 'paid';
}

interface AnnouncementDoc {
  title: string;
  message: string;
  allBatches: boolean;
  batchIds: string[];
  scheduledAt: string;
  status: 'scheduled' | 'cancelled';
}

function getNowIST(): {date: string; time: string; minutes: number; month: string} {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const date = dateFmt.format(now);
  const rawTime = timeFmt.format(now);
  const time = rawTime.startsWith('24:') ? `00:${rawTime.slice(3)}` : rawTime;
  const [h, m] = time.split(':').map(Number);
  return {
    date,
    time,
    minutes: h * 60 + m,
    month: date.slice(0, 7),
  };
}

function getWeekdayISO(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function formatMonthTitle(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function formatRupees(amount: number): string {
  return `Rs ${amount.toLocaleString('en-IN')}`;
}

function formatTime12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

async function createNotificationOnce(params: {
  id: string;
  userId: string;
  type: 'class' | 'holiday' | 'extra' | 'fee' | 'late' | 'approval' | 'rules';
  message: string;
}): Promise<boolean> {
  const ref = db.collection('notifications').doc(sanitizeId(params.id));
  try {
    await ref.create({
      userId: params.userId,
      type: params.type,
      message: params.message.trim().slice(0, 500),
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  } catch (error: unknown) {
    const code = (error as {code?: number | string})?.code;
    if (code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS') {
      return false;
    }
    throw error;
  }
}

function titleForType(type: string): string {
  switch (type) {
    case 'class':
      return 'NDF Class Reminder';
    case 'holiday':
      return 'NDF Studio Holiday';
    case 'extra':
      return 'NDF Extra Class';
    case 'fee':
      return 'NDF Fee Reminder';
    case 'late':
      return 'NDF Late Fee Alert';
    case 'approval':
      return 'NDF Account Update';
    case 'rules':
      return 'NDF Class Rules Updated';
    default:
      return 'Neha Dance and Fitness';
  }
}

/**
 * 1. Single Web Push delivery engine: whenever a new doc is created in /notifications
 *    (by any scheduled function below OR manually by the owner), fan out FCM push
 *    to every device registered under /users/{userId}/devices and remove invalid tokens.
 */
export const onNotificationCreated = onDocumentCreated(
  {
    document: 'notifications/{notificationId}',
    database: FIRESTORE_DB_ID,
    region: 'asia-south1',
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as {userId?: string; type?: string; message?: string};
    if (!data.userId || !data.message) return;

    const devicesSnap = await db
      .collection('users')
      .doc(data.userId)
      .collection('devices')
      .get();
    if (devicesSnap.empty) return;

    const tokens: {docId: string; token: string}[] = [];
    devicesSnap.forEach((d) => {
      const fcmToken = d.data()?.fcmToken;
      if (typeof fcmToken === 'string' && fcmToken.length > 0) {
        tokens.push({docId: d.id, token: fcmToken});
      }
    });
    if (tokens.length === 0) return;

    const title = titleForType(data.type || '');
    const response = await messaging.sendEachForMulticast({
      tokens: tokens.map((t) => t.token),
      notification: {
        title,
        body: data.message,
      },
      data: {
        notificationId: snap.id,
        type: data.type || 'class',
        url: '/',
      },
      webpush: {
        fcmOptions: {link: '/'},
        notification: {
          icon: '/icon-192.png',
          badge: '/icon-192.png',
        },
      },
    });

    const staleDeletes: Promise<unknown>[] = [];
    response.responses.forEach((res, idx) => {
      if (res.success) return;
      const errCode = res.error?.code;
      if (
        errCode === 'messaging/registration-token-not-registered' ||
        errCode === 'messaging/invalid-registration-token'
      ) {
        staleDeletes.push(
          db
            .collection('users')
            .doc(data.userId!)
            .collection('devices')
            .doc(tokens[idx].docId)
            .delete(),
        );
      }
    });
    if (staleDeletes.length > 0) {
      await Promise.all(staleDeletes);
    }
  },
);

/**
 * 2. Class reminders (runs every 5 minutes in IST).
 *    Sends a notification `reminderMinutes` (from settings/app, default 30) before
 *    each scheduled regular or extra session, skipping studio holidays.
 */
export const sendClassReminders = onSchedule(
  {
    schedule: 'every 5 minutes',
    timeZone: TIME_ZONE,
    region: 'asia-south1',
  },
  async () => {
    const now = getNowIST();
    const weekday = getWeekdayISO(now.date);

    const [settingsSnap, batchesSnap, holidaysSnap, extrasSnap, usersSnap, studentsSnap] =
      await Promise.all([
        db.collection('settings').doc('app').get(),
        db.collection('batches').get(),
        db.collection('holidays').where('date', '==', now.date).get(),
        db.collection('extraClasses').where('date', '==', now.date).get(),
        db.collection('users').where('status', '==', 'approved').get(),
        db.collection('students').where('active', '==', true).get(),
      ]);

    const reminderMinutes =
      typeof settingsSnap.data()?.reminderMinutes === 'number'
        ? settingsSnap.data()!.reminderMinutes
        : 30;

    const approvedUids = new Set<string>();
    usersSnap.forEach((u) => approvedUids.add(u.id));

    const holidayAllBatches = holidaysSnap.docs.some((d) => Boolean((d.data() as HolidayDoc).allBatches));
    if (holidayAllBatches) return;

    const holidayBatchIds = new Set<string>();
    holidaysSnap.docs.forEach((d) => {
      const h = d.data() as HolidayDoc;
      (h.batchIds || []).forEach((id) => holidayBatchIds.add(id));
    });

    const batches = new Map<string, BatchDoc>();
    batchesSnap.forEach((d) => batches.set(d.id, d.data() as BatchDoc));

    const upcomingSessions: {batchId: string; batchName: string; start: string; isExtra: boolean}[] = [];

    batches.forEach((batch, batchId) => {
      if (!batch.active || holidayBatchIds.has(batchId)) return;
      const matching = (batch.schedules || []).filter(
        (s) => s.from <= now.date && (s.to === null || now.date <= s.to),
      );
      if (matching.length === 0) return;
      matching.sort((a, b) => a.from.localeCompare(b.from));
      const activeSchedule = matching[matching.length - 1];
      for (const slot of activeSchedule.slots || []) {
        if (slot.weekday !== weekday) continue;
        const startMin = hhmmToMinutes(slot.start);
        if (startMin > now.minutes && startMin <= now.minutes + reminderMinutes) {
          upcomingSessions.push({
            batchId,
            batchName: batch.name,
            start: slot.start,
            isExtra: false,
          });
        }
      }
    });

    extrasSnap.forEach((d) => {
      const extra = d.data() as ExtraClassDoc;
      const batch = batches.get(extra.batchId);
      if (!batch) return;
      const startMin = hhmmToMinutes(extra.start);
      if (startMin > now.minutes && startMin <= now.minutes + reminderMinutes) {
        upcomingSessions.push({
          batchId: extra.batchId,
          batchName: batch.name,
          start: extra.start,
          isExtra: true,
        });
      }
    });

    if (upcomingSessions.length === 0) return;

    const uidsByBatch = new Map<string, Set<string>>();
    studentsSnap.forEach((d) => {
      const st = d.data() as StudentDoc;
      if (st.standalone || !approvedUids.has(st.userId)) return;
      for (const batchId of st.batchIds || []) {
        const set = uidsByBatch.get(batchId) ?? new Set<string>();
        set.add(st.userId);
        uidsByBatch.set(batchId, set);
      }
    });

    const tasks: Promise<unknown>[] = [];
    for (const session of upcomingSessions) {
      const uids = uidsByBatch.get(session.batchId);
      if (!uids) continue;
      for (const uid of uids) {
        const id = `class_rem_${uid}_${session.batchId}_${now.date}_${session.start.replace(':', '')}`;
        tasks.push(
          createNotificationOnce({
            id,
            userId: uid,
            type: session.isExtra ? 'extra' : 'class',
            message: `${session.isExtra ? 'Extra class' : 'Class'} reminder: ${session.batchName} starts at ${formatTime12h(session.start)} today.`,
          }),
        );
      }
    }
    await Promise.all(tasks);
  },
);

/**
 * 3. Scheduled owner event notices (runs every 5 minutes in IST).
 *    Delivers any announcement with status='scheduled' whose scheduledAt <= now IST.
 */
export const sendScheduledAnnouncements = onSchedule(
  {
    schedule: 'every 5 minutes',
    timeZone: TIME_ZONE,
    region: 'asia-south1',
  },
  async () => {
    const now = getNowIST();
    const nowKey = `${now.date}T${now.time}`;

    const [annSnap, usersSnap, studentsSnap] = await Promise.all([
      db
        .collection('announcements')
        .where('status', '==', 'scheduled')
        .where('scheduledAt', '<=', nowKey)
        .get(),
      db.collection('users').where('status', '==', 'approved').get(),
      db.collection('students').where('active', '==', true).get(),
    ]);

    if (annSnap.empty) return;

    const approvedUids = Array.from(usersSnap.docs.map((d) => d.id));
    const uidsByBatch = new Map<string, Set<string>>();
    studentsSnap.forEach((d) => {
      const st = d.data() as StudentDoc;
      if (st.standalone || !approvedUids.includes(st.userId)) return;
      for (const batchId of st.batchIds || []) {
        const set = uidsByBatch.get(batchId) ?? new Set<string>();
        set.add(st.userId);
        uidsByBatch.set(batchId, set);
      }
    });

    const tasks: Promise<unknown>[] = [];
    for (const annDoc of annSnap.docs) {
      const ann = annDoc.data() as AnnouncementDoc;
      const targets = new Set<string>();
      if (ann.allBatches) {
        approvedUids.forEach((uid) => targets.add(uid));
      } else {
        (ann.batchIds || []).forEach((bId) => {
          uidsByBatch.get(bId)?.forEach((uid) => targets.add(uid));
        });
      }
      for (const uid of targets) {
        tasks.push(
          createNotificationOnce({
            id: `ann_${annDoc.id}_${uid}`,
            userId: uid,
            type: 'class',
            message: `${ann.title}: ${ann.message}`,
          }),
        );
      }
    }
    await Promise.all(tasks);
  },
);

/**
 * 4. Monthly Fee Reminder — 4th of every month at 9:00 AM IST.
 *    Reminds unpaid (status='due') clients that Rs 100/day late fee applies from tomorrow (5th).
 */
export const sendFeeDay4Reminders = onSchedule(
  {
    schedule: '0 9 4 * *',
    timeZone: TIME_ZONE,
    region: 'asia-south1',
  },
  async () => {
    const now = getNowIST();
    const monthTitle = formatMonthTitle(now.month);
    const feesSnap = await db
      .collection('fees')
      .where('month', '==', now.month)
      .where('status', '==', 'due')
      .get();

    const tasks = feesSnap.docs.map((d) => {
      const fee = d.data() as FeeDoc;
      return createNotificationOnce({
        id: `fee_rem_${d.id}_d4`,
        userId: fee.userId,
        type: 'fee',
        message: `Reminder: Your NDF fee of ${formatRupees(fee.baseAmount)} for ${monthTitle} is due (last day was the 3rd). Late fee charges of Rs 100 per day are applicable from tomorrow (5th).`,
      });
    });
    await Promise.all(tasks);
  },
);

/**
 * 5. Monthly Fee Reminder — 5th of every month at 9:00 AM IST.
 *    Reminds unpaid (status='due') clients that Rs 100/day late fee applies from today (5th).
 */
export const sendFeeDay5Reminders = onSchedule(
  {
    schedule: '0 9 5 * *',
    timeZone: TIME_ZONE,
    region: 'asia-south1',
  },
  async () => {
    const now = getNowIST();
    const monthTitle = formatMonthTitle(now.month);
    const feesSnap = await db
      .collection('fees')
      .where('month', '==', now.month)
      .where('status', '==', 'due')
      .get();

    const tasks = feesSnap.docs.map((d) => {
      const fee = d.data() as FeeDoc;
      return createNotificationOnce({
        id: `fee_rem_${d.id}_d5`,
        userId: fee.userId,
        type: 'late',
        message: `Reminder: Your NDF fee of ${formatRupees(fee.baseAmount)} for ${monthTitle} is due. Late fee charges of Rs 100 per day are applicable from today (5th of the month).`,
      });
    });
    await Promise.all(tasks);
  },
);
