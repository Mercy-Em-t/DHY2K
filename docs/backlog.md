# dollhouse Y2K — Master Engineering Backlog

Living orchestrator backlog for transitioning **dollhouse Y2K** from single-file prototype to production-grade dual-currency (`KES` / `USD`) e-commerce platform inside `DHY2K` (`main`).

**Governing Sources:** `00 Master Agent Index`, `07 Agentic Execution Manual`, `11 Asset Bundle Manifest`, `T1`–`T5`, and `dollhouse Y2K - Phase 3 Seed Catalog (KES & USD)`.

---

## 1. Governance & Legend

| Dimension | Values |
| :--- | :--- |
| **Priority** | `P0` Blocker / Gate-Required · `P1` High (Next Phase) · `P2` Medium · `P3` Low / Optimization |
| **Severity (`T2`)** | `S1` Blocker · `S2` Major · `S3` Minor · `S4` Trivial |
| **Roles (`07`)** | `Orchestrator` · `Frontend & FSM` · `Test & QA` · `Backend & Data` · `Engines & DSA` · `Comms & Reliability` · `MIS & Ops` |
| **Gate Rule** | Phases execute strictly **0 → 7**. Zero open `S1`/`S2` defects before advancing. |

---

## 2. Completed Phases Ledger

| Phase | Commit | Key Deliverables | Exit Gate Result |
| :--- | :--- | :--- | :--- |
| **Phase 0** | `b012e30` | Local git init on `main`, `.gitignore`, byte-for-byte `index.html` (`7a7387cd1f32cee01bc3374571fd61b15547c210f067585654d0f5479319d14b`), zero-dependency `scripts/serve.mjs`, `vitest@5.1.2`, `jsdom@31.3.0`, `@playwright/test@1.66.1`, baseline PNGs (`1280x720`, `375x812`). | **PASS** — 2/2 Vitest, 2/2 Playwright, 0 console/page errors, `375 === 375`. |
| **Phase 1** | `0c97433` | Strict Red→Green→Refactor extraction: 6 pure FSM reducers (`T5`), `T4` sanitization & integer-cent currency guard, 12-SKU KES/USD Seed Catalog + `Y2KBABE10` + 8-track playlist, zero-`innerHTML` `src/app.js`, refactored `index.html` with `#currency-toggle`, promo drawer, `#minimized-tray`, ARIA & `prefers-reduced-motion`, fixed 1px mobile overflow on `#tamagotchi-svg`. | **PASS** — 46/46 Vitest (incl. static XSS/sink audit), 9/9 Playwright E2E (`TC-01`–`TC-16`), 0 S1/S2 defects. |
| **Phase 2** | `453537e` | Decoupled all reads/writes through root `apiClient.js` (`window.DOLLHOUSE_CONFIG`, 12 `T3` endpoints, `{ ok, data, meta }` / `{ ok, error }` envelopes, 8,000ms `AbortController`, fault injection `400`/`401`/`404`/`409`/`429`/`500` + `204` suppression + playlist `5xx` fallback), 250ms debounced search, plus `BKL-001`, `BKL-002`, and `BKL-003`. | **PASS** — 56/56 Vitest (incl. `apiClient.js` security audit), 13/13 Playwright E2E, 0 S1/S2 defects. |
| **Phase 3** | `d44bf82` | Provisioned 13-table 3NF schema (`db/migrations/001_initial_schema.sql`) via Node 24 built-in `node:sqlite`, idempotent migration runner (`db/migrate.js`) & seeder (`db/seed.js`: 7 categories, 12 SKUs / 1,629 stock, `Y2KBABE10`, 8 tracks, 12 media assets), plus all 7 core DSA modules (`src/dsa/`: `SkuHashMap`, `PrefixTrie`, `LRUCache(15)`, `CircularPlaylist`, `WindowZStack`, `CategoryTree`, `PriorityQueue`). | **PASS** — 68/68 Vitest (incl. `db/` security audit & DB integrity rejections), 13/13 Playwright E2E, 0 S1/S2 defects. |
| **Phase 4** | `7345605` | Additive migration `002_payments_auth_sessions.sql` (`user_sessions`, `payments`, `payment_events`, `refunds`, `shipments`), live HTTP REST + static server (`server/app.js`, `server/index.js`), atomic checkout with immutable `order_items` price snapshots & 16% inclusive KES VAT, M-PESA Daraja STK Push + Stripe HMAC-SHA256 idempotent webhooks + partial/full refunds, Argon2id auth + guest-to-user cart merge + 4-role RBAC + rate limiting + CSP/security headers, plus live E2E (`useMockApi: false`). | **PASS** — 74/74 Vitest (incl. `server/` security audit), 14/14 Playwright E2E (incl. cookie persistence across reload), 0 S1/S2 defects. |
| **Phase 5** | `a345964` | Networking & Communication Engine (`src/engines/comms/`): unified envelope, `P0`–`P3` priority queue reusing Phase 3 `PriorityQueue`, 6 channel adapters (`IN_APP`, `EMAIL`, `WHATSAPP`, `SMS`, `WEBHOOK` HMAC-SHA256, `ADMIN_ALERT`), 6 domain event subscriptions, 24h `correlationId` dedup, exponential backoff + full jitter, circuit breaker (`5 fails / 30s`) with `WHATSAPP → EMAIL` fallback, DLQ + `ADMIN_ALERT` escalation & replay, wired into `server/app.js` with RBAC-protected `/api/v1/admin/comms/dlq` routes. | **PASS** — 81/81 Vitest (incl. 7 chaos tests), 14/14 Playwright E2E, 0 S1/S2 defects. |
| **Phase 6** | *(HEAD)* | Mathematical, Analytical & MIS Layer (`src/engines/math/`, `src/engines/mis/`): safety stock/reorder point, 2-proportion z-test A/B evaluator, conditional co-occurrence recommender, z-score anomaly detector, set-theoretic promo engine, FSM guard evaluator, BFS outfit graph, FFD bin packing, marginal price optimizer, exponential half-life trending score, cubic easing, and `TPS → MIS → DSS` KPI pipeline (`CR`, `aovCents`, `CAR`, `PRR`, `SR`, `DSR`) wired to `POST /api/v1/analytics/events` & RBAC `GET /api/v1/admin/mis/kpis`. | **PASS** — 94/94 Vitest, 14/14 Playwright E2E, 0 S1/S2 defects. |

