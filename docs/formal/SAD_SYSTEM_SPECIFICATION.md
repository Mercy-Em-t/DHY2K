# dollhouse Y2K (`DHY2K`) — Formal Systems Analysis & Design (SAD) Specification

**Methodology:** Dennis, Wixom & Roth — *Systems Analysis and Design (5th Edition)* (`systems-analysis-and-design-protocol`)  
**Repository Baseline:** `https://github.com/Mercy-Em-t/DHY2K.git` (`main` @ `0302d97`)  
**Date:** December 20, 2026  
**Status:** Phases 0–7 + Backlog (`BKL-004`, `BKL-005`, `BKL-006`, `BKL-007`, `USR-001`, `QA-FFX`) Implemented & Verified

---

## Phase 1 — Planning

### 1.1 System Request
- **Project Sponsor:** Mercy Emurugat / dollhouse Y2K Storefront Operations (Nairobi, Kenya & International)
- **Business Need:** Convert a static single-file Y2K / Windows 98 e-commerce prototype (`index.html`, SHA-256 `7a7387cd1f32cee01bc3374571fd61b15547c210f067585654d0f5479319d14b`) into a production-ready, dual-currency (`KES` default / `USD` toggle), test-driven storefront supporting domestic M-PESA Daraja STK Push, international Stripe Checkout, atomic inventory reservation, reliable multi-channel communications, and executive MIS telemetry.
- **Tangible Value:** Eliminates overselling and floating-point pricing errors via integer-cent accounting; unlocks domestic Kenya mobile-money conversion (KSh 450–3,800, free standard shipping at KSh 2,500+) alongside USD international sales ($14–$68, free standard shipping at $50.00+); automates order alerts and anomaly/reorder KPIs.
- **Intangible Value:** Distinctive Y2K Windows 98 brand identity, WCAG 2.1 AA accessibility, Kenya DPA/GDPR-aligned transparency, and repeatable zero-regression TDD/CI discipline.
- **Special Constraints:**
  - Preserve authentic Y2K aesthetic (bubblegum pink, baby blue, lavender, Win98 chrome, fixed taskbar, zero horizontal overflow on `360×800` & `375×812`).
  - Strict integer minor-unit currency invariant: `subtotalCents - discountCents + shippingCents + taxCents === totalCents`.
  - Zero raw `innerHTML` / `outerHTML` / `document.write` / `eval` / inline JS event handlers anywhere.
  - Zero native C++ npm dependencies on Node 24 (`node:sqlite`, `crypto.argon2Sync`).

### 1.2 Feasibility Analysis
- **Technical Feasibility:** **High (Validated).** Built entirely on Node `v24.20.0` built-ins (`node:sqlite`, `node:crypto` Argon2id, `node:http`), vanilla ES modules, Tailwind CSS v3 compiled locally (`31 KB`), Vitest `5.1.2`, and Playwright `1.66.1`. Remaining technical risks (single-writer SQLite scaling, live external gateway adapters) are tracked explicitly in `GAP_ANALYSIS_AND_IMPROVEMENTS.md`.
- **Organizational Feasibility:** **High.** Aligned with 7-role agentic execution governance, `P0`–`P2` customer support SLA matrix, and self-serve Win98 Help/Legal center (`BKL-006`).
- **Economic Feasibility (`feasibility_calc.py`, 3-year USD projection @ 12% discount rate):**
  *(KES equivalent at ~130 KES/USD shown for planning reference: Dev ≈ KSh 5.85M, NPV ≈ KSh 9.80M.)*

| Financial Metric | Year 0 (Dev) | Year 1 | Year 2 | Year 3 | Total (PV) |
|---| ---: | ---: | ---: | ---: | ---: |
| **Total Benefits (Nominal)** | $0.00 | $38,000.00 | $68,000.00 | $105,000.00 | - |
| **PV of Benefits (12%)** | $0.00 | $33,928.57 | $54,209.18 | $74,736.93 | **$162,874.68** |
| **Total Costs (Nominal)** | $45,000.00 | $14,000.00 | $18,000.00 | $22,000.00 | - |
| **PV of Costs (12%)** | $45,000.00 | $12,500.00 | $14,349.49 | $15,659.17 | **$87,508.66** |
| **Net Present Value (Annual)** | $-45,000.00 | $21,428.57 | $39,859.69 | $59,077.76 | **$75,366.03** |
| **Cumulative Net Cash Flow (NPV)** | $-45,000.00 | $-23,571.43 | $16,288.27 | $75,366.03 | - |

