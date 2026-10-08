# NaaB Tools — Free Developer & Security Tools

> **Fast. Private. Browser-native.**  
> A high-performance collection of 12 security research, cryptography, network engineering, and developer utilities running 100% client-side with zero tracking, zero third-party code dependencies, and zero build steps.

---

## 🌟 Key Highlights

- **🔒 100% Client-Side Privacy**: All cryptography, hashing, parsing, and token inspection runs entirely in the browser. No input text, passwords, secret keys, or files are ever transmitted to any server — except user-initiated actions: the IP address or domain you submit in **IP / DNS Lookup** (sent to public lookup APIs), **Google Dork Builder → "Search on Google"** (query sent to Google in a new tab), and the **Contact** form (message sent via your own email client).
- **⚡ Zero Frameworks / Zero Build Step**: Built with pure Vanilla JavaScript (ES Modules), HTML5, and CSS3. Ready for instant deployment on Apache, Nginx, DirectAdmin, Cloudflare Pages, or GitHub Pages.
- **🛡️ NIST-Compliant Cryptography**:
  - **AES-256-GCM** authenticated symmetric encryption with **PBKDF2-HMAC-SHA256 (600,000 iterations)**.
  - **MD5, SHA-1, SHA-256, SHA-512, HMAC**, and pure BigInt **SHA3-256 / SHA3-512 (FIPS 202 Keccak-f[1600])** fallback.
  - **RFC 9562** compliant **UUIDv4** and time-ordered **UUIDv7** generators using `crypto.getRandomValues()`.
- **🌐 Resilient Network Tools**:
  - DNS-over-HTTPS (DoH) raced in parallel across **Cloudflare**, **Google**, **Quad9** with NXDOMAIN/SERVFAIL detection, plus a plain-HTTPS fallback API when every DoH provider is filtered.
  - IP Geolocation with automatic multi-provider fallback (**ipwho.is**, **freeipapi.com**, **api.ipquery.io**) plus public-IP detection with IPv4 priority (**api.ipify.org**, **api6.ipify.org**). Private/reserved IPs are never written to the URL hash.
- **🎨 Premium Visual Experience**: Dark and light themes with smooth View Transition animations, visible keyboard focus rings, skip-link navigation, ARIA live regions, reduced-motion support, custom accessible select components (`.csel`), date/time picker, and responsive drawer navigation.
- **🔍 SEO & Social Ready**: Canonical URLs, Open Graph / Twitter cards with a 1200×630 PNG social image, JSON-LD structured data (WebApplication plus per-tool FAQ), and an XML sitemap.
- **🔗 Shareable Results**: Non-sensitive tool state syncs to the URL hash with per-tool Copy Link buttons, so results are bookmarkable — secrets (passphrases, HMAC keys, tokens, ciphertexts, outputs) are never put in URLs.
- **⌨️ Keyboard-First Results**: Explicit runs move focus to the result region for fast keyboard flow, with ARIA live announcements preserved. Deep-link auto-runs on page load never steal focus.

---

## 🛠️ Tool Inventory

| Tool | Route | Description |
| :--- | :--- | :--- |
| **Encoder / Decoder** | [`/encoder/`](./encoder/) | Base64, Base64URL, URL, Hex, HTML Entities, ROT13, Binary, Octal, and Decimal converters with UTF-8 support. |
| **Hash Generator** | [`/hash/`](./hash/) | On-demand MD5, SHA-1, SHA-256, SHA-512, SHA3-256, SHA3-512 and HMAC computation, file hashing up to 100 MB (pure-JS MD5/SHA-3 run in a background Web Worker; main-thread fallback skips SHA-3 for files over 10 MB), and constant-time comparison. |
| **AES Encrypt / Decrypt** | [`/aes/`](./aes/) | AES-256-GCM symmetric encryption with 16-byte salt, 12-byte IV, PBKDF2 (600k rounds), versioned v1 payloads with legacy-payload backward compatibility, weak-passphrase warning, and explicit wrong passphrase / corrupted ciphertext detection. |
| **Reverse Shell Generator** | [`/revshell/`](./revshell/) | 16 payload templates (Bash, Python, PHP, PowerShell, Netcat, Socat, Ruby, Perl, Node.js, Go, etc.) with input sanitization, explicit target/port required (no silent defaults), and instant copy. |
| **Google Dork Builder** | [`/dork/`](./dork/) | 75+ categorized dorks (Config leaks, SQL dumps, Admin panels, IoT/Webcams, CVEs) with live filter and Google Search launch. |
| **JWT Debugger** | [`/jwt/`](./jwt/) | Header and payload decoder, RFC 7519 registered claims analyzer, live expiration countdown timer, `alg:none` vulnerability detection, missing-signature and unknown-algorithm warnings, and algorithm confusion warnings. |
| **IP / DNS Lookup** | [`/ipdns/`](./ipdns/) | Multi-provider IP geolocation (ipwho.is, freeipapi.com, api.ipquery.io), public IP detection with IPv4 priority (api.ipify.org, api6.ipify.org), parallel DoH resolution raced across Cloudflare, Google and Quad9 for A, AAAA, MX, NS, TXT, CAA, SOA, and SRV records, and a HackerTarget fallback API when all DoH providers are unreachable. |
| **Subnet / CIDR Calculator** | [`/cidr/`](./cidr/) | IPv4 CIDR calculator, network/broadcast addresses, wildcard masks, usable host ranges, binary masks, and subnet division calculator. |
| **JSON Parser & Formatter** | [`/json/`](./json/) | JSON formatting, validation with syntax error location, minification, syntax-highlighted output, collapsible tree view (large structures truncated for responsiveness), and file drag-and-drop (max 5 MB). |
| **Unix Timestamp Converter** | [`/ts/`](./ts/) | Epoch timestamp converter with seconds/ms/µs/ns auto-detect, live current timestamp counter, custom calendar date-time picker, and explicit IANA time-zone display. |
| **Password Generator** | [`/pwgen/`](./pwgen/) | Cryptographically secure random password generator (`crypto.getRandomValues`) with custom character sets, similar-character exclusion, guaranteed per-set coverage (length 4–256), and Shannon entropy meter. |
| **UUID Generator** | [`/uuid/`](./uuid/) | Bulk generator for RFC 9562 random UUIDv4 and 48-bit Unix millisecond time-ordered UUIDv7 identifiers (with same-millisecond monotonic ordering and clock-regression guard). |