---

## 3A. User / Product Owner Backlog (Revisit After Every Phase)

> **Standing Orchestrator Rule:** Revisit and triage every open `USR-*` item at the close of each phase exit gate before advancing to the next phase.

| ID | Priority | Sev | Role | Target Phase | Issue & Proposed Fix | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `USR-001` | `P1` | `S2` | Frontend & UX | Revisit pre-Phase 3 / Phase 3 | **Mobile `<header>` card is disproportionately tall & wraps `contact` to an orphan row** (user screenshot on mobile `375x812`/`360x800`). **Proposed Fix:** Below `lg`, tighten card padding/gap (`py-2 gap-2`), scale down the wordmark slightly on `xs`, fit all 6 nav links in one balanced row (`grid grid-cols-6 gap-1` with compact `w-7 h-7` icon tiles and `text-[10px]` labels — zero orphan second row), and reduce search input height while keeping desktop (`lg+`) unchanged. | Open |

---

## 3B. Phase 0–1 QA Observations & Tech-Debt Backlog

| ID | Priority | Sev | Role | Target Phase | Item & Acceptance Criteria | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `BKL-001` | `P1` | `S3` | Frontend & FSM | Phase 2 | **Wire Quick Links category navigation** (`clothing`, `accessories`, `beauty`, `sale`, `gift cards`, `best sellers`, `new arrivals`) to filter the catalog via `apiClient.getProducts({ category })` instead of anchor-scrolling only. | **Done (Phase 2)** |
| `BKL-002` | `P1` | `S3` | Frontend & FSM | Phase 2 | **Currency-aware bottom marquee & cart free-shipping meter**: Make bottom marquee (`FREE GIFTS OVER $75`) react to `KES`/`USD` toggle alongside the top banner (`KSh 2,500` / `$50`), and display a live progress bar inside `shopping_cart.exe` using `selectCartSummary().freeShippingEligible`. | **Done (Phase 2)** |
| `BKL-003` | `P1` | `S3` | Test & QA / Frontend | Phase 2 | **Keyboard accessibility polish**: Add `Enter`/`Space` key handler on `#tamagotchi-svg` (`role="button" tabindex="0"`) and add a `Tab`/`Shift+Tab` focus trap inside open `#cart-modal`. | **Done (Phase 2)** |
| `BKL-004` | `P2` | `S3` | Frontend & Ops | Phase 2 / 7 | **Replace Tailwind Play CDN** (`cdn.tailwindcss.com`) with a locally compiled CSS bundle to eliminate the production console warning, enable offline rendering, and support strict CSP headers (`09`, `10`). | Open |
| `BKL-005` | `P2` | `S3` | Frontend & Media | Phase 2 / 4 | **Real asset slots & async audio fallback**: Populate `assets/products/` (WebP/AVIF + `alt_text`), `assets/svg/`, and `assets/audio/01..08` per Doc `11`; verify `playerButtonFSM` `loading` → `AUDIO_ERROR` (`"track unavailable"`) in E2E. | Open |
| `BKL-006` | `P2` | `S3` | Frontend & Legal | Phase 4 / 7 | **In-app Help & Legal Win98 reader windows**: Wire footer links (`faq`, `shipping`, `returns`, `terms & conditions`, `privacy policy`, `cookie policy`) to modal windows populated from Docs `12` & `13`. | Open |
| `BKL-007` | `P3` | `S4` | Orchestrator | Phase 2 | **Spec prefetch & local RAG index**: Export remaining Drive docs (`01`–`06`, `08`–`10`, `12`–`13`) into scratch and run the `ragerizing` skill to index them locally, avoiding Drive API rate limits and lowering context overhead during Phases 3–7. | Open |

