# Changelog

All notable changes to NaaB Tools are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the product version in [`VERSION`](./VERSION) follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Deep-audit hardening pass (security, correctness, accessibility, performance,
CI wiring) on top of the post-1.0.0 feature commits (AES background worker,
HMAC-SHA3, JWT upgrades, undo/abort state hardening, batch/live codecs).

### Security

- **IP/DNS privacy gate closed against IDNA bypass**: the private/reserved
  target check now also runs on the IDNA-normalized wire name (fullwidth
  digits and ideographic separators previously normalized into a private IP
  *after* the raw-string check passed) and inside `lookupDomain` itself.
- **"My Public IP" detection** no longer forwards provider-returned private
  or reserved addresses into the geo-IP providers — they are ignored in
  favour of the remaining detectors.
- **Regex tester ReDoS guard bypasses closed**: whole `\xHH` / `\uHHHH` escape
  atoms are now recognized by the adjacent-quantifier detector, exact
  `{m≥2}` repeats of variable bodies (`(a+){2}`) count as nested, and a
  backreference next to a variable group (`(a+)\1`) is flagged. Sticky-only
  `y` now returns a single native match instead of iterating like `g`.
- **Service Worker**: pages reload once when a new worker takes control
  mid-session (no stale-core/new-tool version skew after a deploy), and
  offline navigations with a query string resolve to the precached tool page
  instead of Home.

### Fixed

- **JSON Parser**: deeply nested documents no longer crash `JSON.stringify`
  (copy falls back to the original text past the safe depth); `1e999`-class
  overflow numbers are detected and copied verbatim instead of becoming
  `null`; the unsafe-integer scanner no longer false-alarms on long
  fractions; node-budget loops break out instead of rendering ~1M
  placeholders; tree filtering matches beyond the 45-char preview.
- **Crontab**: `5/15`-style value/step expands from the value (`5,20,35,50`)
  instead of collapsing to one value; `*/1` in dom/dow is unrestricted
  (Vixie star semantics), so `0 12 */1 * 1` fires on Mondays, not daily.
- **Chmod**: `buildChmodCommand` validates the octal (rejecting
  `999; rm -rf /`), accepts numeric input, and emits `--` before dash-led
  paths so they cannot become chmod options.
- **Encoder**: batch mode now encodes whitespace-only lines instead of
  leaving them raw (round-trip data loss); byte codecs preserve a leading
  U+FEFF (`ignoreBOM`); uppercase HTML entities (`&AMP;`, `&LT;`) decode and
  `&#0;` yields U+FFFD per spec.
- **IP/DNS**: DoH object record data (CAA/SRV) renders its fields instead of
  `[object Object]`; data-less records are not counted as answers; the
  HackerTarget fallback keeps TXT values that merely start with "error".
- **Code Screenshot**: block-comment state no longer leaks past >2000-char
  lines into following lines.
- **JWT**: whitespace-only HMAC secrets are accepted as legitimate keys.
- **Validators**: punycode TLD hostnames (`host.xn--p1ai`) validate for
  reverse-shell targets; maximal IPv6 zone ids fit the length cap.
- **CIDR**: multicast 224/4 classified with the other special ranges.

### Accessibility & performance

- Back-to-top button leaves the tab order while hidden (`visibility`).
- Toasts announce exactly once (visual toast pinned `aria-hidden`; the e2e
  live-region contract is unchanged).
- Removed per-keystroke `aria-live` spam (crontab outputs, chmod outputs,
  password-length readout, encoder suggestion region — the latter also no
  longer destroys a focused suggestion button); crontab updates, the JSON
  tree filter, and char counters are debounced/rAF-coalesced.
- Focus ring alpha raised to ≥3:1 in both themes; small-text opacity floors
  raised to ≥4.5:1; ethical-banner close target meets WCAG 2.5.8 (24px+).
- Search results no longer duplicate pinned/recent tools under their
  categories; stored-tab parsing dedupes case-insensitively in both
  `search.js` and `pins.js`; the date picker uses roving tabindex.
- Share button drops phantom menu semantics where native share exists;
  core init guards burn only after required elements exist.

### Infrastructure

- CI now runs the gates that previously only `release.mjs` ran locally:
  shared-shell sync, sitemap lastmod drift (full-history checkout), the
  real-tree SW_VERSION cache gate, legal compliance, and a from-scratch
  `dist/` build+verify; the e2e server bind is readiness-polled.
- `release.mjs` runs the missing compliance/sync-shell/fixture/dist gates
  and fails on an expired or unparseable `security.txt` instead of warning.
- `validate.py` hardening: per-page canonical paths and required `og:url`,
  CSP `unsafe-inline`/`unsafe-eval` ban plus exact `script-src 'self'`,
  unparseable `security.txt` Expires fails, empty `aria-label=""` fails,
  `console.debug` covered by the hygiene gate.
