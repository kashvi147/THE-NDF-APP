import type {Timestamp} from 'firebase/firestore';

export type UserRole = 'client' | 'owner';
export type UserStatus = 'pending' | 'approved' | 'rejected';
export type Relation = 'me' | 'mother' | 'father' | 'uncle' | 'aunt' | 'other';
export type BatchGroup = 'adult' | 'kids';

export interface UserProfile {
  uid: string;
  name: string;
  countryCode?: string;
  phone: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  guardianConsent: boolean;
  termsVersion: number;
  termsAcceptedAt: Timestamp | null;
  rulesVersionAccepted?: number | null;
  welcomeShown?: boolean;
  approvedGreetingShown?: boolean;
  rejectionReason?: string | null;
  needsInfo?: boolean;
  claimedInviteKey?: string;
  claimedStudentId?: string;
  createdAt: Timestamp | null;
}

export interface StudentRecord {
  id: string;
  userId: string;
  name: string;
  relation: Relation;
  birthday: string;
  batchIds: string[];
  active: boolean;
  standalone?: boolean;
  contactName?: string;
  contactCountryCode?: string;
  contactPhone?: string;
  contactEmail?: string;
  invitePhoneKey?: string;
  createdAt: Timestamp | null;
}

export interface InviteRecord {
  phoneKey: string;
  studentIds: string[];
  updatedAt: Timestamp | null;
}

export interface BatchSlot {
  weekday: number;
  start: string;
  end: string;
}

export interface BatchSchedule {
  from: string;
  to: string | null;
  slots: BatchSlot[];
}

export interface BatchRecord {
  id: string;
  name: string;
  className: string;
  group: BatchGroup;
  fee: number;
  schedules: BatchSchedule[];
  active: boolean;
}

export interface ContentDoc {
  id: 'rules' | 'terms';
  text: string;
  version: number;
  updatedAt: Timestamp | null;
}

export interface AppSettings {
  lateFeePerDay: number;
  lateStartDay: number;
  lateEndDay: number;
  reminderMinutes: number;
  ownerWhatsApp?: string;
}

export interface HolidayRecord {
  id: string;
  date: string;
  allBatches: boolean;
  batchIds: string[];
  note?: string;
  createdAt: Timestamp | null;
}

export interface ExtraClassRecord {
  id: string;
  batchId: string;
  date: string;
  start: string;
  end: string;
  note?: string;
  createdAt: Timestamp | null;
}

export type CalendarSessionKind = 'regular' | 'holiday' | 'extra';

export interface CalendarSession {
  key: string;
  kind: CalendarSessionKind;
  date: string;
  batchId: string;
  batchName: string;
  start: string;
  end: string;
  isHeld: boolean;
  isOverflowExtra?: boolean;
  classNumber?: number;
  note?: string;
  sourceId?: string;
}

export interface CalendarDayData {
  date: string;
  sessions: CalendarSession[];
  heldCount: number;
  upcomingCount: number;
  holidayCount: number;
  extraCount: number;
}

export interface CalendarMonthSummary {
  month: string;
  days: Map<string, CalendarDayData>;
  heldCount: number;
  upcomingCount: number;
  holidayCount: number;
  extraCount: number;
  extraHeldCount: number;
  extraUpcomingCount: number;
  overflowExtraCount: number;
  overflowExtraHeldCount: number;
  extraDates: string[];
  totalPlannedCount: number;
  totalAllHeldCount: number;
  totalAllPlannedCount: number;
  daysPerWeek: number | null;
  monthlyLimit: number | null;
}

export type AnnouncementStatus = 'scheduled' | 'cancelled';

export interface AnnouncementRecord {
  id: string;
  title: string;
  message: string;
  allBatches: boolean;
  batchIds: string[];
  scheduledDate: string;
  scheduledTime: string;
  scheduledAt: string;
  status: AnnouncementStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type FeeStatus = 'due' | 'pending' | 'paid';
export type FeeMethod = 'online' | 'cash';

export interface FeeItem {
  studentId: string;
  studentName: string;
  batchId: string;
  batchName: string;
  amount: number;
}

export interface FeeRecord {
  id: string;
  userId: string;
  month: string;
  items: FeeItem[];
  baseAmount: number;
  dueDate: string;
  status: FeeStatus;
  method?: FeeMethod | null;
  paidTappedAt?: Timestamp | null;
  approvedAt?: Timestamp | null;
  rejectedAt?: Timestamp | null;
  lateFeeOn: boolean;
  lateFeeAmount: number;
}

export type NotificationType =
  | 'class'
  | 'holiday'
  | 'extra'
  | 'fee'
  | 'late'
  | 'approval'
  | 'rules';

export interface NotificationRecord {
  id: string;
  userId: string;
  type: NotificationType;
  message: string;
  read: boolean;
  createdAt: Timestamp | null;
}

export type ClientTab = 'home' | 'calendar' | 'fees' | 'more';
export type ClientMoreView = 'menu' | 'students' | 'notices' | 'rules' | 'help' | 'profile';

export type OwnerTab = 'home' | 'approvals' | 'students' | 'more';
export type OwnerMoreView =
  | 'menu'
  | 'batches'
  | 'holidays'
  | 'notifications'
  | 'fees'
  | 'rules'
  | 'settings';