---

## 4. Phases 2–7 Execution Roadmap & Epic Backlog

### Phase 2 — API Adapter Decoupling (`apiClient.js`, Spec `T3`) — **DONE**
- `P2-01` (`P0`, Frontend & FSM): **Done** — `window.DOLLHOUSE_CONFIG = { apiBaseUrl: '/api/v1', useMockApi: true, timeoutMs: 8000 }`.
- `P2-02` (`P0`, Frontend & FSM): **Done** — Root `apiClient.js` enforcing universal `{ ok, data, meta }` / `{ ok, error }` envelopes, `credentials: 'include'`, and `AbortController` 8,000ms timeout.
- `P2-03` (`P0`, Frontend & FSM): **Done** — Mock handlers for all 12 canonical `T3` `/api/v1` endpoints.
- `P2-04` (`P0`, Test & QA): **Done** — Unit & E2E fault-injection (`400`/`401`/`404`/`409`/`429`/`500`) + `204` modal suppression + `500` playlist fallback with zero cart loss.
- `P2-05` (`P1`, Frontend & FSM): **Done** — `src/app.js` rewired exclusively through `apiClient.js` (250ms debounced search + `BKL-001`–`BKL-003`).

### Phase 3 — Database Provisioning & Core DSA (`03`, `04`, Seed Catalog) — **DONE**
- `P3-01` (`P0`, Backend & Data): **Done** — 3NF DDL migration `db/migrations/001_initial_schema.sql` for all 13 tables (`users`, `categories`, `products`, `carts`, `cart_items`, `orders`, `order_items`, `promo_codes`, `playlist_tracks`, `newsletter_subscribers`, `message_notifications`, `media_assets`, `analytics_events`) with integer-cent columns.
- `P3-02` (`P0`, Backend & Data): **Done** — FK B-Tree indexes, required domain indexes (`idx_products_category_active`, `idx_orders_user_created`, `idx_promo_code_lookup`, `idx_analytics_event_time`), `CHECK (stock_qty >= 0)`, `CHECK (quantity > 0)`, `used_count <= max_uses`, and exact order total accounting constraint.
- `P3-03` (`P0`, Backend & Data): **Done** — Idempotent `db/seed.js` seeding 7 categories, 12 SKUs (total stock `1,629`, KES & USD `priceCents`), `Y2KBABE10`, 8 tracks, and 12 WebP media assets (`npm run db:seed`).
- `P3-04` (`P0`, Engines & DSA): **Done** — `SkuHashMap`, `PrefixTrie` + `searchAutocomplete`, `LRUCache` (`capacity = 15`), `CircularPlaylist`, `WindowZStack`, `CategoryTree`, and `PriorityQueue`.
- `P3-05` (`P0`, Test & QA): **Done** — Automated migration-from-scratch & constraint rejection tests (`tests/unit/db-schema.test.js`, `tests/unit/dsa.test.js`).

