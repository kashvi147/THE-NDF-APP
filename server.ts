import {GoogleGenAI} from '@google/genai';
import 'dotenv/config';
import express from 'express';
import type {Request, Response} from 'express';
import {createRemoteJWKSet, jwtVerify} from 'jose';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sendNotification, setVapidDetails} from 'web-push';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;

const PROJECT_ID = firebaseConfig.projectId;
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

interface VerifiedAuth {
  uid: string;
  email: string;
  token: string;
}

interface FirestoreValue {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  arrayValue?: {values?: FirestoreValue[]};
  mapValue?: {fields?: Record<string, FirestoreValue>};
}

interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

function cleanSecretValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getVapidConfig(): {publicKey: string; privateKey: string; subject: string} | null {
  const publicKey = cleanSecretValue(process.env.VAPID_PUBLIC_KEY);
  const privateKey = cleanSecretValue(process.env.VAPID_PRIVATE_KEY);
  let subject = cleanSecretValue(process.env.VAPID_SUBJECT);
  if (!publicKey || !privateKey || !subject) {
    return null;
  }
  if (
    !subject.startsWith('mailto:') &&
    !subject.startsWith('https://') &&
    !subject.startsWith('http://') &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject)
  ) {
    subject = `mailto:${subject}`;
  }
  return {publicKey, privateKey, subject};
}

function validateVapidConfig(vapid: {
  publicKey: string;
  privateKey: string;
  subject: string;
}): {ok: true} | {ok: false; message: string} {
  try {
    setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    return {ok: true};
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const lower = raw.toLowerCase();
    if (lower.includes('subject')) {
      return {
        ok: false,
        message: 'VAPID_SUBJECT must be mailto:you@example.com or an https:// URL.',
      };
    }
    if (lower.includes('public key')) {
      return {ok: false, message: 'VAPID_PUBLIC_KEY format is invalid.'};
    }
    if (lower.includes('private key')) {
      return {ok: false, message: 'VAPID_PRIVATE_KEY format is invalid.'};
    }
    return {ok: false, message: `Invalid VAPID configuration: ${raw.slice(0, 120)}`};
  }
}

function strField(fields: Record<string, FirestoreValue> | undefined, key: string): string {
  return fields?.[key]?.stringValue ?? '';
}

function boolField(fields: Record<string, FirestoreValue> | undefined, key: string): boolean {
  return fields?.[key]?.booleanValue === true;
}

function intField(fields: Record<string, FirestoreValue> | undefined, key: string): number {
  const raw = fields?.[key]?.integerValue;
  if (raw === undefined) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function strArrayField(fields: Record<string, FirestoreValue> | undefined, key: string): string[] {
  const values = fields?.[key]?.arrayValue?.values ?? [];
  return values.map((v) => v.stringValue).filter((v): v is string => typeof v === 'string');
}

function docIdFromName(name: string): string {
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

function isAllowedPushEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '0.0.0.0' || host === '[::1]') return false;
    if (host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return false;
    if (/^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

async function verifyFirebaseIdToken(req: Request): Promise<VerifiedAuth | null> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return null;

  try {
    const {payload} = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
      algorithms: ['RS256'],
    });
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    if (!SAFE_ID_RE.test(uid)) return null;
    if (payload.email_verified !== true) return null;
    return {uid, email, token};
  } catch {
    return null;
  }
}

async function readFirestoreErrorDetail(res: globalThis.Response): Promise<string> {
  try {
    const raw = await res.text();
    if (!raw) return '';
    const parsed = JSON.parse(raw) as
      | {error?: {status?: string; message?: string}}
      | Array<{error?: {status?: string; message?: string}}>;
    const errObj = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    const status = typeof errObj?.status === 'string' ? errObj.status : '';
    const message = typeof errObj?.message === 'string' ? errObj.message : '';
    const combined = [status, message].filter(Boolean).join(': ');
    return combined ? combined.slice(0, 140) : raw.slice(0, 140);
  } catch {
    return '';
  }
}

async function fsGet(docPath: string, token: string): Promise<FirestoreDoc | null> {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    headers: {Authorization: `Bearer ${token}`},
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const detail = await readFirestoreErrorDetail(res);
    throw new Error(
      `Firestore GET failed (${res.status}) for ${docPath}${detail ? ` — ${detail}` : ''}`,
    );
  }
  return (await res.json()) as FirestoreDoc;
}

async function fsRunQuery(
  collectionPath: string,
  token: string,
  limit = 200,
): Promise<FirestoreDoc[]> {
  const segments = collectionPath.split('/').filter(Boolean);
  const collectionId = segments.pop();
  if (!collectionId) return [];
  const parentSuffix = segments.length > 0 ? `/${segments.join('/')}` : '';
  const res = await fetch(`${FIRESTORE_BASE}${parentSuffix}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{collectionId}],
        limit,
      },
    }),
  });
  if (!res.ok) {
    const detail = await readFirestoreErrorDetail(res);
    throw new Error(
      `Firestore QUERY failed (${res.status}) for ${collectionPath}${detail ? ` — ${detail}` : ''}`,
    );
  }
  const rows = (await res.json()) as Array<{document?: FirestoreDoc}>;
  return rows.map((row) => row.document).filter((doc): doc is FirestoreDoc => Boolean(doc));
}

async function fsQueryByUserId(
  collectionId: string,
  uid: string,
  token: string,
  limit = 100,
): Promise<FirestoreDoc[]> {
  if (!SAFE_ID_RE.test(uid)) return [];
  const res = await fetch(`${FIRESTORE_BASE}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{collectionId}],
        where: {
          fieldFilter: {
            field: {fieldPath: 'userId'},
            op: 'EQUAL',
            value: {stringValue: uid},
          },
        },
        limit,
      },
    }),
  });
  if (!res.ok) {
    const detail = await readFirestoreErrorDetail(res);
    throw new Error(
      `Firestore USER QUERY failed (${res.status}) for ${collectionId}${detail ? ` — ${detail}` : ''}`,
    );
  }
  const rows = (await res.json()) as Array<{document?: FirestoreDoc}>;
  return rows.map((row) => row.document).filter((doc): doc is FirestoreDoc => Boolean(doc));
}

