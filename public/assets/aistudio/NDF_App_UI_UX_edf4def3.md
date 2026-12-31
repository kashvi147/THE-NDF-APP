# UI/UX Design Document: NDF App

**Date:** 30 December 2026
**Theme:** Soft Plum (recommended option)
Read with **NDF App PRD.md** and **NDF App TRD.md**.

## 1. Design principles
1. **Calm:** plenty of space, soft colours, no clutter.
2. **Obvious:** every main feature is one tap from the bottom bar.
3. **One main action per screen.**
4. **Friendly:** warm, plain words.

## 2. Logo and icon
- Use the supplied NDF monogram. Never stretch, redraw or add effects.
- Inside the app: white logo on plum; plum logo on light backgrounds.
- App icon: white logo centred on black (#000000). Use the supplied icon files.
- Keep clear space around the logo of at least a quarter of its height.

## 3. Colours
| Use | Colour |
|---|---|
| Primary (buttons, welcome screen, icon) | #4B3A5A |
| Background | #FAF8F6 |
| Card | #FFFFFF |
| Soft highlight | #EFE9F1 |
| Gold accent (small details only, never text) | #C9A27E |
| Main text | #26232B |
| Secondary text | #6F6A74 |

| Status | Background | Text |
|---|---|---|
| Paid | #E5F2E9 | #1F6B41 |
| Due | #FBF0D9 | #7A5200 |
| Waiting for approval | #E8EBF7 | #35447A |
| Late | #FBE6E3 | #9B2C22 |

Always show the status word, not colour alone. Light theme only in this version.

## 4. Type, shape and spacing
- Font: **Manrope** (Google Fonts), weights 400, 600, 700.
- Sizes: screen title 22-24, card title 17, body 15, small 12-13.
- Corners: cards 18px, buttons 14px, status pills fully round.
- Spacing in steps of 8px; screen side margin 20px.
- Buttons at least 48px tall. Very light or no shadows.

## 5. Voice
Warm, short, encouraging. Use the person's first name. Little or no exclamation marks except for welcomes.

| Moment | Text |
|---|---|
| Registration sent | "Welcome to the NDF family, {name}! We are so happy you are here. Your first step is already done." |
| Waiting | "We will let you know as soon as your registration is approved." |
| Approved | "You're in, {name}. See you in class." |
| Fee due | "A gentle reminder: your fee of Rs {amount} is due by the 3rd." |
| Request sent | "Thank you. We'll confirm your payment soon." |
| Paid | "All done. Thank you, {name}." |
| Late | "Your fee is pending. A late fee of Rs {amount} has been added." |
| Holiday | "No class today. Enjoy your break." |
| Class reminder | "{student}'s {class} starts in 30 minutes." |
| Empty screen | "Nothing here yet." |
| Error | "Something went wrong. Please try again." |

## 6. Welcome moment
- Shown right after registration is submitted, full screen on plum.
- Logo fades in, a short gold line draws, then the message. About 1 second in total.
- A second small greeting appears the first time the user opens the app after approval.
- Each shows once. Skip animation if the phone has "reduce motion" on.

## 7. Navigation
**Client bottom bar:** Home, Calendar, Fees, More (Students, Class rules, Profile, Add to Home Screen).

**Owner bottom bar:** Home, Approvals (with count), Students, More (Batches, Holidays and extra classes, Fees, Rules and terms).

On the owner's Home, show two large buttons: **Mark holiday** and **Add extra class**.

## 8. Screens
| Screen | Content, top to bottom |
|---|---|
| Sign in | Logo, one line, Continue with Google |
| Registration | 3 short steps with progress: You, Student, Classes and terms |
| Client Home | Greeting, next class, fee card, latest notice |
| Calendar | Month view, student filter only if more than one; dot = class held, ring = holiday, diamond = extra; tap a day for details |
| Fees | Current amount and status, Paid online, Paid in cash, history |
| Students | One card per student with classes; Add student |
| Rules | Plain readable text with last updated date |
| Owner Home | Today's batches, pending approvals, unpaid count, two quick buttons |
| Approvals | New registrations and payment requests, Approve or Reject |

## 9. Interaction rules
- Registration: one column, labels above fields, keep entries when going back.
- Age appears automatically under the birthday.
- Ask to confirm before: Paid, Reject, Remove student, Apply late fee.
- Show a short confirmation after every action.
- Ask for notification permission only after explaining the benefit.

## 10. Accessibility
Text contrast at least 4.5:1, touch targets at least 48px, labels on all icons, and layouts that still work with larger text.
