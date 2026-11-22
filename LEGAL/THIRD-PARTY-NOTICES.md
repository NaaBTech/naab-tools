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

The following open-source tool is utilized strictly within local development environments and automated Continuous Integration (CI) test harnesses:

### 3.1 axe-core (Accessibility Testing Engine)
- **Role**: Automated accessibility engine used exclusively within offline testing scripts (`scripts/e2e-smoke.mjs`) to verify WCAG 2.1 AA compliance.
- **License**: Mozilla Public License 2.0 (MPL-2.0).
- **Distribution Scope**: **Not bundled or shipped to production.** `axe-core` is never included in the production app shell, service worker precache (`sw.js`), or deployed website files. Its use is confined strictly to headless testing environments.

---

## 4. Intellectual Property Provenance Audit

| Code Category | Provenance & Authorship | Licensing Status | Commercial Relicensing Eligibility |
| :--- | :--- | :--- | :--- |
| **Core & Tool Source (`js/`)** | 100% authored by Mohammad Hadadpour for NaaB Tech | AGPL-3.0-only | Fully eligible; owned and licensed by NaaB Tech |
| **Styles & Markup (`css/`, `*.html`)** | 100% authored by Mohammad Hadadpour for NaaB Tech | AGPL-3.0-only | Fully eligible; owned and licensed by NaaB Tech |
| **Brand Assets (`icons/`, SVG logos)** | First-party brand assets created for NaaB Tech | Proprietary Trademark / Brand Assets | Excluded from AGPLv3; owned and controlled by NaaB Tech |
| **Standards Algorithms (UUID, JWT)** | Clean-room implementation of open RFCs | AGPL-3.0-only | Fully eligible; standard open algorithms |
| **Future External Contributions** | Verified community authors | AGPL-3.0-only + CLA | Fully eligible via CLA Section 2 commercial sublicensing grant |
| **Offline Test Tooling (`axe-core`)** | Deque Systems (MPL-2.0) | Test Cache Only | Excluded; never bundled into production |

> [!NOTE]
> Copyright ownership and licensing authority in original project materials are held by the registered company operating under the commercial trade name and venture identity **NaaB Tech**, with Mohammad Hadadpour recognized as original human author and developer, founder, and CEO. Public-facing distribution and licensing administration are conducted under the NaaB Tech identity. There are no third-party claims or unassigned author rights.

Because there are zero third-party runtime dependencies, the entire production software estate is legally clean, unencumbered by copyleft contamination from external libraries, and fully eligible for NaaB Tech's commercial dual-licensing track.