- **Required Rate of Return (Discount Rate):** `12%`
- **Cumulative Net Present Value (NPV):** **`$75,366.03`**
- **Return on Investment (ROI):** **`86.12%`**
- **Break-Even Point (Payback Period):** **Year 2 (`1.59 years` / ~19 months)**
- **Financial Recommendation:** **Viable (ACCEPT)**

### 1.3 Work Breakdown Structure (WBS) & Execution Ledger
| Phase | Commit | Scope | Gate Status |
| :--- | :--- | :--- | :--- |
| **Phase 0** | `b012e30` | Baseline prototype, SHA-256 lock, Vitest/Playwright harness, screenshots | PASS |
| **Phase 1** | `0c97433` | 6 pure FSM reducers (`T5`), `T4` sanitization, integer-cent math, `src/app.js` | PASS |
| **Phase 2** | `453537e` | `apiClient.js`, 12 `T3` endpoints, fault injection, `BKL-001`–`BKL-003` | PASS |
| **Phase 3** | `d44bf82` | 13-table 3NF schema (`001`), seeder (12 SKUs / 1,629 stock), 7 DSA modules | PASS |
| **Phase 4** | `7345605` | Migration `002`, live REST API, atomic checkout, M-PESA/Stripe, Argon2id/RBAC | PASS |
| **Phase 5** | `a345964` | `P0`–`P3` comms broker, 6 adapters, circuit breaker, backoff/jitter, DLQ | PASS |
| **Phase 6** | `b1f866e` | Math/Stats/Discrete/Calculus engines, `TPS → MIS → DSS` KPI endpoint | PASS |
| **Phase 7** | `8dc2b7c` | `USR-001`, `BKL-006`, SEO/JSON-LD, logger, health probes, CI/CD, QA manifest | PASS |
| **Hardening** | `80822e6`..`0302d97` | 5-ring regression guard, `BKL-004` local CSS/CSP, `BKL-005` assets/audio, `QA-FFX`, `BKL-007` RAG | PASS |

**Gate 1 Sign-Off:** **APPROVED** — `NPV = $75,366.03 > 0`, technical feasibility proven on Node 24, WBS complete.

---

## Phase 2 — Analysis & Requirements

### 2.1 Functional & Non-Functional Requirements Traceability Matrix (RTM)

