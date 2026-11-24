# Adding a New Tool (Tool #18+)

This checklist keeps a new tool consistent with the other 17 and passing CI
on the first try. `scripts/validate.py` enforces almost every item below —
read the failure message it prints; it names the exact file and rule.

> Versioning: pre-launch everything stays `1.0.0` (see `VERSION` +
> `CHANGELOG.md` + README “Versioning & release process”). A new tool does
> **not** bump the version by itself; it ships inside the current release.

## 1. Page shell — copy the closest tool page

Create `<slug>/index.html` by copying the closest existing tool page, then:

- `<head>`: keep the meta CSP as-is (`connect-src 'self'`). Only
  `ipdns/index.html` may widen `connect-src` (it calls public APIs) — and
  then you must update **all three** CSP copies (`.htaccess`, `_headers`,
  the meta tag) or `validate.py` fails on drift.
- Set a **unique** `<title>`, `description`, `canonical`
  (`https://naabtools.ir/<slug>/`), matching `og:url`, Open Graph / X cards.
- Exactly **one** `<h1>`; no `<h2>` before it (sidebar labels stay
  `<p>`/`<div>` — headings there fail CI).
- Sidebar: add `<a href="<slug>/" data-tab="<slug>">` under the right
  category and move `has-active` onto that category.
- Every page must contain: skip-link, `aria-live` region,
  `<main id="main-content">`, topbar **Share** (`data-action="share"`) and
  **Install** (`data-action="install"`) buttons, and the standard footer
  (all five social links, exact URLs — CI checks them verbatim).
- `<select>` needs `aria-label`/`aria-labelledby` or a wrapping
  `<label><span>…`; machine-text `<textarea>` needs `spellcheck="false"`.
- Scripts at the end: `js/core/init.js` (sync, in `<head>`) + `js/app.js`
  (module). No inline scripts/styles anywhere (CSP has no `unsafe-inline`).
- FAQ: visible `<summary>` + `<p>` answers must match the JSON-LD
  `FAQPage` **word-for-word** (whitespace/entities ignored).
- BreadcrumbList JSON-LD block in `<head>`: exactly three entries —
  Home / Category / Tool — with names copied from `toolMeta`
  (`js/core/search.js`; the category entry points at the site root).
  `validate.py` enforces the block on every tool page.

Do **not** add: Download `.txt` / Print / Copy-Link buttons, or any
`writeHashParams` / URL-hash sharing code — removed product-wide and
forbidden by CI (`validate.py` fails on any reference).

## 2. Logic module — `js/tools/<slug>.js`

- Export `init<Name>Tool()` (checked against `TOOL_ROUTES` by CI).
- Keep pure logic (codecs, math, parsing) at module scope as exported
  functions — `scripts/behavioral-tests.mjs` and the E2E suite reuse them.
- Render all user content via `textContent` / `createTextNode` /
  `renderTableSafe` (never `innerHTML` with user data).
- Copy buttons: clipboard via `copyText()`, guarded by the `.empty` class
  (never copy placeholders or `Error:` text), confirmed with `toast()`.
- Cap inputs (see `RX_MAX_TEXT`-style guards) and never leave stale output
  next to a new error (clear + reset, like `resetCidrView`).
- Text inputs: wire `attachFileDrop(textarea)` from `../core/utils.js` if the
  tool accepts file uploads or pasted payloads.
- No `console.log` / `debugger` / `eval` / `new Function` (hygiene gate).

## 3. Wiring

- `js/app.js` → add `[sentinelId, './tools/<slug>.js', 'init<Name>Tool']`
  to `TOOL_ROUTES` (sentinel = an element id that exists only on this page).
- `js/core/search.js` → add `{ tab, name, cat, keywords }` to `toolMeta`
  (tab must equal the URL slug; keywords make Ctrl+K find it).
- `sitemap.xml` → add the `<url>` block, then run
  `node scripts/bump-sitemap.cjs`.
- `sw.js` → add `./<slug>/` to `APP_SHELL` **and** bump `SW_VERSION`
  (else offline clients strand on the old shell).

## 4. Verify (must all exit 0)

```bash
node scripts/behavioral-tests.mjs   # add vectors for new pure logic
node scripts/init-smoke.mjs         # new init boots under DOM stub
node scripts/release.mjs            # sitemap bump + all gates in one command
python scripts/validate.py          # (release.mjs runs this too)
python -m http.server 8123          # in background
node scripts/e2e-smoke.mjs          # real Chrome: load + interact + no errors
```

The E2E run also audits the new page with axe-core (WCAG 2.0/2.1/2.2 A + AA),
so add `await a11y('<tool>')` next to its `drainErrors(...)` call. A missing
label, a color-only link or a control nested in a `role="button"` zone fails
the build with the selector and the measured contrast ratio.

`scripts/validate.py` also cross-checks the tool inventory against
`search.js` — an 18th tool that forgets any wiring above fails loudly.
