# Contributing to NaaB Tools

Thank you for your interest in contributing to **NaaB Tools**! We welcome contributions from the developer, security, and open-source communities.

Please take a moment to review this document before submitting contributions.

---

## 1. Core Architectural Principles

Before writing code, please understand the non-negotiable architectural principles of NaaB Tools:

1. **Zero Runtime Dependencies**: No npm packages, CDN imports, or external libraries in production. All tools are built using vanilla modern ECMAScript (ES Modules) and native Web APIs (`SubtleCrypto`, `CanvasRenderingContext2D`, `Intl`, `ServiceWorker`).
2. **Offline-First & PWA**: Every tool must work 100% offline via the Service Worker cache (`sw.js`). No external API calls are permitted except user-initiated lookups (e.g. IP/DNS queries).
3. **Strict Content Security Policy (CSP)**: Scripts and styles must strictly adhere to `'self'`. Never introduce inline `<style>` or `<script>` tags, `eval()`, `new Function()`, or `document.write()`.
4. **Accessible & Responsive**: WCAG 2.1 AA accessible with full keyboard support, visible focus rings, ARIA roles, high-contrast themes, and fluid responsive styling.

---

## 2. Contributor License Agreement (CLA)

To protect both our contributors and the community, **NaaB Tech** requires contributors to agree to the terms of the **NaaB Contributor License Agreement (CLA)**:

- **You retain full copyright ownership of your contribution.** You are not assigning your copyright to NaaB Tech.
- You grant NaaB Tech a perpetual, worldwide, non-exclusive, royalty-free license to distribute your contribution under the **GNU AGPLv3** and under separate commercial enterprise licenses as part of NaaB Tech's dual-licensing business model.
- You provide a standard patent license grant to protect users of the software.

### How to Sign
1. For individuals, read the [Individual Contributor License Agreement](./LEGAL/CONTRIBUTOR-LICENSE-AGREEMENT.md).
2. Use the standard Git **Developer Certificate of Origin (DCO)** sign-off when committing:
   ```bash
   git commit -s -m "feat(tool): add new parser feature

   Signed-off-by: Your Full Name <you@example.com>"
   ```
3. By adding the `Signed-off-by` line and submitting a pull request, you confirm that you have read, understand, and agree to the terms of the NaaB CLA.
4. For corporate contributions made by employees of an organization, your organization must execute the [Corporate CLA](./LEGAL/CORPORATE-CLA.md).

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
# 1. Structural, SEO, CSP, PWA, and hygiene validator
python scripts/validate.py

# 2. Behavioral unit and logic regression tests
node scripts/behavioral-tests.mjs

# 3. Headless init smoke tests across all tools
node scripts/init-smoke.mjs

# 4. Sitemap freshness check
node scripts/bump-sitemap.cjs --check

# 5. Offline precache byte-budget verification
node scripts/precache-budget.mjs
```

### Step 5: Submit Pull Request
- Create a feature branch (`git checkout -b feat/my-improvement`).
- Commit with clear, descriptive commit messages following Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`).
- Remember to include `-s` to sign the DCO/CLA.
- Push your branch and open a PR against `main`.

---

## 4. Code of Conduct

We are committed to providing a welcoming, respectful, and harassment-free experience for everyone. Treat all contributors and community members with dignity, constructive feedback, and mutual respect.

---

## 5. Security Vulnerabilities

Please do **NOT** report security vulnerabilities via public GitHub issues.  
Follow our responsible disclosure guidelines detailed in [SECURITY.md](./SECURITY.md) or email `security@naabtech.ir`.
