# Backend Schema: NDF App

**Database:** Cloud Firestore | **Date:** 31 December 2026
Read with **NDF App PRD.md** and **NDF App TRD.md**.

## 1. Conventions
- Calendar dates: string `YYYY-MM-DD`. Times: string `HH:mm` (24-hour). Zone: Asia/Kolkata.
- Moments (created, tapped, approved): Firestore `timestamp`, set by the server.
- Money: whole rupees, `number`.
- Weekdays: 1 = Monday ... 7 = Sunday.
- Field marked * is required.

## 2. Relationships
```
users 1 ── many students many ── many batches
users 1 ── many fees            (one per month)
users 1 ── many notifications
users 1 ── many devices
batches 1 ── many extraClasses
holidays many ── many batches
```

## 3. Collections

### users/{uid}
`uid` is the Firebase Authentication ID.

| Field | Type | Notes |
|---|---|---|
| name* | string | 1-80 characters |
| phone* | string | 10 digits |
| email* | string | From Google sign-in |
| role* | string | `client` or `owner` |
| status* | string | `pending`, `approved`, `rejected` |
| guardianConsent* | boolean | Must be true to register |
| termsVersion* | number | Version accepted |
| termsAcceptedAt* | timestamp | |
| rulesVersionAccepted | number | |
| createdAt* | timestamp | |

### users/{uid}/devices/{deviceId}
| Field | Type |
|---|---|
| fcmToken* | string |
| platform* | string: `android`, `ios`, `web` |
| updatedAt* | timestamp |

### students/{studentId}
| Field | Type | Notes |
|---|---|---|
| userId* | string | Owning account |
| name* | string | |
| relation* | string | `me`, `mother`, `father`, `uncle`, `aunt`, `other` |
| birthday* | string | Age is calculated, never stored |
| batchIds* | array of string | At least one, at most 10 |
| active* | boolean | false = removed |
| createdAt* | timestamp | |

### batches/{batchId}
| Field | Type | Notes |
|---|---|---|
| name* | string | Shown to users |
| className* | string | Yoga, Zumba, Dance |
| group* | string | `adult` or `kids` |
| fee* | number | Monthly |
| schedules* | array | `{from, to, slots: [{weekday, start, end}]}`; `to` is null for the current one |
| active* | boolean | |

To change a timetable, set `to` on the current schedule and append a new one. The batch ID never changes.

### holidays/{holidayId}
| Field | Type | Notes |
|---|---|---|
| date* | string | |
| allBatches* | boolean | |
| batchIds* | array of string | Empty when allBatches is true |
| note | string | |
| createdAt* | timestamp | |

### extraClasses/{extraId}
| Field | Type |
|---|---|
| batchId* | string |
| date* | string |
| start* | string |
| end* | string |
| note | string |
| createdAt* | timestamp |

### fees/{uid}_{YYYY-MM}
| Field | Type | Notes |
|---|---|---|
| userId* | string | |
| month* | string | `YYYY-MM` the fee is for |
| items* | array | `{studentName, batchName, amount}` saved at creation |
| baseAmount* | number | Sum of items |
| dueDate* | string | 3rd of the month |
| status* | string | `due`, `pending`, `paid` |
| method | string or null | `online`, `cash` |
| paidTappedAt | timestamp or null | |
| approvedAt | timestamp or null | |
| rejectedAt | timestamp or null | |
| lateFeeOn* | boolean | Default false |
| lateFeeAmount* | number | Default 0, maximum 400 |

### content/rules and content/terms
`text`* string, `version`* number, `updatedAt`* timestamp.

### settings/app
`lateFeePerDay` 100, `lateStartDay` 5, `lateEndDay` 8, `reminderMinutes` 30.

### notifications/{dedupeKey_uid}
| Field | Type |
|---|---|
| userId* | string |
| type* | string: `class`, `holiday`, `extra`, `fee`, `late`, `approval`, `rules` |
| message* | string |
| read* | boolean |
| createdAt* | timestamp |

## 4. Starting batches
Set each schedule's `from` to the real launch date.

| ID | name | group | fee | slots (weekday start-end) |
|---|---|---|---|---|
| ay07 | Adult Yoga (7 AM) | adult | 1800 | 1-5 07:00-08:00 |
| az08 | Adult Zumba (8 AM) | adult | 1800 | 1-5 08:00-09:00 |
| ay10 | Adult Yoga (10 AM) | adult | 1800 | 1-5 10:00-11:00 |
| ay11 | Adult Yoga (11 AM) | adult | 1800 | 1-5 11:00-12:00 |
| ky17 | Kids Yoga (5 PM) | kids | 1200 | 1,3,5 17:00-18:00 |
| ky18 | Kids Yoga (6 PM) | kids | 1200 | 1,3,5 18:00-19:00 |
| kd19 | Kids Dance (7 PM, MWF) | kids | 1000 | 1,3,5 19:00-20:00 (days to be confirmed) |
| kytts | Kids Yoga (Tue-Thu-Sun) | kids | 1200 | 2,4 16:50-17:50; 7 10:00-11:00 |
| kd1750 | Kids Dance (5:50 PM) | kids | 1000 | 2,4 17:50-18:50; 6 11:00-12:00 |
| kd19tt | Kids Dance (7 PM, TT) | kids | 1000 | 2,4 19:00-20:00; 6 10:00-11:00 |

