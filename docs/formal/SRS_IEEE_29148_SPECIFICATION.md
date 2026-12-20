# dollhouse Y2K (`DHY2K`) — Formal Software Requirements Specification (ISO/IEC/IEEE 29148:2018)

**Protocol:** 10-Phase Requirements Engineering (`requirements-engineering-protocol`)  
**Standards:** ISO/IEC/IEEE 29148:2018 · ISO/IEC 25010 · Kano Model · ISO 31000 · Jackson-Zave (1997)  
**Codebase Baseline:** `DHY2K` (`main` @ `0302d97`)  
**Date:** December 20, 2026

---

## Phase 1 — Feature Catalog (5 Operational Domains)

| Domain | Shipped v1.0 Baseline | v1.1 / v2.0 Expansion Candidates |
| :--- | :--- | :--- |
| **1. Storefront & Discovery** | 12-SKU catalog, Quick Links filter, 250ms debounced search, `PrefixTrie`, `LRUCache(15)`, dual `KES`/`USD` toggle, single-row mobile header (`USR-001`), SEO/JSON-LD/sitemap/robots | Wishlist sync, multi-attribute facet filters, outfit recommender UI (`src/engines/math/discrete.js` BFS) |
| **2. Cart, Pricing & Promos** | Integer-cent math, free-shipping progress meter (`KSh 2,500` / `$50`), `Y2KBABE10` promo FSM, bottom gift marquee (`KSh 3,750` / `$75`) | Tiered bundle promos, multi-currency wallet, gift-card redemption flow |
| **3. Checkout, Payments & Fulfillment** | Atomic `BEGIN IMMEDIATE` checkout, immutable price snapshots, 16% inclusive KES VAT, M-PESA STK Push, Stripe Checkout session, HMAC-SHA256 idempotent webhooks, failed-callback restock, partial/full refunds | Frontend multi-step Checkout modal, live Daraja/Stripe HTTP adapters, automated courier tracking sync |
| **4. Identity, Legal & Security** | Argon2id hashing, signed `HttpOnly` sessions, guest-to-user cart merge, 4-role RBAC, sliding-window rate limits, Win98 Legal/FAQ reader + Cookie Preferences (`BKL-006`), local CSS + `script-src 'self'` CSP, zero `innerHTML` | Frontend Sign-In/Register modal, double-submit CSRF tokens, self-serve Kenya DPA/GDPR export & delete APIs |
| **5. Experience, Comms & MIS** | 6 pure FSMs, Win98 desktop chrome/Start Menu/tray, 8-track audio player with `AUDIO_ERROR` recovery, `P0`–`P3` comms broker + circuit breaker + DLQ, `TPS → MIS → DSS` KPI API, structured JSON logger | Studio photography/licensed audio CDN, admin MIS React/HTML dashboard, consent-gated frontend telemetry |

---

## Phase 2 — Actor Taxonomy & UML Use Case Modeling (`UC-01`..`UC-18`)

- **Primary Actors:** Guest Shopper, Registered Shopper, Support Agent, Store Admin / Ops.
- **Secondary Actors:** M-PESA Daraja Gateway, Stripe Gateway, Messaging Providers (Email/WhatsApp/SMS), Search Engine Crawlers.

```mermaid
flowchart LR
    Guest["Guest Shopper"]
    User["Registered Shopper"]
    Support["Support Agent"]
    Admin["Store Admin / Ops"]
    MPESA["M-PESA Daraja"]
    Stripe["Stripe Gateway"]
    Bot["Search Crawler"]

    UC01(["UC-01 Browse Catalog & Filter"])
    UC02(["UC-02 Search Products"])
    UC03(["UC-03 Toggle KES/USD & Manage Cart"])
    UC04(["UC-04 Apply Promo Y2KBABE10"])
    UC05(["UC-05 Create Atomic Checkout"])
    UC06(["UC-06 Pay via M-PESA STK Push"])
    UC07(["UC-07 Pay via Stripe Checkout"])
    UC08(["UC-08 Register / Login & Merge Cart"])
    UC09(["UC-09 Subscribe to Club Newsletter"])
    UC10(["UC-10 Play 8-Track Playlist"])
    UC11(["UC-11 Deliver Priority Notifications"])
    UC12(["UC-12 Inspect & Replay Comms DLQ"])
    UC13(["UC-13 Ingest Analytics Telemetry"])
    UC14(["UC-14 View MIS KPIs"])
    UC15(["UC-15 Read Legal/FAQ & Set Cookies"])
    UC16(["UC-16 Issue Partial/Full Refund"])
    UC17(["UC-17 Manage Desktop Windows & Tray"])
    UC18(["UC-18 Index SEO / Sitemap / Robots"])

    Guest --> UC01 & UC02 & UC03 & UC04 & UC05 & UC09 & UC10 & UC15 & UC17
    User --> UC03 & UC05 & UC06 & UC07 & UC08 & UC15
    UC06 <--> MPESA
    UC07 <--> Stripe
    UC05 --> UC11
    Admin --> UC12 & UC14
    Support --> UC16
    Guest -.-> UC13
    Bot --> UC18
```

