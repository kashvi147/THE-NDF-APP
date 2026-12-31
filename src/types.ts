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
  createdAt: Timestamp | null;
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
}

export type ClientTab = 'home' | 'calendar' | 'fees' | 'more';
export type ClientMoreView = 'menu' | 'students' | 'rules' | 'profile';

export type OwnerTab = 'home' | 'approvals' | 'students' | 'more';
export type OwnerMoreView = 'menu' | 'batches' | 'holidays' | 'fees' | 'rules';
