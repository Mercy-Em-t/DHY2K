# dollhouse Y2K (`DHY2K`) — Codebase-Grounded Gap Analysis & Improvement Register

An honest engineering audit produced from the formal SAD (Dennis, Wixom & Roth) and ISO/IEC/IEEE 29148 SRE review of `DHY2K` (`main` @ `0302d97`). Every item cites real code locations, quantified Risk Criticality ($RC = P \times I$), and concrete remediation steps.

---

## Executive Priority Summary

| Priority | Count | Meaning |
| :--- | :---: | :--- |
| **`P0` (Launch Blockers for Real Money)** | **4** | Must resolve before opening storefront to paying customers. |
| **`P1` (Security, Legal & Quality Hardening)** | **4** | Complete before scaling traffic or running paid campaigns. |
| **`P2` (Polish, Brand & DX)** | **2** | High-value polish post-soft-launch. |

---

## Detailed Improvement Register (10 Concrete Items)

### `IMP-01` (`P0`, `RSK-01`, $RC = 4.50$) — **DONE (Sprint A)** — Win98 Auth & Checkout Payment UI
- **Delivered:** Built zero-`innerHTML` Win98 `#auth-modal` (Sign In / Register / Profile + DPA Export JSON + Delete & Anonymize + Sign Out), `#cart-shipping-zone` selector, and `#checkout-modal` (M-PESA STK Push phone form + Stripe Checkout USD button + live status box) in `index.html` and `src/app.js`. Verified end-to-end in `tests/e2e/sprint-a-auth-checkout.spec.js`.

