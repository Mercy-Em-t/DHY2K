# dollhouse Y2K — Backlog Change Impact Analysis (CIA) & 5-Ring Blast Radius

**Protocol:** `change-impact-and-regression-guard` (4-Phase Blast Radius Protocol)  
**Baseline Commit (Pushed to `origin/main`):** `8dc2b7c` (`Phases 0–7` complete, 101/101 Vitest, 18/18 Chromium E2E, WebKit 27.2 smoke PASS)  
**Date:** December 20, 2026

---

## 1. Open Backlog Inventory

| ID | Priority / Sev | Scope | Risk Rating | Recommended Order |
| :--- | :--- | :--- | :--- | :--- |
| **`BKL-004`** | `P2` / `S3` | Replace Tailwind Play CDN (`cdn.tailwindcss.com`) with a locally compiled CSS bundle, enable offline rendering, and tighten CSP (`script-src 'self'`). | **Medium-High** (visual layout + CSP header across all viewports) | **1st** |
| **`BKL-005`** | `P2` / `S3` | Populate real asset slots (`assets/products/`, `assets/svg/`, `assets/audio/01..08` per Doc `11`), normalize SKU vs slug image paths, and wire real `HTMLAudioElement` async playback + `playerButtonFSM` `loading → AUDIO_ERROR` (`"unavailable"`) E2E fallback. | **Medium** (media paths, JSON-LD, DB seed, audio FSM, static server MIME) | **2nd** |
| **`QA-FFX`** | `P2` / `S3` | Sync Playwright Firefox binary (`firefox-1589` matching `@playwright/test@1.66.1`, replacing cached `firefox-1543`) locally and in CI matrix for full Gecko parity. | **Low** (test infra only; zero runtime change) | **3rd** |
| **`BKL-007`** | `P3` / `S4` | Run local RAG indexing over cached specs in scratch folder for faster orchestrator lookups. | **Zero** (non-runtime tooling) | **4th (Optional)** |

---

## 2. Pre-Existing Path Drift Surfaced During Discovery

Before touching any asset files for `BKL-005`, the blast radius grep caught an important filename convention mismatch:

| Location | Current Pattern | Example |
| :--- | :--- | :--- |
| `apiClient.js:132`, `db/seed.js:55`, `server/app.js:818` | `/assets/products/${product.id}.webp` (slug ID) | `/assets/products/starlet-bag.webp` |
| `index.html:62,80,98` (JSON-LD `Product.image`) | `/assets/products/${sku}.webp` (SKU code) | `/assets/products/BAG-001.webp` |
| `index.html:15,19` (OG / Twitter image) | `/assets/og-y2k-card.png` | `/assets/og-y2k-card.png` |
| `apiClient.js:494`, `db/seed.js:98` | `/assets/audio/${num}-${slug}.mp3` | `/assets/audio/01-starlight-modem.mp3` |

> **Cascading Decision Required at `BKL-005` Execution Time:** Standardize on ONE canonical product image naming scheme (recommended: `/assets/products/${product.id}.webp` matching `apiClient.js`, `db/seed.js`, and `server/app.js`), and update `index.html` JSON-LD `Product.image` URLs in lockstep inside the same commit.

---

## 3. 5-Ring Blast Radius Mapping & Cascading Update Ledgers

### 3.1 `BKL-004` — Local Compiled Tailwind CSS Bundle & Strict CSP

| CIA Ring | Target Component / File | Required Cascading Action |
| :--- | :--- | :--- |
| **Ring 1 — Direct Imports / Tags** | `index.html` (`<script src="https://cdn.tailwindcss.com">`, inline `<script>tailwind.config = ...</script>`, inline `<style>`) | Remove Play CDN & inline `tailwind.config`; link compiled `<link rel="stylesheet" href="./assets/styles.css" />`; extract custom CSS tokens/classes into source input (`src/styles/input.css`). |
| **Ring 2 — String Literals & Dynamic Classes** | `src/app.js`, `src/data/catalog.js` (`bg-pink-100`, `bg-sky-100`, `bg-purple-100`, `bg-cyan-100`, `bg-yellow-100`, dynamically composed classes) | Configure Tailwind `content` globs to scan `index.html`, `src/**/*.js`, and `apiClient.js` (plus safelist dynamic `bg-*` classes from `SEED_CATALOG`) so zero utility classes are purged. |
| **Ring 3 — Data, Config & Security Headers** | `package.json`, `server/app.js:77` (CSP), `.github/workflows/ci.yml` | Add `tailwindcss` devDep + `"build:css"` script; tighten `Content-Security-Policy` in `server/app.js` to drop `https://cdn.tailwindcss.com` and `'unsafe-inline'` from `script-src`; run `npm run build:css` in CI before Playwright E2E. *(Note: `index.html` JSON-LD uses `<script type="application/ld+json">`, which is exempt from `script-src` CSP execution rules.)* |
| **Ring 4 — Tests & Visual Baselines** | `tests/unit/regression-guard.test.js`, `tests/unit/phase0-baseline.test.js`, `tests/unit/phase7-production-readiness.test.js`, all 5 Playwright specs (`18` tests), `tests/e2e/baselines/*.png` | Verify all 9 Y2K palette tokens + Win98 chrome classes remain present; re-run full `npm test` & Playwright across `1440×900`, `1280×720`, `375×812`, `360×800`; visually inspect updated screenshots with `read_file`. Confirm zero Tailwind CDN console warning. |
| **Ring 5 — Isolation & Rollback** | Offline rendering & rollback safety | Confirm page renders fully with external network blocked (`page.route` abort external origins). Revert single atomic commit to restore CDN fallback if needed. |

