# Changelog

All notable changes to NaaB Tools are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the product version in [`VERSION`](./VERSION) follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Pre-launch status:** the project has not been officially launched yet and
> is under active development. Everything accumulates under `1.0.0` until the
> official launch is announced. After launch, every release ships as a version
> update (`1.0.1` → `1.1.0` → `2.0.0` …) with its own dated section below.

## [1.0.0] - Unreleased

First public release candidate: 15 privacy-first, client-side tools
(Encoder, Hash, AES, Reverse Shell, Google Dork Builder, JWT Debugger,
IP/DNS Lookup, Subnet/CIDR, JSON Parser, Timestamp Converter, Regex Tester,
Text Diff, Code Screenshot, Password Generator, UUID Generator) with dark/light
themes, Ctrl+K search, installable PWA with offline support, and full SEO
(canonical URLs, Open Graph cards, JSON-LD, sitemap).

### Removed
- Per-tool **Download .txt** buttons and the `js/core/download.js` module.
- Per-tool **Print** buttons and the `js/core/print.js` module
  (browser Ctrl+P printing still works via the print stylesheet).
- Per-tool **Copy Link with Results / Settings** buttons and the whole
  URL-hash deep-link system (`js/core/deeplink.js`): nothing is ever written
  to the URL anymore. The topbar Share (clean page URL) and per-tool Copy
  buttons are unchanged.

### Changed
- Regex Tester: new unicode-sets (`v`) flag, mutually exclusive with `u`.
- JWT Debugger: warns on untrusted `kid` values containing path/shell
  metacharacters.
- Docs: `privacy/` no longer describes share links; README release/FAQ
  sections updated accordingly.

### Fixed
- A stray brace in `js/tools/ipdns.js` (introduced during link-button
  removal) that broke the IP/DNS tool under the strict module goal while
  passing lenient syntax checks — caught by the new strict module-goal CI
  step and the init smoke test.

### Internal
- CI now runs: `node --check`, strict module-goal re-check (`.mjs` copies),
  behavioral regression suite (`2066` assertions), init smoke test
  (all 16 tool + 8 core inits), dependency-free E2E smoke (system Chrome
  over CDP, ~119 assertions, zero npm dependencies), and the static-site
  validator.
- `scripts/validate.py` additionally enforces: `VERSION` semver format,
  `CHANGELOG.md` entry for the current version, tool-inventory parity with
  `js/core/search.js`, and absence of URL-hash sharing APIs.
- Tool pages ship a `BreadcrumbList` JSON-LD block (Home / Category / Tool,
  names sourced from `toolMeta`) mirroring the breadcrumb injected by
  `js/core/toolnav.js`; `validate.py` enforces it on every tool page.
- `scripts/validate.py` adds inventory-drift gates: the homepage hero badge,
  animated stat, per-tool chips, sidebar/footer links, per-category count
  chips and the `ItemList` JSON-LD must all match `toolMeta`, as must the
  README Tool Inventory table.
- `scripts/validate.py` adds three more drift gates: sw.js `APP_SHELL`
  must exist on disk and cover every `js/`, `css/` and `assets/` file
  (og-image intentionally excluded); a static a11y lint for icon-only
  buttons, nameless inline SVGs and form controls without an accessible
  name; and a weight budget (page ≤42KB, inline `<script>` ≤2KB, inline
  `<style>` ≤4KB).
- New `scripts/release.mjs` one-command release runner: refreshes
  `sitemap.xml`, prints/bumps `SW_VERSION` (`--bump-sw`), warns on a
  soon-expiring `security.txt`, then runs all five CI gates and stops on
  the first failure.
- `SW_VERSION` bumped to `naab-v2` (tool-shell HTML changed), then reset to
  `naab-v1` before the first deploy — no caches exist yet to invalidate.