- `build-dist.mjs` ships `CNAME` + `.nojekyll`, filters dotfiles/backups out
  of runtime directories, and refuses to run while a page directory is
  unlisted in `RUNTIME_DIRS`.
- `security.txt`: Policy points at the GitHub security policy; the
  `security@` contact is listed. LICENSE appendix notice aligned to
  AGPL-3.0-only; DCO sign-off is now a hard failure for external PRs
  (maintainer commits warn only), with the self-test sharing the real
  decision helpers.
- E2E harness: PATH-based Chrome discovery, loud failure on a bogus
  `E2E_CHROME`, SHA-384 verification for cached/`AXE_PATH` axe bundles, a
  real 404-content probe, profile-cleanup retries, and a non-zero exit when
  `--filter` matches no sections.

### Changed

- Dead CSS selectors removed (`.brand h1`, `.footer-col h4`,
  `.cat-menu li.active` variants); stale docstring claims corrected in
  `init-smoke.mjs`; README architecture tree and adding-a-tool checklist
  completed.

## [1.0.0] - 2026-12-01

Initial public release of **NaaB Tools** — a zero-dependency, 100% client-side
suite of 17 privacy-first developer, cryptography, networking, formatting, and
DevOps utilities built with Vanilla ES Modules, HTML5, and CSS3.

### Added

#### Developer & Security Tools (17 Tools across 6 Categories)

- **Crypto & Encoding**
  - **Encoder / Decoder** (`/encoder/`): Encode and decode Base64, Base64URL, URL, Hex, HTML Entities, ROT13, Binary, Octal, and Decimal with full UTF-8 support, auto-detected format hints with one-click apply, line-by-line batch mode, 5 MB file drag-and-drop, and an ASCII & HTML entity cheatsheet.
  - **Hash Generator** (`/hash/`): Generate MD5, SHA-1, SHA-256, SHA-512, pure-JS FIPS 202 Keccak-f[1600] SHA3-256 / SHA3-512, and HMAC digests for text or files up to 100 MB (with a cancellable background Web Worker and constant-time hash comparison).
  - **AES Encrypt / Decrypt** (`/aes/`): Authenticated symmetric AES-256-GCM encryption and decryption using PBKDF2-HMAC-SHA256 (600,000 iterations), 16-byte salt, 12-byte IV, versioned `v1` payloads with legacy backward compatibility, weak-passphrase warnings, and explicit authentication failure reporting.
- **Security & Pentest**
  - **Reverse Shell** (`/revshell/`): 16 command payload templates (Bash, Python, PHP, PowerShell, Netcat, Socat, Ruby, Perl, Node.js, Go, and more) with sanitized target/port fields, explicit required inputs, and instant clipboard copy.
  - **Google Dork Builder** (`/dork/`): Interactive builder with 99 GHDB-aligned dork templates across 13 security research categories, live keyword filtering, custom operator composition, and direct Google Search launch.
  - **JWT Debugger** (`/jwt/`): Client-side JSON Web Token header/payload decoder, RFC 7519 registered claims inspector, live expiration countdown timer, and security diagnostics (`alg:none`, untrusted `kid`, missing signature, and algorithm confusion warnings).
  - **Password Generator** (`/pwgen/`): Cryptographically secure password generator (`crypto.getRandomValues()`) supporting lengths 4–256, character-class guarantees, ambiguous-character exclusion, and live Shannon entropy calculation.
- **Network**
  - **IP / DNS Lookup** (`/ipdns/`): Parallel DNS-over-HTTPS (DoH) resolution across Cloudflare, Google, and DNS.SB with NXDOMAIN/SERVFAIL handling and plain-HTTPS HackerTarget fallback (`A`, `AAAA`, `MX`, `NS`, `TXT`, `CAA`, `SOA`, `SRV`), multi-provider IP geolocation (`ipwho.is`, `freeipapi.com`, `api.ipquery.io`), IPv4-prioritized public IP detection (`api.ipify.org`, `api6.ipify.org`), private/reserved IP SSRF blocking, and a DNS/port quick reference.
  - **Subnet / CIDR** (`/cidr/`): IPv4 CIDR subnet calculator outputting network/broadcast addresses, netmask, wildcard mask, usable host ranges, binary bitmasks, subnet splitting, and an IPv4 / RFC 1918 cheatsheet.
