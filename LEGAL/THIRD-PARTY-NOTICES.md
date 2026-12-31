# NaaB Tools — Third-Party Notices & Dependency Audit

**Version**: 1.0  
**Effective Date**: 2026-11-20  
**Audited by**: NaaB Tech Compliance & Security Team  

---

## 1. Zero Runtime Dependencies Declaration

NaaB Tools is architected and built with a strict **Zero-Runtime-Dependency** design principle.

- **No Third-Party Runtime JavaScript**: The production web application contains **zero external npm runtime dependencies**, **zero remote CDN scripts**, and **zero bundled third-party JavaScript frameworks**.
- **First-Party Codebase**: All application logic, cryptographic wrappers, parsers, codecs, UI controllers, and styling are 100% authored and maintained by **NaaB Tech**.
- **Native Web Standards**: The application leverages standard modern browser Web APIs exclusively:
  - Native `window.crypto.subtle` for AES-GCM, SHA-256, SHA-512, and HMAC.
  - Native `HTMLCanvasElement` and `CanvasRenderingContext2D` for Codeshot code snippet rendering.
  - Native `Intl`, `URL`, `TextEncoder`, and `TextDecoder` for encoding and formatting.
  - Native Service Worker API (`CacheStorage`) for offline PWA operation.

Because no third-party runtime code is shipped or executed in user browsers, NaaB Tools is immune to external runtime software supply chain vulnerabilities, npm package typosquatting, and transitive dependency licensing conflicts.

---

## 2. Technical Standards & Specification References

Certain mathematical algorithms and data formats implemented within NaaB Tools conform to open, published international technical standards and specifications:

1. **RFC 9562 & RFC 4122** — *Universally Unique IDentifiers (UUIDs)*:
   - Standard reference for UUID v4 (random) and UUID v7 (Unix-epoch timestamp-ordered).
2. **RFC 7519 & RFC 7515** — *JSON Web Token (JWT) & JSON Web Signature (JWS)*:
   - Standard structural specifications for base64url-encoded headers, claims payloads, and cryptographic signature verification.
3. **RFC 4648** — *The Base16, Base32, and Base64 Data Encodings*:
   - Standard character sets for data encodings and decodings.
4. **NIST FIPS 202** — *SHA-3 Standard: Permutation-Based Hash and Extendable-Output Functions*:
   - Algorithmic specification for Keccak-based hashing functions.
5. **RFC 1918 & RFC 5737** — *Address Allocation for Private Internets & IPv4 Address Blocks for Documentation*:
   - Benchmark IP addresses and test vectors used in CIDR and IP subnet calculations.

These standards are public domain specifications or freely implementable international standards that do not impose proprietary licensing restrictions.

---

## 3. Development and Quality Assurance Tools (Non-Runtime)

The following tools and services are utilized strictly within local development environments and automated Continuous Integration (CI) test harnesses. None of them is bundled, shipped, or executed in user browsers:

### 3.1 axe-core (Accessibility Testing Engine)

- **Role**: Automated accessibility engine used exclusively within offline testing scripts (`scripts/e2e-smoke.mjs`) to verify WCAG 2.2 AA compliance.
- **License**: Mozilla Public License 2.0 (MPL-2.0).
- **Distribution Scope**: **Not bundled or shipped to production.** `axe-core` is never included in the production app shell, service worker precache (`sw.js`), or deployed website files. Its use is confined strictly to headless testing environments.

### 3.2 GitHub Actions and Third-Party Actions (CI Only)

- **Role**: Hosted CI runners execute the validation, compliance, security, and release workflows in `.github/workflows/`. Third-party actions used there include `actions/checkout`, `actions/setup-node`, `actions/setup-python`, `actions/labeler`, `actions/first-interaction`, `github/codeql-action` (MIT-licensed), and `ossf/scorecard-action` (Apache-2.0), each pinned by commit SHA in the workflow files.
- **Distribution Scope**: CI infrastructure only; no action code is vendored into this repository or shipped to production.

