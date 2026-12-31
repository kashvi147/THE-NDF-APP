# Technical Requirements Document: NDF App

**Date:** 30 December 2026
**Status:** Draft
Read with **NDF App PRD.md**, which defines the features and batch list. **NDF App Backend Schema.md** gives the full field list and takes priority for data.

## 1. Architecture
| Layer | Choice |
|---|---|
| Front end | React, TypeScript, Vite; mobile-first PWA |
| Sign-in | Firebase Authentication, Google sign-in (phone number is stored as a form field) |
| Database | Cloud Firestore |
| Server logic | Cloud Functions (scheduled and database-triggered) |
| Push | Firebase Cloud Messaging (web push) |
| Hosting | HTTPS hosting from Google AI Studio or Firebase |

No payment gateway and no file storage.

SMS one-time passwords need a linked billing account, so they are not used in this version.

## 2. PWA requirements
- `manifest.webmanifest`: name "Neha Dance and Fitness", short_name "NDF", start_url "/", scope "/", display "standalone", theme and background colours, icons 192x192 and 512x512 plus a maskable icon.
- iOS: include `apple-touch-icon` (180x180).
- Service worker: caches the app shell and handles push messages. Do not cache private data in it.
- Android: capture `beforeinstallprompt` and show an **Add to Home Screen** button.
- iPhone: show Share -> Add to Home Screen instructions.
- Detect installed mode with `display-mode: standalone` and hide the install option.
- iPhone web push needs iOS 16.4 or later, an installed app, and a permission request triggered by a button tap.

## 3. Roles and access
- Roles: `client`, `owner`.
- New users are `client` with status `pending`.
- The owner role is set by hand in the Firebase console, never from the app.
- Pending users see only a "Waiting for approval" screen and their own registration.

## 4. Data model
| Path | Fields |
|---|---|
| users/{uid} | name, phone, role, status, termsVersion, termsAcceptedAt, rulesVersionAccepted |
| users/{uid}/devices/{id} | fcmToken, platform, updatedAt |
| students/{id} | userId, name, relation, birthday, batchIds, active |
| batches/{id} | name, className, group, fee, schedules [{from, to, slots}], active |
| holidays/{id} | date, batchIds or "all", note |
| extraClasses/{id} | batchId, date, start, end |
| fees/{uid_YYYY-MM} | userId, month, baseAmount, status, method, paidTappedAt, approvedAt, lateFeeOn, lateFeeAmount |
| content/{rules or terms} | text, version, updatedAt |
| settings/app | lateFeePerDay=100, lateStartDay=5, lateEndDay=8, reminderMinutes=30 |
| notifications/{id} | userId, type, message, createdAt, read, dedupeKey |

Dates are `YYYY-MM-DD`, times are 24-hour `HH:mm`, time zone is Asia/Kolkata. Server timestamps are used for taps and approvals.

## 5. Business logic

### 5.1 Calendar
Calculate sessions, do not store one per day:
`sessions(month) = batch slots within effective dates - holidays + extra classes`
A session is **held** once its end time has passed. When a timetable changes, close the current schedule (`to`) and append a new one; the batch ID stays the same.

### 5.2 Fee records
- `baseAmount` = sum of batch fees of all active students on the account, saved when the record is created.
- One record per account per month. Until scheduled functions are added, the owner creates them with a **Generate fees** button that cannot create duplicates.
- Later class changes do not alter an existing record unless the owner edits it.

### 5.3 Fee states
| From | To | By |
|---|---|---|
| due | pending | Client taps Paid online or Paid in cash |
| pending | paid | Owner approves |
| pending | due | Owner rejects |

### 5.4 Late fee
- Applies only if the owner sets `lateFeeOn`.
- Days charged = each day from the 5th up to the earliest of: today, the 8th, or the date Paid was tapped (inclusive).
- Amount = days x 100. Maximum 400.
- A record tapped on or before the 3rd and awaiting approval can never get a late fee.
- If the owner waives it, amount = 0.

## 6. Scheduled jobs
| Job | Runs | Action |
|---|---|---|
| Class reminders | Every 5 minutes | Notify for sessions starting in about 30 minutes, including "No class today" for holidays |
| Fee records | On the 30th, or last day of February | Create next month's records |
| Fee reminders | Daily, 30th to 3rd | Notify accounts with status due |
| Late fee | Daily, 5th to 8th | Update amounts and notify where lateFeeOn |

- Holiday and extra class notices are sent by database triggers.
- Each message has a `dedupeKey` so it is never sent twice.
- Remove device tokens that FCM reports as invalid.
- Also save each message in `notifications` for the in-app list.

## 7. Security rules
- Deny by default.
- Clients read their own user, students, fees and notifications only.
- Signed-in users may read batches, holidays, extra classes, rules and terms.
- A client may change a fee only from `due` to `pending`, setting only `method` and `paidTappedAt` (must equal server time).
- Clients cannot write role, status, amounts, late fee fields or settings.
- Only the owner writes batches, holidays, extra classes, content and settings.
- Keep secret keys on the server only.

## 8. Non-functional requirements
- First screen loads within about 3 seconds on a 4G phone.
- Works in current Chrome (Android) and Safari (iPhone).
- Readable text, large touch targets, clear loading and error messages.
- Show a clear message when offline; do not allow Paid taps offline.
- Set a billing budget alert. Export the database regularly once real data exists.

## 9. Build order and acceptance tests
| Stage | Build | Must pass | Plan needed |
|---|---|---|---|
| 1 | Sign-in, registration, approval, students, rules, installable PWA | A client cannot read another client's data | Free |
| 2 | Batches, holidays, extra classes, calendar | A holiday removes that class from the count | Free |
| 3 | Fees and approval | A client cannot set status to paid | Free |
| 4 | Late fee | Tap on the 3rd: none. Unpaid through the 8th with late fee on: Rs 400 | Free |
| 5 | Scheduled jobs and notifications | One message per event, on real Android and iPhone | Blaze (billing account) |

## 10. Environments
Use one Firebase project for testing with made-up data and a separate one for real clients.
