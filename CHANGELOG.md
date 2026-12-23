# Changelog

## 0.2.4 (2026-12-23)

### Security

- Updated dependencies with published fixes: `cross-spawn`, `minimatch`, `ws` and `semver`. All
  are nested packages; `pnpm audit` reports nothing for this release.

### Changed

- Routine updates, among them Next.js 16.5, `papaparse` 5.7.1 (which reads your statements) and
  the Supabase client 2.120.
- The README links the website, the guides and the releases.

## 0.2.3 (2026-12-04)

### Fixed

- Edits to an expense showed the old values until the browser's cache was cleared. The offline
  service worker kept a copy of every same-origin read, and since 0.2.0 the data API shares
  Illam's address, so expense lists were served from that copy. It now caches only icons and
  the offline page; updating clears what it stored.

### Changed

- Faster first open. Every page and API call checked the session with the login service; the
  token is now checked in the app with `JWT_SECRET` (the login service is still asked when the
  check cannot vouch for it, or when `JWT_SECRET` is not set). The launch splash now stays until
  the app answers taps, instead of leaving after 3 seconds on a slow start, and no longer adds
  0.7 seconds after the app is ready. Moving between pages no longer re-renders the whole app.
- Faster after a pause: the data API keeps its database connections for 30 minutes instead of
  30 seconds, so the first screen after a break no longer waits to reconnect (0.3 to 0.5 s on
  a managed database). The home screen no longer asks for your profile and the inbox summary
  twice.

## 0.2.2 (2026-12-03)

### Added

- Bank-account statements (Kotak, HDFC) now add the spending no alert reported. Kotak emails
  no alert for most UPI payments, so those spends were missing every month. When the month's
  statement arrives, each debit that no expense, transfer or commitment accounts for is added
  as an expense to review (tagged `auto`). The sweep to Kotak ActivMoney, deposits, card bills,
  money to the other member, cash and investments are skipped. Dates before the auto-add cut
  are never added. A line is decided once: re-sending a statement, or deleting an expense it
  added, never adds it again. To fill earlier months, run `resendStatements` in that member's
  script. Needs the new database migration, which `docker compose up -d` applies.

## 0.2.1 (2026-11-24)

### Fixed

- The gold page's rate editor no longer loses what you type: it was rebuilt on every keystroke.

### Changed

- Code cleanup for React's new checks (no behaviour change). `pnpm lint` now fails on any
  warning and runs in CI.

## 0.2.0 (2026-11-24)

### Security

- The gateway now refuses Next.js's image optimizer (`/_next/image`), which Illam doesn't use
  and which had critical advisories (GHSA-2464-fhr4-w9xw, GHSA-2xp9-vwfh-vxw4). If you run
  your own reverse proxy instead of `docker/Caddyfile`, block `/_next/image` there too.

### Changed

- Next.js 16.4 (from 14.2) and React 19. This clears the Next.js security advisories
  reported against 14.2, including the critical image-optimizer ones.
- `middleware.ts` is now `proxy.ts`, Next 16's name for it; it behaves the same.
- `pnpm lint` runs ESLint 9 directly (`next lint` is gone in Next 16).
- Dependency updates that clear every open advisory (`pnpm audit` is clean).

## 0.1.0 (2026-11-24)

First open-source release.

- Expenses, net worth, the bank-mail inbox, cash flow, notes, to-dos, activity tracker and
  annual review.
- A calm light and dark theme that follows the system setting or a per-device choice (Account),
  system fonts (no font downloads)
  and a new logo.
- Readers for HDFC, Axis, ICICI and Kotak alerts and statements, CDSL/NSDL CAS, NPS and Groww.
- One-command self-hosting with Docker Compose: Postgres (or your own), PostgREST, GoTrue and Caddy,
  with optional automatic HTTPS.
- A published image (`ghcr.io/kriznaraj/illam`, amd64 and arm64) configured entirely at runtime, so
  nobody needs to build. Update with `git pull && docker compose pull && docker compose up -d`.
- Configurable household (`household.json`), with signed Gmail Apps Script ingestion per member.
- Row level security on every table, no anonymous access, and no public sign-up.
- Scripts to create users, reset passwords, load demo data and print each member's Gmail script
  settings (`scripts/gmail-setup.mjs`).
- Step-by-step Gmail sync guide (`docs/gmail-sync.md`).
- An About page (version, licence, source code, who makes it) and a source link on the sign-in
  page, as the AGPL asks.
- A short launch splash and a quiet "from Aatra" credit on the sign-in page.
