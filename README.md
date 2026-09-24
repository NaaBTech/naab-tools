# NaaB Tools — Free Developer & Security Tools

> **Fast. Private. Browser-native.**  
> A high-performance collection of 12 security research, cryptography, network engineering, and developer utilities running 100% client-side with zero tracking, zero external dependencies, and zero build steps.

---

## 🌟 Key Highlights

- **🔒 100% Client-Side Privacy**: All cryptography, hashing, parsing, and token inspection runs entirely in the browser. No input text, passwords, secret keys, or files are ever transmitted to any server.
- **⚡ Zero Frameworks / Zero Build Step**: Built with pure Vanilla JavaScript (ES Modules), HTML5, and CSS3. Ready for instant deployment on Apache, Nginx, DirectAdmin, Cloudflare Pages, or GitHub Pages.
- **🛡️ NIST-Compliant Cryptography**:
  - **AES-256-GCM** authenticated symmetric encryption with **PBKDF2-HMAC-SHA256 (600,000 iterations)**.
  - **MD5, SHA-1, SHA-256, SHA-512, HMAC**, and pure BigInt **SHA3-256 / SHA3-512 (FIPS 202 Keccak-f[1600])** fallback.
  - **RFC 9562** compliant **UUIDv4** and time-ordered **UUIDv7** generators using `crypto.getRandomValues()`.
- **🌐 Resilient Network Tools**:
  - DNS-over-HTTPS (DoH) with automatic fallback across **Google**, **Cloudflare**, and **Quad9**.
  - IP Geolocation with automatic multi-provider fallback.
- **🎨 Premium Visual Experience**: Dark and light themes with smooth View Transition animations, accessible keyboard focus rings, WCAG 2.1 AA compliance, custom accessible select components (`.csel`), date/time picker, and responsive drawer navigation.

---

## 🛠️ Tool Inventory

| Tool | Route | Description |
| :--- | :--- | :--- |
| **Encoder / Decoder** | [`/encoder/`](./encoder/) | Base64, Base64URL, URL, Hex, HTML Entities, ROT13, Binary, Octal, and Decimal converters with UTF-8 support. |
| **Hash Generator** | [`/hash/`](./hash/) | Real-time MD5, SHA-1, SHA-256, SHA-512, SHA3-256, SHA3-512, HMAC computation, file hashing (up to 100MB), and constant-time comparison. |
| **AES Encrypt / Decrypt** | [`/aes/`](./aes/) | AES-256-GCM symmetric encryption with 16-byte salt, 12-byte IV, PBKDF2 (600k rounds), and explicit wrong passphrase / corrupted ciphertext detection. |
| **Reverse Shell Generator** | [`/revshell/`](./revshell/) | 16 payload templates (Bash, Python, PHP, PowerShell, Netcat, Socat, Ruby, Perl, Node.js, Go, etc.) with input sanitization and instant copy. |
| **Google Dork Builder** | [`/dork/`](./dork/) | 75+ categorized dorks (Config leaks, SQL dumps, Admin panels, IoT/Webcams, CVEs) with live filter and Google Search launch. |
| **JWT Debugger** | [`/jwt/`](./jwt/) | Header and payload decoder, RFC 7519 registered claims analyzer, live expiration countdown timer, `alg:none` vulnerability detection, and algorithm confusion warnings. |
| **IP / DNS Lookup** | [`/ipdns/`](./ipdns/) | Multi-provider IP geolocation, public IP detection, and DoH resolution for A, AAAA, MX, NS, TXT, CAA, SOA, and SRV records. |
| **Subnet / CIDR Calculator** | [`/cidr/`](./cidr/) | IPv4 CIDR calculator, network/broadcast addresses, wildcard masks, usable host ranges, binary masks, and subnet division calculator. |
| **JSON Parser & Formatter** | [`/json/`](./json/) | JSON formatting, validation with syntax error location, minification, syntax-highlighted output, collapsible tree view, and file drag-and-drop. |
| **Unix Timestamp Converter** | [`/ts/`](./ts/) | Epoch timestamp converter, live current timestamp counter, and 24-hour custom calendar date-time picker. |
| **Password Generator** | [`/pwgen/`](./pwgen/) | Cryptographically secure random password generator (`crypto.getRandomValues`) with custom character sets, similar-character exclusion, and Shannon entropy meter. |
| **UUID Generator** | [`/uuid/`](./uuid/) | Bulk generator for RFC 9562 random UUIDv4 and 48-bit Unix millisecond time-ordered UUIDv7 identifiers. |

---

## 📁 Architecture & Directory Layout

```text
NaaBTools/
├── index.html                  # Homepage (Hero, tool categories, stats, quick search)
├── sitemap.xml                 # XML Sitemap for search engines
├── robots.txt                  # Robots exclusion standard file
├── README.md                   # Repository documentation
├── assets/
│   ├── favicon.svg             # Favicon SVG
│   └── logo.svg                # Brand logo SVG
├── css/
│   └── style.css               # Consolidated design tokens, layouts, and component styles
├── js/
│   ├── app.js                  # Master application ES module coordinator
│   ├── core/
│   │   ├── utils.js            # Safe DOM manipulation, escaping, clipboard, and storage helpers
│   │   ├── theme.js            # Dark/light theme management with View Transitions
│   │   ├── search.js           # Ctrl+K / ⌘K quick switcher and search indexing
│   │   └── navigation.js       # Mobile drawer, .csel dropdown enhancer, stepper, back-to-top
│   └── tools/
│       ├── encoder.js          # Encoder / Decoder logic
│       ├── hash.js             # Hash & HMAC with NIST SHA-3 fallback
│       ├── aes.js              # AES-256-GCM & PBKDF2 logic
│       ├── revshell.js         # Reverse Shell template builder
│       ├── dork.js             # Google Dork library and query builder
│       ├── jwt.js              # JWT parser, claims analyzer, and countdown
│       ├── ipdns.js            # DoH and IP geolocation client
│       ├── cidr.js             # IPv4 CIDR calculator and subnet splitter
│       ├── json.js             # JSON validator, highlighter, and tree view
│       ├── ts.js               # Unix timestamp and date-time picker
│       ├── pwgen.js            # Secure password generation & entropy
│       ├── uuid.js             # UUIDv4 & UUIDv7 generation
│       └── contact.js          # Client-side mailto contact handler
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

### Static Hosting

Upload the entire folder directly to your web server document root (`public_html` / `htdocs` / `dist`). All assets and inter-page navigation use relative paths (`../css/style.css`, `../js/app.js`), making the site fully portable across subfolders or root domains.

---

## 🔒 Security & Privacy Policy

1. **Zero Data Retention**: No database, no backend server, no local cookies (only `localStorage` for theme preference).
2. **Strict Content Security Policy (CSP)**: Built-in meta CSP restricting scripts and styles to self, with explicit whitelisting for public DoH and IP lookup APIs.
3. **DOM XSS Sanitization**: All user-rendered outputs and dynamic DOM nodes use text node binding or strict HTML entity escaping (`escapeHtml`).
4. **Ethical Use Notice**: Security research and pentesting utilities are provided exclusively for authorized penetration testing, academic research, and defensive evaluation.

---

## 📄 License & Attribution

&copy; 2026 **NaaB Tools**. All rights reserved.  
Developed and owned by [NaaB Tech](https://naabtech.ir) · Telegram: [@naabtech](https://t.me/naabtech)