| Req ID | Requirement Summary | Primary Module(s) | Automated Verification |
| :--- | :--- | :--- | :--- |
| `FR-01` | Browse, filter by Quick Links category, sort, and debounce-search 12-SKU catalog | `apiClient.js`, `src/data/catalog.js`, `src/dsa/prefixTrie.js`, `server/app.js` | `api-client.test.js`, `dsa.test.js`, `phase2-api-integration.spec.js` |
| `FR-02` | Toggle dual currency (`KES` default / `USD`) updating banners, catalog, and cart | `src/utils/currency.js`, `src/app.js`, `server/app.js` | `cart-and-promo.test.js`, `regression-guard.test.js`, `phase1-workflows.spec.js` |
| `FR-03` | Deterministic cart add/update/remove & promo (`Y2KBABE10`, case-insensitive, single-code) | `src/state/cart.js`, `src/fsm/addToCartFSM.js`, `src/fsm/promoApplyFSM.js` | `fsm.test.js`, `cart-and-promo.test.js`, `phase1-workflows.spec.js` |
| `FR-04` | Atomic checkout with live stock validation, decrement, and immutable price snapshot | `server/app.js` (`BEGIN IMMEDIATE`), `db/migrations/001_initial_schema.sql` | `backend-api.test.js`, `phase4-live-api.spec.js` |
| `FR-05` | M-PESA STK Push, Stripe sessions, idempotent webhooks, restock on fail, refunds | `server/payments/paymentFSM.js`, `server/app.js`, `002_payments_auth_sessions.sql` | `backend-api.test.js` |
| `FR-06` | Argon2id auth, signed `HttpOnly` sessions, guest-to-user cart merge, 4-role RBAC | `server/auth/security.js`, `server/app.js` | `backend-api.test.js`, `phase4-live-api.spec.js` |
| `FR-07` | Win98 desktop windows (min/max/close/restore), Start Menu, live clock, tray chips | `src/fsm/windowFSM.js`, `src/fsm/startMenuFSM.js`, `src/state/clock.js` | `player-clock-window.test.js`, `phase1-workflows.spec.js` |
| `FR-08` | 8-track playlist player with async `HTMLAudioElement` loading & `AUDIO_ERROR` recovery | `src/fsm/playerButtonFSM.js`, `src/app.js`, `assets/audio/*.mp3` | `fsm.test.js`, `phase7-vvt-signoff.spec.js` |
| `FR-09` | Newsletter club signup with `T4` email BVA & duplicate `409` handling | `src/fsm/newsletterFSM.js`, `src/utils/sanitize.js`, `server/app.js` | `io-domain.test.js`, `phase1-workflows.spec.js`, `phase4-live-api.spec.js` |
| `FR-10` | Priority comms broker (`P0`–`P3`), 6 adapters, circuit breaker, backoff/jitter, DLQ | `src/engines/comms/*`, `server/app.js` | `comms-engine.test.js` |
| `FR-11` | Math/Stats/Discrete/Calculus engines + `TPS → MIS → DSS` KPI API | `src/engines/math/*`, `src/engines/mis/*`, `server/app.js` | `math-mis.test.js` |
| `FR-12` | Win98 Legal & Help Center modal + persisted Cookie Preferences (`dh_cookie_consent`) | `src/data/legalCopy.js`, `src/app.js`, `index.html` | `phase7-production-readiness.test.js`, `phase7-vvt-signoff.spec.js` |
| `FR-13` | SEO head, OG/Twitter cards, JSON-LD `Store`/`BreadcrumbList`/`ItemList`, crawl files | `index.html`, `robots.txt`, `sitemap.xml`, `server/app.js` | `phase7-production-readiness.test.js`, `regression-guard.test.js` |
| `FR-14` | Liveness/Readiness probes + structured JSON logging with PII/secret redaction | `server/observability/logger.js`, `server/app.js` | `phase7-production-readiness.test.js` |
| `NFR-OP` | Cross-browser parity (Chromium, WebKit smoke, Linux CI Firefox gate); zero mobile overflow | `index.html`, `assets/styles.css`, `playwright.config.js` | `phase7-vvt-signoff.spec.js` (`360×800`..`1440×900`) |
| `NFR-PF` | Minified local CSS (`31 KB`), lazy-loaded product WebPs, `8s` `AbortController` timeout | `assets/styles.css`, `apiClient.js`, `src/app.js` | `regression-guard.test.js`, `api-client.test.js` |
| `NFR-SEC` | Zero `innerHTML`/unsafe sinks, strict `script-src 'self'` CSP, HMAC-SHA256, rate limit | `server/app.js`, `server/auth/security.js` | `phase0-baseline.test.js`, `phase7-production-readiness.test.js` |
| `NFR-CU` | Dual Kenya/International culture (`KES` inclusive 16% VAT / `USD` 0% export, EAT SLAs) | `src/utils/currency.js`, `server/payments/paymentFSM.js`, `src/data/legalCopy.js` | `regression-guard.test.js` (Ring 3 exhaustive sweep) |