---

## Phase 3 — User Story Decomposition (`Given / When / Then`)

- **`US-01` (`UC-03`):** *As a Kenyan or international shopper*, I want to switch between `KES` and `USD` so prices and free-shipping banners reflect my currency.
  - **Given** a cart containing `starlet-bag` (`KSh 1,800`), **When** I click `#currency-toggle`, **Then** the badge switches to `USD`, prices display `$36.00`, the top banner shows `$50`, and the integer-cent equation remains balanced.
- **`US-02` (`UC-04`):** *As a shopper*, I want to apply `y2kbabe10` case-insensitively and receive 10% off my subtotal.
  - **Given** a non-empty cart, **When** I submit `y2kbabe10` in `#promo-form`, **Then** `promoApplyFSM` transitions `idle → validating → applied`, displaying `Y2KBABE10` pill and subtracting `Math.round(subtotalCents * 0.10)`.
- **`US-03` (`UC-05`):** *As the store owner*, I want checkout to fail atomically on insufficient stock so items are never oversold.
  - **Given** `stock_qty = 1`, **When** a shopper submits quantity `2` to `POST /api/v1/checkout/session`, **Then** SQLite executes `ROLLBACK`, `stock_qty` stays `1`, and the API returns HTTP `409 OUT_OF_STOCK`.
- **`US-04` (`UC-06`/`UC-07`):** *As a shopper*, I want duplicate payment callbacks to settle my order only once.
  - **Given** a settled `payment_events` row with `(provider, provider_event_id)`, **When** the gateway retries the webhook, **Then** the server returns `200` without double-charging, double-decrementing stock, or duplicating notifications.
- **`US-05` (`UC-10`):** *As a shopper*, I want clear feedback if an audio track fails to load.
  - **Given** `/assets/audio/*.mp3` returns `404`, **When** I click `#play-pause-btn`, **Then** `playerButtonFSM` enters `error`, showing `!`, `aria-label="Retry audio"`, and `unavailable` status with zero page errors.
- **`US-06` (`UC-15`):** *As a privacy-conscious shopper*, I want to inspect Terms/Privacy/Cookies and save my cookie consent choices.
  - **Given** I click `cookie preferences` in the footer, **When** I toggle `Preferences` on and submit, **Then** `localStorage.dh_cookie_consent` saves `{ necessary: true, preferences: true, ... }` and `Strictly Necessary` remains locked checked & disabled.

---

## Phase 4 — Behavioral Workflow Models

```mermaid
flowchart TD
    Start(["Shopper Clicks Checkout"]) --> Begin["BEGIN IMMEDIATE Transaction"]
    Begin --> Stock{"Live stock_qty >= qty?"}
    Stock -- "No" --> Rollback["ROLLBACK + Return 409 OUT_OF_STOCK"]
    Stock -- "Yes" --> Snap["Snapshot unit_price_cents<br/>Decrement stock · Compute 16% Inclusive VAT"]
    Snap --> Commit["COMMIT Order (pending) + Clear Cart"]
    Commit --> Emit["Publish ORDER_CREATED (P1) & Optional STOCK_LOW (P0)"]
    Emit --> Pay["Initiate M-PESA STK / Stripe Session"]
    Pay --> Hook{"Signed Webhook Received"}
    Hook -- "Duplicate event_id" --> AckDup["Return 200 Idempotent No-Op"]
    Hook -- "Success" --> Paid["Transition FSM -> paid<br/>Emit PAYMENT_CONFIRMED"]
    Hook -- "Failure" --> Restock["Transition FSM -> failed<br/>Restore stock_qty"]
```