async function fsList(collectionPath: string, token: string, pageSize = 200): Promise<FirestoreDoc[]> {
  const docs: FirestoreDoc[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const qs = new URLSearchParams({pageSize: String(pageSize)});
    if (pageToken) qs.set('pageToken', pageToken);
    const res = await fetch(`${FIRESTORE_BASE}/${collectionPath}?${qs.toString()}`, {
      headers: {Authorization: `Bearer ${token}`},
    });
    if (!res.ok) {
      if (res.status === 403 && page === 0) {
        const listDetail = await readFirestoreErrorDetail(res);
        console.warn(
          `Firestore LIST 403 for ${collectionPath}${listDetail ? ` (${listDetail})` : ''}; retrying via runQuery`,
        );
        return fsRunQuery(collectionPath, token, pageSize);
      }
      const detail = await readFirestoreErrorDetail(res);
      throw new Error(
        `Firestore LIST failed (${res.status}) for ${collectionPath}${detail ? ` — ${detail}` : ''}`,
      );
    }
    const data = (await res.json()) as {documents?: FirestoreDoc[]; nextPageToken?: string};
    if (Array.isArray(data.documents)) {
      docs.push(...data.documents);
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return docs;
}

async function requireOwner(req: Request, res: Response): Promise<VerifiedAuth | null> {
  const authInfo = await verifyFirebaseIdToken(req);
  if (!authInfo) {
    res.status(401).json({error: 'Please sign in again to send notifications.'});
    return null;
  }
  try {
    const userDoc = await fsGet(`users/${encodeURIComponent(authInfo.uid)}`, authInfo.token);
    if (!userDoc || strField(userDoc.fields, 'role') !== 'owner') {
      res.status(403).json({error: 'Only the studio owner can send push notifications.'});
      return null;
    }
    return authInfo;
  } catch (err) {
    console.error('Owner verification failed:', err instanceof Error ? err.message : String(err));
    res.status(502).json({error: 'Unable to verify owner account with Firestore.'});
    return null;
  }
}

async function fetchUserDevices(uid: string, token: string): Promise<PushDevice[]> {
  if (!SAFE_ID_RE.test(uid)) return [];
  const docs = await fsList(`users/${encodeURIComponent(uid)}/devices`, token, 50);
  const devices: PushDevice[] = [];
  for (const doc of docs) {
    const endpoint = strField(doc.fields, 'endpoint');
    const p256dh = strField(doc.fields, 'p256dh');
    const auth = strField(doc.fields, 'auth');
    if (endpoint && p256dh && auth && isAllowedPushEndpoint(endpoint)) {
      devices.push({endpoint, p256dh, auth});
    }
  }
  return devices;
}

async function sendToDevices(
  devices: PushDevice[],
  payload: PushPayload,
  vapid: {publicKey: string; privateKey: string; subject: string},
): Promise<{sent: number; failed: number; expired: number; errors: string[]}> {
  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const uniqueByEndpoint = new Map<string, PushDevice>();
  for (const d of devices) {
    if (!uniqueByEndpoint.has(d.endpoint)) {
      uniqueByEndpoint.set(d.endpoint, d);
    }
  }

  let sent = 0;
  let failed = 0;
  let expired = 0;
  const errorSet = new Set<string>();
  const serialized = JSON.stringify(payload);

  await Promise.all(
    Array.from(uniqueByEndpoint.values()).map(async (device) => {
      try {
        await sendNotification(
          {
            endpoint: device.endpoint,
            keys: {
              p256dh: device.p256dh,
              auth: device.auth,
            },
          },
          serialized,
          {TTL: 60 * 60 * 24},
        );
        sent += 1;
      } catch (err) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as {statusCode?: unknown}).statusCode)
            : 0;
        const bodyText =
          typeof err === 'object' && err !== null && 'body' in err
            ? String((err as {body?: unknown}).body || '').trim().slice(0, 120)
            : '';
        const msgText = err instanceof Error ? err.message.slice(0, 120) : String(err).slice(0, 120);
        if (statusCode === 404 || statusCode === 410) {
          expired += 1;
          errorSet.add('Subscription expired (turn notifications off and back on).');
        } else if (statusCode === 401 || statusCode === 403) {
          errorSet.add(
            `Push service rejected VAPID key (${statusCode}${bodyText ? `: ${bodyText}` : ''}).`,
          );
        } else if (statusCode > 0) {
          errorSet.add(`HTTP ${statusCode}${bodyText ? `: ${bodyText}` : ''}`);
        } else {
          errorSet.add(msgText || 'Push delivery failed.');
        }
        console.error('Push delivery error:', statusCode, bodyText || msgText);
        failed += 1;
      }
    }),
  );

  return {sent, failed, expired, errors: Array.from(errorSet).slice(0, 3)};
}

function getNowIST(): {date: string; time: string; minutes: number} {
  const now = new Date();
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const h = hRaw === 24 ? 0 : hRaw;
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return {
    date,
    time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    minutes: h * 60 + m,
  };
}

function getTodayIST(): string {
  return getNowIST().date;
}

