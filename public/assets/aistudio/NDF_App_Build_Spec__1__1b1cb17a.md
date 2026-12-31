# NDF App: Build Specification

App for **Neha Dance and Fitness (NDF)**: class timetable, class calendar, fees, reminders and registration.

## 1. Instructions for the AI builder

- Build a mobile-first web app (PWA) that can be added to the home screen on Android and iPhone.
- Use Firebase: Authentication, Firestore, Cloud Messaging, and Cloud Functions for timed jobs.
- Keep it simple: large buttons, plain English, few screens.
- All dates and times use India time (Asia/Kolkata). Money is in rupees.
- Build one stage at a time (section 10). Stop after each stage so it can be tested.
- Use made-up data while building. Do not invent rules; ask when something is unclear.

## 2. Users

| Role | Who | Can do |
|---|---|---|
| Client | Parent, relative, or the student | Register, manage their students, view calendar and rules, mark fee as paid, get reminders |
| Owner (admin) | NDF | Manage students, batches, holidays, extra classes, rules and fees; approve requests |

One client account can hold several students. A client sees only their own records.

## 3. Registration

1. Sign up (phone number or Google sign-in).
2. Enter details:

| Field | Rule |
|---|---|
| Your name | Required |
| Phone number | Required |
| Student name | Required |
| Relation | Me, Mother, Father, Uncle, Aunt, Other. Set to **Me** automatically when both names match |
| Student birthday | Date picker |
| Age | Calculated from birthday; not typed |
| Classes and batches | One or more |

3. Accept the **Terms and Conditions** (required). Text: TO BE PROVIDED. A parent or guardian gives consent for a child. Save the version accepted and the time.
4. Owner approves the registration.
5. Show the **Class Rules** and an "I have read these" button.
6. Guide the user to add the app to the home screen, then ask for notification permission.

## 4. Students (Add account)

- Client and owner can add a student: name, relation, birthday, classes and batches.
- Both can add or change classes and batches for an existing student.
- Removing a student hides them but keeps fee history.

## 5. Batches and class calendar

- Each batch has: name, class name, monthly fee, start date, and a list of slots (weekday, start time, end time). One batch can have different times on different days.
- Load these batches as starting data; the owner can edit them.

| # | Batch | Days and time | Monthly fee |
|---|---|---|---|
| 1 | Adult Yoga (7 AM) | Mon-Fri, 7:00-8:00 AM | Rs 1800 |
| 2 | Adult Zumba (8 AM) | Mon-Fri, 8:00-9:00 AM | Rs 1800 |
| 3 | Adult Yoga (10 AM) | Mon-Fri, 10:00-11:00 AM | Rs 1800 |
| 4 | Adult Yoga (11 AM) | Mon-Fri, 11:00 AM-12:00 PM | Rs 1800 |
| 5 | Kids Yoga (5 PM) | Mon, Wed, Fri, 5:00-6:00 PM | Rs 1200 |
| 6 | Kids Yoga (6 PM) | Mon, Wed, Fri, 6:00-7:00 PM | Rs 1200 |
| 7 | Kids Dance (7 PM, MWF) | Mon, Wed, Fri, 7:00-8:00 PM (days to be confirmed) | Rs 1000 |
| 8 | Kids Yoga (Tue-Thu-Sun) | Tue, Thu 4:50-5:50 PM; Sun 10:00-11:00 AM | Rs 1200 |
| 9 | Kids Dance (5:50 PM) | Tue, Thu 5:50-6:50 PM; Sat 11:00 AM-12:00 PM | Rs 1000 |
| 10 | Kids Dance (7 PM, TT) | Tue, Thu 7:00-8:00 PM; Sat 10:00-11:00 AM | Rs 1000 |

- The calendar marks a class as **taken automatically** once its end time passes on its batch day. The owner never marks classes one by one.
- **Holiday:** owner picks a date (all batches, or selected batches). Those classes show as Holiday and are not counted. A holiday added later also replaces "taken".
- **Extra class:** owner adds date, time and batch. It is counted once it ends.
- Changing a batch timetable applies from a chosen date and never changes past months.
- Clients see their students' batches: classes taken and holidays, for this month and earlier months.
- This records classes held by NDF, not student attendance.

