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
4. **Accessible & Responsive**: WCAG 2.1 AA accessible with full keyboard support, visible focus rings, ARIA roles, high-contrast themes, and fluid responsive styling.

---

## 2. Contributor Governance: CLA and DCO

To protect contributors, users, and the project's long-term sustainability, **NaaB Tech** enforces a strict two-layer contribution governance framework:

### Layer 1: Developer Certificate of Origin (DCO)
Every commit submitted to NaaB Tools must include a `Signed-off-by` trailer certifying code origin under the Developer Certificate of Origin:
```bash
git commit -s -m "feat(tool): add new parser feature

Signed-off-by: Your Full Name <you@example.com>"
```

### Layer 2: Contributor License Agreement (CLA) Acceptance
> [!IMPORTANT]
> **A `Signed-off-by` commit trailer alone does NOT constitute CLA acceptance.**  
> While DCO certifies commit provenance, you must also be an active signatory in the [NaaB CLA Registry (`LEGAL/cla-registry.json`)](./LEGAL/cla-registry.json) to grant dual-licensing rights.

- **You retain full copyright ownership of your contribution.** You are not assigning your copyright to NaaB Tech.
- **Permanent Open Source Guarantee**: Your code will always be distributed to the world as free and open-source software under the GNU AGPLv3.
- You grant the registered company trading as NaaB Tech a perpetual, worldwide, non-exclusive, royalty-free, sublicensable license to distribute your contribution under the **GNU AGPLv3** and under alternative commercial enterprise licenses.
- You provide a standard patent license grant to protect users of the software.

#### How to Record CLA Acceptance
1. **Individual Contributors**:
   - Read the [Individual Contributor License Agreement](./LEGAL/CONTRIBUTOR-LICENSE-AGREEMENT.md).
   - Submit your electronic acceptance to **`cla@naabtech.ir`** with your full name, GitHub username, and verified email.
   - To protect contributor privacy, your personal contact information is archived securely and never exposed in public git logs. Maintainers record your GitHub username in [`LEGAL/cla-registry.json`](./LEGAL/cla-registry.json).
   - *Security Note*: Pull requests cannot self-register by modifying the registry in their own branch; additions must be verified and merged by maintainers.
2. **Corporate Contributors**:
   - If you are contributing code owned by your employer, your organization must execute the [Corporate CLA](./LEGAL/CORPORATE-CLA.md).
   - An authorized corporate officer submits the executed agreement to `cla@naabtech.ir`. Once approved, designated employee GitHub usernames are added to the registry.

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
