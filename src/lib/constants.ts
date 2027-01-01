import type {AppSettings, BatchRecord, Relation} from '../types';

export interface CountryCodeOption {
  code: string;
  label: string;
  flag: string;
  exactLength?: number;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  {code: '+91', label: 'India (+91)', flag: 'IN', exactLength: 10},
  {code: '+1', label: 'US / Canada (+1)', flag: 'US'},
  {code: '+44', label: 'United Kingdom (+44)', flag: 'GB'},
  {code: '+61', label: 'Australia (+61)', flag: 'AU'},
  {code: '+971', label: 'UAE (+971)', flag: 'AE'},
  {code: '+65', label: 'Singapore (+65)', flag: 'SG'},
  {code: '+60', label: 'Malaysia (+60)', flag: 'MY'},
  {code: '+49', label: 'Germany (+49)', flag: 'DE'},
  {code: '+33', label: 'France (+33)', flag: 'FR'},
  {code: '+81', label: 'Japan (+81)', flag: 'JP'},
  {code: '+977', label: 'Nepal (+977)', flag: 'NP'},
  {code: '+94', label: 'Sri Lanka (+94)', flag: 'LK'},
  {code: '+880', label: 'Bangladesh (+880)', flag: 'BD'},
  {code: '+92', label: 'Pakistan (+92)', flag: 'PK'},
];

export const RELATION_OPTIONS: {value: Relation; label: string; hint: string}[] = [
  {value: 'me', label: 'Myself (Me)', hint: 'I am the student'},
  {value: 'mother', label: 'Mother', hint: 'Student is my mother'},
  {value: 'father', label: 'Father', hint: 'Student is my father'},
  {value: 'uncle', label: 'Uncle', hint: 'Student is my uncle'},
  {value: 'aunt', label: 'Aunt', hint: 'Student is my aunt'},
  {value: 'other', label: 'Other', hint: 'Child, spouse, sibling, or relative'},
];

export const WEEKDAY_SHORT: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

export const DEFAULT_SETTINGS: AppSettings = {
  lateFeePerDay: 100,
  lateStartDay: 5,
  lateEndDay: 8,
  reminderMinutes: 30,
  ownerWhatsApp: '',
};

export const DEFAULT_TEST_LAUNCH_DATE = '2026-12-01';

export const CLASS_NAME_OPTIONS = ['Yoga', 'Zumba', 'Dance'] as const;

export const DEFAULT_TERMS_TEXT = `Welcome to Neha Dance and Fitness (NDF).

Please note: This is placeholder Terms and Conditions text for Stage 1 testing. The studio owner can replace it at any time from More > Rules and Terms.

1. Registration & Account
- One account may enroll one or more students.
- Accurate contact details help us reach you for class updates and fee reminders.

2. Minor Students
- When enrolling a student under 18 years of age, the registering parent or legal guardian gives consent for participation.

3. Classes & Fees
- Monthly fees are due by the 3rd of each month. Payments happen outside the app and are confirmed by NDF.
- Studio holidays and extra classes are managed by NDF and reflected in the calendar.

4. Respect & Safety
- Please follow studio instructions and inform your instructor of any health concerns before joining a class.`;

export const DEFAULT_RULES_TEXT = `Neha Dance and Fitness — Class Rules

Please note: This is placeholder Class Rules text for Stage 1 testing. The studio owner can update these rules at any time from More > Rules and Terms.

1. Arrival & Punctuality
- Please join or arrive 5 minutes before your batch starts so we can begin on time.

2. Attire & Comfort
- Wear comfortable workout or dance attire and bring a water bottle and small towel.

3. Holidays & Extra Classes
- Declared holidays are not counted as classes held. Any extra class added by NDF will be announced in advance.

4. Communication
- Please keep your phone number up to date in your Profile for class and fee notices.

5. Fees
- Monthly fees should be paid by the 3rd of the month. After paying, tap Paid online or Paid in cash inside the Fees tab once available.`;

export function buildStartingBatches(launchDate: string): BatchRecord[] {
  // Helper returned as array with ids
  return [
    {
      id: 'ay07',
      name: 'Adult Yoga (7 AM)',
      className: 'Yoga',
      group: 'adult',
      fee: 1800,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [1, 2, 3, 4, 5].map((weekday) => ({weekday, start: '07:00', end: '08:00'})),
        },
      ],
    },
    {
      id: 'az08',
      name: 'Adult Zumba (8 AM)',
      className: 'Zumba',
      group: 'adult',
      fee: 1800,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [1, 2, 3, 4, 5].map((weekday) => ({weekday, start: '08:00', end: '09:00'})),
        },
      ],
    },
    {
      id: 'ay10',
      name: 'Adult Yoga (10 AM)',
      className: 'Yoga',
      group: 'adult',
      fee: 1800,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [1, 2, 3, 4, 5].map((weekday) => ({weekday, start: '10:00', end: '11:00'})),
        },
      ],
    },
    {
      id: 'ay11',
      name: 'Adult Yoga (11 AM)',
      className: 'Yoga',
      group: 'adult',
      fee: 1800,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [1, 2, 3, 4, 5].map((weekday) => ({weekday, start: '11:00', end: '12:00'})),
        },
      ],
    },
    {
      id: 'ky17',
      name: 'Kids Yoga (5 PM)',
      className: 'Yoga',
      group: 'kids',
      fee: 1200,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [1, 3, 5].map((weekday) => ({weekday, start: '17:00', end: '18:00'})),
        },
      ],
    },
    {
      id: 'ky18',
      name: 'Kids Yoga (6 PM)',
      className: 'Yoga',
      group: 'kids',
      fee: 1200,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [1, 3, 5].map((weekday) => ({weekday, start: '18:00', end: '19:00'})),
        },
      ],
    },
    {
      id: 'kd19',
      name: 'Kids Dance (7 PM, MWF)',
      className: 'Dance',
      group: 'kids',
      fee: 1000,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [1, 3, 5].map((weekday) => ({weekday, start: '19:00', end: '20:00'})),
        },
      ],
    },
    {
      id: 'kytts',
      name: 'Kids Yoga (Tue-Thu-Sun)',
      className: 'Yoga',
      group: 'kids',
      fee: 1200,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [
            {weekday: 2, start: '16:50', end: '17:50'},
            {weekday: 4, start: '16:50', end: '17:50'},
            {weekday: 7, start: '10:00', end: '11:00'},
          ],
        },
      ],
    },
    {
      id: 'kd1750',
      name: 'Kids Dance (5:50 PM)',
      className: 'Dance',
      group: 'kids',
      fee: 1000,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [
            {weekday: 2, start: '17:50', end: '18:50'},
            {weekday: 4, start: '17:50', end: '18:50'},
            {weekday: 6, start: '11:00', end: '12:00'},
          ],
        },
      ],
    },
    {
      id: 'kd19tt',
      name: 'Kids Dance (7 PM, TT)',
      className: 'Dance',
      group: 'kids',
      fee: 1000,
      active: true,
      schedules: [
        {
          from: launchDate,
          to: null,
          slots: [
            {weekday: 2, start: '19:00', end: '20:00'},
            {weekday: 4, start: '19:00', end: '20:00'},
            {weekday: 6, start: '10:00', end: '11:00'},
          ],
        },
      ],
    },
  ] as BatchRecord[];
}