### 3.2 `BKL-005` — Real Media Asset Slots & Async `HTMLAudioElement` Fallback

| CIA Ring | Target Component / File | Required Cascading Action |
| :--- | :--- | :--- |
| **Ring 1 — Direct Imports / Runtime** | `src/app.js` (product card thumbnails + audio player controller), `src/fsm/playerButtonFSM.js` | Wire product cards to render `<img>` (`alt` text + graceful emoji fallback on `onerror`) and wire `HTMLAudioElement` to dispatch `AUDIO_READY` / `AUDIO_ERROR` into `playerButtonFSM` (`loading` → `"unavailable"` / `"Retry audio"`). |
| **Ring 2 — String Literals & Paths** | `index.html:15,19,62,80,98`, `apiClient.js:132,494`, `db/seed.js:55,98`, `server/app.js:247,587,818` | Normalize product image URLs between JSON-LD (`BAG-001.webp` → `starlet-bag.webp` OR vice versa) and populate `assets/products/*.webp`, `assets/og-y2k-card.png`, and `assets/audio/01..08-*.mp3`. |
| **Ring 3 — Data, Config & MIME** | `scripts/serve.mjs`, `server/app.js` (`MIME_TYPES`), `db/migrations/001_initial_schema.sql` (`media_assets`, `playlist_tracks`) | Add `'.avif': 'image/avif'` to `MIME_TYPES` if AVIF assets are added; keep `products.image_url` and `playlist_tracks.audio_url` consistent across `db/seed.js` & `apiClient.js`. |
| **Ring 4 — Tests & Manifests** | `tests/unit/regression-guard.test.js`, `tests/unit/db-schema.test.js`, `tests/unit/fsm.test.js`, `tests/e2e/phase1-workflows.spec.js`, new audio error E2E test | Verify every `imageUrl` and `audioUrl` resolves to a valid file or intentional error mock; add E2E proving `loading` → `AUDIO_ERROR` displays `"unavailable"` (`aria-label="Retry audio"`) without console crash. |
| **Ring 5 — Isolation & Rollback** | Additive assets only; zero destructive DB migration | Store assets under `assets/` with immutable filenames. Existing inline SVG & emoji fallbacks remain intact when offline or on 404. |

### 3.3 `QA-FFX` — Firefox Binary Sync (`firefox-1589`)

| CIA Ring | Target Component / File | Required Cascading Action |
| :--- | :--- | :--- |
| **Ring 1–3** | Local Playwright cache & `playwright.config.js` | No application code touched. Install matching binary via `npx playwright install firefox` and optionally add `firefox` + `webkit` projects in `playwright.config.js` (or CI matrix job). |
| **Ring 4** | `docs/qa-signoff-manifest.md` | Replace `Pending binary sync` with verified Gecko pass results. |
| **Ring 5** | Zero production impact | Isolated purely to QA/CI runner tooling. |

---

## 4. Automated Regression Guard Coverage (`tests/unit/regression-guard.test.js`)

Run anytime via:

```bash
npm run verify:regression
# or full combined gate:
npm run verify:all
```

Enforces all 5 dependency rings automatically in CI (`.github/workflows/ci.yml`):
1. **Ring 1 — Local Import Graph Integrity:** Every relative ES module `import` across `apiClient.js`, `src/`, `server/`, `db/` resolves to a real file on disk.
2. **Ring 2 — Catalog, DB Seed, Sitemap, JSON-LD & API Parity:** `SEED_CATALOG` (`12` SKUs, `1,629` total stock, KES/USD integer cents) matches SQLite `db/seed.js` rows 1-for-1; `sitemap.xml` includes all active SKUs; JSON-LD offers match exact KES prices; all 12 canonical `T3` endpoints exist in both `apiClient.js` and `server/app.js`; asset URL patterns stay normalized.
3. **Ring 3 — Exhaustive Currency & VAT Invariant Matrix:** Sweeps all `12` SKUs × `KES`/`USD` × promo on/off × all shipping zones (`SHIPPING_ZONES`), asserting safe integers, `subtotalCents - discountCents + shippingCents + taxCents === totalCents`, and exact inclusive 16% KES VAT (`taxCents === 0`, `taxRateBps === 1600`).
4. **Ring 4 — Y2K Theme Tokens, Win98 Chrome & Critical DOM Hooks:** Protects all 9 brand hex tokens, core `.win-*`/`.retro-btn`/`.taskbar`/`.marquee-track`/`prefers-reduced-motion` rules across active CSS sources (`index.html` + any future `assets/styles.css` or `src/styles/*.css`), and all critical ID hooks ahead of `BKL-004`.
5. **Ring 5 — Security Headers & Audio FSM Contract:** Locks `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Content-Security-Policy` on HTML & API responses, plus `playerButtonFSM` `paused → loading → error ("unavailable" / "Retry audio")` ahead of `BKL-005`.