### Phase 4 — Backend REST API, Payments & Auth (`T3`, `08`, `09`) — **DONE**
- `P4-01` (`P0`, Backend & Data): **Done** — Live `/api/v1` REST endpoints in `server/app.js` conforming strictly to `T3` JSON envelopes and `T4` validation.
- `P4-02` (`P0`, Backend & Data): **Done** — Atomic `BEGIN IMMEDIATE` `/checkout/session` with stock verification, decrement, rollback on `409`, and immutable `order_items` price snapshots.
- `P4-03` (`P0`, Backend & Data): **Done** — `server/payments/paymentFSM.js` with M-PESA STK Push, Stripe Checkout/HMAC-SHA256 webhooks, idempotent `payment_events` dedup, failed-callback stock restoration, refunds, dual free-shipping thresholds (`KSh 2,500` / `$50`), and 16% inclusive KES VAT.
- `P4-04` (`P0`, Backend & Data): **Done** — `server/auth/security.js` with Node 24 `argon2id`, signed `HttpOnly` cookies, guest-to-user cart merge, 4-role RBAC (`401`/`403`/`201`), CSP/security headers, and sliding-window rate limits (`429`).
- `P4-05` (`P0`, Test & QA): **Done** — Live staging E2E (`tests/e2e/phase4-live-api.spec.js`, `useMockApi: false`) passing with `HttpOnly` cookie persistence across `page.reload()`.
- `P4-06` (`P2`, Frontend & Legal): Open — Deliver `BKL-006` (in-app Legal/Help Center windows from Docs `12` & `13`).

### Phase 5 — Networking & Communication Engine (`02`) — **DONE**
- `P5-01` (`P0`, Comms & Reliability): **Done** — Unified message envelope (`eventId`, `messageId`, `correlationId`, `eventType`, `priority`, `channel`, `templateId`, `payload`, `timestamp`, `status`, `retryCount`) in `src/engines/comms/envelope.js`.
- `P5-02` (`P0`, Comms & Reliability): **Done** — 4-tier priority queue (`P0_CRITICAL`, `P1_TRANSACTIONAL`, `P2_ENGAGEMENT`, `P3_MARKETING`) reusing Phase 3 `PriorityQueue`.
- `P5-03` (`P0`, Comms & Reliability): **Done** — 6 channel adapters (`IN_APP`, `EMAIL`, `WHATSAPP`, `SMS`, `WEBHOOK` HMAC-SHA256, `ADMIN_ALERT`) in `src/engines/comms/adapters.js`.
- `P5-04` (`P0`, Comms & Reliability): **Done** — `correlationId` 24h TTL dedup, exponential backoff + full jitter, circuit breaker (5 fails / 30s) with `WHATSAPP → EMAIL` fallback, DLQ + `ADMIN_ALERT` escalation & replay, wired into `server/app.js` (`message_notifications` + RBAC DLQ endpoints).
- `P5-05` (`P0`, Test & QA): **Done** — Chaos tests (`tests/unit/comms-engine.test.js`) passing for duplicates, transient drops, retry exhaustion, DLQ replay, circuit open/half-open/close, and HMAC verification.

