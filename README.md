<!-- markdownlint-disable-next-line MD041 -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" alt="NaaB Tools" width="520">
  </picture>
</p>

[![CI Status](https://github.com/NaaBTech/naab-tools/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/NaaBTech/naab-tools/actions/workflows/ci.yml)
[![Security](https://github.com/NaaBTech/naab-tools/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/NaaBTech/naab-tools/actions/workflows/security.yml)
[![Documentation lint](https://github.com/NaaBTech/naab-tools/actions/workflows/docs-lint.yml/badge.svg?branch=main)](https://github.com/NaaBTech/naab-tools/actions/workflows/docs-lint.yml)
[![CodeQL](https://github.com/NaaBTech/naab-tools/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/NaaBTech/naab-tools/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/NaaBTech/naab-tools/badge)](https://scorecard.dev/viewer/?uri=github.com/NaaBTech/naab-tools)
[![Version](https://img.shields.io/badge/version-1.1.2-informational.svg)](./VERSION)
[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-blue.svg)](./LICENSE)
[![Privacy: 100% Client-Side](https://img.shields.io/badge/privacy-100%25%20client--side-success.svg)](./privacy/)

> **Fast. Private. Browser-native.**
> A high-performance collection of security research, cryptography, network engineering, and developer utilities running 100% client-side with zero tracking, zero third-party code dependencies, and zero build steps.

<div align="center">

<a href="https://naabtools.ir/">
  <img src="./assets/og-image.png" alt="NaaB Tools — Fast. Private. Browser-native. Free developer and security tools running 100% client-side." width="760">
</a>

**[Launch Live App (naabtools.ir)](https://naabtools.ir/)** · **[Release v1.1.2](https://github.com/NaaBTech/naab-tools/releases/tag/v1.1.2)** · **[Security Policy](./SECURITY.md)** · **[راهنمای شروع سریع فارسی](./docs/QUICKSTART-fa.md)**

</div>

**Status: Beta** — live at [naabtools.ir](https://naabtools.ir/) and
installable as an offline PWA; **1.1.2** is prepared in this tree and is
not yet tagged or deployed. **Quick start:** open the live app, pick a tool from the sidebar or
press `Ctrl+K`, paste your input, and run it — everything except the
explicitly user-triggered IP/DNS lookups happens locally in your browser,
including offline after the first load.

**Why NaaB Tools?** CyberChef and IT-Tools cover far more tools; NaaB
Tools deliberately ships a smaller, security-focused set (17 tools) where
every tool is audited to the same bar: zero tracking, zero third-party
code, a strict CSP, an offline service worker, and Persian documentation
for Iranian users — with the only network calls being the IP/DNS lookups
you explicitly start, raced across several providers so a single filtered
endpoint does not break the tool.

**More from NaaB Tech:**
[NaaB Gate](https://github.com/NaaBTech/naab-gate) (web application
firewall rules) ·
[NaaB SysCheck](https://github.com/NaaBTech/naab-syscheck) (system
diagnostics) ·
[NaaB Security Checklist](https://github.com/NaaBTech/naab-security-checklist)
(security controls knowledge base) ·
[NaaB Smurf](https://github.com/NaaBTech/naab-smurf) (Dota 2 smurf
detection)

---

## ✨ Key Highlights

- **100% Client-Side Privacy**: All cryptography, hashing, parsing, and token inspection runs entirely in the browser. No input text, passwords, secret keys, or files are ever transmitted to any server — except user-initiated actions: the IP address or domain you submit in **IP / DNS Lookup** (sent to public lookup APIs), **Google Dork Builder → "Open in Google"** (query sent to Google in a new tab), and the **Contact** form (message sent via your own email client).
- **Zero Frameworks / Zero Build Step**: Built with pure Vanilla JavaScript (ES Modules), HTML5, and CSS3. Ready for instant deployment on Apache, Nginx, DirectAdmin, Cloudflare Pages, or GitHub Pages.
- **Standards-Based Cryptography**:
  - **AES-256-GCM** authenticated symmetric encryption with **PBKDF2-HMAC-SHA256 (600,000 iterations)**.
  - **MD5, SHA-1, SHA-256, SHA-512, HMAC**, and pure BigInt **SHA3-256 / SHA3-512 (FIPS 202 Keccak-f[1600])** fallback. MD5 and SHA-1 are included for compatibility and are flagged as insecure in the UI.
  - **RFC 9562** compliant **UUIDv4** and time-ordered **UUIDv7** generators using `crypto.getRandomValues()`.
- **Resilient Network Tools**:
  - DNS-over-HTTPS (DoH) raced in parallel across **Cloudflare**, **Google**, **DNS.SB** with NXDOMAIN/SERVFAIL detection, plus a plain-HTTPS fallback API when every DoH provider is filtered.
  - IP Geolocation with automatic multi-provider fallback (**ipwho.is**, **freeipapi.com**, **api.ipquery.io**) plus public-IP detection with IPv4 priority (**api.ipify.org**, **api6.ipify.org**). Private/reserved addresses and internal hostnames are blocked before any lookup request is sent.
- **Premium Visual Experience**: Dark and light themes with smooth View Transition animations, visible keyboard focus rings, skip-link navigation, ARIA live regions, reduced-motion support, custom accessible select components (`.csel`), date/time picker, and responsive drawer navigation.
- **SEO & Social Ready**: Canonical URLs, Open Graph / X cards with a 1200×630 PNG social image, JSON-LD structured data (WebApplication, per-tool FAQ, per-tool BreadcrumbList), and an XML sitemap.
- **Clean URLs, always**: Nothing is ever written to the URL hash while you work — running a tool, typing, or converting leaves the address bar clean. Tool inputs never enter the URL, so sharing an address never exposes what you typed.
- **Native Sharing**: Topbar Share button uses the Web Share API where available, with a fallback menu (Copy link, Telegram, WhatsApp, X, LinkedIn, Email) — always shares the clean canonical page URL, so no tool state or data ever leaks through Share.
- **Installable PWA**: offline Service Worker (`sw.js`, cache-first app shell) + `beforeinstallprompt` Install button (Chromium/HTTPS); manifest, maskable icons and standalone display are bundled, so the suite installs like a native app.
- **Live input size**: Every large free-text input (Encoder, Hash, AES, JSON, Regex, Diff, Dork, JWT) shows a live `chars · size` readout so large pastes never surprise you.
- **Drag & drop everywhere**: Drop plain text, payload, or source code files directly onto textarea surfaces (Encoder, Hash, AES, JWT, JSON, Regex, Diff, Codeshot) with instant client-side reading up to 5 MB, visual drag-over indicator, and auto-populated file naming in Codeshot.
- **Pinned & recent tools**: Opt-in pinning right on each sidebar link (outline pin → filled pin, `naab_pinned` in localStorage) plus the last five opened tools (`naab_recent`) appear as quick-access groups in the empty Ctrl+K search. Both lists are local-only, disclosed in the privacy policy, and never shift the layout.
- **Example presets**: Load example buttons on Encoder, Hash, AES, JSON, Diff, JWT, Regex and Timestamp fill inputs only; no operation runs until you explicitly choose the action (Timestamp converts after your next edit).
- **Undo for destructive clears**: Hash, AES, JSON, Diff and JWT keep an in-memory, eight-second Undo bar after Clear; nothing is persisted and the bar disappears on timeout or replacement.
- **Cross-tool action states**: Copy, Clear, Cancel and image-export controls follow the real output, busy and stale state; Cancel appears only while work is running, and stale results cannot be copied.
- **Live everything**: Encoder suggests the pasted format (Base64/Hex/URL/Binary/HTML) with one-click apply and supports line-by-line batch mode; regex re-tests while typing, and numeric inputs get steppers where valid.
- **Breadcrumb trail**: Tool pages get an injected Home / Category / Tool trail built from the same `toolMeta` source as search, so navigation can never drift.
- **Built-in cheatsheets**: In-page quick reference cards for CIDR subnets & RFC 1918 private scopes, DNS record types & common service ports, and ASCII & HTML entities.
- **Code screenshots**: Any snippet becomes a themed PNG with a dedicated editor surface, window chrome, right-aligned line numbers, syntax colors, social media aspect ratio presets (Auto, 16:9 for X/LinkedIn, 1:1 Square, 4:3), code-footer branding and 2x retina output — rendered on Canvas, no libraries.
- **Keyboard-first workflow**: Ctrl+Enter runs the primary action in Encoder, Hash, AES, Google Dork, JSON, Regex, Diff, Code Screenshot, and JWT; explicit runs move focus to the result region for fast keyboard flow, with ARIA live announcements preserved.

---

## 📸 Interface Preview

| Dark Theme — Home | Light Theme — Home |
| :---: | :---: |
| ![NaaB Tools home page in dark theme](./docs/screenshots/home-dark.png) | ![NaaB Tools home page in light theme](./docs/screenshots/home-light.png) |

| JSON Parser & Validator | Code Screenshot Generator |
| :---: | :---: |
| ![JSON Parser formatting and validating JSON locally in the browser](./docs/screenshots/json-parser.png) | ![Code Screenshot Generator rendering a 2x Canvas PNG snippet preview](./docs/screenshots/code-screenshot.png) |

---

## 🧰 Tool Inventory

| Tool | Route | Description |
| :--- | :--- | :--- |
| **Encoder / Decoder** | [`/encoder/`](./encoder/) | Base64, Base64URL, URL, Hex, HTML Entities, ROT13, Binary, Octal, and Decimal converters with UTF-8 support, line-by-line batch mode, file drag-and-drop, and an ASCII & HTML entity cheatsheet. |
| **Hash Generator** | [`/hash/`](./hash/) | On-demand MD5, SHA-1, SHA-256, SHA-512, SHA3-256, SHA3-512 and HMAC computation, file hashing up to 100 MB (pure-JS MD5/SHA-3 run in a cancellable background Web Worker; main-thread fallback skips SHA-3 for files over 10 MB and MD5 over 25 MB), and constant-time comparison. |
| **AES Encrypt / Decrypt** | [`/aes/`](./aes/) | AES-256-GCM symmetric encryption with 16-byte salt, 12-byte IV, PBKDF2 (600k rounds), versioned v1 payloads with legacy-payload backward compatibility, weak-passphrase warning, file drag-and-drop, and explicit wrong passphrase / corrupted ciphertext detection. |
| **Reverse Shell** | [`/revshell/`](./revshell/) | 16 payload templates (Bash, Python, PHP, PowerShell, Netcat, Socat, Ruby, Perl, Node.js, Go, etc.) with input sanitization, explicit target/port required (no silent defaults), and instant copy. |
| **Google Dork Builder** | [`/dork/`](./dork/) | 99 GHDB-aligned dorks across 13 categories (Directory Listings, Config Files, DB Backups, Login Panels, IoT/Cameras, Vulnerabilities…) with live filter and Google Search launch. |
| **JWT Debugger** | [`/jwt/`](./jwt/) | Header and payload decoder, RFC 7519 registered claims analyzer, live expiration countdown timer, `alg:none` vulnerability detection, strict case-sensitive string-`alg` and RFC 7515 `crit` enforcement, duplicate-JSON-key and non-canonical base64url warnings, untrusted-`kid` warning, missing-signature and unknown-algorithm warnings, and algorithm confusion warnings. |
| **Password Generator** | [`/pwgen/`](./pwgen/) | Cryptographically secure random password generator (`crypto.getRandomValues`) with custom character sets, similar-character exclusion, guaranteed per-set coverage (length 4–256), and Shannon entropy meter. |
| **IP / DNS Lookup** | [`/ipdns/`](./ipdns/) | Multi-provider IP geolocation (ipwho.is, freeipapi.com, api.ipquery.io), public IP detection with IPv4 priority (api.ipify.org, api6.ipify.org), parallel DoH resolution raced across Cloudflare, Google and DNS.SB for A, AAAA, MX, NS, TXT, CAA, SOA, and SRV records, a HackerTarget fallback API when all DoH providers are unreachable, and a DNS records & common ports quick reference. |
| **Subnet / CIDR** | [`/cidr/`](./cidr/) | IPv4 CIDR calculator, network/broadcast addresses, wildcard masks, usable host ranges, binary masks, subnet division calculator, and an IPv4 subnet & RFC 1918 private ranges cheat sheet. |
| **Unix Timestamp Converter** | [`/ts/`](./ts/) | Epoch timestamp converter with seconds/ms/µs/ns auto-detect, live current timestamp counter, custom calendar date-time picker, and explicit IANA time-zone display. |
| **Regex Tester** | [`/regex/`](./regex/) | Live regular-expression matcher with highlighted hits, capture-group listing, flag toggles (incl. unicode-sets `v`, mutually exclusive with `u`), nested-quantifier ReDoS guard, syntax-error reporting, and a quick-reference cheatsheet. |
| **Text Diff Checker** | [`/diff/`](./diff/) | Line-based diff in unified or side-by-side view with add/remove coloring, change summary, swap, file drag-and-drop on both inputs, and file-size guards. |
| **Code Screenshot** | [`/codeshot/`](./codeshot/) | Code-to-PNG exporter with a layered editor surface, window chrome, right-aligned line numbers, per-language highlighting, aspect ratio presets (Auto, 16:9 for X/LinkedIn, 1:1 Square, 4:3), file drag-and-drop, midnight/paper themes, and 2x retina output — Canvas-rendered, zero dependencies. |
| **UUID Generator** | [`/uuid/`](./uuid/) | Bulk generator for RFC 9562 random UUIDv4 and 48-bit Unix millisecond time-ordered UUIDv7 identifiers (with same-millisecond monotonic ordering, clock-regression guard, optional hyphens toggle, uppercase switch, and live reformatting). |
| **JSON Parser** | [`/json/`](./json/) | JSON formatting, validation with syntax error location, minification, syntax-highlighted output, collapsible tree with expand/collapse and key/path filtering (tree hidden for minified output), and file drag-and-drop (max 5 MB). |
| **Crontab Generator** | [`/crontab/`](./crontab/) | Cron schedule builder, expression validator, human-readable explainer, and next execution prediction calculator. |
| **Chmod Calculator** | [`/chmod/`](./chmod/) | Linux file permissions calculator with visual permission matrix, octal (755/644) and symbolic (rwxr-xr-x) bidirectional conversion, and chmod command builder. |

---

## 🏗️ Architecture & Directory Layout

```text
NaaBTools/
├── index.html                      # Homepage (Hero, tool categories, stats, quick search)
├── 404.html                        # Error page (root-absolute asset paths for any URL depth)
├── favicon.ico                     # Legacy favicon fallback (modern SVG & PNG icons in assets/)
├── sw.js                           # Offline Service Worker (cache-first app shell, network-first navigations)
├── .htaccess                       # Apache/DirectAdmin: CSP, security headers, trailing-slash, caching
├── _headers                        # Cloudflare Pages/Netlify mirror of CSP and security headers
├── sitemap.xml                     # XML Sitemap for search engine indexing
├── robots.txt                      # Robots exclusion standard file
├── CNAME                           # Custom domain configuration (naabtools.ir)
├── README.md                       # Repository documentation and architecture overview
├── LICENSE                         # GNU Affero General Public License v3.0 (AGPL-3.0-only)
├── CONTRIBUTING.md                 # Contribution guidelines & DCO provenance
├── SECURITY.md                     # Security reporting and vulnerability disclosure policy
├── CHANGELOG.md                    # Release notes (Keep a Changelog semantic version history)
├── VERSION                         # Released product version (semver, validated against CHANGELOG.md)
├── LEGAL/                          # Legal, trademark & open-source policy suite
│   ├── README.md                   # Legal architecture overview & document map
│   ├── TRADEMARK-POLICY.md         # Brand protection, asset inventory & fork rebranding rules
│   ├── ASSET-LICENSING.md          # Proprietary brand artwork & logo copyright policy
│   ├── COPYRIGHT-POLICY.md         # AGPLv3 Section 7 additional terms & notice preservation
│   ├── THIRD-PARTY-NOTICES.md      # Zero-dependency audit & open standards declarations
│   ├── ATTRIBUTION-POLICY.md       # UI & source notice retention guidelines
│   ├── ENFORCEMENT-POLICY.md       # 30-day graceful cure & compliance principles
│   └── LICENSE-FAQ.md              # Frequently asked questions (hosting, forking, SaaS)
├── .editorconfig                   # Editor indentation/charset defaults
├── .gitattributes                  # Line-ending normalization rules
├── .gitignore                      # Ignored paths (dist/, local tooling state)
├── .gitleaks.toml                  # Secret-scanning allowlist for history scans
├── .nojekyll                       # GitHub Pages: disable Jekyll processing
├── .markdownlint.json              # Markdown lint rules (aligned with NaaBTech/.github)
├── .markdownlintignore             # Paths excluded from Markdown linting
├── .yamllint.yml                   # YAML lint rules (aligned with NaaBTech/.github)
├── .well-known/                    # Well-known operational discovery directory
│   └── security.txt                # Contact point for security reports (RFC 9116)
├── .github/                        # GitHub community and automation configuration
│   ├── workflows/                  # GitHub Actions continuous integration workflows
│   │   ├── auto-merge.yml          # Dependabot auto-merge (org reusable, scoped token)
│   │   ├── ci.yml                  # CI: syntax, behavioral, init, E2E, validate, budget tests
│   │   ├── codeql.yml              # CodeQL SAST scanning (JavaScript/TypeScript + Python)
│   │   ├── scorecard.yml           # OpenSSF Scorecard supply-chain security analysis
│   │   ├── compliance.yml          # Legal compliance audit, SPDX verification & DCO check
│   │   ├── security.yml            # Security scanning: reusable Gitleaks, Trivy & actionlint workflows
│   │   ├── docs-lint.yml           # Markdown linting via reusable-markdownlint workflow
│   │   ├── first-interaction.yml   # Welcome first-time issue and pull request contributors
│   │   ├── labeler.yml             # Pull request auto-labeling workflow
│   │   ├── release-drafter.yml     # Automated draft release notes via Release Drafter
│   │   └── deploy-verify.yml       # Manual/post-deploy live-origin verification
│   ├── ISSUE_TEMPLATE/             # GitHub issue forms (bug, feature, question, security redirect)
│   │   ├── config.yml              # Issue chooser links & private advisory redirect
│   │   ├── bug_report.yml          # Bug report issue template
│   │   ├── feature_request.yml     # Feature & new tool request template
│   │   └── question.yml            # Usage & hosting question template
│   ├── VULNERABILITY_REPORT.yml    # GitHub private vulnerability report form
│   ├── CONTRIBUTING.md             # GitHub repository contribution guidelines mirror
│   ├── dependabot.yml              # GitHub Dependabot automated dependency update configuration
│   ├── labeler.yml                 # Path-based PR labeler rules
│   └── release-drafter.yml         # Release Drafter category and label templates
├── docs/                           # Developer documentation, previews, and checklists
│   ├── screenshots/                # UI screenshots showcased in README.md
│   │   ├── home-dark.png           # Homepage in dark theme
│   │   ├── home-light.png          # Homepage in light theme
│   │   ├── json-parser.png         # JSON Parser tool interface
│   │   └── code-screenshot.png     # Code Screenshot generator interface
│   ├── A11Y.md                     # Accessibility checklist & screen-reader verification guidelines
│   ├── ADDING_A_TOOL.md            # Checklist for wiring a new tool (route, search, SW, tests)
│   └── BROWSER_CHECKLIST.md        # Manual Firefox/Safari coverage for css/ and js/core/ changes
├── scripts/                        # Offline automated validation and release engineering tooling
│   ├── validate.py                 # Static checks (links, CSP, PWA, SEO, hygiene, a11y, budget)
│   ├── compliance-check.py         # Legal, licensing, SPDX & policy automated verification
│   ├── behavioral-tests.mjs        # Pure-logic regression suite (vectors, roundtrips, fuzz)
│   ├── init-smoke.mjs              # Boots every tool + core init under a DOM stub
│   ├── e2e-smoke.mjs               # Real system Chrome over CDP, zero dependencies
│   ├── iso-date.mjs                # Shared ISO 8601 UTC date helper across release scripts
│   ├── check-providers.mjs         # Opt-in live DoH provider probe (network; not in per-push CI)
│   ├── verify-deploy.mjs           # Post-deploy check of the live origin (SW, CSP, sitemap)
│   ├── bump-sitemap.cjs            # Git/dependency-aware sitemap.xml <lastmod> generator
│   ├── test-sitemap.cjs            # Fixture tests for sitemap date generation
│   ├── precache-budget.mjs         # Measures APP_SHELL and enforces warning/hard budgets
│   ├── precache-budget.json        # Measured baseline + centrally defined thresholds
│   ├── test-precache-budget.mjs    # Fixture tests for budget accounting
│   ├── test-release-gate.mjs       # Fixture tests for the SW cache-version gate
│   ├── test-build-dist.mjs         # Fixture tests for dist/ builder fail-closed checks
│   ├── sync-shell.mjs              # Checks/syncs shared header/sidebar/footer shell across HTML pages
│   ├── build-dist.mjs              # Populates/verifies gitignored dist/ static deploy bundle
│   └── release.mjs                 # One command: sitemap + SW reminder + all CI gates + budget
├── assets/                         # Brand media, application icons, and PWA manifest
│   ├── favicon.svg                 # Primary brand favicon SVG
│   ├── logo.svg                    # NaaB Tools official brand logo SVG
│   ├── manifest.webmanifest        # PWA install manifest (standalone, theme colors)
│   ├── apple-touch-icon.png        # iOS home-screen icon (180×180 PNG)
│   ├── icon-192.png                # PWA install icon (192×192 PNG, transparent)
│   ├── icon-512.png                # PWA install icon (512×512 PNG, transparent)
│   ├── icon-maskable-512.png       # PWA maskable icon (512×512 PNG, opaque full-bleed)
│   └── og-image.png                # 1200×630 social sharing image (PNG for X/Facebook/LinkedIn)
├── css/                            # Cascading style sheets and design tokens
│   └── style.css                   # Consolidated design tokens, layouts, and component styles
├── js/                             # Client-side vanilla JavaScript application codebase
│   ├── app.js                      # Master application ES module coordinator (lazy tool loading)
│   ├── core/                       # Core framework-free services and UI primitives
│   │   ├── init.js                 # Synchronous <head> pre-hydration (theme + JS flag, prevents FOUC)
│   │   ├── utils.js                # Safe DOM manipulation, escaping, clipboard, focus, storage
│   │   ├── validators.js           # Reusable IPv4/IPv6/domain validation helpers
│   │   ├── theme.js                # Dark/light theme management with View Transitions
│   │   ├── search.js               # Ctrl+K quick switcher, pinned/recent access, search indexing
│   │   ├── share.js                # Web Share API + fallback menu (copy link, social channels)
│   │   ├── counters.js             # data-count-for live chars/size readouts
│   │   ├── pins.js                 # Opt-in sidebar pinning (naab_pinned localStorage)
│   │   ├── toolnav.js              # Injected breadcrumb trail from toolMeta
│   │   ├── pwa.js                  # beforeinstallprompt capture + Install button reveal
│   │   └── navigation.js           # Mobile drawer, .csel dropdown enhancer, stepper, back-to-top
│   ├── workers/                    # Background Web Workers for non-blocking computation
│   │   ├── aes-worker.js           # Background PBKDF2 + AES-256-GCM worker for encrypt/decrypt
│   │   ├── hash-worker.js          # Background MD5/SHA-3 computation for file hashing
│   │   └── regex-worker.js         # Background regex execution with hard timeout (ReDoS containment)
│   └── tools/                      # Standalone browser-native tool modules
│       ├── encoder.js              # Encoder / Decoder logic (pure codecs at module scope)
│       ├── hash.js                 # Hash & HMAC with NIST SHA-3 (pure MD5/SHA-3 shared with worker)
│       ├── aes.js                  # AES-256-GCM & PBKDF2 logic (pure v1 payload codec)
│       ├── revshell.js             # Reverse Shell template builder
│       ├── dork.js                 # Google Dork library and query builder (pure build/parse helpers)
│       ├── jwt.js                  # JWT parser, claims analyzer, and countdown (pure time helpers)
│       ├── ipdns.js                # DoH and IP geolocation client
│       ├── cidr.js                 # IPv4 CIDR calculator and subnet splitter (pure math helpers)
│       ├── json.js                 # JSON validator, highlighter, and tree view
│       ├── ts.js                   # Unix timestamp and date-time picker
│       ├── regex.js                # Live regex matcher with highlight + groups (pure findMatches)
│       ├── diff.js                 # Line-based unified diff (pure LCS diffLines)
│       ├── codeshot.js             # Code-to-PNG exporter (pure tokenizer + layout, Canvas raster)
│       ├── pwgen.js                # Secure password generation & entropy
│       ├── uuid.js                 # UUIDv4 & UUIDv7 generation
│       ├── crontab.js              # Crontab schedule generator, validator & explainer
│       ├── chmod.js                # Linux permissions calculator & command builder
│       └── contact.js              # Client-side mailto contact handler (+ copy-message fallback)
├── encoder/index.html              # Encoder / Decoder standalone tool page
├── hash/index.html                 # Hash Generator standalone tool page
├── aes/index.html                  # AES Encrypt / Decrypt standalone tool page
├── revshell/index.html             # Reverse Shell standalone tool page
├── dork/index.html                 # Google Dork Builder standalone tool page
├── jwt/index.html                  # JWT Debugger standalone tool page
├── ipdns/index.html                # IP / DNS Lookup standalone tool page
├── cidr/index.html                 # Subnet / CIDR standalone tool page
├── json/index.html                 # JSON Parser standalone tool page
├── ts/index.html                   # Unix Timestamp Converter standalone tool page
├── regex/index.html                # Regex Tester standalone tool page
├── diff/index.html                 # Text Diff Checker standalone tool page
├── codeshot/index.html             # Code Screenshot standalone tool page
├── pwgen/index.html                # Password Generator standalone tool page
├── uuid/index.html                 # UUID Generator standalone tool page
├── crontab/index.html              # Crontab Generator standalone tool page
├── chmod/index.html                # Chmod Calculator standalone tool page
├── privacy/index.html              # Privacy Policy page
├── terms/index.html                # Terms of Use page
├── contact/index.html              # Contact Us page
└── disclaimer/index.html           # Disclaimer & Ethical Use Guidelines page
```

---

## 🚀 Deployment & Local Testing

### 💻 Local Development

Run with any static HTTP server:

```bash
# Python 3
python -m http.server --bind 127.0.0.1 8080

# Node.js npx serve
npx serve .

# PHP
php -S localhost:8080
```

Visit `http://localhost:8080` in your web browser.

### 🧪 Automated Validation & CI

Every push/PR runs `.github/workflows/ci.yml`:

```bash
# JS syntax (all modules + service worker + scripts)
node --check js/app.js              # repeat per file, or loop js/**/*.js sw.js

# Strict module-goal syntax: browsers parse js/** + sw.js as ES modules
# but plain --check on .js is lenient — CI re-checks each via a .mjs copy

# Behavioral regression suite: known vectors, codec/AES/JWT roundtrips
# (vs OpenSSL-independent expectations), base64 strictness, unicode + fuzz
node scripts/behavioral-tests.mjs

# Init smoke: every tool + core init boots under a DOM stub (no browser)
node scripts/init-smoke.mjs

# E2E smoke: real system Chrome over CDP, zero dependencies (Node >= 22) —
# every page loads, every tool runs once, zero page/console errors
python -m http.server --bind 127.0.0.1 8123 &  # serve repo root first (background)
node scripts/e2e-smoke.mjs          # E2E_CHROME=... to override browser discovery
# ...which also runs an axe-core WCAG 2.0/2.1/2.2 A+AA pass on every page.
# axe is fetched once (pinned + SHA-384 checked + cached in the temp dir);
# offline: AXE_PATH=/path/to/axe.min.js, otherwise the pass reports SKIP.

# Full static-site checks: links, CSP (incl. _headers parity), manifest, sitemap,
# JSON-LD, JS hygiene, security.txt, CNAME, .htaccess, precache coverage
python scripts/validate.py

# Sitemap date-generation fixtures (Git history, dirty/staged/untracked files)
node scripts/test-sitemap.cjs

# Precache budget fixtures + the real APP_SHELL budget (uncompressed bytes)
node scripts/test-precache-budget.mjs
node scripts/test-release-gate.mjs
node scripts/test-build-dist.mjs
node scripts/precache-budget.mjs

# One command for all gates above + Git-based sitemap + SW_VERSION reminder:
node scripts/release.mjs             # flags: --no-bump, --bump-sw, --skip-e2e
```

Two checks need something CI does not have:

```bash
# Live DoH providers (needs an unfiltered network — ISPs commonly block them):
# exit 0 = EVERY provider x type + NXDOMAIN probe verified, 1 = provider JSON
# shape drifted (incl. empty MX/TXT for a known name), 2 = partial/unreachable
# (inconclusive, never "verified")
node scripts/check-providers.mjs [example.com]

# Firefox/Safari + screen-reader coverage: automated gates only drive Chrome
# See docs/BROWSER_CHECKLIST.md and record the result in the release notes.
```

`node scripts/bump-sitemap.cjs` now derives each `<lastmod>` from Git: the
latest committer date of that page's HTML, its tool module, the hash worker
where relevant, and the genuinely global app shell (CSS, `app.js`, theme,
search, navigation, share, PWA, pins, toolnav and `utils.js`). Counters are
mapped only to pages with counter widgets, and validators only to Revshell and
IP/DNS; neither rewrites all 22 dates. Staged, unstaged and untracked
dependencies fall back to today's UTC date; a missing page source is an error. Use `--check` to detect drift without writing,
`--dry-run` to inspect, and `--today=YYYY-MM-DD` for reproducible runs. Tests
live in `scripts/test-sitemap.cjs`.

Bump `SW_VERSION` in `sw.js` on any release that changes `css/`, `js/` or
shell HTML. Every push/PR runs the full gate suite; the scheduled CI run is
weekly (Monday 03:00 UTC) for freshness and live DoH provider monitoring. A
provider shape regression fails, while an unreachable network is an explicit
warning (exit 2 is not a red build).

### 📋 Pre-Deploy Verification Checklist

1. `node scripts/bump-sitemap.cjs` — regenerate Git-based `<lastmod>` values (CI fails past 120 days; `--check` reports drift).
2. Bump `SW_VERSION` in `sw.js` whenever `css/`, `js/` or shell HTML changes — the service
   worker cache is version-purged on activate, so forgetting the bump strands users
   on old CSS/JS behind the SW cache. (`SW_VERSION`, e.g. `naab-v16`, is internal
   cache versioning and is independent of the product version below.)
3. Keep the three CSP copies in sync: `.htaccess` (server), `_headers` (Pages/Netlify
   mirror) and the `ipdns/index.html` meta tag — `python scripts/validate.py` fails
   on `connect-src` drift. In `_headers` a path pattern is a bare line (no trailing
   colon) followed by its indented headers; `validate.py` rejects `/*:` style
   patterns, which match nothing and would disable the whole block silently.
4. `python scripts/validate.py` must exit 0 (links, CSP, manifest, sitemap, JSON-LD,
   JS hygiene, `security.txt`, CNAME, `.htaccess`, `_headers`, version files).
5. `node scripts/behavioral-tests.mjs` must exit 0 (vectors, roundtrips, fuzz).
6. `node scripts/init-smoke.mjs` must exit 0 (all tool + core inits boot).
7. E2E smoke must pass (see `scripts/e2e-smoke.mjs`, needs a system Chrome and Node >= 22, zero dependencies), including its accessibility pass — a WCAG A/AA violation fails the run with the measured ratio and selector.
8. After publishing, verify the **deployment** (not just the files):
   `node scripts/verify-deploy.mjs https://naabtools.ir`. It checks the failures a
   static host actually causes — CSS/JS/manifest served with the wrong content-type
   (the classic misconfigured 404 rewrite), sitemap/robots/`security.txt` reachable and
   pointing at the live origin, `sw.js` shipping the expected `SW_VERSION` and not being
   long-cached, unknown paths answering 404 rather than a fake page, the CSP
   (header and meta) pinned to the exact directive map, and security-header
   values (`X-Frame-Options: DENY`, `nosniff`, `no-referrer`). Redirects are
   followed manually and only same-origin (or http→https same-host upgrade).
   Missing-header checks are advisory: GitHub Pages cannot set custom
   headers, so the meta CSP and the SW precache are the enforcement there;
   a present-but-wrong header value or widened CSP always fails.

Steps 1–7 run in order with one command: `node scripts/release.mjs` (it refreshes the
sitemap, prints/bumps `SW_VERSION`, then executes every gate and stops on the first failure).
Step 8 is deliberately separate — it needs the live origin, so it runs after the upload.
The same verifier is available from GitHub Actions: **Deployment verification**
(`workflow_dispatch` with an optional `origin`, or a successful production
`deployment_status`). Exit 2 (DNS/connection only) is reported as a warning,
not a deployment defect; TLS certificate/configuration errors (expired or
untrusted cert) exit 1 — they are deployment defects.

### 📦 Offline Precache Budget

The Service Worker precaches all 17 tools, the home/legal pages and every
shipped JS/CSS module (`66` APP_SHELL entries covering `65` unique files,
`1,641,931` uncompressed bytes at the `2026-12-28` deep-review baseline,
including `js/workers/regex-worker.js`).
`scripts/precache-budget.json` records the baseline, per-file sizes, a
`1,670,000`-byte warning threshold and a `1,885,000`-byte hard limit.
`node scripts/precache-budget.mjs` prints totals, categories, largest
resources, new entries and the largest increases; CI fails at the hard
limit, and `release.mjs` blocks on the warning threshold too (refresh the
baseline with a recorded justification, or shrink the shell). Raising a
threshold is a reviewed change, not a
side-effect of adding an asset. Full offline behavior is asserted in E2E by
opening every tool route with the network disabled and running a real in-page
operation (hash vector, AES roundtrip, JSON parse, canvas export, and so on)
for each of the 17 tools.

### 🏷️ Versioning & Release Workflow

- The product version lives in [`VERSION`](./VERSION) — currently
  **`1.1.2`**, prepared `2027-01-01` (not yet tagged or deployed). (No `package.json` exists by policy: this
  is a zero-dependency static site, so there is nothing to keep in sync.)
- Every release ships as a semantic version update (`PATCH` / `MINOR` / `MAJOR`
  per SemVer) — bump `VERSION`, add a dated section at the top of `CHANGELOG.md`,
  bump `SW_VERSION` in `sw.js` when static shell assets change (`node scripts/release.mjs --bump-sw`),
  and tag the commit (`git tag v1.1.2`).
- `python scripts/validate.py` enforces the bookkeeping: `VERSION` must be
  `MAJOR.MINOR.PATCH` and `CHANGELOG.md` must contain a `## [x.y.z]` entry.

### 🌐 Static Hosting Deployment

Upload the production runtime files (`dist/` — which now includes `LICENSE` and `LEGAL/COPYRIGHT-POLICY.md` so hosted recipients receive the licence text and Section 7 terms — or the shipped root HTML/CSS/JS/assets, `.htaccess`, `_headers`, `robots.txt`, `sitemap.xml`, `sw.js`, `favicon.ico`, `LICENSE`, `LEGAL/COPYRIGHT-POLICY.md`, and `.well-known/security.txt`) directly to your web server document root (`public_html` / `htdocs`). **Domain-root deployment (`/`) is the only supported layout**: although most tool pages use relative asset paths, `404.html` references assets with root-absolute paths (`/css/style.css`, `/encoder/`), `.htaccess` uses `RewriteBase /` and `ErrorDocument /404.html`, and canonical/OG URLs plus the Service Worker scope are root-based (see the header note in `.htaccess`).

TLS / apex: strong HSTS is sent — `Strict-Transport-Security: max-age=31536000; includeSubDomains` (no `preload`; on Apache only over HTTPS via `env=HTTPS`; no redirect in `.htaccess` — terminate TLS at the host/CDN). **Deploy warning:** deploy this only after auditing that **every** subdomain of the host serves valid HTTPS, because `includeSubDomains` forces HTTPS on all of them for a year in browsers that have seen the header; a subdomain still on plain HTTP (or with a broken certificate) becomes unreachable for those visitors.
On classic Apache/DirectAdmin without a CDN, uncomment the www→apex block at the top
of `.htaccess`; on GitHub/Cloudflare Pages configure the apex + `www` DNS records and
the primary-domain redirect in the Pages dashboard instead (static hosts ignore `.htaccess`).

### 🔗 URL Sharing & Integrity

The topbar Share button shares the clean canonical page URL (no tool state or input ever enters the URL). Running tools, typing, or converting never touches the URL.

---

## 🛡️ Security & Privacy Policy

1. **Zero Data Retention**: No database, no backend server, no local cookies (only `localStorage` for theme preference, ethical-banner dismissal, opt-in pinned sidebar tools, and the last five opened tools — plus the offline Service-Worker cache, exactly as disclosed in `privacy/`). Network exceptions are strictly user-initiated: **IP / DNS Lookup** queries go directly from your browser to public lookup APIs, **Google Dork Builder → "Open in Google"** opens Google Search with your built query in a new tab, and the **Contact** form opens your own email client via `mailto:` (or copies the message for manual sending).
2. **Strict Content Security Policy (CSP)**: Built-in meta CSP restricting scripts and styles to self (no `unsafe-inline` anywhere — all styling lives in `css/style.css`). Non-tool pages use `connect-src 'self'` only (least privilege); `ipdns/index.html` widens `connect-src` to the lookup APIs actually used (`ipwho.is`, `freeipapi.com`, `api.ipquery.io`, `api.ipify.org`, `api6.ipify.org`, `dns.google`, `doh.sb`, `api.hackertarget.com`, `cloudflare-dns.com`). On Apache/DirectAdmin hosts the `.htaccess` layer enforces the same API allow-list plus `frame-ancestors 'none'` (meta cannot enforce framing), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, restrictive `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy`, and strong HSTS (`max-age=31536000; includeSubDomains`, no `preload`). On static hosts without `.htaccess` (such as GitHub Pages), Apache directives are inert, so enforcement there comes from the meta CSP plus the synchronous JS frame-bust in `js/core/init.js` (or `_headers` on Cloudflare Pages / Netlify).
3. **DOM XSS Sanitization**: All user-rendered outputs and dynamic DOM nodes use text node binding or strict HTML entity escaping (`escapeHtml`).
4. **Ethical Use Notice**: Security research and pentesting utilities are provided exclusively for authorized penetration testing, academic research, and defensive evaluation — with an on-page ethical-use banner on every security tool.

---

## ⚖️ License & Governance

NaaB Tools is genuine free and open-source software. Software source code is licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**, while official brand assets and graphic artwork are governed by the [NaaB Proprietary Brand Asset License](./LEGAL/ASSET-LICENSING.md).

- **Open Source Copyleft (Source Code)**: You are free to run, study, fork, modify, and redistribute the software source code under the terms of the GNU AGPLv3. In accordance with **Section 13**, if you modify NaaB Tools and host it over a network (SaaS), you must make your modified Corresponding Source available to all network users.
- **Brand Asset Licensing**: Official logos, favicons, PWA icons, and social graphics in `assets/` and `favicon.ico` are excluded from AGPLv3 and governed by the [Brand Asset License](./LEGAL/ASSET-LICENSING.md). Downstream forks may freely replace them with generic or custom artwork.
- **Trademark Protection**: The names `NaaB`, `NaaB Tech`, `NaaB Tools`, individual product names, logos, and visual assets are protected brand identities owned by NaaB Tech. Independent downstream forks and derivative services must be rebranded and remove official logos as specified in our [Trademark Policy](./LEGAL/TRADEMARK-POLICY.md) (rebranding rules do not apply to personal development forks maintained for upstream pull request contributions).
- **Contributor Governance**: Contributions are welcomed under standard open-source inbound=outbound licensing (GNU AGPL-3.0-only). Contributors retain copyright in their own contributions and certify provenance via the Developer Certificate of Origin (DCO sign-off). No CLA or bilateral contract is required.
- **SPDX headers**: Per-file SPDX headers are carried by the runtime JavaScript modules (`js/**` and `sw.js`, verified near the top of each file by `scripts/compliance-check.py`); other files are governed by [LICENSE](./LICENSE) and the [LEGAL](./LEGAL/README.md) suite rather than per-file headers.

For full community and legal documentation, visit the [LEGAL/](./LEGAL/README.md) directory:

- [Software License (GNU AGPLv3)](./LICENSE)
- [Contribution Guidelines & DCO](./CONTRIBUTING.md)
- [Code of Conduct](https://github.com/NaaBTech/.github/blob/main/CODE_OF_CONDUCT.md)
- [Support Guide](https://github.com/NaaBTech/.github/blob/main/SUPPORT.md)
- [Security Policy](./SECURITY.md)
- [Trademark Policy & Brand Inventory](./LEGAL/TRADEMARK-POLICY.md)
- [Brand Asset & Artwork Licensing](./LEGAL/ASSET-LICENSING.md)
- [Copyright & Section 7 Terms](./LEGAL/COPYRIGHT-POLICY.md)
- [Third-Party Notices](./LEGAL/THIRD-PARTY-NOTICES.md)
- [Attribution Policy](./LEGAL/ATTRIBUTION-POLICY.md)
- [Enforcement & Cure Policy](./LEGAL/ENFORCEMENT-POLICY.md)
- [License FAQ](./LEGAL/LICENSE-FAQ.md)

---

&copy; 2026 **NaaB Tech** (<tools@naabtech.ir>) — Licensed under [GNU AGPL-3.0-only](./LICENSE).

Website: [https://naabtools.ir](https://naabtools.ir) · Company: [https://naabtech.ir](https://naabtech.ir) · Organization Channels: [github.com/NaaBTech](https://github.com/NaaBTech)

Security reports: see [SECURITY.md](./SECURITY.md) and [/.well-known/security.txt](./.well-known/security.txt).

Part of [NaaB Tech](https://github.com/NaaBTech).