---

## Phase 5 — ISO/IEC 25010 Quality Attributes (14 Verified Targets)

| # | Characteristic | Attribute / Metric | Target SLA | Current Status (`0302d97`) |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Functional Suitability | Currency accounting equation | `0` mismatches | **PASS** (Ring 3 exhaustive sweep) |
| 2 | Performance Efficiency | Static CSS payload size | `< 50 KB` min | **PASS** (`31.3 KB` `assets/styles.css`) |
| 3 | Performance Efficiency | API request timeout guard | `<= 8,000 ms` | **PASS** (`AbortController` in `apiClient.js`) |
| 4 | Performance Efficiency | RAG local semantic query latency | `< 50 ms` | **PASS** (`10.97 ms` over 246 cards) |
| 5 | Compatibility | Viewports (`360×800`..`1440×900`) | `0 px` horiz overflow | **PASS** (Chromium 19/19 + WebKit 27.2) |
| 6 | Usability | Mobile `<header>` density (`USR-001`) | 1 row, `<= 195 px` | **PASS** (Visually verified `360×800` & `375×812`) |
| 7 | Usability | Reduced motion & ARIA names | `100%` compliant | **PASS** (`phase7-vvt-signoff.spec.js`) |
| 8 | Reliability | Webhook idempotency | `100%` dedup | **PASS** (`UNIQUE(provider, provider_event_id)`) |
| 9 | Reliability | Provider outage circuit breaker | Open @ 5 fails / 30s | **PASS** (`WHATSAPP → EMAIL` fallback + DLQ) |
| 10 | Security | Unsafe DOM/JS sinks | `0` occurrences | **PASS** (Static audit across all layers) |
| 11 | Security | Password storage | Argon2id | **PASS** (Node 24 `crypto.argon2Sync`) |
| 12 | Security | Script CSP enforcement | `script-src 'self'` | **PASS** (Verified live on HTML & API) |
| 13 | Maintainability | Automated regression guard | 5-ring CI gate | **PASS** (`8/8` + `109/109` Vitest) |
| 14 | Portability | Zero native C++ npm addons | Node 24 built-ins only | **PASS** (`node:sqlite`, `node:crypto`) |

---

## Phase 6 — Kano Prioritization Plane (`kano_evaluator.py`)

- **Must-Be ($M$) [Basic / Hygiene]:** `4` features (Non-negotiable MVP baseline)
- **One-Dimensional ($O$) [Performance]:** `4` features (Linear satisfaction driver)
- **Attractive ($A$) [Delighters]:** `3` features (Key competitive differentiators)
- **Indifferent ($I$):** `1` feature

| Feature ID | Feature Name | $\mu_{\text{func}}$ | $\mu_{\text{dys}}$ | $\sigma$ | Kano Category | CS (Better) | DS (Worse) |
|:---|:---|:---:|:---:|:---:|:---|:---:|:---:|
| **FEAT-01** | M-PESA Daraja STK Push Checkout (KES) | 4.0 | 1.0 | 0.63 | **M** (Must-Be) | +0.2 | -1.0 |
| **FEAT-02** | Atomic Checkout & Integer-Cent Currency Invariant | 3.8 | 1.0 | 0.4 | **M** (Must-Be) | +0.0 | -1.0 |
| **FEAT-03** | Dual Currency Toggle (KES Default / USD Export) | 4.8 | 1.2 | 0.4 | **O** (One-Dimensional) | +0.8 | -0.8 |
| **FEAT-04** | Y2K Win98 Desktop Chrome & 8-Track Audio Player | 5.0 | 2.8 | 0.0 | **A** (Attractive) | +1.0 | 0.0 |
| **FEAT-05** | Secret Message Promo Unlock (Y2KBABE10) | 4.8 | 2.4 | 0.4 | **A** (Attractive) | +0.8 | 0.0 |
| **FEAT-06** | Compact Single-Row Mobile Header (USR-001) | 4.8 | 1.0 | 0.4 | **O** (One-Dimensional) | +0.8 | -1.0 |
| **FEAT-07** | Win98 Legal Reader & Cookie Preferences Modal (BKL-006) | 3.6 | 1.2 | 0.49 | **M** (Must-Be) | +0.0 | -0.8 |
| **FEAT-08** | Comms Priority Queue, Circuit Breaker & DLQ Fallback | 3.8 | 1.2 | 0.4 | **M** (Must-Be) | +0.0 | -0.8 |
| **FEAT-09** | TPS-MIS-DSS Live KPI & Anomaly Dashboard API | 4.8 | 2.4 | 0.4 | **A** (Attractive) | +0.8 | 0.0 |
| **FEAT-10** | Stripe International Checkout & HMAC Webhooks | 4.6 | 1.0 | 0.49 | **O** (One-Dimensional) | +0.6 | -1.0 |
| **FEAT-11** | Quick Links Filtering & Debounced Catalog Search | 4.8 | 1.2 | 0.4 | **O** (One-Dimensional) | +0.8 | -0.8 |
| **FEAT-12** | Local Compiled Tailwind CSS & Strict CSP (BKL-004) | 3.8 | 1.6 | 0.4 | **I** (Indifferent) | +0.0 | -0.4 |

