# Contributing to NaaB Tools

Thank you for your interest in contributing to **NaaB Tools**! We warmly welcome contributions from developers, security researchers, designers, and open-source enthusiasts of all skill levels.

> [!TIP]
> **Contributing via a GitHub Fork? No Rebranding Needed!**  
> If you fork NaaB Tools on GitHub to work on a bugfix, improvement, or new feature to submit back upstream via a Pull Request, you do **NOT** need to rebrand or remove any logos. You are actively encouraged to keep all original NaaB branding intact in your development fork while contributing.

---

## 1. Core Architectural Principles

Before writing code, please understand the non-negotiable architectural principles of NaaB Tools:

1. **Zero Runtime Dependencies**: No npm packages, CDN imports, or external libraries in production. All tools are built using vanilla modern ECMAScript (ES Modules) and native Web APIs (`SubtleCrypto`, `CanvasRenderingContext2D`, `Intl`, `ServiceWorker`).
2. **Offline-First & PWA**: Every tool must work 100% offline via the Service Worker cache (`sw.js`). No external API calls are permitted except user-initiated lookups (e.g. IP/DNS queries).
3. **Strict Content Security Policy (CSP)**: Scripts and styles must strictly adhere to `'self'`. Never introduce inline `<style>` or `<script>` tags, `eval()`, `new Function()`, or `document.write()`.
4. **Accessible & Responsive**: WCAG 2.2 AA accessible with full keyboard support, visible focus rings, ARIA roles, high-contrast themes, and fluid responsive styling.

---

## 2. Contributor Governance: Developer Certificate of Origin (DCO) & AGPLv3 Licensing

NaaB Tools follows the standard, proven open-source contribution model:

- **Inbound = Outbound Licensing**: All contributions submitted to NaaB Tools are licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**. When you submit code, documentation, or fixes, you grant downstream recipients the standard rights and freedoms guaranteed by AGPLv3.
- **Copyright Retention**: You retain full copyright ownership of your original contributions. NaaB Tech does not require or demand copyright assignment.
- **No Bilateral Contracts or CLAs**: You are **never required** to sign a Contributor License Agreement (CLA), Corporate CLA, or negotiated contract to contribute. No execution blocks, registry applications, or bilateral legal paperwork exist.
- **Developer Certificate of Origin (DCO)**: To certify commit provenance and legal right to contribute under AGPLv3, each commit should include a standard `Signed-off-by` trailer (`git commit -s`):

```bash
git commit -s -m "feat(tool): add new parser feature

Signed-off-by: Your Full Name <you@example.com>"
```

### The Developer Certificate of Origin (DCO)

By adding a `Signed-off-by` trailer to your commit, you certify the standard [Developer Certificate of Origin 1.1](https://developercertificate.org/):

1. The contribution was created in whole or in part by you, and you have the right to submit it under the project's open-source license (`AGPL-3.0-only`); or
2. The contribution is based upon previous work covered under an appropriate open-source license that allows submission under the same license; or
3. The contribution was provided directly to you by someone who certified (1) or (2) and you have not modified it.

> [!NOTE]
> **DCO vs. CLA Distinction**: The DCO is an attestation of authorship provenance and licensing right. It is **NOT** a copyright assignment, a Contributor License Agreement, or an authorization for proprietary commercial relicensing.

---

## 3. Contribution Workflow

### Step 1: Discuss

- For non-trivial features, bug fixes, or new tools, please open an issue first to discuss the approach with the maintainers.

### Step 2: Set Up Local Environment

- Clone the repository:

  ```bash
  git clone https://github.com/NaaBTech/naab-tools.git
  cd naab-tools
  ```

- Because there are zero runtime dependencies, no `npm install` is required!
- Run a simple local HTTP server:

  ```bash
  python -m http.server 8123
  ```

- Open `http://localhost:8123` in your browser.

### Step 3: Implement Changes

- Follow existing patterns in `js/tools/` and `js/core/`.
- If adding a new tool, follow the comprehensive checklist in [docs/ADDING_A_TOOL.md](./docs/ADDING_A_TOOL.md).

### Step 4: Run Offline Verification Suites

All changes must pass our automated quality gates:

```bash
# One command for every gate below (sitemap bump + SW gate + all suites):
node scripts/release.mjs            # --skip-e2e when no Chrome is available

# …or individually:
python scripts/validate.py          # structural, SEO, CSP, PWA, hygiene
node scripts/behavioral-tests.mjs   # behavioral unit/logic regression tests
node scripts/init-smoke.mjs         # headless init smoke across all tools
node scripts/sync-shell.mjs --check # shared header/sidebar/footer parity
python scripts/compliance-check.py  # licence/SPDX/DCO/legal-policy audit
node scripts/bump-sitemap.cjs --check   # sitemap lastmod freshness
node scripts/precache-budget.mjs    # offline precache byte budget
node scripts/test-sitemap.cjs       # sitemap generator fixtures
node scripts/test-precache-budget.mjs   # precache budget fixtures
node scripts/test-release-gate.mjs  # SW cache-version gate fixtures
node scripts/test-build-dist.mjs    # dist builder fail-closed fixtures
node scripts/build-dist.mjs         # build the dist/ deploy bundle
node scripts/build-dist.mjs --check # …and verify it is in sync
# E2E (real Chrome over CDP; serve the repo root on :8123 first):
python -m http.server 8123 &
node scripts/e2e-smoke.mjs
```

### Step 5: Submit Pull Request

- Create a feature branch (`git checkout -b feat/my-improvement`).
- Commit with clear, descriptive commit messages following Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`).
- Remember to include `-s` to sign off under the Developer Certificate of Origin (DCO).
- Push your branch and open a PR against `main`.

---

## 4. Code of Conduct

We are committed to providing a welcoming, respectful, and harassment-free experience for everyone. Treat all contributors and community members with dignity, constructive feedback, and mutual respect.

---

## 5. Security Vulnerabilities

Please do **NOT** report security vulnerabilities via public GitHub issues.  
Follow our responsible disclosure guidelines detailed in [SECURITY.md](./SECURITY.md) or email `security@naabtech.ir`.
