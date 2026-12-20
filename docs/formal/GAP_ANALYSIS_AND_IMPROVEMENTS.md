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

### `IMP-01` (`P0`, `RSK-01`, $RC = 4.50$) — Missing Frontend Auth & Checkout Payment UI
- **Where:** `src/app.js` (`#sign-in-btn` displays toast `"Sign in modal coming soon ♡"`; `handleCheckout` calls `POST /api/v1/checkout/session` directly with no shipping zone, M-PESA phone input, or Stripe redirect modal).
- **Gap:** The backend (`server/app.js`) already implements Argon2id registration/login, guest cart merge, shipping zones, M-PESA STK Push, and Stripe sessions, but shoppers cannot reach those flows from the Win98 UI.
- **Remediation:** Add two zero-`innerHTML` Win98 modals (`#auth-modal` and `#checkout-modal`) reusing the focus-trap/Escape pattern from `#info-modal`: shipping zone selector, normalized Kenya phone (`+2547...`) for M-PESA STK polling, and Stripe redirect button for `USD`.

### `IMP-02` (`P0`, `RSK-06`, $RC = 3.20$) — Live External Payment & Messaging Adapters
- **Where:** `server/app.js` (`/payments/mpesa/stk-push`, `/payments/stripe/session`) & `src/engines/comms/adapters.js`.
- **Gap:** Provider calls are deterministic local stubs (`https://checkout.stripe.test/pay/...`, mock `ws_CO_*` IDs, local in-memory channel delivery logs).
- **Remediation:** Implement real HTTP adapter modules behind environment flags (`MPESA_MODE=sandbox|live`, `STRIPE_SECRET_KEY`, `RESEND_API_KEY`, `WHATSAPP_TOKEN`, `AFRICASTALKING_API_KEY`) with strict timeouts, retry-safe idempotency keys, and sandbox integration tests.

### `IMP-03` (`P0`, `RSK-02`, $RC = 3.15$) — Multi-Instance State Durability (SQLite, Rate Limiter, Comms Queue)
- **Where:** `db/index.js` (`node:sqlite` single-file DB), `server/auth/security.js` (`createRateLimiter` in-memory `Map`), `src/engines/comms/broker.js` (in-memory priority queue, 24h dedup `Map`, circuit breaker state, DLQ).
- **Gap:** Horizontal scaling across multiple containers or process restarts drops in-flight comms queue items, resets rate-limit counters, loses circuit-breaker state, and hits single-writer SQLite lock contention.
- **Remediation:** Target Managed Postgres (reusing existing 3NF DDL with minimal dialect adjustments) + Redis (rate limits & dedup TTLs) or a durable SQL `comms_jobs` outbox table polled by worker processes.

### `IMP-04` (`P0`, `RSK-04`, $RC = 1.57$ — Escalated Defense-in-Depth) — Explicit CSRF Enforcement
- **Where:** `server/app.js` state-mutating routes (`POST`/`PATCH`/`DELETE`) & `src/data/legalCopy.js` (`COOKIE_CATEGORIES` mentions `csrf_token`).
- **Gap:** Session cookies use `HttpOnly; SameSite=Lax`, which blocks most cross-site POSTs, but there is no `Origin`/`Referer` verification or double-submit `X-CSRF-Token` validation matching what the Cookie Policy describes.
- **Remediation:** Issue a signed `csrf_token` cookie on bootstrap and require matching `X-CSRF-Token` header + strict `Origin` check on mutating authenticated/cart routes.

### `IMP-05` (`P1`, `RSK-05`, $RC = 1.75$) — Self-Serve Kenya DPA / GDPR Data Rights Endpoints
- **Where:** `server/app.js` (missing endpoints promised in `src/data/legalCopy.js` §2.4).
- **Gap:** Privacy Policy guarantees users can export personal data (JSON/CSV) and request account deletion/anonymization, but no API routes fulfill those requests yet.
- **Remediation:** Add authenticated `GET /api/v1/me/export?format=json|csv` and `DELETE /api/v1/me` (anonymizing `users.email`/`full_name` while preserving statutory anonymized `orders` accounting rows).

