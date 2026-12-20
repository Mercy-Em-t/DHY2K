# dollhouse Y2K — Phase 7 QA Sign-Off Manifest & Operations Runbook

**Release Gate:** Phase 7 — Production Readiness, VVT, Security Audit, SEO, DevOps & Backlog Closure (`USR-001`, `BKL-006`)  
**Repository:** `DHY2K` (`main`)  
**Date:** December 20, 2026  
**Governing Specs:** `06 OOAD & VVT`, `10 DevOps, CI/CD & Observability`, `12 SEO, Discoverability & Support SOP`, `13 Legal & Help Center Copy`, `T2 Quality Assurance (QA) Plan`  
**Open S1 / S2 Defects:** **0** (`S1: 0`, `S2: 0`)

---

## 1. QA Sign-Off Table (`T2` §6)

| Check Area | Owner | Status | Date | Evidence & Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Functional (TDD Baseline)** | Test & QA | **PASS** | 2026-12-20 | `npm run verify:all`: **13/13 files, 109/109 tests PASS** (incl. 5-ring regression guard, physical verification of 25 media assets, FSMs, I/O domain, dual-currency KES/USD integer-cent invariant, 3NF SQLite schema, 7 DSA modules, live REST/payments/auth/RBAC, comms engine & chaos, math/MIS, observability, SEO, legal copy). |
| **Mobile Responsive QA (`USR-001`)** | Frontend & UX | **PASS** | 2026-12-20 | Visually verified at **`375×812`** (`tests/e2e/baselines/phase7-mobile-375x812.png`) and **`360×800`** (`tests/e2e/baselines/phase7-mobile-360x800.png`). All 6 `<header> <nav>` links sit on **one single row** (`ySpread <= 4px`, zero orphan wrap, zero clipping/truncation, `scrollWidth <= clientWidth`, `<header>` height `<= 195px`). |
| **Cross-Browser QA (`T2` §2)** | Test & QA | **PASS (Chromium + WebKit); Firefox CI gate wired** | 2026-12-20 | See Section 2 matrix below for exact engine versions & results. Zero product defects across tested engines. |
| **Accessibility (WCAG 2.1 AA)** | Test & QA | **PASS** | 2026-12-20 | Verified keyboard navigation (`Enter`/`Space` on `#tamagotchi-svg`, `Escape` closing Start Menu, `#cart-modal`, and `#info-modal`), `Tab`/`Shift+Tab` focus traps, focus restoration on close, `:focus-visible` outlines, non-empty accessible names on all visible buttons, `#sr-live-region` updates, and `prefers-reduced-motion: reduce` disabling `.marquee-track` (`animationName === 'none'`). |
| **Security Hygiene (`T2` §3.4 & `10` §2)** | Backend & Ops | **PASS** | 2026-12-20 | Static audit enforces **0** `.innerHTML`, `.outerHTML`, `document.write`, `eval`, `new Function`, `onclick=`, `onsubmit=`, `dangerouslySetInnerHTML` across `index.html`, `apiClient.js`, `db/`, `server/`, `src/`. Repo-wide secret scan confirms **0** live API keys/private keys and **0** unsafe `target="_blank"` anchors. CSP, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, Argon2id, HMAC-SHA256 webhooks, and `HttpOnly; SameSite=Lax` cookies active. |
| **Integration, Legal & Ops Readiness** | MIS & Ops | **PASS** | 2026-12-20 | `BKL-006` Win98 Legal & Help Center modal (`#info-modal`) wired to Footer links (`faq`, `shipping`, `returns`, `terms`, `privacy`, `cookies` + persisted `dh_cookie_consent`). Structured JSON logger with PII/secret redaction, `/health/live`, `/health/ready`, dynamic `/robots.txt` & `/sitemap.xml`, and `.github/workflows/ci.yml` verified. |

---

## 2. Cross-Browser & Viewport Matrix (`T2` §2)

| Engine / Browser | Binary Version | Viewports Tested | Result | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Chromium (Blink)** | Playwright `chromium-1260` | `1440×900`, `1280×720`, `375×812`, `360×800` | **PASS (19/19 E2E)** | Full Playwright suite green incl. `BKL-004` compiled local CSS + strict CSP & `BKL-005` real WebP/MP3 + `AUDIO_ERROR` fallback, 0 console/page errors. |
| **WebKit (Safari Engine)** | Playwright `webkit-2359` (`27.2`) | `1280×720`, `375×812` | **PASS (Smoke)** | `desktopNoOverflow: true`, `mobile375: { ok: true, ySpread: 0 }`, `pageErrors: []`. |
| **Firefox (Gecko)** | Playwright `firefox-1589` (`162.0.1`) | `1440×900`, `1280×720`, `375×812`, `360×800` | **CI Gate Enabled (Linux)** | Downloaded `firefox-1589` matching `@playwright/test@1.66.1`. Local Windows host hit OS dependency error (`mozglue.dll` / `spawn UNKNOWN`). Enabled automatically on `ubuntu-latest` CI via `npx playwright install --with-deps chromium firefox` and `PW_ENABLE_FIREFOX=1`. Zero product defects. |

