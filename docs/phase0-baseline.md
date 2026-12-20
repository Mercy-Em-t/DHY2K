# Phase 0 Baseline Report — dollhouse Y2K

## 1. Source of Truth & Prototype Integrity
- **Drive Folder:** `dollhouse-y2k-tdd` (`1fuMFvHNmX9duwpNupjP4p00IO_w_767M`)
- **Mandatory Specs Read:**
  - `dollhouse Y2K - 00 Master Agent Index & Prototype Spec` (`10wj8avwGUBVeop6okWLUcdtFbNv9_KGtR0MJ_B3rDfI`)
  - `dollhouse Y2K - 07 Agentic Execution Manual (Prototype to Production)` (`1X9leIxzexvLwj2gy2AlqEoD7qG8s7B8seZGNs9JVgJU`)
  - `dollhouse Y2K - 11 Prototype Source & Asset Bundle Manifest` (`1WhExknQ51NSEVxEfL04yRwSU5x_ipRFSLrXlCu53y6E`)
- **Prototype Artifact Used:** `dollhouse_y2k_boutique.html` (`1VvkSrr1UJoZ1zIEd179JEZhgKpNSXf0o`, 55,206 bytes, 1,157 lines) copied byte-for-byte to `index.html`.
  - *Note:* `dollhouse_y2k_boutique_2.html` was not found in the Drive folder or Trash; `dollhouse_y2k_boutique.html` is the sole prototype HTML present.
- **SHA-256 Baseline (`index.html`):**
  ```
  7a7387cd1f32cee01bc3374571fd61b15547c210f067585654d0f5479319d14b
  ```

## 2. Toolchain Versions
- Node.js: `v24.20.0`
- npm: `11.19.0`
- `vitest`: `5.1.2`
- `jsdom`: `31.3.0`
- `@playwright/test`: `1.66.1` (Chromium `v1260` / Chrome for Testing `161.0.8219.4`)

## 3. Verification Results
- **Vitest (`npm test`):** PASS — 1 test file, 2/2 tests passed (`tests/unit/phase0-baseline.test.js`)
  - Verified exact SHA-256 match for `index.html`
  - Verified jsdom parse, `<title>dollhouse :: made 4 the internet</title>`, and landmarks (`#new-arrivals`, `#start-menu`, `#live-clock`, `#search-input`)
- **Playwright (`npm run test:e2e`):** PASS — 2/2 tests passed (`tests/e2e/phase0-baseline.spec.js`)
  - Desktop `1280x720`: `#new-arrivals` interactive/card count = `7`, `consoleErrors = 0`, `pageErrors = 0`
  - Mobile `375x812`: `scrollWidth = 375`, `bodyScrollWidth = 375`, `innerWidth = 375` (zero horizontal overflow), `consoleErrors = 0`, `pageErrors = 0`

## 4. Visual Baseline Snapshots
- Desktop (`1280x720`, full-page): `tests/e2e/baselines/desktop-1280x720.png`
- Mobile (`375x812`, full-page): `tests/e2e/baselines/mobile-375x812.png`
- Visually inspected: bubblegum pink, baby blue, lavender palette, Windows 98 bevel borders, inline SVG artwork, marquee tickers, sticky note, playlist, and fixed taskbar all rendered cleanly on both viewports.
- *Baseline note:* In `fullPage: true` captures, the `position: fixed` bottom taskbar renders at the initial fold offset (`720px` desktop / `812px` mobile). On mobile `375x812`, the `start` button, `welcome 2 my world.html`, and clock are visible in the taskbar; the `cart (0)` button is not visible at that viewport width in the baseline snapshot (worth auditing in Phase 1 `TC-15` / `TC-16`).

## 5. Phase 0 Exit-Gate Status
- Local git repository initialized on `main` with remote `origin` set to `https://github.com/Mercy-Em-t/DHY2K.git`.
- Local git author configured (`--local`: `Mercy Emurugat <memurugat@gmail.com>`) and Phase 0 baseline committed cleanly prior to Phase 1 refactoring.