### 3.3 NaaBTech Organization Reusable Workflows (CI Only)

- **Role**: Several workflows delegate to first-party reusable workflows from the `NaaBTech/.github` organization repository (auto-merge, markdownlint, release-drafter, gitleaks, Trivy, and actionlint), pinned by commit SHA. The scanners/linters those reusables invoke run only inside CI.
- **Distribution Scope**: CI infrastructure only; nothing is vendored into this repository or shipped to production.

### 3.4 Node.js (Development/Test Runtime)

- **Role**: Runs the zero-dependency build, validation, fixture, and E2E scripts under `scripts/` (Node >= 22; CI pins an exact 22.x). License: MIT (Node.js contributors).
- **Distribution Scope**: Development/CI only; the production site is static files and needs no Node runtime.

### 3.5 Python 3 (Development/Test Tooling)

- **Role**: Runs `scripts/validate.py` and `scripts/compliance-check.py`, and serves the site on loopback (`http.server`, bound to `127.0.0.1`) for E2E testing. Standard library only. License: PSF License.
- **Distribution Scope**: Development/CI only; nothing Python ships to production.

### 3.6 Chrome / Chromium (E2E Test Browser)

- **Role**: A system Chrome/Chromium binary is driven over the DevTools Protocol by `scripts/e2e-smoke.mjs` for real-browser and accessibility audits. Google Chrome is proprietary freeware; Chromium is BSD-licensed.
- **Distribution Scope**: Test environment only; no browser code is bundled or shipped.

---

## 4. Intellectual Property Provenance Audit

| Code Category | Provenance & Authorship | Licensing Status | Licensing & Rights Scope |
| :--- | :--- | :--- | :--- |
| **Core & Tool Source (`js/`)** | 100% authored for NaaB Tech | AGPL-3.0-only | Owned by registered company trading as NaaB Tech |
| **Styles & Markup (`css/`, `*.html`)** | 100% authored for NaaB Tech | AGPL-3.0-only | Owned by registered company trading as NaaB Tech |
| **Brand Assets (`assets/`, SVG logos)** | First-party brand assets created for NaaB Tech | Proprietary Trademark / Brand Assets | Excluded from AGPLv3; owned and controlled by NaaB Tech |
| **Standards Algorithms (UUID, JWT)** | Clean-room implementation of open RFCs | AGPL-3.0-only | Standard open algorithms |
| **Community Contributions** | Verified open-source contributors | AGPL-3.0-only (DCO) | Licensed under AGPL-3.0-only; authors retain copyright |
| **Offline Test Tooling (`axe-core`)** | Deque Systems (MPL-2.0) | Test Cache Only | Excluded; never bundled into production |
| **CI Platform & Actions (GitHub Actions, `actions/*`, CodeQL, Scorecard)** | GitHub / OpenSSF (MIT / Apache-2.0) | CI Only | SHA-pinned in workflows; never vendored or shipped |
| **Org Reusable Workflows (`NaaBTech/.github`)** | NaaB Tech (first-party) | CI Only | SHA-pinned; scanners/linters run in CI only |
| **Node.js / Python 3 / Chrome-Chromium** | OpenJS / PSF / Google-Chromium | Dev & Test Only | Runtimes and test browser; production is static files |

> [!NOTE]
> Copyright ownership and licensing authority in original project materials are held by the registered company operating under the commercial trade name and public brand **NaaB Tech**, with Mohammad Hadadpour recognized as original human author and developer, founder, and CEO. Public-facing distribution and licensing administration are conducted under the NaaB Tech identity. There are no third-party claims or unassigned author rights.

Because there are zero third-party runtime dependencies, the entire production software estate is legally clean, unencumbered by third-party copyleft contamination from external libraries, and distributed uniformly under the GNU AGPLv3.
