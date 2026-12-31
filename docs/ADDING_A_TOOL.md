# Adding a New Tool (Tool #18+)

This checklist keeps a new tool consistent with the other 17 and passing CI
on the first try. `scripts/validate.py` enforces almost every item below —
read the failure message it prints; it names the exact file and rule.

> Versioning: follow SemVer in `VERSION` + `CHANGELOG.md`. Adding a new
> user-facing tool is a `MINOR` release (`1.x.0`) — bump `VERSION`, add a dated
> section to `CHANGELOG.md`, and bump `SW_VERSION` in `sw.js`.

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
- Sidebar: the sidebar markup is **canonical in `index.html`** — add
  `<a href="<slug>/" data-tab="<slug>">` there under the right category
  (move `has-active` onto that category on the new page only), then run
  `node scripts/sync-shell.mjs --write` to propagate topbar/sidebar/footer to every
  page (then `node scripts/sync-shell.mjs --check` must exit 0). Editing a
  single tool page's sidebar drifts from the other 22 of the 23 shell pages
  (home + 17 tools + 4 legal + 404) and
  fails the sync-shell CI gate. Also update the homepage inventory in
  `index.html`: the "17 Tools" badge/stat counts, the category card chips,
  the `ItemList` JSON-LD, and the footer Tools links.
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
  `node scripts/bump-sitemap.cjs`. The generator keeps its own `PAGES`
  mirror (plus `COUNTER_PAGES` / `VALIDATOR_PAGES` when the tool uses the
  char counters or the network validators) — a route missing there makes
  `bump-sitemap.cjs --check` (CI) fail or the bump throw.
- `sw.js` → add `./<slug>/` (+ `./js/tools/<slug>.js`) to `APP_SHELL`
  **and** bump `SW_VERSION` (else offline clients strand on the old shell).
- `scripts/precache-budget.json` → refresh the recorded baseline/sizes
  for the grown shell (run `node scripts/precache-budget.mjs`; a warning
  or hard overage blocks `release.mjs` until the baseline is refreshed
  with the reason recorded, or the shell shrinks).
- `VERSION` + `CHANGELOG.md` → SemVer bump (new tool = `MINOR`) with a
  dated `## [x.y.z]` section; `validate.py` fails a bumped `VERSION`
  with no matching CHANGELOG entry, and the README version pins
  (badge, release link, versioning section, tag example) must move too.
- `_headers` → add the exact-path `/<slug>/` `Cache-Control: no-cache` rule
  (directory URLs are not matched by `/*.html` on Pages/Netlify;
  `validate.py` asserts parity with the routed directory list).
- `scripts/validate.py` → add the slug to its gated tool set and
  `_CAT_TO_DATA` category map (breadcrumb category names must match
  `toolMeta`); its failure messages name the exact rule either way.
- `scripts/sync-shell.mjs` → add the slug to `TOOL_TABS` so shell syncing
  keeps the active sidebar highlight and passes `validate.py`.
- `scripts/build-dist.mjs` → add the directory to `RUNTIME_DIRS` (the
  builder refuses to run while a page directory is unlisted).
- `scripts/init-smoke.mjs` + `scripts/e2e-smoke.mjs` → register the new
  init suite, and add the route to the e2e page sweep / offline tool list
  with its own interaction section + `a11y('<tool>')` audit.
- `README.md` → tool inventory table row + architecture-tree page line.

## 4. Verify (must all exit 0)

```bash
node scripts/behavioral-tests.mjs   # add vectors for new pure logic
node scripts/init-smoke.mjs         # new init boots under DOM stub
node scripts/release.mjs            # sitemap bump + all gates in one command
python scripts/validate.py          # (release.mjs runs this too)
python -m http.server --bind 127.0.0.1 8123  # in background
node scripts/e2e-smoke.mjs          # real Chrome: load + interact + no errors
```

The E2E run also audits the new page with axe-core (WCAG 2.0/2.1/2.2 A + AA),
so add `await a11y('<tool>')` next to its `drainErrors(...)` call. A missing
label, a color-only link or a control nested in a `role="button"` zone fails
the build with the selector and the measured contrast ratio.

`scripts/validate.py` also cross-checks the tool inventory against
`search.js` — an 18th tool that forgets any wiring above fails loudly.