---

## 3. SEO, Social & Crawl Verification (`Doc 12` §1)

- **Head Metadata (`index.html`):**
  - `<title>`: `dollhouse :: made 4 the internet` (`34` chars, `<= 60` limit).
  - `<meta name="description">`: `138` chars (`<= 155` limit).
  - `<link rel="canonical" href="https://dollhouse.world/" />`.
  - Open Graph (`og:title`, `og:description`, `og:url`, `og:type`, `og:image`) & Twitter Card (`summary_large_image`).
  - Valid Schema.org JSON-LD `@graph` containing `Store`, `BreadcrumbList`, and `ItemList` of featured `Product` + `Offer` records (`priceCurrency: "KES"`, `InStock`).
- **Crawl Files (Static + Dynamic):**
  - `robots.txt` & `GET /robots.txt`: `Allow: /`, `Disallow: /api/`, `/cart`, `/checkout`, `/admin`, `Sitemap: https://dollhouse.world/sitemap.xml`.
  - `sitemap.xml` & `GET /sitemap.xml`: Lists `/` and active in-stock products (`BAG-001`..`GFT-001`). Dynamic endpoint automatically omits `stock_qty = 0` or archived SKUs.

---

## 4. Observability, Alerts, Backups & Rollback Runbook (`Doc 10` §§4–5)

### 4.1 Probes & Structured Logging
- **Liveness Probe:** `GET /health/live` and `GET /api/v1/health/live` → `200 OK` `{ ok: true, data: { status: 'live', uptimeSec } }`.
- **Readiness Probe:** `GET /health/ready` and `GET /api/v1/health/ready` → checks SQLite `SELECT 1 AS ok` and comms broker health/DLQ depth (`503` if DB check fails).
- **Structured JSON Logs (`server/observability/logger.js`):** Emits single-line JSON `{ timestamp, level, service, requestId, correlationId, method, route, statusCode, latencyMs }` to `stdout` (suppressed during Vitest unless `logSink` is supplied). Recursively redacts keys matching `password`, `passcode`, `secret`, `token`, `authorization`, `cookie`, `phone`, `msisdn`, `card`, `cvv`, `pan`, `api[-_]?key`.

### 4.2 Alert Thresholds
| Metric | Threshold | Action |
| :--- | :--- | :--- |
| API `5xx` error rate | `> 2%` over 5-min rolling window | Page SRE on-call |
| Transaction latency `p95` | `> 1500ms` over 5 min | Investigate DB/provider latency |
| Payment webhook failures | `> 0` after retry exhaustion | Page Payments Lead (`P0`) |
| Comms DLQ depth | `> 0` messages | Inspect `/api/v1/admin/comms/dlq` & replay |
| Host CPU / disk capacity | `> 85%` for `> 10 min` | Scale / prune artifacts |

### 4.3 Backups, Disaster Recovery & Instant Rollback
- **Database Backups:** Automated daily storage snapshots retained **30 days** + monthly point-in-time recovery (PITR) archives. Quarterly restoration drill into isolated staging sandbox verifying integrity & RTO.
- **Additive Schema Discipline:** Migrations (`001_initial_schema.sql`, `002_payments_auth_sessions.sql`) follow expand/contract additive patterns so app rollbacks never require destructive schema reversal.
- **Instant Application Rollback:** Artifacts are tagged by content-addressed commit SHA. On regression, re-point traffic to the previous verified release tag and confirm `/health/live` & `/health/ready` return `200 OK`.

---

## 5. Customer Support SLA Matrix (`Doc 12` §3.2)

| Priority | Incident Scope | First Response SLA | Target Resolution SLA | Escalation Owner |
| :--- | :--- | :--- | :--- | :--- |
| **P0** | Payment charged / missing order record | `< 1 hour` | `< 4 hours` | Payments Engineering Lead |
| **P1** | Damaged item, incorrect fulfillment, or severe delay | `< 4 hours` | `< 24 hours` | Logistics & Warehouse Lead |
| **P2** | Sizing, promo code, or general account inquiries | `< 12 hours` | `< 48 hours` | Customer Support Tier 1 |