---

## 📁 Architecture & Directory Layout

```text
NaaBTools/
├── index.html                  # Homepage (Hero, tool categories, stats, quick search)
├── 404.html                    # Error page (root-absolute asset paths so it works at any URL depth)
├── favicon.ico                 # Legacy favicon fallback (modern browsers use assets/favicon.svg + icon-192.png)
├── .htaccess                   # Apache/DirectAdmin: CSP + security headers, trailing-slash, caching
├── sitemap.xml                 # XML Sitemap for search engines
├── robots.txt                  # Robots exclusion standard file
├── README.md                   # Repository documentation
├── LICENSE                     # Proprietary license (All rights reserved)
├── SECURITY.md                 # Security reporting policy
├── .nojekyll                   # GitHub Pages: disable Jekyll processing
├── .well-known/
│   └── security.txt            # Contact point for security reports (RFC 9116)
├── .github/
│   └── workflows/ci.yml        # CI: node --check + scripts/validate.py on push/PR
├── scripts/
│   └── validate.py             # Offline production-readiness checks (links, CSP, PWA, SEO, hygiene)
├── assets/
│   ├── favicon.svg             # Favicon SVG
│   ├── logo.svg                # Brand logo SVG
│   ├── manifest.webmanifest    # PWA install manifest (standalone, theme colors)
│   ├── apple-touch-icon.png    # iOS home-screen icon (180×180 PNG)
│   ├── icon-192.png            # PWA install icon (192×192 PNG, transparent)
│   ├── icon-512.png            # PWA install icon (512×512 PNG, transparent)
│   ├── icon-maskable-512.png   # PWA maskable icon (512×512 PNG, opaque full-bleed)
│   └── og-image.png            # 1200×630 social sharing image (PNG for X/Facebook/LinkedIn)
├── css/
│   └── style.css               # Consolidated design tokens, layouts, and component styles
├── js/
│   ├── app.js                  # Master application ES module coordinator (lazy per-page tool loading)
│   ├── core/
│   │   ├── init.js             # Synchronous <head> pre-hydration (theme + banner + JS flag, prevents FOUC)
│   │   ├── utils.js            # Safe DOM manipulation, escaping, clipboard, focus, and storage helpers
│   │   ├── validators.js       # Reusable IPv4/IPv6/domain validation helpers (only what tools actually use)
│   │   ├── deeplink.js         # URL-hash deep-link helpers (shareable state, secrets excluded)
│   │   ├── theme.js            # Dark/light theme management with View Transitions
│   │   ├── search.js           # Ctrl+K / ⌘K quick switcher and search indexing
│   │   └── navigation.js       # Mobile drawer, .csel dropdown enhancer, stepper, back-to-top
│   ├── workers/
│   │   └── hash-worker.js      # Background MD5/SHA-3 computation for file hashing
│   ├── tools/
│       ├── encoder.js          # Encoder / Decoder logic (pure codecs at module scope)
│       ├── hash.js             # Hash & HMAC with NIST SHA-3 (pure MD5/SHA-3 shared with worker)
│       ├── aes.js              # AES-256-GCM & PBKDF2 logic (pure v1 payload codec)
│       ├── revshell.js         # Reverse Shell template builder
│       ├── dork.js             # Google Dork library and query builder (pure build/parse helpers)
│       ├── jwt.js              # JWT parser, claims analyzer, and countdown (pure time helpers)
│       ├── ipdns.js            # DoH and IP geolocation client
│       ├── cidr.js             # IPv4 CIDR calculator and subnet splitter (pure math helpers)
│       ├── json.js             # JSON validator, highlighter, and tree view
│       ├── ts.js               # Unix timestamp and date-time picker
│       ├── pwgen.js            # Secure password generation & entropy
│       ├── uuid.js             # UUIDv4 & UUIDv7 generation
│       └── contact.js          # Client-side mailto contact handler (+ copy-message fallback)
├── encoder/index.html          # Standalone tool page
├── hash/index.html             # Standalone tool page
├── aes/index.html              # Standalone tool page
├── revshell/index.html         # Standalone tool page
├── dork/index.html             # Standalone tool page
├── jwt/index.html              # Standalone tool page
├── ipdns/index.html            # Standalone tool page
├── cidr/index.html             # Standalone tool page
├── json/index.html             # Standalone tool page
├── ts/index.html               # Standalone tool page
├── pwgen/index.html            # Standalone tool page
├── uuid/index.html             # Standalone tool page
├── privacy/index.html          # Legal page
├── terms/index.html            # Legal page
├── contact/index.html          # Contact page
└── disclaimer/index.html       # Disclaimer page
```

