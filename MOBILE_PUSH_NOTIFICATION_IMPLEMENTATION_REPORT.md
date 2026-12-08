# Mobile Push Notification Implementation Report

**Date:** 2026-12-08  
**Environment:** Next.js 16.4.6 App Router (`next start`) → TiDB Cloud Serverless (`hostel_management`)

---

## 1. Files Changed
- `src/lib/server/webPush.js`: Named `web-push` imports (`setVapidDetails`, `sendNotification`), HTTPS endpoint validation (`isValidPushEndpoint`), `last_used_at` tracking, `is_active = 0` deactivation on `404`/`410` and unsubscribe, persistent `push_delivery_outbox` table + `processPushOutboxBatch()` exponential-backoff retry worker, and short PII-free payloads.
- `src/app/api/push/subscribe/route.js`: Enforced `verifyServerSession(request)` (HMAC + 7-day MySQL session) and HTTPS endpoint validation; user identity and role resolved strictly from verified server session.
- `src/app/api/push/unsubscribe/route.js`: Enforced `verifyServerSession(request)` and per-device deactivation (`is_active = 0`) while preserving other devices of the same account.
- `public/sw.js`: Extended `notificationclick` to mark the associated notification read via `PATCH /api/notifications/${notificationId}` and focus/navigate existing origin windows without creating duplicate tabs.
- `src/lib/services/authService.js`: Updated `logout()` to unsubscribe/deactivate the current device's push subscription (1.2s bounded timeout) before revoking the session.
- `src/app/api/outpass/apply/route.js`, `src/app/api/outpass/[id]/approve/route.js`, `src/app/api/outpass/[id]/reject/route.js`: Connected Holiday Auto-Approval, Home/Local Outpass submissions, Staff recommendations/declines, and HOD/Warden notifications to `sendPushToUser` without creating duplicate in-app notification records.
- `src/app/api/cron/cleanup-outpasses/route.js`: Added `processPushOutboxBatch(25)` execution alongside retention cleanup.
- `src/app/(dashboard)/warden/profile/page.jsx`, `src/components/department/DepartmentProfile.jsx`: Added `<PushNotificationCard compact />` so Warden, Staff, and HOD users can enable/disable device push notifications and view browser permission status.

---

## 2. Database Changes
- **`push_subscriptions`:** Added `last_used_at DATETIME NULL` and `INDEX idx_push_active_role (is_active, role)`.
- **`push_delivery_outbox`:** Created persistent outbox table (`id`, `event_key`, `target_user_id`, `endpoint_hash`, `payload_json`, `status`, `attempts`, `next_retry_at`, `last_error`, `created_at`, `updated_at`, unique `(event_key, endpoint_hash)`, index `(status, next_retry_at)`).

---

## 3. Environment Variables & VAPID Setup Instructions
Required in `.env.local` and Vercel Project Environment Variables:
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (public key exposed to browser `PushManager.subscribe`)
- `VAPID_PRIVATE_KEY` (server-only private key — never exposed to client)
- `VAPID_SUBJECT` (e.g. `mailto:admin@dmihostel.edu.in`)

Generate new keys if rotating:
```bash
bunx web-push generate-vapid-keys
```

---

## 4. PWA Installation & Mobile Testing Instructions
- **Android (Chrome):** Open the HTTPS site → tap **Install App** / Chrome menu → **Add to Home screen** → sign in → open **Profile** (or Student Notifications) → tap **Enable Notifications** and accept browser permission.
- **iPhone (iOS 16.4+ Safari):** Open the HTTPS site in Safari → tap **Share** → **Add to Home Screen** → launch the installed Home Screen icon → sign in → open **Profile** / **Notifications** → tap **Enable Notifications** (iOS requires Home Screen PWA installation before `Notification.requestPermission()` succeeds).

---

## 5. Test Results & Limitations
| Test | Status | Details |
|---|---|---|
| Unauthenticated `GET/POST /api/push/subscribe`, `POST /api/push/unsubscribe` | **PASS** | Returned `401`. |
| Non-HTTPS endpoint rejection (`http://127.0.0.1:8080/...`) | **PASS** | Returned `400`. |
| No private VAPID key exposure in `/api/push/subscribe` | **PASS** | Only `publicKey` returned. |
| Multi-device subscribe, duplicate endpoint upsert, per-device unsubscribe | **PASS** | `deviceCount=2`, unsubscribing device 1 kept device 2 active (`true`). |
| Live Android / iOS / Locked-Screen Push Delivery | **BLOCKED** | Requires physical mobile devices over HTTPS with live FCM/APNs endpoints (not available in headless CLI). |