## 5. Security rules (`firestore.rules`)
Not yet tested. Test them in the Firebase Rules Playground or emulator before adding real data.
```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() { return request.auth != null; }
    function me() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data; }
    function isOwner() { return signedIn() && me().role == 'owner'; }
    function isApproved() { return signedIn() && me().status == 'approved'; }
    function mine(uid) { return signedIn() && request.auth.uid == uid; }
    function changedOnly(keys) {
      return request.resource.data.diff(resource.data).affectedKeys().hasOnly(keys);
    }

    match /users/{uid} {
      allow read: if mine(uid) || isOwner();
      allow create: if mine(uid)
        && request.resource.data.role == 'client'
        && request.resource.data.status == 'pending'
        && request.resource.data.guardianConsent == true;
      allow update: if isOwner() || (mine(uid)
        && changedOnly(['name','phone','termsVersion','termsAcceptedAt','rulesVersionAccepted']));

      match /devices/{deviceId} {
        allow read, write: if mine(uid);
      }
    }

    match /students/{id} {
      allow read: if isOwner() || (signedIn() && resource.data.userId == request.auth.uid);
      allow create: if isOwner() || (mine(request.resource.data.userId)
        && request.resource.data.active == true);
      allow update: if isOwner() || (mine(resource.data.userId)
        && changedOnly(['name','relation','birthday','batchIds','active']));
    }

    match /batches/{id} {
      allow read: if signedIn();
      allow write: if isOwner();
    }

    match /holidays/{id} {
      allow read: if isOwner() || isApproved();
      allow write: if isOwner();
    }

    match /extraClasses/{id} {
      allow read: if isOwner() || isApproved();
      allow write: if isOwner();
    }

    match /fees/{id} {
      allow read: if isOwner() || (signedIn() && resource.data.userId == request.auth.uid);
      allow create, delete: if isOwner();
      allow update: if isOwner() || (mine(resource.data.userId)
        && resource.data.status == 'due'
        && request.resource.data.status == 'pending'
        && request.resource.data.method in ['online','cash']
        && request.resource.data.paidTappedAt == request.time
        && changedOnly(['status','method','paidTappedAt']));
    }

    match /content/{id} {
      allow read: if signedIn();
      allow write: if isOwner();
    }

    match /settings/{id} {
      allow read: if signedIn();
      allow write: if isOwner();
    }

    match /notifications/{id} {
      allow read: if signedIn() && resource.data.userId == request.auth.uid;
      allow update: if signedIn() && resource.data.userId == request.auth.uid
        && changedOnly(['read']);
      allow create: if isOwner();
    }
  }
}
```
Client queries on students, fees and notifications must filter by `userId`.

## 6. Indexes
| Collection | Fields |
|---|---|
| fees | userId ascending, month descending |
| fees | month ascending, status ascending |
| notifications | userId ascending, createdAt descending |
| students | userId ascending, active ascending |
| extraClasses | batchId ascending, date ascending |

## 7. Operations
| Action | Who | Writes |
|---|---|---|
| Register | Client | users (pending), students |
| Approve or reject registration | Owner | users.status |
| Mark holiday | Owner | holidays |
| Add extra class | Owner | extraClasses |
| Generate fees | Owner (later a scheduled job) | fees, skipping ones that exist |
| Tap Paid | Client | fees: due -> pending |
| Approve payment | Owner | status paid, approvedAt |
| Reject payment | Owner | status due, method and paidTappedAt null, rejectedAt |
| Apply or waive late fee | Owner | lateFeeOn, lateFeeAmount |

The owner account: sign in once, then set `role: owner` and `status: approved` by hand in the Firebase console.

## 8. Server functions (Stage 5, Blaze plan)
| Function | Trigger |
|---|---|
| sendClassReminders | Every 5 minutes |
| createMonthlyFees | On the 30th, or last day of February |
| sendFeeReminders | Daily, 30th to 3rd |
| updateLateFees | Daily, 5th to 8th |
| onHolidayOrExtraCreated | New document |
| onFeeOrUserChanged | Approval updates |