---

## Phase 7 — Quantitative Project Risk Register (`risk_matrix_calc.py`)

- **Total Risks Assessed:** `16` (`3` CRITICAL, `2` HIGH, `7` MODERATE, `4` LOW)

| Risk ID | Category | Risk Description | Prob ($P$) | Impact ($I$) | Crit ($RC$) | Tier | Affected UCs |
|:---|:---|:---|:---:|:---:|:---:|:---|:---|
| **RSK-01** | Frontend / Revenue | Missing Frontend Auth & Payment Checkout Modal UI | 0.9 | 5.0 | **4.5** | **CRITICAL** | `UC-05, UC-06, UC-08` |
| **RSK-06** | Financial / Payment | Live External Payment & Messaging Adapters Not Yet Connected | 0.8 | 4.0 | **3.2** | **CRITICAL** | `UC-06, UC-07, UC-11` |
| **RSK-02** | Architecture / Scale | Single-Writer SQLite & In-Memory Rate Limiter / Comms Queue | 0.7 | 4.5 | **3.15** | **CRITICAL** | `UC-05, UC-11, UC-12` |
| **RSK-03** | Financial / Payment | M-PESA Daraja API Downtime or Callback Delay | 0.45 | 5.0 | **2.25** | **HIGH** | `UC-06, UC-07` |
| **RSK-11** | Media / Brand | Placeholder Generated Product/OG/MP3 Assets | 0.85 | 2.5 | **2.12** | **HIGH** | `UC-01, UC-10` |
| **RSK-05** | Security / Legal | Missing Self-Serve Kenya DPA / GDPR Export & Delete APIs | 0.5 | 3.5 | **1.75** | **MODERATE** | `UC-15` |
| **RSK-09** | Accessibility / UX | Unverified Color Contrast on Bubblegum Pink Text Accents | 0.55 | 3.0 | **1.65** | **MODERATE** | `UC-01, UC-02, UC-03` |
| **RSK-07** | Analytics / Growth | Unwired Consent-Gated Frontend Analytics Telemetry | 0.65 | 2.5 | **1.62** | **MODERATE** | `UC-13, UC-14` |
| **RSK-04** | Security / Compliance | Missing Explicit CSRF Token Enforcement on Mutating Routes | 0.35 | 4.5 | **1.57** | **MODERATE** | `UC-03, UC-05, UC-08` |
| **RSK-10** | Quality / Testing | No Automated Code Coverage Gate Enforcing >= 85% | 0.6 | 2.5 | **1.5** | **MODERATE** | `UC-01, UC-05, UC-12` |
| **RSK-08** | Security / CSP | Inline style Attributes & External Google Fonts CDN | 0.4 | 3.0 | **1.2** | **MODERATE** | `UC-01, UC-02` |
| **RSK-15** | Ops / Reliability | Comms Webhook Delivery Failure & Silent Alert Drop | 0.25 | 4.0 | **1.0** | **MODERATE** | `UC-11, UC-12` |
| **RSK-16** | Ops / Security | Static Dev Server (`scripts/serve.mjs`) Lacks Production Security Headers | 0.35 | 2.5 | **0.88** | **LOW** | `UC-01` |
| **RSK-14** | Ops / Cross-Browser | Local Windows Firefox Binary Missing OS Runtime (`mozglue.dll`) | 0.3 | 2.0 | **0.6** | **LOW** | `UC-01, UC-15` |
| **RSK-12** | Financial / Security | Floating-Point Rounding Drift in Price/Tax/Discount Math | 0.1 | 5.0 | **0.5** | **LOW** | `UC-03, UC-04, UC-05` |
| **RSK-13** | Security / Injection | DOM-Based XSS via Search, Promo, or Newsletter Input | 0.1 | 5.0 | **0.5** | **LOW** | `UC-02, UC-04, UC-09` |

