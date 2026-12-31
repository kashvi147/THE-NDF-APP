# Product Requirements Document: NDF App

**Product:** Neha Dance and Fitness (NDF) app
**Date:** 30 December 2026
**Status:** Draft

## 1. Summary
A mobile-first **web app** that the user can add to the phone's home screen and open like an app. It gives NDF and its clients one place for registration, batches, classes held, holidays, fees, reminders and class rules. It is not published on the Play Store or App Store in this version.

## 2. Problem
NDF runs 10 batches across the week. The owner and clients need clarity on which classes were held, when holidays fall, who has paid, and when the next class is, without extra daily work for the owner.

## 3. Goals
- The owner does not mark classes one by one.
- Clients can see classes held, holidays and fee status for themselves.
- Fee and class reminders go out on time.
- It is simple enough to use without training.

## 4. Users
| User | Description | Main needs |
|---|---|---|
| Client | Parent, relative, or the student | Register, see classes and holidays, mark fee paid, get reminders |
| Owner (admin) | NDF | Manage students and batches, record holidays, approve payments |

One client account can hold several students.

## 5. Add to home screen
| ID | Requirement |
|---|---|
| H1 | The app has a name (NDF), an icon and a web app manifest, and opens full screen from the home screen |
| H2 | On Android, show an **Add to Home Screen** button that opens the install prompt |
| H3 | On iPhone, show steps: open in Safari, tap Share, tap Add to Home Screen |
| H4 | Offer this after registration and keep it available in Profile |
| H5 | Hide the option when the app is already opened from the home screen |
| H6 | The app still works in the browser if the user does not add it |

## 6. Features

### 6.1 Registration
| ID | Requirement |
|---|---|
| R1 | Sign in with Google; phone number is collected in the form |
| R2 | Collect: your name, phone number, student name, relation, birthday, classes and batches (one or more) |
| R3 | Relation options: Me, Mother, Father, Uncle, Aunt, Other. Select Me automatically when both names match |
| R4 | Calculate age from the birthday |
| R5 | User must accept the Terms and Conditions; a parent or guardian consents for a child |
| R6 | Owner approves each registration |
| R7 | After approval, show the class rules for the user to acknowledge |

### 6.2 Students
| ID | Requirement |
|---|---|
| S1 | Client or owner can add a student |
| S2 | Client or owner can change or add a student's classes and batches |
| S3 | Client or owner can remove a student; fee history is kept |

### 6.3 Batches and class calendar
| ID | Requirement |
|---|---|
| C1 | Owner creates and edits batches: class, monthly fee, and one or more day and time slots |
| C2 | A class is marked held automatically after its end time on its batch day |
| C3 | Owner can mark a holiday for all or selected batches; it is not counted as a class |
| C4 | Owner can add an extra class; it is counted once held |
| C5 | Clients see classes held and holidays for the current and earlier months |
| C6 | Timetable changes do not alter past months |

The calendar shows classes held by NDF, not student attendance.

#### Current batches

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

### 6.4 Fees
| ID | Requirement |
|---|---|
| F1 | Fee reminders run daily from the 30th to the 3rd (in February, from the last day) |
| F2 | Client taps **Paid online** or **Paid in cash**. No screenshot or message is uploaded |
| F3 | The request shows as Waiting for approval; the owner approves or rejects it |
| F4 | A tap on or before the 3rd counts as on time, even if approved later |
| F5 | The owner can switch on a late fee for an unpaid client from the 5th |
| F6 | Late fee is Rs 100 per day with daily reminders, up to the 8th (maximum Rs 400) |
| F7 | After the 8th, charges and reminders stop; the unpaid amount stays on record |
| F8 | Owner can remove or waive a late fee |

Payments happen outside the app. The app only records them.

### 6.5 Reminders
| ID | Requirement |
|---|---|
| N1 | Class reminder 30 minutes before each class |
| N2 | Holiday notice when added, and "No class today" 30 minutes before the usual time |
| N3 | Extra class notice when added, and a reminder 30 minutes before |
| N4 | One login gets reminders for all its students, naming each |
| N5 | Ask only for notification permission, after explaining why |
| N6 | Show the same messages inside the app if notifications are off |

On iPhone, notifications work only after the app is added to the home screen.

### 6.6 Class rules and terms
| ID | Requirement |
|---|---|
| T1 | A Rules tab is always available |
| T2 | Owner can edit the rules and terms at any time |
| T3 | Clients are told when the rules change |

## 7. Screens
**Client:** Sign in, Registration, Home, Calendar, Fees, Students, Rules, Profile.
**Owner:** Dashboard, Approvals, Students and clients, Batches, Holidays and extra classes, Fees, Rules and terms.

## 8. Main flows
1. **Join:** sign in, enter details, accept terms, owner approves, read rules, add to home screen, allow notifications.
2. **Fee:** reminder, client pays outside the app, taps Paid, owner approves, status shows Paid.
3. **Holiday:** owner picks date and batches, calendar updates, clients are notified.

## 9. Quality requirements
- Works on common Android and iPhone screen sizes.
- Large buttons and plain English.
- Clients can see only their own records; only the owner can mark a fee Paid.
- India time and rupees throughout.

## 10. Not in this version
Store publishing, in-app payments, payment proof uploads, student attendance, online live classes.

## 11. Release stages
1. Registration, students, approval, terms and rules.
2. Batches, holidays, extra classes and calendar.
3. Fees and owner approval.
4. Late fee.
5. Add to home screen and notifications.

## 12. Open items
| Item | Current assumption |
|---|---|
| Who applies the late fee? | Owner only, not automatic |
| Late fee per account or per student? | Per account |
| Fee reminded from the 30th | For the coming month |
| Terms and Conditions text | To be provided |
| Class rules text | To be provided |
| Days for Kids Dance batch 7 | Mon, Wed, Fri |