### `IMP-06` (`P1`, `RSK-07`, $RC = 1.62$) — Consent-Gated Frontend Analytics Telemetry Wiring
- **Where:** `src/app.js` (`dh_cookie_consent` saved in `localStorage`) vs `server/app.js` (`POST /api/v1/analytics/events`).
- **Gap:** Both halves exist independently, but `src/app.js` does not yet emit funnel events (`page_view`, `product_view`, `add_to_cart`, `promo_apply`, `checkout_start`) when `analytics` consent is granted.
- **Remediation:** Add a tiny `trackEvent(eventType, payload)` helper in `src/app.js` gated strictly on `loadCookieConsent().analytics === true` using `navigator.sendBeacon` / fire-and-forget `fetch`.

### `IMP-07` (`P1`, `RSK-08`, $RC = 1.20$) — Strict `style-src 'self'` & Self-Hosted Fonts
- **Where:** `index.html` (Google Fonts CDN + inline `style="-webkit-text-stroke..."` & `style="width: 0%"`), `server/app.js:77` (`style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`).
- **Gap:** `script-src` is now strict `'self'` (`BKL-004`), but `style-src` still permits `'unsafe-inline'` and external Google Fonts CDN.
- **Remediation:** Move inline `style` attributes into utility classes in `src/styles/input.css`, update progress bar widths via CSS custom property / JS `element.style.width` (or SVG `<rect>`), and self-host Fredoka/Space Grotesk/VT323 `.woff2` fonts under `assets/fonts/` to eliminate the last external CDN dependency.

### `IMP-08` (`P1`, `RSK-09` & `RSK-10`, $RC = 1.65 / 1.50$) — Automated Contrast Audit & Coverage Gate
- **Where:** `vitest.config.js`, `tests/e2e/phase7-vvt-signoff.spec.js`, `.github/workflows/ci.yml`.
- **Gap:** SAD Gate 4 calls for `>= 85%` unit test coverage and WCAG 2.1 AA requires verified `>= 4.5:1` contrast (bubblegum pink `#ff4fb3`/`#ff7ec6` accents on white/light surfaces should be measured programmatically rather than assumed).
- **Remediation:** Install `@vitest/coverage-v8` (`lines: 85, functions: 85, branches: 80`) and `@axe-core/playwright` (`color-contrast` rule) inside CI.

### `IMP-09` (`P2`, `RSK-11`, $RC = 2.12$) — Studio Product Media, Licensed Audio & Immutable CDN Caching
- **Where:** `assets/products/*.webp`, `assets/og-y2k-card.png`, `assets/audio/*.mp3`, `server/app.js` static responder.
- **Gap:** Current assets are clean deterministic Y2K geometric placeholders and 2.5s synth loops generated by `scripts/generate-assets.py`; static responses lack `Cache-Control` headers.
- **Remediation:** Replace with real studio photography and licensed audio clips on R2/S3 CDN (content-hashed filenames) with `Cache-Control: public, max-age=31536000, immutable`.

### `IMP-10` (`P2`, `RSK-16` & `RSK-14`, $RC = 0.88 / 0.60$) — Unified Security Headers & Local Windows Firefox Runtime
- **Where:** `scripts/serve.mjs` (no security headers vs `server/app.js` `SECURITY_HEADERS`) and local Windows `firefox-1589` (`mozglue.dll` / `spawn UNKNOWN`).
- **Gap:** Dev/E2E static server does not match production response headers; local Windows debugging cannot launch Firefox `162.0.1` without VC++ runtime remediation (Linux CI already covers Gecko).
- **Remediation:** Export `SECURITY_HEADERS` from a shared module (`server/securityHeaders.js`) imported by both `server/app.js` and `scripts/serve.mjs` (or run all E2E suites directly against `server/app.js`).

---

## Suggested Next Sprint Roadmap
1. **Sprint A (Commercial Launch Readiness — `P0`):** `IMP-01` (Auth + Checkout UI modals) → `IMP-04` (CSRF double-submit) → `IMP-02` (Live Daraja/Stripe/Email/WhatsApp adapters).
2. **Sprint B (Production Hardening — `P1`):** `IMP-03` (Postgres + Redis/outbox) → `IMP-05` (DPA export/delete APIs) → `IMP-06` (Consent-gated telemetry) → `IMP-08` (Coverage & Axe contrast gates).
3. **Sprint C (Brand & Zero-CDN Polish — `P1/P2`):** `IMP-07` (Self-hosted fonts + `style-src 'self'`) → `IMP-09` (Studio media + immutable CDN caching) → `IMP-10` (Shared security headers).