### 2.2 Fully Dressed Core Use Cases (`UC-01`..`UC-06`)
- **`UC-01` Browse & Filter Catalog:** *Trigger:* Page load / search input / Quick Links click. *Normal:* Debounced 250ms query → `GET /api/v1/products` → renders lazy WebP cards + badges. *Alternate:* Empty match displays resettable `"clear search"`. *Exception:* API error shows Y2K toast without clearing UI.
- **`UC-02` Apply Promo Code (`Y2KBABE10`):** *Trigger:* Submit `#promo-form`. *Normal:* `sanitizePromoCode` trims zero-width chars, uppercases → `POST /api/v1/cart/promo` → `10%` integer discount rounded cleanly. *Exception:* Blank → `400 EMPTY_PROMO`; invalid → `422 INVALID_PROMO`.
- **`UC-03` Execute Atomic Checkout:** *Trigger:* `POST /api/v1/checkout/session`. *Normal:* `BEGIN IMMEDIATE` checks live stock, decrements `products.stock_qty`, snapshots `unit_price_cents_snapshot`, calculates shipping + 16% inclusive KES VAT, clears cart, emits `ORDER_CREATED` & optional `STOCK_LOW`. *Exception:* Empty cart → `400`; insufficient stock → `ROLLBACK` + `409 OUT_OF_STOCK`.
- **`UC-04` Settle Payment Webhook (M-PESA / Stripe):** *Trigger:* Gateway callback POST. *Normal:* Verify HMAC-SHA256 (`timingSafeEqual`) → dedup on `UNIQUE(provider, provider_event_id)` → FSM transition `awaiting_stk|authorized → paid`. *Exception:* Duplicate event returns `200` idempotent no-op; failed payment restores stock.
- **`UC-05` Authenticate & Merge Guest Cart:** *Trigger:* `POST /api/v1/auth/login`. *Normal:* Verify Argon2id hash → merge `dh_guest` cart items into account cart atomically → rotate signed `HttpOnly` session cookie. *Exception:* Bad creds → `401`; burst → `429 RATE_LIMITED`.
- **`UC-06` Dispatch & Recover Comms Event:** *Trigger:* Domain event (`ORDER_CREATED`, `PAYMENT_CONFIRMED`, `STOCK_LOW`, etc.). *Normal:* 24h `correlationId` dedup → `P0`–`P3` `PriorityQueue` → channel adapter delivery logged to `message_notifications`. *Exception:* 5 consecutive failures open circuit (30s) triggering `WHATSAPP → EMAIL` fallback; retry exhaustion routes to DLQ + non-recursive `P0 ADMIN_ALERT`.

### 2.3 Process Models (Context Diagram & Level 0 DFD)

```mermaid
flowchart LR
    E1["Shopper"] <-->|"Queries, Cart, Auth, Receipts"| SYS(("0.0 dollhouse Y2K<br/>E-Commerce System"))
    E2["M-PESA Daraja"] <-->|"STK Push / Signed Callbacks"| SYS
    E3["Stripe Gateway"] <-->|"Session / HMAC Webhooks"| SYS
    E4["Store Admin / Ops"] <-->|"MIS KPIs, DLQ Replay, Alerts"| SYS
```

```mermaid
flowchart TD
    E1["E1 Shopper"]
    E2["E2 M-PESA Daraja"]
    E3["E3 Stripe Gateway"]
    E4["E4 Store Admin / Ops"]

    P1(("1.0 Browse Search<br/>Catalog"))
    P2(("2.0 Manage<br/>Shopping Cart"))
    P3(("3.0 Execute Atomic<br/>Checkout"))
    P4(("4.0 Authenticate<br/>User Sessions"))
    P5(("5.0 Dispatch<br/>Transactional Comms"))
    P6(("6.0 Aggregate<br/>MIS KPIs"))

    D1[("D1 Catalog & Media")]
    D2[("D2 Carts & Promos")]
    D3[("D3 Orders & Payments")]
    D4[("D4 Users & Sessions")]
    D5[("D5 Comms & Analytics")]

    E1 --> P1 --> E1
    D1 --> P1
    E1 --> P2 --> E1
    D1 --> P2
    P2 <--> D2
    E1 --> P3 --> E1
    D2 --> P3
    P3 --> D1
    P3 --> D3
    P3 <--> E2
    P3 <--> E3
    P3 --> P5
    E1 --> P4 --> E1
    P4 <--> D4
    P4 --> D2
    P5 --> D5
    P5 --> E1
    P5 <--> E4
    E1 --> P6
    D3 --> P6
    P6 --> D5
    E4 <--> P6
```