---

## Phase 8 — Jackson-Zave Formal Specifications (`jackson_zave_analyzer.py`)

Validation result over `docs/formal/models/jackson_zave_specs.json`:
> **`status: PASS` · `total_specifications: 6` · `total_errors: 0` · `total_warnings: 0`**

| UC ID | Specification Title | Boundary Status | Satisfaction Argument |
| :--- | :--- | :--- | :--- |
| `UC-03` | Dual-Currency Integer-Cent Cart Math | **VALID** | $E \land S \implies R$ |
| `UC-05` | Atomic Checkout & Stock Reservation | **VALID** | $E \land S \implies R$ |
| `UC-06` | Idempotent M-PESA & Stripe Webhook Settlement | **VALID** | $E \land S \implies R$ |
| `UC-08` | Argon2id Authentication & Guest Cart Merge | **VALID** | $E \land S \implies R$ |
| `UC-11` | Priority Comms Delivery, Circuit Breaker & DLQ Fallback | **VALID** | $E \land S \implies R$ |
| `UC-10` | Async Audio Playback & Error Recovery | **VALID** | $E \land S \implies R$ |

---

## Phase 9 — UI Widget I/O Table & Harel State Machines (`src/fsm/*`)

| Widget / FSM | Module | States | Key Guards & Side Effects |
| :--- | :--- | :--- | :--- |
| **Add to Cart Button** | `src/fsm/addToCartFSM.js` | `idle`, `adding`, `added`, `sold_out`, `error` | Double-click guard; `SCHEDULE_RESET` auto-revert |
| **Audio Play/Pause** | `src/fsm/playerButtonFSM.js` | `paused`, `loading`, `playing`, `error` | `asyncLoad` → `LOAD_TRACK`; `AUDIO_ERROR` → `unavailable` / `Retry audio` |
| **Promo Apply Form** | `src/fsm/promoApplyFSM.js` | `idle`, `validating`, `applied`, `invalid` | Case-insensitive `Y2KBABE10`; single code |
| **Newsletter Signup** | `src/fsm/newsletterFSM.js` | `idle`, `submitting`, `subscribed`, `error` | `T4` email BVA (`<= 254` chars); `409` duplicate feedback |
| **Start Menu** | `src/fsm/startMenuFSM.js` | `closed`, `open` | `Escape` & click-outside close + `FOCUS_TRIGGER` |
| **Window Manager** | `src/fsm/windowFSM.js` | `open`, `minimized`, `closed` (per window) | Tray chip restore & `RESTORE_ALL` |

```mermaid
stateDiagram-v2
    [*] --> paused
    paused --> loading : CLICK (asyncLoad)
    paused --> playing : CLICK (sync)
    loading --> playing : AUDIO_READY
    loading --> error : AUDIO_ERROR
    playing --> paused : CLICK
    playing --> playing : TRACK_END
    error --> loading : CLICK / SELECT_TRACK
```

---

## Phase 10 — ISO/IEC/IEEE 29148 Compliance Summary

This SRS satisfies ISO/IEC/IEEE 29148:2018 characteristics of **complete, consistent, verifiable, traceable, and unambiguous** specifications:
- All **14 FRs**, **4 NFR families**, **18 UCs**, and **16 quantified risks** trace directly to files and tests inside `DHY2K`.
- All 6 formal validation tools executed cleanly (`0` errors, `0` warnings on DFD, 3NF, and Jackson-Zave).
- Unclosed commercial launch gaps (`RSK-01`, `RSK-06`, `RSK-02`, and moderate items) are prioritized for execution in [GAP_ANALYSIS_AND_IMPROVEMENTS.md](file:///c:/Users/user/Documents/DHY2K/docs/formal/GAP_ANALYSIS_AND_IMPROVEMENTS.md).