---

## 🚀 Deployment & Local Testing

### Local Development

Run with any static HTTP server:

```bash
# Python 3
python -m http.server 8080

# Node.js npx serve
npx serve .

# PHP
php -S localhost:8080
```

Visit `http://localhost:8080` in your web browser.

### Validation (CI)

Every push/PR runs `.github/workflows/ci.yml`:

```bash
# JS syntax (all modules)
node --check js/app.js  # repeat per file, or loop js/**/*.js

# Full static-site checks: links, CSP, manifest, sitemap,
# JSON-LD, JS hygiene, security.txt, CNAME, .htaccess
python scripts/validate.py
```

Keep `sitemap.xml` `<lastmod>` fresh (≤120 days) when shipping — CI fails on stale dates.

### Static Hosting

Upload the entire folder directly to your web server document root (`public_html` / `htdocs` / `dist`). All assets and inter-page navigation use relative paths (`../css/style.css`, `../js/app.js`), making tool pages portable across subfolders or root domains. Two root-absolute exceptions for domain-root installs: `404.html` deliberately uses root-absolute paths (`/css/style.css`, `/encoder/`) so it renders correctly no matter which missing URL triggered it, and `.htaccess` assumes `RewriteBase /` + `ErrorDocument /404.html` (for a subfolder install e.g. `example.com/tools/`, set `ErrorDocument /tools/404.html` and `RewriteBase /tools/` as noted at the top of `.htaccess`).

### Sharing Results (Deep Links)

Tools sync their shareable, non-sensitive state to the URL hash (via `history.replaceState`, so no history spam) with per-tool **Copy Link** buttons — e.g. `/cidr/#cidr=192.168.1.0%2F24&split=26`. Secrets are never put in URLs: AES passphrases/ciphertexts, HMAC keys, JWT tokens, and generated passwords/outputs are always excluded (password/UUID links carry settings only). Sensitive free-text inputs (hash plaintext, encoder input, JSON documents — which may themselves contain passwords or tokens) are only added to the URL explicitly via **Copy Link**, never automatically on every run.

---

## 🔒 Security & Privacy Policy

1. **Zero Data Retention**: No database, no backend server, no local cookies (only `localStorage` for theme preference and ethical-banner dismissal). Network exceptions are strictly user-initiated: **IP / DNS Lookup** queries go directly from your browser to public lookup APIs, **Google Dork Builder → "Search on Google"** opens Google Search with your built query in a new tab, and the **Contact** form opens your own email client via `mailto:` (or copies the message for manual sending).
2. **Strict Content Security Policy (CSP)**: Built-in meta CSP restricting scripts and styles to self (no `unsafe-inline` anywhere — all styling lives in `css/style.css`). Non-tool pages use `connect-src 'self'` only (least privilege); `ipdns/index.html` widens `connect-src` to the lookup APIs actually used (`ipwho.is`, `freeipapi.com`, `api.ipquery.io`, `api.ipify.org`, `api6.ipify.org`, `dns.google`, `dns.quad9.net`, `api.hackertarget.com`, `cloudflare-dns.com`). The Apache layer (`.htaccess`) enforces the same API allow-list plus `frame-ancestors 'none'` (meta cannot enforce framing), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, restrictive `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy`, and HSTS.
3. **DOM XSS Sanitization**: All user-rendered outputs and dynamic DOM nodes use text node binding or strict HTML entity escaping (`escapeHtml`).
4. **Ethical Use Notice**: Security research and pentesting utilities are provided exclusively for authorized penetration testing, academic research, and defensive evaluation — with an on-page ethical-use banner on every security tool.

---

## 📄 License & Attribution

&copy; 2026 **NaaB Tools**. All rights reserved. See [LICENSE](./LICENSE).  
Developed and owned by [NaaB Tech](https://naabtech.ir) · Telegram: [@naabtech](https://t.me/naabtech)

Security reports: see [SECURITY.md](./SECURITY.md) and [/.well-known/security.txt](./.well-known/security.txt).