**DFD Syntax Audit (`dfd_validator.py` on `docs/formal/models/dfd_level0.json`):**
> `PASS: 0 error(s), 0 warning(s).` (0 Black Holes, 0 Miracles, 0 Illegal Entity↔Entity / Store↔Store / Entity↔Store flows.)

### 2.4 Data Model (ERD — 18 Normalized Tables across Migrations `001` + `002`)

```mermaid
erDiagram
    USERS ||--o{ USER_SESSIONS : holds
    USERS ||--o{ CARTS : owns
    USERS ||--o{ ORDERS : places
    CATEGORIES ||--o{ PRODUCTS : groups
    PRODUCTS ||--o{ MEDIA_ASSETS : displays
    CARTS ||--o{ CART_ITEMS : contains
    PRODUCTS ||--o{ CART_ITEMS : referenced_by
    PROMO_CODES ||--o{ CARTS : applied_to
    PROMO_CODES ||--o{ ORDERS : discounted
    ORDERS ||--|{ ORDER_ITEMS : snapshots
    PRODUCTS ||--o{ ORDER_ITEMS : ordered_as
    ORDERS ||--o{ PAYMENTS : settled_by
    PAYMENTS ||--o{ PAYMENT_EVENTS : logs
    ORDERS ||--o{ REFUNDS : reverses
    PAYMENTS ||--o{ REFUNDS : against
    ORDERS ||--o{ SHIPMENTS : fulfills
```

*(Standalone domain tables: `playlist_tracks`, `newsletter_subscribers`, `message_notifications`, `analytics_events`.)*

**3NF Normalization Verification (`normalization_analyzer.py`):**
- `order_items` (`normalization_order_items.json`): **`3NF (Third Normal Form)`** — 0 1NF/2NF/3NF violations. *(Note: `unit_price_cents_snapshot` is an intentional historical point-in-time fact, not a transitive dependency on mutable `products.price_cents`.)*
- `orders` (`normalization_orders.json`): **`3NF (Third Normal Form)`** — 0 1NF/2NF/3NF violations.

**Gate 2 Sign-Off:** **APPROVED** — RTM complete, DFD passes with 0 errors/warnings, ERD verified 3NF.

---

## Phase 3 — System Design

### 3.1 n-Tier Cloud Architecture
```mermaid
flowchart TB
    Client["Browser Client<br/>index.html + assets/styles.css (31 KB)<br/>src/app.js + 6 Pure FSMs + apiClient.js"]
    Edge["CDN / Reverse Proxy<br/>TLS 1.3 · Static WebP/MP3/CSS · robots/sitemap"]
    API["Node 24 HTTP API (server/app.js)<br/>Auth/RBAC · Rate Limiter · Payment FSM<br/>Comms Broker (P0-P3) · MIS Engine · JSON Logger"]
    DB[("SQLite (node:sqlite) / Target: Managed Postgres<br/>18 3NF Tables · WAL/FK Enforced")]
    Ext["External Services<br/>M-PESA Daraja · Stripe · Email · WhatsApp · SMS"]

    Client --> Edge --> API
    API --> DB
    API --> Ext
```

### 3.2 Structure Chart, Cohesion & Coupling
- **Functional Cohesion (High):** Every module in `src/fsm/` (`addToCartFSM`, `playerButtonFSM`, `promoApplyFSM`, `newsletterFSM`, `startMenuFSM`, `windowFSM`), `src/dsa/` (`SkuHashMap`, `PrefixTrie`, `LRUCache`, `CircularPlaylist`, `WindowZStack`, `CategoryTree`, `PriorityQueue`), `src/engines/math/`, and `src/utils/` performs exactly one pure, deterministic responsibility.
- **Data Coupling (Low):** FSM reducers accept plain `{ state, event }` data and return `{ state, effects }` — zero DOM references or global singletons. UI mutations live exclusively in `src/app.js`.
- **Minor Control Coupling Note:** `apiClient.js` toggles between mock and live execution via `config.useMockApi` — acceptable adapter boundary per `T3`.