### `IMP-02` (`P0`, `RSK-06`, $RC = 3.20$) — **DONE (Sprint A — Live Adapters Wired Behind Env Flags)** — External Payment & Messaging Adapters
- **Delivered:** Added `server/payments/gateways.js` (`PAYMENT_MODE=stub|live` for Daraja OAuth/STK Push & Stripe Checkout API with `Idempotency-Key`) and upgraded `src/engines/comms/adapters.js` (`COMMS_MODE=stub|live` for Resend Email, WhatsApp Cloud API, Africa's Talking SMS, and HMAC-signed Webhook). Verified with contract tests in `tests/unit/sprint-a.test.js`. *(Supply live/sandbox keys via environment variables when connecting real external sandboxes.)*

### `IMP-03` (`P0`, `RSK-02`, $RC = 3.15$) — **DONE** — Durable SQL State (Rate Limiter, Comms Outbox, Idempotency & DLQ)
- **Delivered:** Added `db/migrations/004_durable_ops.sql` (`rate_limit_hits`, `comms_outbox`, `comms_idempotency`), updated `createRateLimiter(overrides, { db })` in `server/auth/security.js` (append-only sliding-window counts, zero `DELETE`), wired `db` into `createAppServer()` in `server/app.js`, and upgraded `createCommsBroker()` in `src/engines/comms/broker.js` to persist and hydrate queued/failed/dead messages and 24h dedup keys across restarts. Verified with temp-SQLite restart durability tests in `tests/unit/imp03-imp07-hardening.test.js`. *(Note: When horizontally scaling to multiple hosts, swap the SQLite adapter for Postgres with identical DDL.)*

### `IMP-04` (`P0`, `RSK-04`, $RC = 1.57$) — **DONE (Sprint A)** — Explicit CSRF Enforcement
- **Delivered:** Added `verifyOrigin` + `verifyCsrfDoubleSubmit` in `server/auth/security.js`, `GET /api/v1/auth/csrf` issuing readable signed `dh_csrf` cookie (+ session summary), CSRF protection across mutating `/api/v1` routes (exempting `/webhooks/*`) in `server/app.js`, and automatic `X-CSRF-Token` mirroring in `apiClient.js`. Verified in `tests/unit/sprint-a.test.js` & live E2E with `enforceCsrf: true`.

### `IMP-05` (`P1`, `RSK-05`, $RC = 1.75$) — **DONE** — Self-Serve Kenya DPA / GDPR Data Rights Endpoints
- **Delivered:** Added authenticated `GET /api/v1/me/export?format=json|csv` (excluding `password_hash`) and `DELETE /api/v1/me` (atomic anonymization, revokes sessions, clears cart, clears `dh_session`, preserves statutory `orders` rows) in `server/app.js`, verified in `tests/unit/hardening-p1-p2.test.js`.

### `IMP-06` (`P1`, `RSK-07`, $RC = 1.62$) — **DONE** — Consent-Gated Frontend Analytics Telemetry Wiring
- **Delivered:** Added `apiClient.trackAnalyticsEvent()` (`POST /api/v1/analytics/events`) and consent-gated `trackEvent()` in `src/app.js` strictly requiring `loadCookieConsent().analytics === true` (wired on `add_to_cart` and `checkout_start`).

### `IMP-07` (`P1`, `RSK-08`, $RC = 1.20$) — **DONE** — Strict `style-src 'self'` & Self-Hosted Fonts
- **Delivered:** Replaced all static inline `style="..."` attributes in `index.html` (including `#cart-shipping-bar` -> `w-0`), self-hosted all 6 `Fredoka`, `Space Grotesk`, and `VT323` `.woff2` files under `assets/fonts/` with `@font-face` rules in `src/styles/input.css`, removed Google Fonts `<link>` tags, added `.woff2` MIME type (`font/woff2`) in `server/app.js` & `scripts/serve.mjs`, tightened CSP to strict `style-src 'self'; font-src 'self' data:;`, and prevented `"the internet"` hero wrap at ~`1094px`. Verified in `tests/unit/imp03-imp07-hardening.test.js` and live Chromium E2E.

### `IMP-08` (`P1`, `RSK-09` & `RSK-10`, $RC = 1.65 / 1.50$) — **DONE** — Accessible Pink Contrast & v8 Coverage Gate
- **Delivered:** Added `pinkink: '#b8106e'` (`>= 4.5:1` WCAG AA contrast across white & `#fdf2f8`), upgraded light-surface foreground links/labels in `index.html` and `src/app.js`, verified luminance contrast math in `hardening-p1-p2.test.js`, and installed `@vitest/coverage-v8` (`npm run test:coverage` wired in CI). Measured baseline: **88.57% lines**, **93.56% functions**, **84.63% statements**, **74.17% branches**.

### `IMP-09` (`P2`, `RSK-11`, $RC = 2.12$) — **PARTIAL (Immutable Caching Done; Studio Media Pending)** — Studio Product Media, Licensed Audio & Immutable CDN Caching
- **Delivered:** `server/app.js` and `scripts/serve.mjs` now serve `/assets/*` with `Cache-Control: public, max-age=31536000, immutable`.
- **Remaining:** Replace deterministic placeholder `.webp`/`.png`/`.mp3` assets with real studio photography and licensed tracks on R2/S3 CDN.

### `IMP-10` (`P2`, `RSK-16` & `RSK-14`, $RC = 0.88 / 0.60$) — **DONE (Shared Headers; Windows Smart App Control Note)** — Unified Security Headers
- **Delivered:** Extracted shared `server/securityHeaders.js` (`SECURITY_HEADERS` + `IMMUTABLE_CACHE_CONTROL`) imported by both `server/app.js` and `scripts/serve.mjs`. Firefox Gecko parity runs on `ubuntu-latest` CI (local Windows Smart App Control blocks unsigned Playwright `firefox-1589` DLLs).

---

## Suggested Next Sprint Roadmap
1. **Sprint A (Commercial Launch Readiness — `P0`):** `IMP-01` (Auth + Checkout UI modals) → `IMP-04` (CSRF double-submit) → `IMP-02` (Live Daraja/Stripe/Email/WhatsApp adapters).
2. **Sprint B (Production Hardening — `P1`):** `IMP-03` (Postgres + Redis/outbox) → `IMP-05` (DPA export/delete APIs) → `IMP-06` (Consent-gated telemetry) → `IMP-08` (Coverage & Axe contrast gates).
3. **Sprint C (Brand & Zero-CDN Polish — `P1/P2`):** `IMP-07` (Self-hosted fonts + `style-src 'self'`) → `IMP-09` (Studio media + immutable CDN caching) → `IMP-10` (Shared security headers).