function getWeekdayISO(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

function hhmmToMinutes(hhmm: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function getPreviousMonthLastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1, 0));
  const py = lastDay.getUTCFullYear();
  const pm = String(lastDay.getUTCMonth() + 1).padStart(2, '0');
  const pd = String(lastDay.getUTCDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

interface SimpleBatchSlot {
  weekday: number;
  start: string;
  end: string;
}

function getBatchSlotsForDate(batchDoc: FirestoreDoc, dateStr: string): SimpleBatchSlot[] {
  const schedulesVal = batchDoc.fields?.schedules?.arrayValue?.values ?? [];
  const weekday = getWeekdayISO(dateStr);
  const candidates: Array<{from: string; slots: SimpleBatchSlot[]}> = [];

  for (const schedVal of schedulesVal) {
    const sf = schedVal.mapValue?.fields;
    if (!sf) continue;
    const from = strField(sf, 'from');
    const to = strField(sf, 'to');
    if (from && from > dateStr) continue;
    if (to && to < dateStr) continue;
    const slotVals = sf.slots?.arrayValue?.values ?? [];
    const slots: SimpleBatchSlot[] = [];
    for (const sv of slotVals) {
      const slotFields = sv.mapValue?.fields;
      if (!slotFields) continue;
      const wd = intField(slotFields, 'weekday');
      const start = strField(slotFields, 'start');
      const end = strField(slotFields, 'end');
      if (wd === weekday && start && end) {
        slots.push({weekday: wd, start, end});
      }
    }
    candidates.push({from, slots});
  }
  if (candidates.length === 0) return [];
  candidates.sort((a, b) => a.from.localeCompare(b.from));
  return candidates[candidates.length - 1].slots;
}

function formatMonthTitle(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function formatDateLong(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function buildFeeReminderMessage(month: string, baseAmount: number, todayIST: string): string {
  const monthTitle = formatMonthTitle(month);
  const formattedAmt = `Rs ${baseAmount.toLocaleString('en-IN')}`;
  const prevMonthLastDay = getPreviousMonthLastDay(month);
  const day1Date = `${month}-01`;
  const day2Date = `${month}-02`;
  const day3Date = `${month}-03`;
  const day4Date = `${month}-04`;
  const day5Date = `${month}-05`;

  if (todayIST < prevMonthLastDay) {
    return `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due by the 3rd of the month.`;
  }
  if (todayIST === prevMonthLastDay) {
    return `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} will be due from tomorrow (1st). Last day to pay without late fee charges is the 3rd.`;
  }
  if (todayIST === day1Date) {
    return `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due. Last day to pay without late fee charges is the 3rd.`;
  }
  if (todayIST === day2Date) {
    return `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due tomorrow (3rd is the last day without late fee charges).`;
  }
  if (todayIST === day3Date) {
    return `Reminder: Today (3rd) is the last day to pay your NDF fee of ${formattedAmt} for ${monthTitle} without late fee charges.`;
  }
  if (todayIST === day4Date) {
    return `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due (last day was the 3rd). Late fee charges of Rs 100 per day are applicable from tomorrow (5th).`;
  }
  if (todayIST === day5Date) {
    return `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due. Late fee charges of Rs 100 per day are applicable from today (5th of the month).`;
  }
  return `Reminder: Your NDF fee of ${formattedAmt} for ${monthTitle} is due. Late fee charges of Rs 100 per day are applicable from the 5th of the month.`;
}

async function resolveAffectedApprovedClients(params: {
  token: string;
  allBatches: boolean;
  batchIds: string[];
}): Promise<string[]> {
  const [userDocs, studentDocs] = await Promise.all([
    fsList('users', params.token),
    fsList('students', params.token),
  ]);

  const approvedSet = new Set<string>();
  for (const doc of userDocs) {
    if (
      strField(doc.fields, 'role') === 'client' &&
      strField(doc.fields, 'status') === 'approved'
    ) {
      approvedSet.add(docIdFromName(doc.name));
    }
  }

  if (params.allBatches) {
    return Array.from(approvedSet);
  }

  const targetBatchSet = new Set(params.batchIds);
  const affectedUsers = new Set<string>();
  for (const doc of studentDocs) {
    if (!boolField(doc.fields, 'active')) continue;
    const ownerUid = strField(doc.fields, 'userId');
    if (!approvedSet.has(ownerUid)) continue;
    const stBatches = strArrayField(doc.fields, 'batchIds');
    if (stBatches.some((id) => targetBatchSet.has(id))) {
      affectedUsers.add(ownerUid);
    }
  }
  return Array.from(affectedUsers);
}

async function createServer() {
  const app = express();
  app.use(express.json({limit: '16kb'}));

  app.get('/api/push/public-key', (_req: Request, res: Response) => {
    const vapid = getVapidConfig();
    if (!vapid) {
      res.json({configured: false, valid: false, publicKey: null});
      return;
    }
    const check = validateVapidConfig(vapid);
    if (!check.ok) {
      res.json({configured: true, valid: false, publicKey: vapid.publicKey, issue: check.message});
      return;
    }
    res.json({configured: true, valid: true, publicKey: vapid.publicKey});
  });

  app.post('/api/push/test', async (req: Request, res: Response) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const vapid = getVapidConfig();
    if (!vapid) {
      res.status(503).json({
        error: 'Server push secrets (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT) are not configured.',
      });
      return;
    }
    const vapidCheck = validateVapidConfig(vapid);
    if (!vapidCheck.ok) {
      res.status(500).json({error: vapidCheck.message});
      return;
    }

    try {
      const devices = await fetchUserDevices(owner.uid, owner.token);
      if (devices.length === 0) {
        res.status(400).json({
          error: 'No notification subscription found for your account. Tap Enable notifications first.',
        });
        return;
      }
      const result = await sendToDevices(
        devices,
        {
          title: 'Neha Dance and Fitness',
          body: 'Test notification received! Web push is working.',
          url: '/',
          tag: 'ndf-test',
        },
        vapid,
      );
      res.json({...result, total: devices.length});
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Test push error:', msg);
      res.status(500).json({error: `Failed to send test notification: ${msg.slice(0, 260)}`});
    }
  });

  app.post('/api/push/send-event', async (req: Request, res: Response) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const vapid = getVapidConfig();
    if (!vapid) {
      res.status(503).json({
        error: 'Server push secrets (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT) are not configured.',
      });
      return;
    }
    const vapidCheck = validateVapidConfig(vapid);
    if (!vapidCheck.ok) {
      res.status(500).json({error: vapidCheck.message});
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const kind = typeof body.kind === 'string' ? body.kind : '';

    try {
      if (kind === 'holiday') {
        const holidayId = typeof body.holidayId === 'string' ? body.holidayId : '';
        if (!SAFE_ID_RE.test(holidayId)) {
          res.status(400).json({error: 'Invalid holiday ID.'});
          return;
        }
        const holidayDoc = await fsGet(`holidays/${encodeURIComponent(holidayId)}`, owner.token);
        if (!holidayDoc) {
          res.status(404).json({error: 'Holiday not found.'});
          return;
        }
        const dateStr = strField(holidayDoc.fields, 'date');
        const allBatches = boolField(holidayDoc.fields, 'allBatches');
        const batchIds = strArrayField(holidayDoc.fields, 'batchIds');
        const note = strField(holidayDoc.fields, 'note');

        const targetUids = await resolveAffectedApprovedClients({
          token: owner.token,
          allBatches,
          batchIds,
        });
        const allDevices: PushDevice[] = [];
        for (const uid of targetUids) {
          const list = await fetchUserDevices(uid, owner.token);
          allDevices.push(...list);
        }
        const payload: PushPayload = {
          title: 'Holiday Notice - NDF',
          body: note
            ? `No class on ${formatDateLong(dateStr)}: ${note}`
            : `No class on ${formatDateLong(dateStr)}.`,
          url: '/',
          tag: `ndf-holiday-${holidayId}`,
        };
        const result = await sendToDevices(allDevices, payload, vapid);
        res.json({...result, recipients: targetUids.length, devices: allDevices.length});
        return;
      }

      if (kind === 'extra') {
        const extraId = typeof body.extraId === 'string' ? body.extraId : '';
        if (!SAFE_ID_RE.test(extraId)) {
          res.status(400).json({error: 'Invalid extra class ID.'});
          return;
        }
        const extraDoc = await fsGet(`extraClasses/${encodeURIComponent(extraId)}`, owner.token);
        if (!extraDoc) {
          res.status(404).json({error: 'Extra class not found.'});
          return;
        }
        const batchId = strField(extraDoc.fields, 'batchId');
        const dateStr = strField(extraDoc.fields, 'date');
        const start = strField(extraDoc.fields, 'start');
        const end = strField(extraDoc.fields, 'end');
        const note = strField(extraDoc.fields, 'note');

        const batchDoc = SAFE_ID_RE.test(batchId)
          ? await fsGet(`batches/${encodeURIComponent(batchId)}`, owner.token)
          : null;
        const batchName = batchDoc ? strField(batchDoc.fields, 'name') || batchId : batchId;

        const targetUids = await resolveAffectedApprovedClients({
          token: owner.token,
          allBatches: false,
          batchIds: [batchId],
        });
        const allDevices: PushDevice[] = [];
        for (const uid of targetUids) {
          const list = await fetchUserDevices(uid, owner.token);
          allDevices.push(...list);
        }
        const timeText = `${formatTime12h(start)}-${formatTime12h(end)}`;
        const payload: PushPayload = {
          title: `Extra Class: ${batchName}`,
          body: note
            ? `${formatDateLong(dateStr)}, ${timeText}. ${note}`
            : `${formatDateLong(dateStr)}, ${timeText}.`,
          url: '/',
          tag: `ndf-extra-${extraId}`,
        };
        const result = await sendToDevices(allDevices, payload, vapid);
        res.json({...result, recipients: targetUids.length, devices: allDevices.length});
        return;
      }

      if (kind === 'late_fee') {
        const feeId = typeof body.feeId === 'string' ? body.feeId : '';
        if (!SAFE_ID_RE.test(feeId)) {
          res.status(400).json({error: 'Invalid fee ID.'});
          return;
        }
        const feeDoc = await fsGet(`fees/${encodeURIComponent(feeId)}`, owner.token);
        if (!feeDoc) {
          res.status(404).json({error: 'Fee record not found.'});
          return;
        }
        if (strField(feeDoc.fields, 'status') !== 'due') {
          res.status(400).json({error: 'This fee is no longer due.'});
          return;
        }
        const clientUid = strField(feeDoc.fields, 'userId');
        const month = strField(feeDoc.fields, 'month');
        const baseAmount = intField(feeDoc.fields, 'baseAmount');
        const devices = await fetchUserDevices(clientUid, owner.token);
        const todayIST = getTodayIST();
        const message = buildFeeReminderMessage(month, baseAmount, todayIST);
        const result = await sendToDevices(
          devices,
          {
            title: 'Fee Reminder - NDF',
            body: message,
            url: '/?open=fees',
            tag: `ndf-fee-${feeId}`,
          },
          vapid,
        );
        res.json({...result, recipients: 1, devices: devices.length});
        return;
      }

      if (kind === 'fee_reminders') {
        const month = typeof body.month === 'string' ? body.month : '';
        if (!MONTH_RE.test(month)) {
          res.status(400).json({error: 'Invalid month format.'});
          return;
        }
        const feeDocs = await fsList('fees', owner.token);
        const dueDocs = feeDocs.filter(
          (doc) =>
            strField(doc.fields, 'month') === month &&
            strField(doc.fields, 'status') === 'due',
        );
        const todayIST = getTodayIST();
        let sent = 0;
        let failed = 0;
        let expired = 0;
        let totalDevices = 0;
        const errorSet = new Set<string>();

        for (const doc of dueDocs) {
          const clientUid = strField(doc.fields, 'userId');
          const baseAmount = intField(doc.fields, 'baseAmount');
          const devices = await fetchUserDevices(clientUid, owner.token);
          totalDevices += devices.length;
          if (devices.length === 0) continue;
          const message = buildFeeReminderMessage(month, baseAmount, todayIST);
          const result = await sendToDevices(
            devices,
            {
              title: 'Fee Reminder - NDF',
              body: message,
              url: '/?open=fees',
              tag: `ndf-fee-${docIdFromName(doc.name)}`,
            },
            vapid,
          );
          sent += result.sent;
          failed += result.failed;
          expired += result.expired;
          for (const e of result.errors) errorSet.add(e);
        }

        res.json({
          sent,
          failed,
          expired,
          errors: Array.from(errorSet).slice(0, 3),
          recipients: dueDocs.length,
          devices: totalDevices,
        });
        return;
      }

      if (kind === 'approval') {
        const clientUid = typeof body.clientUid === 'string' ? body.clientUid : '';
        if (!SAFE_ID_RE.test(clientUid)) {
          res.status(400).json({error: 'Invalid client ID.'});
          return;
        }
        const userDoc = await fsGet(`users/${encodeURIComponent(clientUid)}`, owner.token);
        if (!userDoc) {
          res.status(404).json({error: 'Client account not found.'});
          return;
        }
        if (strField(userDoc.fields, 'status') !== 'approved') {
          res.status(400).json({error: 'This account is not approved yet.'});
          return;
        }
        const fullName = strField(userDoc.fields, 'name').trim();
        const first = fullName ? fullName.split(/\s+/)[0] : '';
        const devices = await fetchUserDevices(clientUid, owner.token);
        const result = await sendToDevices(
          devices,
          {
            title: 'Registration Approved - NDF',
            body: first
              ? `Welcome to Neha Dance and Fitness, ${first}! Your registration has been approved. Tap to open the app.`
              : 'Welcome to Neha Dance and Fitness! Your registration has been approved. Tap to open the app.',
            url: '/',
            tag: `ndf-approval-${clientUid}`,
          },
          vapid,
        );
        res.json({...result, recipients: 1, devices: devices.length});
        return;
      }

      if (kind === 'announcement') {
        const announcementId = typeof body.announcementId === 'string' ? body.announcementId : '';
        if (!SAFE_ID_RE.test(announcementId)) {
          res.status(400).json({error: 'Invalid announcement ID.'});
          return;
        }
        const annDoc = await fsGet(
          `announcements/${encodeURIComponent(announcementId)}`,
          owner.token,
        );
        if (!annDoc) {
          res.status(404).json({error: 'Event notification not found.'});
          return;
        }
        if (strField(annDoc.fields, 'status') === 'cancelled') {
          res.status(400).json({error: 'This event notification is cancelled.'});
          return;
        }
        const title = strField(annDoc.fields, 'title') || 'NDF Studio Update';
        const message = strField(annDoc.fields, 'message') || 'Open the app to view details.';
        const allBatches = boolField(annDoc.fields, 'allBatches');
        const batchIds = strArrayField(annDoc.fields, 'batchIds');

        const targetUids = await resolveAffectedApprovedClients({
          token: owner.token,
          allBatches,
          batchIds,
        });
        const allDevices: PushDevice[] = [];
        for (const uid of targetUids) {
          const list = await fetchUserDevices(uid, owner.token);
          allDevices.push(...list);
        }
        const result = await sendToDevices(
          allDevices,
          {
            title,
            body: message,
            url: '/',
            tag: `ndf-event-${announcementId}`,
          },
          vapid,
        );
        res.json({...result, recipients: targetUids.length, devices: allDevices.length});
        return;
      }

      if (kind === 'class_reminders') {
        const rawWindow =
          typeof body.windowMinutes === 'number' && Number.isFinite(body.windowMinutes)
            ? Math.round(body.windowMinutes)
            : 45;
        const windowMinutes = Math.min(Math.max(rawWindow, 1), 120);
        const rawMin =
          typeof body.minMinutes === 'number' && Number.isFinite(body.minMinutes)
            ? Math.round(body.minMinutes)
            : 0;
        const minMinutes = Math.min(Math.max(rawMin, 0), windowMinutes);

        const nowIST = getNowIST();
        const [batchDocs, holidayDocs, extraDocs, userDocs, studentDocs] = await Promise.all([
          fsList('batches', owner.token),
          fsList('holidays', owner.token),
          fsList('extraClasses', owner.token),
          fsList('users', owner.token),
          fsList('students', owner.token),
        ]);

        const approvedClients = new Set<string>();
        for (const u of userDocs) {
          if (strField(u.fields, 'role') === 'client' && strField(u.fields, 'status') === 'approved') {
            approvedClients.add(docIdFromName(u.name));
          }
        }

        const clientsByBatch = new Map<string, Set<string>>();
        for (const st of studentDocs) {
          if (!boolField(st.fields, 'active')) continue;
          const uid = strField(st.fields, 'userId');
          if (!approvedClients.has(uid)) continue;
          for (const bid of strArrayField(st.fields, 'batchIds')) {
            let set = clientsByBatch.get(bid);
            if (!set) {
              set = new Set<string>();
              clientsByBatch.set(bid, set);
            }
            set.add(uid);
          }
        }

        const todayHolidays = holidayDocs.filter((h) => strField(h.fields, 'date') === nowIST.date);
        const batchNameMap = new Map<string, string>();
        for (const b of batchDocs) {
          const bid = docIdFromName(b.name);
          batchNameMap.set(bid, strField(b.fields, 'name') || bid);
        }

        const deviceCache = new Map<string, PushDevice[]>();
        const getCachedDevices = async (uid: string): Promise<PushDevice[]> => {
          const existing = deviceCache.get(uid);
          if (existing) return existing;
          const fetched = await fetchUserDevices(uid, owner.token);
          deviceCache.set(uid, fetched);
          return fetched;
        };

        let sent = 0;
        let failed = 0;
        let expired = 0;
        let totalDevices = 0;
        let matched = 0;
        let classReminders = 0;
        let holidayReminders = 0;
        let extraReminders = 0;
        const errorSet = new Set<string>();

        const sendForBatch = async (batchId: string, payload: PushPayload) => {
          const uids = Array.from(clientsByBatch.get(batchId) ?? []);
          const devs: PushDevice[] = [];
          for (const uid of uids) {
            const list = await getCachedDevices(uid);
            devs.push(...list);
          }
          totalDevices += devs.length;
          if (devs.length === 0) return;
          const resPush = await sendToDevices(devs, payload, vapid);
          sent += resPush.sent;
          failed += resPush.failed;
          expired += resPush.expired;
          for (const e of resPush.errors) errorSet.add(e);
        };

        for (const batchDoc of batchDocs) {
          if (!boolField(batchDoc.fields, 'active')) continue;
          const batchId = docIdFromName(batchDoc.name);
          const batchName = batchNameMap.get(batchId) || batchId;
          const slots = getBatchSlotsForDate(batchDoc, nowIST.date);
          const matchingHoliday = todayHolidays.find(
            (h) =>
              boolField(h.fields, 'allBatches') ||
              strArrayField(h.fields, 'batchIds').includes(batchId),
          );
          const holNote = matchingHoliday ? strField(matchingHoliday.fields, 'note') : '';

          for (const slot of slots) {
            const slotMins = hhmmToMinutes(slot.start);
            if (slotMins === null) continue;
            const diff = slotMins - nowIST.minutes;
            if (diff < minMinutes || diff > windowMinutes) continue;
            matched += 1;

            if (matchingHoliday) {
              holidayReminders += 1;
              await sendForBatch(batchId, {
                title: `Holiday Reminder - ${batchName}`,
                body: holNote
                  ? `Reminder: No ${batchName} class today at ${formatTime12h(slot.start)} — ${holNote}.`
                  : `Reminder: No ${batchName} class today at ${formatTime12h(slot.start)} (studio holiday).`,
                url: '/',
                tag: `ndf-hol-rem-${nowIST.date}-${batchId}-${slot.start}`,
              });
            } else {
              classReminders += 1;
              const minsLabel =
                diff <= 1 ? 'starting shortly' : `in about ${diff} minutes`;
              await sendForBatch(batchId, {
                title: `Class Reminder - ${batchName}`,
                body: `Your ${batchName} class starts at ${formatTime12h(slot.start)} (${minsLabel}). Please be on time!`,
                url: '/',
                tag: `ndf-cls-rem-${nowIST.date}-${batchId}-${slot.start}`,
              });
            }
          }
        }

        for (const exDoc of extraDocs) {
          if (strField(exDoc.fields, 'date') !== nowIST.date) continue;
          const start = strField(exDoc.fields, 'start');
          const startMins = hhmmToMinutes(start);
          if (startMins === null) continue;
          const diff = startMins - nowIST.minutes;
          if (diff < minMinutes || diff > windowMinutes) continue;
          const batchId = strField(exDoc.fields, 'batchId');
          const batchName = batchNameMap.get(batchId) || batchId;
          const note = strField(exDoc.fields, 'note');
          const extraId = docIdFromName(exDoc.name);
          matched += 1;
          extraReminders += 1;
          const minsLabel = diff <= 1 ? 'starting shortly' : `in about ${diff} minutes`;
          await sendForBatch(batchId, {
            title: `Extra Class Reminder - ${batchName}`,
            body: note
              ? `Reminder: Extra ${batchName} class starts at ${formatTime12h(start)} (${minsLabel}). ${note}`
              : `Reminder: Extra ${batchName} class starts at ${formatTime12h(start)} (${minsLabel}).`,
            url: '/',
            tag: `ndf-ext-rem-${extraId}`,
          });
        }

        res.json({
          sent,
          failed,
          expired,
          matched,
          classReminders,
          holidayReminders,
          extraReminders,
          devices: totalDevices,
          errors: Array.from(errorSet).slice(0, 3),
        });
        return;
      }

      res.status(400).json({error: 'Unknown notification event type.'});
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Send push event error:', msg);
      res.status(500).json({error: `Failed to send push notification: ${msg.slice(0, 260)}`});
    }
  });

  const WEEKDAY_NAMES: Record<number, string> = {
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
    7: 'Sun',
  };

  function getGeminiClient(): GoogleGenAI | null {
    const apiKey = cleanSecretValue(process.env.GEMINI_API_KEY);
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
    return new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
  }

  function scrubPersonalTokens(text: string): string {
    return text
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email removed]')
      .replace(/(?:\+?\d[\s-]?){9,15}/g, '[number removed]')
      .trim();
  }

  function formatBatchTimingsForHelp(batchDoc: FirestoreDoc, todayIST: string): string {
    const schedulesVal = batchDoc.fields?.schedules?.arrayValue?.values ?? [];
    const candidates: Array<{from: string; slots: Array<{weekday: number; start: string; end: string}>}> = [];

    for (const schedVal of schedulesVal) {
      const sf = schedVal.mapValue?.fields;
      if (!sf) continue;
      const from = strField(sf, 'from');
      const to = strField(sf, 'to');
      if (from && from > todayIST) continue;
      if (to && to < todayIST) continue;
      const slotVals = sf.slots?.arrayValue?.values ?? [];
      const slots: Array<{weekday: number; start: string; end: string}> = [];
      for (const sv of slotVals) {
        const slotFields = sv.mapValue?.fields;
        if (!slotFields) continue;
        const wd = intField(slotFields, 'weekday');
        const start = strField(slotFields, 'start');
        const end = strField(slotFields, 'end');
        if (wd >= 1 && wd <= 7 && start && end) {
          slots.push({weekday: wd, start, end});
        }
      }
      candidates.push({from, slots});
    }

    // Fallback to the latest schedule even if dated slightly in the future
    if (candidates.length === 0 && schedulesVal.length > 0) {
      for (const schedVal of schedulesVal) {
        const sf = schedVal.mapValue?.fields;
        if (!sf) continue;
        const from = strField(sf, 'from');
        const slotVals = sf.slots?.arrayValue?.values ?? [];
        const slots: Array<{weekday: number; start: string; end: string}> = [];
        for (const sv of slotVals) {
          const slotFields = sv.mapValue?.fields;
          if (!slotFields) continue;
          const wd = intField(slotFields, 'weekday');
          const start = strField(slotFields, 'start');
          const end = strField(slotFields, 'end');
          if (wd >= 1 && wd <= 7 && start && end) {
            slots.push({weekday: wd, start, end});
          }
        }
        candidates.push({from, slots});
      }
    }

    if (candidates.length === 0) return 'Timings not listed yet';
    candidates.sort((a, b) => a.from.localeCompare(b.from));
    const latest = candidates[candidates.length - 1].slots;
    if (latest.length === 0) return 'Timings not listed yet';

    const grouped = new Map<string, number[]>();
    for (const slot of latest) {
      const key = `${formatTime12h(slot.start)}–${formatTime12h(slot.end)}`;
      const days = grouped.get(key) ?? [];
      if (!days.includes(slot.weekday)) days.push(slot.weekday);
      grouped.set(key, days);
    }
    return Array.from(grouped.entries())
      .map(([timeRange, days]) => {
        days.sort((a, b) => a - b);
        const dayStr = days.map((d) => WEEKDAY_NAMES[d] || String(d)).join(', ');
        return `${dayStr}: ${timeRange}`;
      })
      .join('; ');
  }

  // Per-user sliding window rate limiter for /api/help/chat
  const HELP_COOLDOWN_MS = 3_000;
  const HELP_SHORT_WINDOW_MS = 60_000;
  const HELP_SHORT_LIMIT = 8;
  const HELP_LONG_WINDOW_MS = 10 * 60_000;
  const HELP_LONG_LIMIT = 25;
  const helpRateBuckets = new Map<string, number[]>();

  function checkHelpRateLimit(uid: string): {ok: true} | {ok: false; retryAfterSeconds: number} {
    const now = Date.now();
    if (helpRateBuckets.size > 500) {
      for (const [key, times] of helpRateBuckets.entries()) {
        const recent = times.filter((t) => now - t < HELP_LONG_WINDOW_MS);
        if (recent.length === 0) helpRateBuckets.delete(key);
        else helpRateBuckets.set(key, recent);
      }
    }

    const prev = (helpRateBuckets.get(uid) ?? []).filter((t) => now - t < HELP_LONG_WINDOW_MS);
    if (prev.length > 0) {
      const sinceLast = now - prev[prev.length - 1];
      if (sinceLast < HELP_COOLDOWN_MS) {
        return {ok: false, retryAfterSeconds: Math.max(1, Math.ceil((HELP_COOLDOWN_MS - sinceLast) / 1000))};
      }
    }
    const shortRecent = prev.filter((t) => now - t < HELP_SHORT_WINDOW_MS);
    if (shortRecent.length >= HELP_SHORT_LIMIT) {
      const waitMs = HELP_SHORT_WINDOW_MS - (now - shortRecent[0]);
      return {ok: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000))};
    }
    if (prev.length >= HELP_LONG_LIMIT) {
      const waitMs = HELP_LONG_WINDOW_MS - (now - prev[0]);
      return {ok: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000))};
    }
    prev.push(now);
    helpRateBuckets.set(uid, prev);
    return {ok: true};
  }

  app.post('/api/help/chat', async (req: Request, res: Response) => {
    const authInfo = await verifyFirebaseIdToken(req);
    if (!authInfo) {
      res.status(401).json({error: 'Please sign in again to use Help chat.', code: 'UNAUTHORIZED'});
      return;
    }

    const rawQuestion =
      typeof (req.body as {question?: unknown})?.question === 'string'
        ? ((req.body as {question: string}).question || '').trim()
        : '';
    if (!rawQuestion) {
      res.status(400).json({error: 'Please type a question first.', code: 'BAD_REQUEST'});
      return;
    }
    if (rawQuestion.length > 400) {
      res
        .status(400)
        .json({error: 'Please keep your question under 400 characters.', code: 'BAD_REQUEST'});
      return;
    }

    const rateCheck = checkHelpRateLimit(authInfo.uid);
    if (!rateCheck.ok) {
      res.status(429).json({
        error: `Please wait ${rateCheck.retryAfterSeconds}s before sending another question.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'The Help assistant is temporarily unavailable. You can ask the owner on WhatsApp below.',
        code: 'AI_UNAVAILABLE',
      });
      return;
    }

    try {
      // Fetch public studio info + ONLY the signed-in user's own profile, students, fees, and calendar.
      // Every request uses authInfo.token so Firestore security rules enforce strict per-user access.
      const [batchDocs, rulesDoc, settingsDoc, meDoc, myStudentDocs, myFeeDocs, holidayDocs, extraDocs] =
        await Promise.all([
          fsList('batches', authInfo.token, 100).catch(() => []),
          fsGet('content/rules', authInfo.token).catch(() => null),
          fsGet('settings/app', authInfo.token).catch(() => null),
          fsGet(`users/${encodeURIComponent(authInfo.uid)}`, authInfo.token).catch(() => null),
          fsQueryByUserId('students', authInfo.uid, authInfo.token, 50).catch(() => []),
          fsQueryByUserId('fees', authInfo.uid, authInfo.token, 50).catch(() => []),
          fsList('holidays', authInfo.token, 100).catch(() => []),
          fsList('extraClasses', authInfo.token, 100).catch(() => []),
        ]);

      const nowIST = getNowIST();
      const todayIST = nowIST.date;
      const nowMins = nowIST.minutes;

      const batchById = new Map<string, FirestoreDoc>();
      for (const b of batchDocs) {
        batchById.set(docIdFromName(b.name), b);
      }

      const activeBatchLines = batchDocs
        .filter((d) => boolField(d.fields, 'active'))
        .map((d) => {
          const name = strField(d.fields, 'name') || docIdFromName(d.name);
          const className = strField(d.fields, 'className');
          const group = strField(d.fields, 'group') === 'kids' ? 'Kids' : 'Adult';
          const fee = intField(d.fields, 'fee');
          const timings = formatBatchTimingsForHelp(d, todayIST);
          return `- ${name} (${className}, ${group}) — ₹${fee}/month — ${timings}`;
        });

      const rulesText = strField(rulesDoc?.fields, 'text').slice(0, 6000);
      const lateFeePerDay = intField(settingsDoc?.fields, 'lateFeePerDay') || 100;
      const lateStartDay = intField(settingsDoc?.fields, 'lateStartDay') || 5;
      const lateEndDay = intField(settingsDoc?.fields, 'lateEndDay') || 8;
      const reminderMinutes = intField(settingsDoc?.fields, 'reminderMinutes') || 30;
      const lateDayCount = Math.max(0, lateEndDay - lateStartDay + 1);
      const maxLateFee = lateDayCount * lateFeePerDay;

      // Build signed-in user's personal snapshot (no phone/email/uid echoed to LLM)
      const userName = strField(meDoc?.fields, 'name');
      const userRole = strField(meDoc?.fields, 'role') || 'client';
      const userStatus = strField(meDoc?.fields, 'status') || 'unknown';

      const activeStudents = myStudentDocs.filter((d) => boolField(d.fields, 'active'));
      const userBatchIds = new Set<string>();
      const studentLines: string[] = [];
      let estimatedMonthlyTotal = 0;

      for (const s of activeStudents) {
        const sName = strField(s.fields, 'name') || 'Student';
        const batchIds = strArrayField(s.fields, 'batchIds');
        const batchNames: string[] = [];
        let studentMonthly = 0;
        for (const bid of batchIds) {
          userBatchIds.add(bid);
          const bd = batchById.get(bid);
          if (bd) {
            batchNames.push(strField(bd.fields, 'name') || bid);
            studentMonthly += intField(bd.fields, 'fee');
          } else {
            batchNames.push(bid);
          }
        }
        estimatedMonthlyTotal += studentMonthly;
        studentLines.push(
          `- ${sName}: ${batchNames.join(', ') || 'No batch assigned'} (₹${studentMonthly}/month)`,
        );
      }

      const holidayApplies = (hDoc: FirestoreDoc, bid: string): boolean => {
        if (boolField(hDoc.fields, 'allBatches')) return true;
        return strArrayField(hDoc.fields, 'batchIds').includes(bid);
      };

      // Upcoming classes, holidays, and extra classes over the next 14 days (IST)
      const [sy, sm, sd] = todayIST.split('-').map(Number);
      const upcomingClasses: Array<{sortKey: string; label: string}> = [];
      const upcomingHolidays: string[] = [];
      const upcomingExtras: string[] = [];

      for (let offset = 0; offset <= 14; offset += 1) {
        const dt = new Date(Date.UTC(sy, sm - 1, sd + offset));
        const dateStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
        const isToday = offset === 0;
        const dayLabel = isToday ? `Today (${formatDateLong(dateStr)})` : formatDateLong(dateStr);

        for (const h of holidayDocs) {
          if (strField(h.fields, 'date') !== dateStr) continue;
          const applies =
            userRole === 'owner' ||
            boolField(h.fields, 'allBatches') ||
            Array.from(userBatchIds).some((bid) => holidayApplies(h, bid));
          if (applies) {
            const note = strField(h.fields, 'note');
            const scope = boolField(h.fields, 'allBatches')
              ? 'All batches'
              : strArrayField(h.fields, 'batchIds')
                  .map((bid) => strField(batchById.get(bid)?.fields, 'name') || bid)
                  .join(', ');
            upcomingHolidays.push(`- ${dayLabel}: ${scope}${note ? ` — ${note}` : ''}`);
          }
        }

        for (const bid of userBatchIds) {
          const bd = batchById.get(bid);
          if (!bd || !boolField(bd.fields, 'active')) continue;
          const isHol = holidayDocs.some(
            (h) => strField(h.fields, 'date') === dateStr && holidayApplies(h, bid),
          );
          if (isHol) continue;
          const slots = getBatchSlotsForDate(bd, dateStr);
          const weekday = getWeekdayISO(dateStr);
          for (const slot of slots) {
            if (slot.weekday !== weekday) continue;
            const smMins = hhmmToMinutes(slot.start);
            if (isToday && smMins !== null && smMins <= nowMins) continue;
            upcomingClasses.push({
              sortKey: `${dateStr}T${slot.start}`,
              label: `- ${dayLabel}: ${strField(bd.fields, 'name') || bid} (${formatTime12h(slot.start)}–${formatTime12h(slot.end)})`,
            });
          }
        }

        for (const ex of extraDocs) {
          if (strField(ex.fields, 'date') !== dateStr) continue;
          const bid = strField(ex.fields, 'batchId');
          if (userRole !== 'owner' && !userBatchIds.has(bid)) continue;
          const start = strField(ex.fields, 'start');
          const end = strField(ex.fields, 'end');
          const exMins = hhmmToMinutes(start);
          if (isToday && exMins !== null && exMins <= nowMins) continue;
          const bName = strField(batchById.get(bid)?.fields, 'name') || bid;
          const note = strField(ex.fields, 'note');
          const line = `- ${dayLabel}: ${bName} (Extra class, ${formatTime12h(start)}–${formatTime12h(end)})${note ? ` — ${note}` : ''}`;
          upcomingExtras.push(line);
          if (userBatchIds.has(bid)) {
            upcomingClasses.push({sortKey: `${dateStr}T${start}`, label: line});
          }
        }
      }

      upcomingClasses.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

      // Fee records sorted newest month first
      const sortedFees = [...myFeeDocs].sort((a, b) =>
        strField(b.fields, 'month').localeCompare(strField(a.fields, 'month')),
      );
      const feeLines = sortedFees.slice(0, 6).map((f) => {
        const month = strField(f.fields, 'month');
        const monthTitle = month ? formatMonthTitle(month) : 'Unknown month';
        const status = strField(f.fields, 'status') || 'due';
        const baseAmount = intField(f.fields, 'baseAmount');
        const lateFeeOn = boolField(f.fields, 'lateFeeOn');
        const lateFeeAmount = lateFeeOn ? intField(f.fields, 'lateFeeAmount') : 0;
        const total = baseAmount + lateFeeAmount;
        const method = strField(f.fields, 'method');
        const dueDate = strField(f.fields, 'dueDate');
        return `- ${monthTitle}: ${status.toUpperCase()} — ₹${total} (base ₹${baseAmount}${lateFeeAmount > 0 ? ` + late fee ₹${lateFeeAmount}` : ''})${dueDate ? `, due ${formatDateLong(dueDate)}` : ''}${method ? `, method: ${method}` : ''}`;
      });

      const accountSnapshotLines: string[] = [
        `Today in IST: ${formatDateLong(todayIST)}, ${formatTime12h(nowIST.time)}`,
        `Signed-in user: ${userName ? userName.split(/\s+/)[0] : 'Member'} (role: ${userRole}, status: ${userStatus})`,
        `Enrolled active students (${activeStudents.length}):`,
        studentLines.length > 0 ? studentLines.join('\n') : '- None linked yet.',
        `Estimated monthly combined fee: ₹${estimatedMonthlyTotal}`,
        'Recent monthly fee bills (latest 6):',
        feeLines.length > 0 ? feeLines.join('\n') : '- No fee bills generated yet.',
        'Next upcoming classes (up to 6 over next 14 days, holidays skipped):',
        upcomingClasses.length > 0
          ? upcomingClasses.slice(0, 6).map((c) => c.label).join('\n')
          : '- No upcoming classes found in the next 14 days.',
        'Upcoming holidays affecting your batches (next 14 days):',
        upcomingHolidays.length > 0 ? upcomingHolidays.slice(0, 6).join('\n') : '- None scheduled.',
        'Upcoming extra classes (next 14 days):',
        upcomingExtras.length > 0 ? upcomingExtras.slice(0, 6).join('\n') : '- None scheduled.',
      ];

      const studioContext = [
        'APP: Neha Dance and Fitness (NDF) — mobile-friendly studio app.',
        'MAIN SCREENS & FEATURES:',
        '- Home: Shows Next class, Monthly summary (fee status), Your students (with Add to calendar), Latest notices, push notification setup, and Add to Home Screen.',
        '- Calendar tab: Shows all regular classes, studio holidays, and extra classes for your enrolled batches.',
        '- Add to calendar: Inside Home and Students, tap "Add to calendar" on a batch to download a calendar file (.ics) with a 30-minute reminder before each class.',
        '- Fees tab: Shows monthly bills (Due, Pending approval, Paid). Payments happen outside the app (UPI/bank/cash). After paying, tap "Paid online" or "Paid in cash" so the owner can approve it.',
        '- More > Students: View, add, edit, or remove students linked to your account.',
        '- More > Notices & events: See fee reminders, class/holiday/extra class alerts, approval confirmation, and studio event notices.',
        '- More > Class rules: Read and acknowledge the latest studio rules.',
        '- More > Profile: Update your name, phone number, and push notification settings.',
        '- More > Replay tour: Replays the guided spotlight tour of the app.',
        '- Corner Bot / More > Help: Ask about your classes, fees, calendar, or studio info, or message the owner on WhatsApp.',
        '- Push notifications: Turn on for 30-min class reminders so you don\'t miss out, plus approval confirmation, holidays, extra classes, fee reminders, and events. Available during registration, Waiting for approval, Home, and Profile/Settings.',
        '- Add to Home Screen: Install NDF like an app from Chrome (Android) or Share > Add to Home Screen in Safari (iPhone).',
        '',
        'FEE SCHEDULE & LATE FEE POLICY:',
        '- Monthly fees are due from the 1st to the 3rd of each month.',
        '- Automatic reminders go out on the last day of the previous month (due tomorrow), daily from the 1st to 3rd, and on the 4th warning about late fees.',
        `- Late fee: ₹${lateFeePerDay}/day from day ${lateStartDay} to day ${lateEndDay} of the month${maxLateFee > 0 ? ` (up to ₹${maxLateFee} max)` : ''} if unpaid.`,
        `- Class reminders are set for ${reminderMinutes} minutes before class.`,
        '',
        'ACTIVE BATCHES, TIMINGS & MONTHLY FEES:',
        activeBatchLines.length > 0
          ? activeBatchLines.join('\n')
          : '(No active batch list was returned — tell the user you are not sure and suggest asking the owner on WhatsApp.)',
        '',
        'CLASS RULES:',
        rulesText || '(No published class rules text was returned.)',
      ].join('\n');

      const systemInstruction = [
        'You are the handy, friendly NDF Assistant bot inside the Neha Dance and Fitness (NDF) app.',
        'STRICT RULES:',
        '1. Answer questions about NDF, studio rules/batches/fees, AND the signed-in user\'s OWN profile, students, upcoming classes, holidays, extra classes, and fee bills using ONLY the facts in YOUR ACCOUNT SNAPSHOT and STUDIO CONTEXT below.',
        '2. Use simple, warm, friendly English. Keep answers concise (2–4 sentences or short bullet points).',
        '3. NEVER invent prices, schedules, addresses, phone numbers, discounts, policies, or account details not present in the context.',
        '4. You only have read-only access to the signed-in user\'s own account. You cannot modify records, approve payments, mark bills paid, or see any other user\'s account. Point them to the right screen (Fees, Calendar, More > Students, More > Profile) when they want to take an action.',
        '5. If you are unsure, if info is missing, if a question is off-topic, or if only the owner can resolve it (like verifying a payment receipt, waiving a late fee, or approving an account), politely say so and suggest asking the owner on WhatsApp. Set cantAnswer: true.',
        '6. Never ask for passwords, OTPs, card numbers, or private personal info.',
        '',
        'YOUR ACCOUNT SNAPSHOT (signed-in user only):',
        accountSnapshotLines.join('\n'),
        '',
        'STUDIO CONTEXT:',
        studioContext,
      ].join('\n');

      const sanitizedQuestion = scrubPersonalTokens(rawQuestion);
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: sanitizedQuestion,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: {
                type: 'string',
                description:
                  'Short, friendly English answer grounded strictly in STUDIO CONTEXT.',
              },
              cantAnswer: {
                type: 'boolean',
                description:
                  'True if unsure, missing info, off-topic, or requires the studio owner directly.',
              },
            },
            required: ['answer', 'cantAnswer'],
          },
        },
        store: false,
      });

      const rawOutput = (interaction.output_text || '').trim();
      if (!rawOutput) {
        res.status(502).json({
          error: 'Could not get a reply right now. Please ask the owner on WhatsApp below.',
          code: 'AI_UNAVAILABLE',
        });
        return;
      }

      let answer = '';
      let cantAnswer = false;
      try {
        const parsed = JSON.parse(rawOutput) as {answer?: unknown; cantAnswer?: unknown};
        answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
        cantAnswer = parsed.cantAnswer === true;
      } catch {
        answer = rawOutput;
        cantAnswer = /not sure|don't know|cannot answer|ask the owner|whatsapp/i.test(rawOutput);
      }

      if (!answer) {
        res.status(502).json({
          error: 'Could not get a reply right now. Please ask the owner on WhatsApp below.',
          code: 'AI_UNAVAILABLE',
        });
        return;
      }

      res.json({answer: answer.slice(0, 1500), cantAnswer});
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      console.error('Help chat error:', msg.slice(0, 240));
      if (
        lower.includes('429') ||
        lower.includes('resource_exhausted') ||
        lower.includes('quota') ||
        lower.includes('rate limit')
      ) {
        res.status(429).json({
          error:
            'The Help assistant has reached its free limit for now. Please ask the owner on WhatsApp below.',
          code: 'AI_QUOTA',
        });
        return;
      }
      if (
        lower.includes('401') ||
        lower.includes('403') ||
        lower.includes('api_key_invalid') ||
        lower.includes('permission_denied')
      ) {
        res.status(503).json({
          error:
            'The Help assistant is temporarily unavailable. Please ask the owner on WhatsApp below.',
          code: 'AI_UNAVAILABLE',
        });
        return;
      }
      res.status(502).json({
        error: 'Could not reach the Help assistant right now. Please ask the owner on WhatsApp below.',
        code: 'AI_UNAVAILABLE',
      });
    }
  });

  // Never serve SPA HTML for unknown /api routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({error: 'API route not found.'});
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    // Vite 8 still serves /@vite/client with a WebSocket connection to port 24678
    // even when hmr/ws are disabled in middlewareMode. Serve a lightweight stub
    // preserving all 5 client exports (style injection works, no dead WebSocket).
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res
        .type('application/javascript')
        .send(
          [
            'export class ErrorOverlay extends HTMLElement {}',
            'export function createHotContext() {',
            '  return {',
            '    accept() {},',
            '    acceptExports() {},',
            '    dispose() {},',
            '    prune() {},',
            '    invalidate() {},',
            '    decline() {},',
            '    on() {},',
            '    off() {},',
            '    send() {},',
            '    data: {},',
            '  };',
            '}',
            'export function injectQuery(url) {',
            '  return url;',
            '}',
            'function findStyleEl(id) {',
            '  const els = document.querySelectorAll("style[data-vite-dev-id]");',
            '  for (let i = 0; i < els.length; i++) {',
            '    if (els[i].getAttribute("data-vite-dev-id") === id) return els[i];',
            '  }',
            '  return null;',
            '}',
            'export function updateStyle(id, content) {',
            '  let el = findStyleEl(id);',
            '  if (!el) {',
            '    el = document.createElement("style");',
            '    el.setAttribute("type", "text/css");',
            '    el.setAttribute("data-vite-dev-id", id);',
            '    document.head.appendChild(el);',
            '  }',
            '  el.textContent = content;',
            '}',
            'export function removeStyle(id) {',
            '  const el = findStyleEl(id);',
            '  if (el) el.remove();',
            '}',
          ].join('\n')
        );
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`NDF server listening on http://0.0.0.0:${port}`);
  });
}

void createServer();