### 3.3 Data Storage Design & 3-Year Volumetric Sizing
Formula: $\text{Year 3 Size} = \text{Avg Row Size} \times \text{Estimated Rows} \times 1.35\text{ (index & growth overhead)}$

| Table Group | Avg Row (bytes) | Year 3 Est. Rows | Raw Data (MB) | With 1.35× Overhead (MB) |
| :--- | ---: | ---: | ---: | ---: |
| `products` + `categories` + `media_assets` | 480 | 1,500 | 0.69 | 0.93 |
| `users` + `user_sessions` | 360 | 120,000 | 41.20 | 55.62 |
| `carts` + `cart_items` | 180 | 250,000 | 42.92 | 57.94 |
| `orders` + `order_items` + `payments` + `payment_events` | 320 | 320,000 | 97.66 | 131.84 |
| `message_notifications` | 420 | 450,000 | 180.24 | 243.33 |
| `analytics_events` | 260 | 5,000,000 | 1,239.78 | 1,673.70 |
| **Total 3-Year Projected Storage** | — | **6,141,500** | **1,602.49 MB** | **2,163.36 MB (~2.11 GB)** |

**Gate 3 Sign-Off:** **APPROVED** — Clean n-tier topology, functional cohesion/data coupling confirmed, 3-year storage sized (`~2.11 GB`), additive migrations (`001`, `002`) with B-Tree & partial unique indexes.

---

## Phase 4 — Implementation & Transition

### 4.1 4-Stage Testing Status
| Stage | Tooling / Suite | Result |
| :--- | :--- | :--- |
| **1. Unit & Invariant Testing** | Vitest (`13` files: FSM, I/O, Currency, DSA, Math/MIS, Comms, Logger, Regression Guard) | **109/109 PASS** (`2.43s`) |
| **2. Integration & Contract Testing** | `backend-api.test.js`, `db-schema.test.js`, `api-client.test.js`, `phase7-production-readiness.test.js` | **100% PASS** (SQLite FK/CHECK, Argon2id, HMAC, probes) |
| **3. System / E2E Testing** | Playwright Chromium (`19` tests across `360×800`–`1440×900`) + WebKit `27.2` smoke + CI Linux Firefox gate | **19/19 Chromium PASS** (`31.2s`) |
| **4. UAT & Visual Sign-Off** | `docs/qa-signoff-manifest.md`, `USR-001` mobile header visually verified, `BKL-006` legal copy verified | **PASS** (0 open S1/S2 defects) |

### 4.2 Cutover, Rollback & Lewin's Change Management
- **Recommended Cutover Strategy:** **Phased / Pilot Conversion** — Stage 1: Nairobi internal team pilot with live Daraja sandbox + Stripe test mode; Stage 2: Soft launch (`useMockApi: false`) to newsletter VIP cohort (`Y2KBABE10`); Stage 3: Full public cutover behind TLS 1.3 CDN.
- **Rollback Plan:** Immutable commit-SHA container/edge tags + strictly additive DB migrations enable instant pointer rollback with `/health/live` & `/health/ready` verification.
- **Lewin's Change Model:**
  - *Unfreeze:* Communicate `P0`–`P2` support SLA matrix and runbook drills; replace ad-hoc spreadsheets with `GET /api/v1/admin/mis/kpis`.
  - *Change:* Train operations on DLQ inspection/replay (`/api/v1/admin/comms/dlq`), refunds (`POST /orders/:id/refunds`), and 14-day return SOP.
  - *Refreeze:* Enforce CI gates (`npm run verify:regression`, `npm test`, Playwright Chromium + Firefox) on every PR to `main` plus quarterly backup restore drills.

**Gate 4 Audit Note:** All functional, security, and E2E gates pass (`0` open S1/S2 defects). **Action item before enterprise launch:** add `@vitest/coverage-v8` to quantitatively certify the SAD Gate 4 `>= 85%` code coverage target (tracked as `RSK-10` / Improvement #8).