## 6. Fees

### Status
`Due` -> client taps **Paid online** or **Paid in cash** -> `Waiting for approval` -> owner approves -> `Paid`

- No screenshot, picture or message is uploaded.
- If the owner rejects the request, the status returns to `Due`.
- Only the owner can set `Paid`.

### Dates
| Date | What happens |
|---|---|
| 30th to 3rd | Daily fee reminder to clients whose status is Due. In February, start on the last day of the month |
| Up to and including 3rd | A tap on Paid counts as on time, even if the owner approves later |
| 4th | No late fee |
| 5th to 8th | Owner may apply a late fee to unpaid clients |
| After 8th | Late fee reminders and daily charges stop. The unpaid amount stays on record |

### Late fee
- Rs 100 per day, per client account.
- Applied **only when the owner switches it on** for a client. Nothing is applied automatically.
- Once on, it counts each day from the 5th and sends a daily reminder, up to the 8th (maximum Rs 400).
- The owner can switch it off or waive it at any time.
- Never apply it if the client tapped Paid by the 3rd and the request is waiting for approval.
- Keep these values as owner settings: amount per day, start date, end date.

### Assumptions to confirm
- Reminders starting on the 30th are for the coming month's fee.
- A client's fee is the total of the batch fees of all their students.

## 7. Reminders and permissions

| Reminder | When |
|---|---|
| Class | 30 minutes before each class |
| Holiday | When the owner adds it, and "No class today" 30 minutes before the usual time |
| Extra class | When the owner adds it, and 30 minutes before |
| Fee due | Daily, 30th to 3rd |
| Late fee | Daily until the 8th, only if the owner applied it |

- One account gets reminders for all its students, naming each student.
- **Permission needed:** notifications. Explain why before asking. On iPhone it works only after the app is added to the home screen.
- Do not ask for camera, photos, location or contacts.
- If notifications are off, show the same messages inside the app.

## 8. Screens

**Client:** Home (next classes, fee status, notices), Calendar, Fees (status and history), Students, Rules, Profile.

**Owner:** Dashboard (today's batches, approval requests, unpaid clients), Students and clients, Batches, Holidays and extra classes, Fees, Rules and terms (editable), Settings.

When the owner updates the rules, save a new version and notify clients.

## 9. Data and security

| Collection | Main fields |
|---|---|
| users | name, phone, role, approved, notificationTokens, termsVersion, termsAcceptedAt |
| students | userId, name, relation, birthday, batchIds, active |
| batches | name, className, slots (weekday, startTime, endTime), fee, effectiveFrom, effectiveTo |
| holidays | date, batchIds or all, note |
| extraClasses | date, startTime, endTime, batchId |
| fees | userId, month, amount, status, method, paidTappedAt, approvedAt, lateFeeOn, lateFeeAmount |
| documents | type (rules or terms), text, version, updatedAt |
| settings | lateFeePerDay, lateStartDay, lateEndDay, reminderMinutes |

Security rules:
- Clients read and edit only their own profile and students.
- Clients may change a fee only from Due to Waiting for approval. The server records the time.
- Clients cannot set role, approval, amounts or late fees.
- Only the owner edits batches, holidays, rules and settings.

Timed reminders need scheduled Cloud Functions, which require Firebase's pay-as-you-go (Blaze) plan with a billing account. Set a budget alert. Build stages 1 to 4 first on the free plan.

## 10. Build stages

| Stage | Build | Test before moving on |
|---|---|---|
| 1 | Sign-in, registration, terms, students, owner approval, rules tab | One client cannot see another's data |
| 2 | Batches, holidays, extra classes, automatic calendar | A Mon/Wed/Fri batch with one holiday shows the right count |
| 3 | Fee status, Paid buttons, owner approval | A client cannot mark themselves Paid |
| 4 | Late fee | Tap on the 3rd: no late fee. Owner applies on the 5th: Rs 100. By the 8th: Rs 400, then stops |
| 5 | Notifications and add to home screen | Test on a real Android phone and an iPhone |

## 11. Still to be provided
- Terms and Conditions text.
- Class Rules text.
- Confirmation of the days for Kids Dance batch 7.