- **Code & Data**
  - **Unix Timestamp Converter** (`/ts/`): Epoch converter with automatic seconds/milliseconds/microseconds/nanoseconds unit detection, live ticking clock, accessible custom calendar date-time picker, and explicit IANA timezone display.
  - **Regex Tester** (`/regex/`): Live regular-expression tester with highlighted matches, capture-group breakdown, flag toggles (including mutually exclusive `u` and unicode-sets `v`), nested-quantifier ReDoS detection, syntax error reporting, and regex syntax cheatsheet.
  - **Text Diff Checker** (`/diff/`): LCS line-based diff engine supporting unified and side-by-side comparison, insertion/deletion stats, input swap, and 5 MB drag-and-drop file loading on both panes.
  - **Code Screenshot** (`/codeshot/`): Zero-dependency HTML5 Canvas code-to-PNG exporter featuring Midnight/Paper themes, window chrome, right-aligned line numbers, per-language syntax highlighting, aspect ratio presets (Auto, 16:9, 1:1, 4:3), and crisp 2x retina output.
  - **UUID Generator** (`/uuid/`): Bulk generator for RFC 9562 random UUIDv4 and monotonic 48-bit millisecond UUIDv7 identifiers with clock-regression guard, hyphen/uppercase formatting toggles, and live reformatting.
- **Formatters & Validators**
  - **JSON Parser** (`/json/`): JSON formatter, minifier, syntax validator with error position diagnostics, syntax-highlighted view, collapsible tree inspector with key/path filtering, and 5 MB file drag-and-drop support.
- **DevOps & SysAdmin**
  - **Crontab Generator** (`/crontab/`): Interactive 5-field cron builder, expression validator (including step syntax and DOM/DOW semantics), human-readable schedule explainer, and upcoming execution predictor.
  - **Chmod Calculator** (`/chmod/`): Interactive 9-bit and special-bit (`setuid`, `setgid`, `sticky`) Linux permissions matrix with bidirectional octal and symbolic (`rwxr-xr-x`) conversion plus `chmod` command builder.

#### Privacy, Security & Architecture

- **Zero-Dependency Vanilla Architecture**: Built purely with Vanilla ES Modules (`31` modules under `js/` plus `sw.js`), semantic HTML5, and modular CSS3 custom design tokens — zero npm runtime packages and zero build step.
- **Strict Content Security Policy**: Three-way synced CSP (`HTML meta`, Apache `.htaccess`, and Cloudflare/Netlify `_headers`) locking scripts, styles, workers, fonts, and manifests to `'self'`, forbidding `unsafe-inline`, blocking frames (`frame-ancestors 'none'` + synchronous frame-bust in `js/core/init.js`), and isolating `connect-src` to `'self'` on 22 of 23 pages (with only the documented lookup providers allowed on `/ipdns/`).
- **Zero URL-Hash State Leakage & XSS Hygiene**: Tool inputs and outputs stay strictly in memory and DOM (`textContent` / `createTextNode` / `escapeHtml`), never entering URL fragments or history.
- **Policy & Disclosure Pages**: Standalone `/privacy/`, `/terms/`, `/contact/`, and `/disclaimer/` pages plus RFC 9116 `/.well-known/security.txt`.

#### UX, Accessibility, PWA & SEO

- **Themes & Navigation**: Dark and light themes with View Transitions and zero-FOUC pre-hydration (`js/core/init.js`), responsive mobile drawer navigation, injected `BreadcrumbList` navigation, accessible custom dropdowns (`.csel`), and numeric input steppers.
- **Keyboard-First Productivity**: `Ctrl+K` / `Cmd+K` quick switcher with opt-in local pinned tools (`naab_pinned`) and recent tools (`naab_recent`), `Ctrl+Enter` primary execution across interactive tools, focus movement to results, live `chars · size` counters, example presets, in-memory 8-second Undo after destructive clears, and native Web Share + fallback menu.
- **Offline PWA Support**: Cache-first offline Service Worker (`sw.js`, precaching `64` app-shell entries / `63` unique files), `beforeinstallprompt` install button handling, and bundled SVG/PNG/maskable/Apple touch icons via `assets/manifest.webmanifest`.
- **WCAG 2.2 AA Accessibility**: Skip links, ARIA live announcements, unique landmarks/headings, focus management, visible focus indicators, and contrast-verified color tokens.
- **Search Engine & Social Metadata**: Canonical URLs, Open Graph / X social cards (`assets/og-image.png`), JSON-LD structured data (`WebSite`, `WebApplication`, `ItemList`, `FAQPage`, `BreadcrumbList`), XML `sitemap.xml`, `robots.txt`, and branded `404.html`.

#### Licensing, Governance & Verification Tooling

- **Open-Source Licensing & Provenance**: Released under GNU `AGPL-3.0-only` with statutory Section 7 terms (`LICENSE`, `LEGAL/` policy suite), Developer Certificate of Origin (`CONTRIBUTING.md`, `Signed-off-by:`), and proprietary brand asset terms (`LEGAL/ASSET-LICENSING.md`).
- **Automated Verification & Release Engineering**: Zero-dependency scripts (`validate.py`, `compliance-check.py`, `behavioral-tests.mjs`, `init-smoke.mjs`, `e2e-smoke.mjs` over real Chrome CDP + `axe-core`, `bump-sitemap.cjs`, `precache-budget.mjs`, `release.mjs`, `verify-deploy.mjs`, `check-providers.mjs`) and GitHub Actions CI, compliance, security scanning, and deployment verification workflows.
