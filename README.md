# KuroiHelp — Backend API

Real Node.js/Express + SQLite backend for the KuroiHelp booking platform
(rebranded from the earlier "Koryo Level Service" prototype — same project,
new name).

This is **application code**, not a deployed service. Nothing here is
hosted; you run it yourself (locally or on a server/hosting provider you
control).

## What this is / is not

- ✅ Real server-side validation, real password hashing (bcrypt), real JWT
  admin sessions, a real SQLite database, real rate limiting, real audit
  logging, a real (manual-review) payment flow.
- ❌ **Not** connected to a real payment gateway. `PAYMENT_PROVIDER=none` by
  default and `/api/payment-status` reports checkout as unconfigured. No
  card numbers, tokens, or gateway secrets are handled anywhere in this
  codebase — see "Adding a real payment gateway" below for what that would
  require.
- ❌ **Not deployed.** Running this gives you a local API server. Putting it
  on the internet requires your own hosting (a VPS, Render, Railway, Fly.io,
  etc.) plus HTTPS/TLS termination in front of it (e.g. via the host's
  built-in HTTPS, or a reverse proxy like Caddy/Nginx).

## Quick start

```bash
npm install
cp .env.example .env
# edit .env: set JWT_SECRET (openssl rand -base64 48), ADMIN_USERNAME, ADMIN_PASSWORD
npm run seed:admin     # creates the admin account; hashes the password, never stores it plain
npm start               # starts the API on http://localhost:4000
```

> If `npm install` fails while building `better-sqlite3` (a `node-gyp rebuild`
> error mentioning a 403 on `nodejs.org`), it's a transient failure to fetch
> the prebuilt binary — just delete `node_modules` and `package-lock.json`
> and run `npm install` again.

Run the automated tests any time (they spin up a real server against a
throwaway database):

```bash
npm test
```

## Project structure

```
server.js              Express app: security headers, CORS, rate limiting, route wiring
src/db.js               SQLite schema + seed defaults (services, settings)
src/auth.js              Admin login, JWT verification middleware, login rate limiting
src/validation.js       Zod schemas — every request body is validated server-side
src/helpers.js          Order numbers, secure tracking tokens, audit log, status history
src/routes/public.js    Public API: list services, create booking, upload payment proof, track order
src/routes/admin.js     Protected API: overview, order search, status/payment decisions, services CRUD, audit log, CSV export
test/api.test.js        Integration tests (real HTTP requests against a real test DB)
seed-admin.js           One-off script to create/update the admin account from env vars
```

## API overview

**Public**
- `GET  /api/services` — active services and current prices
- `POST /api/bookings` — create a booking (service id + quantity only; price is always looked up server-side)
- `POST /api/bookings/:orderNumber/payment-proof` — upload an e-wallet transfer screenshot (multipart, requires the tracking token)
- `GET  /api/track?order_number=&tracking_token=` — check order status (requires the unguessable token, not just the order number)
- `GET  /api/payment-status` — whether a real payment gateway is configured

