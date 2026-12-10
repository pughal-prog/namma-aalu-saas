# Namma Aalu

**உங்க வீட்டுக்கு, நம்ம ஆளு** · Your trusted person for every home job.

Namma Aalu is a home services platform for Tier 1 Indian cities (starting in Chennai): customers book verified plumbers, electricians, carpenters and other professionals, track them live, approve extras in the app and pay digitally after the job is done. Partners get jobs near them, a fair commission and daily payouts.

This repository is the MVP: one backend, one operations console and two mobile apps.

| Folder | What it is | Stack |
| --- | --- | --- |
| `apps/api` | Backend API: auth, catalogue, bookings, dispatch, payments, ledger, payouts, ops | NestJS 11, TypeScript, PostgreSQL, Drizzle ORM, Socket.IO |
| `apps/console` | Operations console for the city team | Next.js 15, React 19, Tailwind CSS 4 |
| `apps/customer_app` | Customer app (Android, iOS) | Flutter 3.27+, Razorpay checkout, Tamil and English |
| `apps/partner_app` | Partner app for professionals | Flutter 3.27+, location heartbeat, Tamil first |
| `packages/namma_core` | Shared Flutter code: API client, brand theme, logo, formatting | Dart |
| `docs/` | Architecture and API notes | |

## What works today

- **Phone OTP login** for customers, partners and admins (MSG91, or logged to the console in development).
- **Catalogue** of 6 categories and 14 services with Tamil names, prices editable from the console.
- **Booking**: urgent (60 minutes) or a scheduled slot, price shown upfront, snapshot of the price kept on the booking.
- **Smart dispatch**: finds approved, online, free partners with the right skill within 10 km, ranks them on distance, rating, acceptance rate and a fairness term (partners who earned less today get a lift), offers to the top 3 for urgent jobs, 30-second offers, up to 3 rounds, then flags the job for ops.
- **First to accept wins**, safely: two partners tapping at once can never both get the job.
- **On-site flow**: partner marks arrival, starts with the customer's 4-digit start OTP, proposes extras or parts, the customer approves in the app, the partner finishes with the end OTP. A 30-day warranty date is set.
- **Payments**: Razorpay order, checkout in the app, signature verification, webhook, and Razorpay Route to send the partner's share at source. Without Razorpay keys a mock gateway runs the same flow end to end.
- **Money is safe**: every rupee moves through a double-entry ledger, payment capture is idempotent (app callback and webhook can both arrive), commission is charged on labour only, never on parts.
- **Daily payouts** at 9 pm IST of whatever the ledger says each partner is owed (mock payout rail until RazorpayX is set up), plus manual runs from the console.
- **Refunds** reverse every ledger leg; a partner already paid out is recovered from future jobs.
- **Ratings** update the partner's average.
- **Ops console**: live dashboard, bookings with search and filters, booking detail with timeline and dispatch offers, manual assignment, cancel, refund, partner approval and suspension, catalogue and commission editing, payouts and a live trial balance.
- **Partner onboarding**: profile, skills, UPI ID, (mock) KYC, then ops approval before the partner can go online.

## Run it locally

You need Node 22, pnpm 10 (`corepack enable`), PostgreSQL 16 and, for the apps, Flutter 3.27 or newer.

### Option A: Docker

```bash
docker compose up --build
docker compose exec api node dist/db/seed.js   # demo data, once
```

API on http://localhost:4000 (Swagger docs at `/docs`), console on http://localhost:3000.

### Option B: without Docker

```bash
pnpm install
cp apps/api/.env.example apps/api/.env          # set DATABASE_URL and JWT_SECRET
cp apps/console/.env.example apps/console/.env.local
pnpm db:migrate
pnpm db:seed
pnpm dev:api        # terminal 1
pnpm dev:console    # terminal 2
```

### Demo logins (after seeding)

In development the API returns the OTP in its response and the console and apps show it on screen.

| Who | Phone |
| --- | --- |
| Ops admin (console) | +91 9000000001 |
| Customer (Velachery) | +91 9000000002 |
| Partners (online near Velachery) | +91 9000000011, 9000000012, 9000000013 |

### Mobile apps

The Flutter folders contain the app code (`lib/`, `test/`, `pubspec.yaml`) but not the generated platform folders. Generate them once per app:

```bash
cd apps/customer_app            # then the same for apps/partner_app
flutter create . --org in.nammaaalu --platforms android,ios
flutter pub get
flutter analyze
flutter run --dart-define=API_URL=http://10.0.2.2:4000   # Android emulator to your local API
```

On a real phone use your laptop's LAN address, for example `--dart-define=API_URL=http://192.168.1.20:4000`.

After `flutter create`, add these to `android/app/src/main/AndroidManifest.xml` inside `<manifest>`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
```

and, for local HTTP during development only, `android:usesCleartextTraffic="true"` on the `<application>` tag. On iOS add `NSLocationWhenInUseUsageDescription` to `ios/Runner/Info.plist`. iOS builds need a Mac or a cloud build service such as Codemagic.

Razorpay in the customer app also needs `minSdkVersion 21` or higher in `android/app/build.gradle`.

## Tests

```bash
pnpm test     # unit tests + an end-to-end booking flow against PostgreSQL
```

The end-to-end test runs a real job from booking to payout: OTP logins, dispatch to two nearby plumbers, first-to-accept, wrong and right start OTP, a part approved by the customer, end OTP, payment confirmed twice but captured once, a balanced ledger, payout, rating, refund, new partner onboarding and approval, and manual assignment by ops. It uses `TEST_DATABASE_URL` (default `namma_aalu_test`) and wipes that database.

## Configuration

All settings are environment variables; see `apps/api/.env.example`. Anything left blank falls back to a mock, so the platform runs with only a database.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `JWT_SECRET` | At least 32 random characters in production |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | Real SMS OTPs |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay (use `rzp_test_` keys for test mode) |
| `DISPATCH_*` | Radius, offer time, rounds and fan-out |
| `PAYOUT_CRON` | Daily payout time (UTC cron) |

Point the Razorpay webhook at `POST /v1/webhooks/razorpay` with the `payment.captured` event.

## Before going live

These are deliberately mocked or simplified in the MVP:

- **KYC**: onboarding marks partners verified. Plug in DigiLocker or IDfy before launch.
- **Payouts**: mock rail. Implement RazorpayX (contacts, fund accounts, payouts) and set each partner's Route linked account.
- **Maps**: addresses use phone GPS or approximate area centres. Add Google Maps or Ola Maps geocoding and real ETAs.
- **Masked calling and WhatsApp**: not wired yet (Exotel, WhatsApp Cloud API).
- **Push notifications**: the API emits Socket.IO events and the apps poll every 5 seconds; add FCM for offers when the app is closed.
- **Tax**: `taxBps` is 0 on every category until a CA confirms GST treatment (platform liability under Section 9(5) for unregistered partners).
- **Console session**: tokens sit in `localStorage`; move to httpOnly cookies before exposing the console to the internet.
- **DPDP Act**: consent screens, privacy notice and delete-my-data flow.

## Project docs

- `docs/architecture.md`: how the pieces fit, booking states, the ledger
- Swagger UI at `/docs` on a running API for every endpoint