### Phase 6 — Mathematical, Analytical & MIS Layer (`01`, `05`) — **DONE**
- `P6-01` (`P0`, Engines & DSA): **Done** — `src/engines/math/` (`statistics.js`, `discrete.js`, `calculus.js`) implementing reorder point, 2-proportion z-test A/B evaluator, co-occurrence recommender, z-score anomaly detector, set-theoretic promo rules, FSM guard evaluator, BFS outfit discovery, FFD bin packing, marginal optimal pricing, exponential half-life trending score, and cubic easing.
- `P6-02` (`P0`, MIS & Ops): **Done** — `src/engines/mis/pipeline.js` (`TPS → MIS → DSS` aggregation computing `CR`, `aovCents`, `CAR`, `PRR`, `SR`, `DSR`).
- `P6-03` (`P0`, Test & QA): **Done** — Deterministic fixture tests (`tests/unit/math-mis.test.js`, 13/13 PASS, zero float drift/NaN).
- `P6-04` (`P1`, MIS & Ops): **Done** — `POST /api/v1/analytics/events` & RBAC-protected `GET /api/v1/admin/mis/kpis` live on `server/app.js`.

### Phase 7 — VVT, Security Audit, SEO, DevOps & Cutover (`06`, `10`, `12`, `13`, `T2`)
- `P7-01` (`P0`, Test & QA): Cross-browser matrix (Chromium, Firefox, WebKit) across `360x800`–`1440x900`.
- `P7-02` (`P0`, Test & QA): Full WCAG 2.1 AA audit (contrast ≥ 4.5:1, focus traps, live regions, `prefers-reduced-motion`).
- `P7-03` (`P0`, Backend & Ops): TLS 1.3, strict CSP (with `BKL-004` local CSS), HMAC-SHA256 webhooks, secret scanning across client/server bundles.
- `P7-04` (`P1`, MIS & Ops): SEO & Discoverability (`meta`, Open Graph, Twitter cards, JSON-LD `Product` schema, `sitemap.xml`, `robots.txt`) + P0–P2 support SOP (`12`).
- `P7-05` (`P0`, MIS & Ops): GitHub Actions CI/CD pipeline, structured JSON logs, health checks, automated backups, zero-downtime staging→prod cutover, instant rollback, and signed QA Sign-Off Table (`T2`).

---

## 5. Risk & Dependency Register

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Drive API shared-project rate limit (1/min)** | Slow spec exports | Prefer `gdocs` CLI for Docs reads, space `gdrive` exports, and execute `BKL-007` local RAG indexing once. |
| **Prototype filename delta** | Reference confusion | `dollhouse_y2k_boutique_2.html` is absent from Drive/Trash; `dollhouse_y2k_boutique.html` is verified and pinned in `docs/phase0-baseline.md`. |
| **Endpoint path mismatch (`T3` vs `07`)** | Contract drift in Phase 2/4 | Reconcile `POST /promo/validate` vs `POST /cart/promo` and `GET /search?q=` vs `GET /products?q=` explicitly at Phase 2 start (canonicalize on `T3` and keep aliases only if needed). |
| **External payment credentials** | Blocks live Phase 4 checkout | Keep sandbox/mock adapters isolated behind `useMockApi`; prompt for M-PESA Daraja & Stripe keys via env vars before live staging tests (never commit secrets). |