**Admin** (all require `Authorization: Bearer <token>` from `/api/admin/login`)
- `POST /api/admin/login` — rate-limited (8 attempts / 15 min per IP)
- `GET  /api/admin/overview` — dashboard totals
- `GET  /api/admin/orders` — search/filter/paginate (`order_number`, `payment_status`, `status`, `date_from`, `date_to`)
- `GET  /api/admin/orders/:orderNumber` — full detail incl. payments, notes, status history
- `PATCH /api/admin/orders/:orderNumber/status` — update fulfillment status
- `POST /api/admin/orders/:orderNumber/payment-decision` — approve/reject a pending e-wallet payment (idempotent — can't double-approve)
- `POST /api/admin/orders/:orderNumber/notes` — internal note (never shown to students)
- `GET/POST/PUT/PATCH /api/admin/services*` — manage services and prices without touching code
- `GET  /api/admin/audit-log` — read-only audit trail
- `GET  /api/admin/orders-export.csv` — CSV export

## Security measures implemented

- Passwords hashed with **bcrypt** (cost 12); plaintext is never stored or logged.
- Admin sessions are **JWTs**, 8h expiry, verified on every protected route (deny-by-default via `router.use(requireAdmin)`).
- **Rate limiting**: global API limit, a stricter limit on booking creation, and a dedicated brute-force limiter on admin login.
- **Server-side price enforcement** — the frontend never sets a price; it's tested (`test/api.test.js`) that a tampered `total_price` in the request body is ignored.
- **Secure order tracking** — access requires a 32-byte random token (`tracking_token`), not just the predictable order number.
- **Constant-time token comparison** (`crypto.timingSafeEqual`) to avoid timing side-channels on tracking lookups.
- **Input validation** on every endpoint via Zod (`src/validation.js`), including Egyptian phone number format.
- **Security headers** via Helmet, including a restrictive Content-Security-Policy.
- **CORS** locked to a single configured frontend origin.
- **Parameterized queries** throughout (better-sqlite3 prepared statements) — no string-built SQL.
- **Idempotent payment approval** — a payment can't be approved twice (tested).
- **Audit log** for logins (success/failure), status changes, payment decisions, service edits, and CSV exports.
- **Safe error handling** — the central error handler never leaks stack traces or DB details to the client.
- **File upload hardening** — payment screenshots are limited to 5MB, restricted to image MIME types, and saved under randomized filenames (never the original filename or anything user-guessable).
- No third-party platform passwords, card numbers, or payment secrets are ever accepted or stored.

## Adding a real payment gateway

This is deliberately left unintegrated because it requires **your own merchant
account** with a provider that supports Egypt (e.g. Paymob, Fawry, or
Kashier) and real API credentials that only you can obtain. To wire one in:

1. Get API keys + a webhook/HMAC secret from the provider. Put them in `.env`
   (see the placeholders in `.env.example`) — never in source code.
2. On `POST /api/bookings`, after creating the order, call the provider's API
   to create a payment intent / hosted checkout session and return its URL to
   the frontend instead of (or alongside) the manual e-wallet instructions.
3. Add a webhook endpoint (e.g. `POST /api/webhooks/<provider>`) that:
   - Verifies the webhook signature/HMAC using the provider's SDK or documented algorithm.
   - Looks up the `processed_webhook_events` table first and ignores events already processed (idempotency — the table is already in the schema for this).
   - Re-fetches payment status from the provider's server-side verification API — never trusts the webhook payload's `status` field alone if the provider offers a verification call.
   - Only then marks `orders.payment_status = 'paid'`.
4. Set `settings.payment_provider` to the provider's name once this is live; `/api/payment-status` will then report checkout as configured, and the frontend should use that flag to enable/disable the real checkout button.
5. Test everything against the provider's **sandbox** environment first.

## Known limitations / what's not done here

- No email/SMS/WhatsApp sending is implemented — the `notifications` table
  records intended notifications with `status='skipped_not_configured'` so
  the hook points are there, but no provider (SMTP, Twilio, WhatsApp
  Business API, etc.) is wired in. Add credentials to `.env` and a small
  sender module to complete this.
- No role-based access control beyond a single "admin" role — the schema has
  an `admins.role` column ready for this if you need multiple permission
  levels later.
- No refund flow beyond the `refunded` status value existing — actually
  refunding money requires the payment gateway's refund API, which doesn't
  exist yet (see above).
- No frontend is wired to call this API yet — the existing KuroiHelp website
  (published as a Claude artifact) is a self-contained browser prototype
  using `localStorage`, built before this backend existed. Connecting them
  requires deploying this API somewhere with a public HTTPS URL and pointing
  the frontend's fetch calls at it (and setting `FRONTEND_ORIGIN` here to
  match wherever the frontend ends up hosted).
- Not penetration-tested. The measures above are real, standard practices —
  they are not a substitute for an actual security review before handling
  real payments and real student data.
