# Stage 5 Manual Setup Steps (Web Push & Scheduled Cloud Functions)

The client-side Web Push consent flow, token storage (`/users/{uid}/devices/{deviceId}`), service worker (`/public/firebase-messaging-sw.js`), and standalone Cloud Functions package (`/functions`) are ready in this project.

Complete these manual steps to turn on live background push notifications and automated scheduled reminders:

## 1. Upgrade Firebase Project to Blaze (Required for Cloud Functions)
- Cloud Functions and Cloud Scheduler require a **user-owned Firebase project on the Blaze (pay-as-you-go)** plan.
- If `secret-haiku-63zd3` is still an AI Studio-hosted Starter Tier project, upgrade ("grow out") the project first in the Google Cloud console: https://console.cloud.google.com/welcome (see https://docs.cloud.google.com/docs/starter-tier).
- In Firebase Console (`secret-haiku-63zd3`), confirm the billing plan is **Blaze**.

## 2. Generate Your Web Push VAPID Key
1. Open **Firebase Console → Project Settings → Cloud Messaging**.
2. Under **Web configuration → Web Push certificates**, click **Generate key pair**.
3. Copy the public key string.

## 3. Add `VITE_FIREBASE_VAPID_KEY` to Your App Environment
- In AI Studio (**Secrets / Environment variables**) or your local `.env`, set:
  ```env
  VITE_FIREBASE_VAPID_KEY="YOUR_PUBLIC_VAPID_KEY"
  ```
- Rebuild/restart the app so the client picks up the key.

## 4. Enable Required Google Cloud APIs
In Google Cloud Console for project `secret-haiku-63zd3`, ensure these APIs are enabled:
- **Cloud Functions API**
- **Cloud Scheduler API**
- **Cloud Build API**
- **Artifact Registry API**
- **Eventarc API**
- **Firebase Cloud Messaging API**

## 5. Install & Deploy the Cloud Functions
From your local machine with the Firebase CLI installed:
```bash
npm install -g firebase-tools
firebase login
firebase use secret-haiku-63zd3
cd functions
npm install
npm run build
cd ..
firebase deploy --only functions
```
This deploys:
- `onNotificationCreated` — sends FCM Web Push for every new `/notifications` doc and removes stale tokens.
- `sendClassReminders` — every 5 min (IST), sends class reminders `reminderMinutes` before start (skipping holidays).
- `sendScheduledAnnouncements` — every 5 min (IST), delivers scheduled owner event notices.
- `sendFeeDay4Reminders` — 4th of every month at 9:00 AM IST (late fee Rs 100/day from tomorrow).
- `sendFeeDay5Reminders` — 5th of every month at 9:00 AM IST (late fee Rs 100/day from today).

## 6. Test on Devices (Including iOS)
- **Android / Desktop Chrome / Edge**: Open the app, tap **Turn on notifications** (after reading the explanation modal), and accept the browser popup.
- **iPhone / iPad (Safari 16.4+)**: Tap **Share → Add to Home Screen**, open NDF from the home screen icon, then tap **Turn on notifications**.
- Confirm a document appears under `/users/{uid}/devices/{deviceId}` in Firestore database `ai-studio-ebd6b368-8ef8-4b61-9b7a-b2d1d1f8fa8f`.
- Send a manual fee reminder (or wait for the next scheduled run) and verify the push notification arrives.
