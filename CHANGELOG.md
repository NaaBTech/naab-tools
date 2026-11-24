# Changelog

All notable changes to NaaB Tools are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the product version in [`VERSION`](./VERSION) follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Pre-launch:** `1.0.0` has not been published yet. While it is still
> unreleased, `VERSION` stays at `1.0.0` and this section is not dated; the
> launch itself becomes the first dated release.

## [1.0.0] - Unreleased

First public release candidate: 17 privacy-first, client-side tools
(Encoder, Hash, AES, Reverse Shell, Google Dork Builder, JWT Debugger,
IP/DNS Lookup, Subnet/CIDR, JSON Parser, Timestamp Converter, Regex Tester,
Text Diff, Code Screenshot, Password Generator, UUID Generator, Crontab
Generator, Chmod Calculator) across 6 categories with dark/light themes,
Ctrl+K search, installable PWA with offline support, and full SEO
(canonical URLs, Open Graph cards, JSON-LD, sitemap).

### Added
- Complete open-source licensing, trademark protection, and contributor governance
  architecture under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**:
  - Replaced legacy proprietary license with official unmodified GNU AGPLv3.0.
  - Implemented comprehensive `LEGAL/` documentation suite:
    - `LEGAL/TRADEMARK-POLICY.md`: Independent brand protection and fork rebranding rules.
    - `LEGAL/ASSET-LICENSING.md`: Proprietary brand artwork & logo copyright policy.
    - `LEGAL/COPYRIGHT-POLICY.md`: AGPLv3 Section 7 additional terms (7(b)–7(e)).
    - `LEGAL/THIRD-PARTY-NOTICES.md`: Supply chain audit declaring zero runtime dependencies and IP provenance.
    - `LEGAL/ATTRIBUTION-POLICY.md`: UI and source notice preservation standards.
    - `LEGAL/ENFORCEMENT-POLICY.md`: Community-first 30-day graceful cure commitment.
    - `LEGAL/LICENSE-FAQ.md`: Guidance for hosting, forking, and permissions.
  - Added SPDX license headers (`SPDX-License-Identifier: AGPL-3.0-only`) and Copyright notices across all 32 runtime JavaScript modules.
  - Created root and `.github/` `CONTRIBUTING.md` guidelines detailing standard open-source inbound=outbound AGPL-3.0-only licensing and Developer Certificate of Origin (DCO) commit sign-offs with no bilateral contracts or CLAs.
  - Implemented automated compliance validation suite (`scripts/compliance-check.py`) and GitHub Actions workflow (`.github/workflows/compliance.yml`).
- Universal `Ctrl+Enter` / `Cmd+Enter` keyboard execution shortcut across all
  text-input tools (Encoder, Hash, AES, JWT, JSON, Regex, Diff, Codeshot,
  Google Dork) and `Enter` key trigger for parameter inputs (UUID quantity,
  Reverse Shell target/port).
- Enriched `Ctrl+K` quick search keywords in `toolMeta` for direct keyword
  discoverability (batch, aspect ratio, checksum, rfc1918, cgnat, osint, hs256,
  doh, redos, etc.).
- Drag-and-drop file loading (`attachFileDrop`) across text inputs in Encoder,
  Hash, AES, JWT, JSON, Regex, Text Diff (both A and B inputs) and Code Screenshot
  (with automatic filename populating the snippet title), featuring client-side
  5 MB size guards and `.dragover` visual feedback.
- Encoder: Line-by-line batch processing toggle (`Line-by-line (batch)`)
  allowing multi-line list conversion with per-line error isolation.
- Code Screenshot: Social media aspect ratio presets (`Auto`, `16:9`
  X/LinkedIn, `1:1` Instagram square, and `4:3`) with automatic canvas
  dimensioning and card centering.
- UUID Generator: "Include hyphens" and "Uppercase (A-F)" formatting options
  with reactive, live output reformatting without re-generation.
- Crontab Generator: interactive cron schedule builder, syntax validator,
  plain-English explainer, and upcoming execution predictions.
- Chmod Calculator: visual permissions matrix, bidirectional octal/symbolic
  converter, and CLI command generator under the new DevOps & SysAdmin category.
- In-page cheatsheet and quick-reference cards:
  - Subnet & CIDR: IPv4 subnet prefixes (/32 to /8), masks, host capacities,
    and RFC 1918 / CGNAT special IP allocation ranges.
  - IP / DNS Lookup: DNS Resource Record types (A, AAAA, CNAME, MX, TXT, NS,
    SOA, SRV, CAA, PTR) and well-known service ports reference.
  - Encoder: ASCII decimal/hex/binary codes, control characters, and common
    HTML entities reference.
- Cross-tool **Load example** presets for Encoder, Hash, AES, JSON, Diff, JWT,
  Regex and Timestamp. They only populate fields; no operation runs until the
  user explicitly acts.
- In-memory **Undo** for destructive Clear actions in Hash, AES, JSON, Diff
  and JWT (eight-second timeout, no persistence).
- Ctrl+Enter execution for Hash, AES, JSON, Diff and JWT.
- Empty Ctrl+K search now shows Pinned and Recently opened groups using the
  local-only `naab_pinned` / `naab_recent` keys, while keeping the full
  categorized index.
- JSON tree controls for Expand all, Collapse all and key/path filtering.
- Text Diff side-by-side view with per-side gutters and A/B labels that remain
  readable when columns stack on mobile.
- JWT Debugger: separate Copy action for the signature segment.
- Git- and dependency-aware `sitemap.xml` `lastmod` generation with fixture
  coverage for committed, staged, dirty, untracked, deleted and stale states.
- Central precache budget (`scripts/precache-budget.json`, 60 entries /
  1,234,755 bytes baseline) with a warning threshold, a hard CI/release limit,
  growth contributors and tests. All 17 tools and every JS/CSS module remain
  fully precached for offline use.
- Deployment-verification workflow (`deploy-verify.yml`) for manual and
  post-deployment checks, with exit 2 (network environment) separated from a
  confirmed deployment mismatch.
- Weekly provider monitoring with job-summary notifications; unreachable DoH
  endpoints are inconclusive, while a response-shape drift fails the job.
- Keyboard E2E coverage for custom-select activation, the date/time picker,
  share menu and JSON tree (real CDP key events), plus forced-colors emulation
  checks and offline navigation plus a functional local operation for all 17
  tool pages.
- Sitemap dependency mapping refined so counter-only and validator-only
  modules no longer rewrite unrelated pages; fixture coverage now includes
  global, page-specific, counter, validator and Hash-worker changes.
- `forced-colors: active` styling for selected options/days, focus rings,
  menus, badges, switches, checkboxes and SVG icon visibility.

### Removed
- Per-tool **Download .txt** buttons and the `js/core/download.js` module.
- Per-tool **Print** buttons and the `js/core/print.js` module
  (browser Ctrl+P printing still works via the print stylesheet).
- Per-tool **Copy Link with Results / Settings** buttons and the whole
  URL-hash deep-link system (`js/core/deeplink.js`): nothing is ever written
  to the URL anymore. The topbar Share (clean page URL) and per-tool Copy
  buttons are unchanged.
- JSON Parser: the second "Output" box beside the input, which printed the
  same formatted document a second time immediately above the highlighted
  view. The document is rendered once, in the view that also carries the tree
  highlight, Copy and print styling, so a 5 MB paste no longer builds the
  pretty text twice. Input, drop zone, buttons and view switcher are
  unchanged; the input now spans the card.

### Changed
- Cross-tool actions now follow the actual result/busy/stale state: Copy,
  Clear, Cancel and Code Screenshot export controls disable when nothing valid
  is available; Cancel is limited to running work, and stale results are
  visibly marked and blocked from copying.
- Code Screenshot exports now use a dedicated code surface, right-aligned line
  numbers, clearer gutter/footer hierarchy, and invalidate image actions until
  the debounced re-render completes.
- Timestamp Load example clears the previous conversion; the live converter
  runs after the next edit instead of showing unrelated results.
- README and the manual browser checklist now describe the preset, Undo,
  search, JSON tree, side-by-side Diff and updated Code Screenshot surfaces.
- Regex Tester: new unicode-sets (`v`) flag, mutually exclusive with `u`.
- JWT Debugger: warns on untrusted `kid` values containing path/shell
  metacharacters.
- Docs: `privacy/` no longer describes share links; README release/FAQ
  sections updated accordingly.
- Accessibility & palette: each theme now has **one** accent blue for text,
  icons, borders and fills. The old brand fill measured 4.18:1 as text on
  `--bg-elev` (dark) and 3.95:1 (light) — under WCAG AA — so text had been
  split onto a lighter `--accent-text`, which read as two different blues. Dark
  theme uses `#4C9AFF` (>=4.9:1 on every surface) and light theme `#0B5FCC`
  (>=5.1:1); filled surfaces print in `--accent-contrast`, which flips per
  theme (dark text on the light dark-theme blue, white on the light theme's
  deeper blue). Translucent tints and focus rings now derive from
  `--accent-rgb` so hovers and borders keep the same hue. Light-theme status
  colors were also darkened to clear 4.5:1 (`danger #B91C1C`,
  `warning #92400E`, `success #047857`); on white they measured 2.1–3.8:1.
  The second, cyan decorative accent (`--accent-2`, `#2DD4FF`) is
  gone too: the hero title and category-card gradients, both orbs, the feature
  and final-CTA tints, the regex cheatsheet header, JSON keys/booleans and the
  Code Screenshot chip/footer/backdrop now all derive from `--accent`,
  `--accent-dim` or `--accent-rgb`, so the UI paints a single blue per theme.
- Comfort palette (both themes): the extremes are gone. Dark surfaces lift from
  `#0D1117`/`#161B22` to `#131922`/`#1B222B` (`--bg-elev-2` `#242C37`,
  `--code-bg` `#10161D`), body text softens to `#E6EBF2` and `--text-dim` to
  `#9BA6B4`. Light drops from `#F8FAFC`/`#FFFFFF` to `#F2F5F8`/`#FBFCFD`
  (`--bg-elev-2` `#E8EEF4`, `--code-bg` `#ECF1F6`), with `#131A24` text and
  `#46505E` dim text. Every token pair still clears AA on all four surfaces:
  text 11.8–17.0:1, `--text-dim` 5.7–8.0:1, accent 4.95–6.4:1 (dark) and
  5.1–5.8:1 (light). Dark `--danger` brightens to `#F87171` and light
  `--warning` darkens to `#92400E`, so status text is readable everywhere;
  the per-component light-theme overrides (badges, entropy labels, JSON
  colors, diff signs) are therefore gone, and status badge tints drop from
  0.15 to 0.10 alpha so 11px text keeps >=4.7:1 on the lighter dark cards
  (axe had flagged the JWT success badge at 4.35:1). `theme-color` metas, the
  web manifest and both Code Screenshot palettes move to the same surfaces.
- Cross-engine safety: every `100dvh` declaration (page height, sticky sidebar,
  mobile drawer, home hero) now ships a `100vh` fallback ahead of it, so engines
  without dynamic-viewport units (Safari < 15.4, Chrome < 108, Firefox < 101)
  keep the whole layout instead of silently dropping the height rule.
- Hash Generator: pasted text of 256 KB or more now runs the pure-JS MD5 and
  SHA-3 digests in the same Web Worker that already handles files, so a large
  paste no longer freezes the tab for seconds while they compute. The Cancel
  button covers text runs too, and a worker failure falls back to the inline
  path. Smaller text still hashes inline — starting a worker would cost more
  than the hashing itself.
- JSON Parser: the Pretty view button — the only label for how the document
  is rendered — now reads **Minified** after Minify and **Formatted** again
  after Format / Validate (or Clear), so the switch names what the pane
  actually holds instead of always saying "Formatted".

### Fixed
- CSS: the generic `.is-hidden` utility was overridden by button display rules,
  so several supposedly hidden Cancel/Copy controls and the CIDR copy action
  could render while marked hidden. The utility now wins without blocking the
  intentional inline reveal used by CIDR and IP/DNS.
- AES Encrypt / Decrypt: Copy was enabled on first load with no result; it now
  starts disabled and is re-evaluated from the actual output, busy and stale
  state.
- AES and Hash: clearing an in-flight operation and then choosing Undo could
  restore a spinner or `computing...` rows with no active run. Undo now
  restores only valid state; a file-only Hash clear does not offer a transient
  Undo at all.
- Text Diff: Clear became disabled after both editors were emptied even while a
  stale diff was still visible. It now remains available until that result is
  explicitly removed.
- Ctrl+K search: Recent only recorded tools chosen from the result list, so
  opening a tool from the sidebar, a bookmark or an external link never
  appeared under "Recently opened" despite the documented behavior. Every
  tool page now records itself on load, and that direct-entry path is covered
  by E2E.
- IP/DNS Lookup: after editing the target, a successful domain lookup kept the
  previous stale marker and left Copy disabled, because only the IP path reset
  that state. The domain result now clears it, and going offline detaches any
  pending request immediately instead of leaving both buttons locked until the
  fetch timeout.
- Copy and docs: the JWT algorithm-confusion warning now says "symmetric
  verification" (not "symmetrical"), the changelog uses the same "normalizer"
  spelling as the code, the Diff FAQ names the two ignore options instead of
  saying the checkboxes themselves ignore input, and the README no longer calls
  a list containing legacy MD5/SHA-1 "NIST-Compliant".
- Timestamp: Load example left the previous conversion visible beside the new
  sample input; it now clears the result until the next edit.
- AES Encrypt / Decrypt: Clear, a mode switch, or editing the input/passphrase
  during PBKDF2/decryption left the operation running, so its late result could
  repopulate output and metadata that had already been cleared, re-scoped, or
  changed. Each run now carries a generation token; those paths invalidate it
  and release the Execute button, and stale completions cannot touch output,
  status, metadata, or focus.
- JWT Debugger: Clear, Decode, or editing the token/secret during signature
  verification let the late result write "Signature Valid/Invalid" beside a
  different or cleared token. In-flight verification is now invalidated on all
  three paths, and its button state is restored immediately.
- Hash Generator: editing the text or HMAC key during a text hash left the run
  alive, so a digest for the old value could replace the rows after the input
  had changed. An input edit now cancels the run, resets pending rows, and
  releases Generate; file hashes remain tied to their selected file.
- Hash Generator: Clear only canceled an in-flight file hash once the worker
  handle existed. Clearing during the file read or the SHA-2 digest phase let
  those continuations write stale digests back into the cleared rows. Clear now
  detaches the active run immediately, releases Generate without waiting for an
  uncancellable browser read, and prevents every late success or failure from
  touching the cleared state or a newer run.
- JSON Parser: a FileReader started before Clear (or before typing/selecting a
  newer file) could finish later and refill the cleared editor with stale
  content. A read-generation token now invalidates every superseded load.
- JSON Parser: a failed Minify left the previous successful document visible and
  its text in the Copy buffer, so Copy could export JSON that no longer matched
  the input. Failed, empty, and oversized Minify now clear the formatted view,
  tree, view label, path state, and copy buffer.
- IP/DNS Lookup: editing the target while an IP/domain lookup was pending let
  the old response replace the panel for the new input, and My IP detection
  could overwrite text typed after the request started. Input edits now detach
  the pending operation (including detection), clear stale output, and release
  the controls immediately.
- Timestamp Converter: Copy accepted any digit-only string, including values the
  converter had just rejected as too large. Copy now uses the converter's own
  parser; malformed non-empty input is refused instead of silently falling back
  to an unrelated date from the picker.
- Deployment verifier: sitemap `lastmod` validation now uses a strict,
  timezone-free calendar check shared with the regression suite. Impossible
  dates such as `2026-02-31`, non-leap `2026-02-29`, and month/day zero are
  rejected instead of being normalized by `Date`.
- Encoder: URL decoding returned the text with its spaces removed, so any
  multi-word value came back mangled (`hello world` → `helloworld`). The decoder
  now returns exactly what the encoding represents — spaces, newlines, `+`, and
  non-Latin scripts — and still throws on malformed `%` escapes instead of
  returning a half-decoded string.
- JSON Parser: syntax errors stopped showing a location on current Chrome, which
  no longer appends `at position N` to `JSON.parse` messages. A small scanner now
  locates the first structural error, so the error box always reports
  line / column / offset (including end-of-input cases).
- JSON Parser: clicking a node in the formatted output did nothing, although the
  CSS presented every `.json-region` as clickable (pointer cursor, hover state).
  The click now highlights the matching node in the tree, like the tree's own
  rows already did. Tree leaves also no longer carry `role="button"` and
  `aria-expanded`: every scalar announced itself as an expanded control and
  added one tab stop per value.
- Text Diff: Copy lost trailing spaces from every line and turned the rendered
  blank-line placeholder into the literal text `(blank line)`. It now emits
  `sign + line` for the original content, with real blank lines copied as blanks.
- AES: a payload carrying an absurd PBKDF2 iteration count (e.g. 4 billion) was
  accepted and derived anyway, pinning the tab for minutes. Payload counts are
  now bounded to 50,000–1,000,000 and anything outside is rejected as corrupt or
  incompatible before key derivation; encoding and deriving validate the same
  range.
- IP/DNS Lookup: a lookup that never ran (private/reserved target, internal
  hostname, invalid or over-long input) or that failed left the previous
  target's table and Copy button on screen, so copying afterwards handed back
  the old address/domain under the new input. Every early-return and error path
  now clears the results view first.
- `_headers`: every path pattern ended with a colon (`/*:`, `/sw.js:`, `/*.css:`).
  Neither Cloudflare Pages nor Netlify accepts that syntax, so no pattern
  matched and the whole block — CSP, HSTS, Permissions-Policy, Cache-Control —
  was silently inert on those hosts while every content-level check stayed
  green. Patterns are now bare lines, and `validate.py` fails on a trailing
  colon or on a pattern with no indented header below it.
- File drop zones (Hash, JSON) put the `<input type="file">` inside the
  `role="button"` container. An interactive control nested in a button is
  unreachable to assistive tech (axe `nested-interactive`), so the picker now
  sits directly after the zone; the click/keyboard wiring is unchanged.
- Legal pages: inline links relied on color alone to be recognizable
  (WCAG 1.4.1). They are underlined again — the underline is the affordance,
  the accent color only reinforces it.
- Custom `.csel` dropdowns: opening one now fully resets the ARIA state of
  every other open dropdown (`aria-expanded`, `aria-activedescendant`, row
  focus marker). Previously the CSS class was cleared but the attributes
  stayed `expanded`, so assistive tech reported two open comboboxes and could
  move the virtual cursor into a hidden option list.
- Character counters (`data-count-for`): the code-point fallback now counts in
  place instead of materializing one array entry per code point, so a large
  paste on engines without `Intl.Segmenter` no longer allocates tens of MB.
- A stray brace in `js/tools/ipdns.js` (introduced during link-button
  removal) that broke the IP/DNS tool under the strict module goal while
  passing lenient syntax checks — caught by the new strict module-goal CI
  step and the init smoke test.
- Ctrl+K search overlay: Escape now reliably closes the results list. Chrome
  and Firefox natively clear an `input[type=search]` on Escape, so the clear
  event fired after the handler and the "empty query" path immediately
  re-opened the results panel — the list looked impossible to dismiss.
- Mobile drawer: opening it now moves keyboard focus to the first menu item.
  The closed drawer is `visibility: hidden` and the menu links carried
  `transition: all .15s`, which also animated the inherited visibility flip,
  so the item was still computed-hidden for a frame after `.open` and every
  browser silently dropped the `focus()` — focus stayed on the hamburger
  behind the `aria-modal` overlay. The links now transition only
  `color`/`background-color`, the drawer flips visibility with a 0s switch
  (delayed only while closing, so the slide-out stays visible), and the
  handoff is deferred to after the first painted frame.
- IP/DNS Lookup: the internal-hostname check matched its keyword list in *any*
  label, so ordinary public domains — `example.com`, `example.org`, `test.com`,
  `home.com`, `corp.com` — were refused as private targets and never reached a
  resolver. Only the last label counts as internal now (plus RFC 6761
  `home.arpa` and the wildcard-DNS suffixes), so the documented blocks still
  hold while public names resolve again.
- IP/DNS Lookup: the third DoH provider could never answer. Quad9's HTTPS
  endpoint speaks only RFC 8484 wireformat and returned HTTP 505 to every
  `dns-json` request, so every lookup quietly ran on two providers while the
  CSP, README, FAQ and privacy page advertised three. It is replaced by
  DNS.SB (`https://doh.sb/dns-query`), verified for A/AAAA/MX/NS/TXT/CAA/SOA/
  SRV and NXDOMAIN. It is non-filtering (real records for ad/tracker names),
  sends `access-control-allow-origin: *`, and speaks the same JSON shape for
  all eight queried types. AdGuard was evaluated and rejected: its `/resolve`
  API answers without a CORS header, so a browser fetch is blocked before any
  response is read.
- IP/DNS Lookup: IDN (Unicode) domains were sent to the DoH providers as raw
  UTF-8 names, which Cloudflare answers with HTTP 400 on every query, so a
  Persian/Arabic/Cyrillic/CJK domain always ended as "no provider answered".
  Lookups now send the punycode (A-label) form and show it in the status line
  when it differs from the typed name.
- JSON Parser: `9007199254740991` (`Number.MAX_SAFE_INTEGER`, exactly
  representable) was reported as an unsafe integer, warning about precision
  loss that cannot happen. The boundary is now inclusive on both signs.
- JSON Parser: duplicate-key detection compared raw key text, so `{"a":1,
  "\u0061":2}` — the same key spelled two ways — passed as clean. Keys are
  decoded (escape sequences, including `\/`) before comparison, which is how
  `JSON.parse` and the browser see them.
- Regex Tester: the catastrophic-backtracking guard treated the `?` in a
  group prefix as repetition, so every non-capturing group was "risky" and the
  tool refused the most ordinary patterns on any text over 20 characters — the
  email regex, IPv4, JWT, slugs, `(?:...)` groups. It now ignores group
  prefixes, treats `?`/exact `{m}` repeats as bounded, and compares character
  sets before flagging adjacent quantifiers, so `(?:abc)+`, `[a-z]+[0-9]+` and
  `(\d{1,3}\.){3}\d{1,3}` run while `(a+)+`, `(a|aa)+`, `a+a+a+b` and `.*.*`
  stay refused.
- Regex Tester: an unanchored pattern whose quantifier is followed by a
  required atom (`.*x`, `a+b`, `(a|b)*c`, `a.*b.*c`) rescans the text from
  every position: measured 4.0 s, 3.3 s, 13.7 s and 4.2 s on 100 KB, blocking
  the tab. Such patterns are now limited to 20,000 characters with an
  explanatory error; `\w+`, `.+`, `a+$` and `^a+` are unaffected.
- Encoder: a single-character value encoded as Decimal came back as one
  separator-free byte (`a` → `97`), and decoding that refused it with
  "must be space-separated bytes" — the tool could not read its own output.
  One to three bare decimal digits now decode as a single byte; longer bare
  runs stay rejected as ambiguous.
- Regex Tester: an empty-match pattern with the `u`/`v` flag advanced
  `lastIndex` by one UTF-16 unit, landing inside a surrogate pair. V8 then
  restarted at index 0, so the list showed 200 identical `0–0` matches for a
  single emoji. Zero-length matches now advance by a whole code point
  (`AdvanceStringIndex`), yielding the expected 2 positions instead of the
  match-cap pile-up.
- Google Dork Builder: "Open in Google" announced "Popup blocked" on every
  successful open. `window.open(..., 'noopener')` returns `null` by spec, so
  the return-value check could never see a window; the button now opens a
  temporary `<a rel="noopener noreferrer">`, which keeps the isolation and
  the user gesture without inventing a failure.
- Reverse Shell: the Copy toast for the IPv6 advisory (Perl/Lua have no IPv6
  payload) could never appear — the advisory also sets the `empty` marker, so
  the earlier branch always said "Nothing to copy". The specific message is
  now selected first, and the dead programmatic-focus flag was removed.
- IP/DNS Lookup: a failed "My Public IP" detection left the previous
  target's table and Copy button on screen beside the new error. That path
  now clears the results view like every lookup path already did.
- AES Encrypt / Decrypt: the weak-passphrase note (encrypt) and the
  low-PBKDF2 note (decrypt) were appended to the status line and then erased
  by the next phase — the spinner and the success message each rebuild that
  container — so neither warning could ever be read. Both notes are now
  re-created for the phase that finally renders them.
- Regex Tester: ticking `v` while `u` was already on left both boxes checked
  while `sanitizeFlags` silently dropped one, so the highlighted flags did not
  match the flags that actually ran. Checking either flag now clears the
  other, matching the documented mutual exclusion.
- Ethical-use banner: it was duplicated on all 15 tool pages, so opening a
  password generator or timestamp converter showed "for authorized security
  testing only". The banner now appears only on the three Security & Pentest
  tools (Reverse Shell, Google Dork Builder, JWT Debugger), as documented;
  the dismissal logic is unchanged and inert on the other pages.
- Timestamp Converter: the date-time picker could not be opened from the
  keyboard. Enter/Space on the trigger produced a click with no `mousedown`,
  so the outside-close handler never saw the pointer-inside flag, treated the
  click as external and closed the panel in the same gesture — a keyboard user
  could not reach the calendar at all. The handler now also checks the live
  click target (a pointer click on a day still resolves through the mousedown
  flag, because picking a day re-renders the grid and detaches the node).
- 404 page: the Text Diff entry in the sidebar used a truncated icon path
  (`…0 0 2-2V8z` instead of `…0 0 2 2h12a2 2 0 0 0 2-2V8z`), so its SVG drew a
  malformed outline — the only page of the 21 that differed.
- Privacy policy: the Google Dork Builder section still described "Open in
  Google" as `window.open` with `noopener,noreferrer`, the implementation it
  replaced; it now describes the temporary `target="_blank"` link that
  actually runs. The README file tree also lists `_headers`, `CNAME`,
  `VERSION`, `CHANGELOG.md`, `docs/` and the two optional scripts
  (`check-providers.mjs`, `verify-deploy.mjs`) it had been missing.

### Internal
- Docs style: standardized the remaining British spellings in README, CHANGELOG and docs/ to American English (color, behavior, centered, and -ize/-ization forms); code identifiers and runtime status strings are unchanged.
- Final pre-launch verification: behavioral suite `2360` assertions, init smoke
  all 24 initializers, E2E `1085` assertions with zero page/console errors,
  `validate.py` 0 errors, and the precache budget at 60 entries /
  1,295,967 bytes (within the 1,340,000-byte warning threshold).
- CI now runs: `node --check`, strict module-goal re-check (`.mjs` copies),
  behavioral regression suite (`2323` assertions), init smoke test
  (all 16 tool + 8 core inits), dependency-free E2E smoke (system Chrome
  over CDP, `239` assertions, zero npm dependencies), and the static-site
  validator.
- E2E now ends every page with an **axe-core accessibility pass** (WCAG 2.0 /
  2.1 / 2.2 A + AA). axe is test-time only: fetched once at a pinned version,
  SHA-384 verified, cached in the OS temp dir, and evaluated over CDP — so the
  product keeps `script-src 'self'` and zero dependencies. Offline runs set
  `AXE_PATH=<axe.min.js>`; with neither, the pass prints `SKIP` and adds no
  assertion rather than a green result that proves nothing. The transient
  toast is pinned to its shown state during the audit, because a mid-fade
  pill blends with the page and would score a contrast failure that only
  exists inside its 250ms transition.
- Behavioral suite now also covers the pure helpers that had no regression
  tests despite being exported for it: the regex matcher with its flag
  sanitizing and catastrophic-backtracking guards, line + word diff, dork
  query build/parse roundtrips, DoH outcome classification and the
  code-screenshot tokenizer/layout (`2066` → `2203` assertions).
- The DoH response normalizer was extracted from the IP/DNS tool as the pure
  `normalizeDohAnswer(type, data)` and is now tested against recorded provider
  envelopes (dns.google A answers, NXDOMAIN without `Answer`, a non-array
  `Answer`, records without `data`, object/numeric payloads, a string `Status`,
  oversized TXT records and the whole-answer cap) — `2203` → `2222`. A provider
  that renames a field now degrades to a "partial" result instead of throwing or
  inventing a clean answer.
- Docs: the `.htaccess` method-guard comment no longer claims tool state
  lives in `location.hash` — that system was removed with the deep links.
- `scripts/validate.py` gained a contrast budget: both theme token blocks are
  parsed and 36 text/background pairs must clear 4.5:1 (glyphs on the brand
  fill: 3:1 per WCAG 1.4.11). Color tweaks are invisible in review and the two
  themes drift independently. Verified both ways (light `--text-dim` set to a
  pale gray fails 4 pairs; the shipped values pass).
- New `scripts/check-providers.mjs` live DoH check (opt-in, needs network):
  queries cloudflare/google/dns.sb exactly like the browser tool, feeds the real
  responses through `normalizeDohAnswer()` and the NXDOMAIN path, and exits 0
  (verified), 1 (provider JSON shape drifted) or 2 (no provider reachable —
  filtered networks block DoH, which is not evidence of a broken tool). All
  three paths were exercised; the live run itself is inconclusive on this
  network, so provider drift remains unverified until it is run unfiltered.
- New `docs/BROWSER_CHECKLIST.md`: the manual Firefox/Safari pass that the
  Chrome-only automated gates cannot cover, with the expected result and the
  acceptable degradation for each check (layout, keyboard/ARIA, browser-API
  tools, service worker/offline, print and zoom).
- Behavioral suite now pins the fixes above (`2226` → `2262`): URL-decode
  fidelity (spaces, newlines, `+`, unicode, malformed escapes), the JSON error
  locator over truncated/structural inputs, diff copy formatting (trailing
  spaces, blank lines), and AES iteration bounds. E2E adds the JSON tree →
  formatted highlight roundtrip, diff copy output and a 300 KB text hash that
  must match known MD5/SHA3-256 vectors on the worker path
  (`227` → `239`).
- Behavioral suite gained performance guards (`2222` → `2226`): a ~200 KB
  highlight input, a 500-line layout pass, MD5 over 1 MB and the ReDoS guard
  must each finish under a deliberately loose 5 s, which only a complexity
  regression can cross. Measured here: tokenizer 35 ms, layout 5 ms,
  md5(1MB) 37 ms.
- Behavioral suite pins the review fixes above (`2303` → `2320`): bin/oct/dec
  roundtrips including the one-byte decimal case and its ambiguity limits,
  `hasSlowShape` over anchored/optional/bounded variants, and the JSON
  safe-integer boundary. A commented-out line that silently dropped the
  `bigint unsafe` assertion is fixed too, so the suite counts what it claims.
- Behavioral suite pins the astral empty-match fix (`2320` → `2323`): `(?:)`
  with `gu` on `😀` must report positions `0,2` (not 200 duplicates), while
  the non-`u` path still counts UTF-16 positions.
- `scripts/validate.py` gained a heading-outline gate: a skipped heading level
  or an empty heading now fails the build (the single-`<h1>` rule was already
  enforced). Screen-reader "jump to heading" navigation depends on this and
  review never catches it. Verified both ways (a planted `<h4>` after an `<h2>`
  fails; a clean tree passes).
- New `scripts/verify-deploy.mjs` post-deploy verifier (`node
  scripts/verify-deploy.mjs https://naabtools.ir`, zero dependencies): checks
  content-types for CSS/JS/manifest/PNG (catching the classic misconfigured-404
  rewrite that serves HTML for assets), sitemap/robots/`security.txt` reachable
  and pointing at the live origin, `sw.js` shipping the expected `SW_VERSION`
  and not long-cached, unknown paths really answering 404, and CSP header /
  `connect-src` parity. Header checks are advisory because GitHub Pages cannot
  set them. Verified against a misconfigured host (fails) and a correct one.
- E2E smoke now covers the service worker end to end (`181` → `203`
  assertions): SW registers/activates, the pre-cache holds the whole shell,
  precached pages render with the network genuinely offline, an unseen path
  falls back to the cached shell rather than the browser error page, navigation
  recovers afterwards, and a new worker version purges the previous `naab-v*`
  cache while keeping the current one. Offline mode is now emulated on the
  service worker's **own** CDP session (`Target.setAutoAttach` + flattened
  sessions) — emulating it on the page alone left the SW's `fetch()` online, so
  an offline test could pass while proving nothing. The purge test registers
  the worker under a distinct URL: a plain `unregister()` + `register('/sw.js')`
  makes Chromium restore the cached script as already-active, so install and
  activate never run.
- `scripts/validate.py` gained a payload-artifact gate: publishing any
  `.exe/.dll/.msi/.bat/.cmd/.ps1/.vbs/.hta/.jar/.sh/...` file, or an
  extensionless PE/ELF/Mach-O binary, now fails the build. These tools only
  display commands, so the site must never become a payload download point —
  that is what gets a domain classified as a hack tool. Verified both ways
  (a planted `.ps1` and a magic-byte-only file fail; a clean tree passes).
- E2E smoke now dispatches **real** keyboard input over CDP
  (`Input.dispatchKeyEvent`) with `Emulation.setFocusEmulationEnabled`, so
  the suite exercises the paths a scripted `element.focus()` hides: Ctrl+K
  open/Escape-close, search Escape, `Enter`/`Tab`/`Shift+Tab`/arrow/`Home`/
  `End` roving focus in the custom dropdowns, option activation, and the
  mobile drawer's focus trap, wrap-around and focus restore (`181`
  assertions, up from `119`).
- `SW_VERSION` stays at `naab-v1` for the first deploy — no cache exists yet
  to invalidate. Bump it (and the README deploy-checklist value with it) on
  the next release that touches `css/`, `js/` or shell HTML.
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
- New `scripts/release.mjs` one-command release runner (`node
  scripts/release.mjs`): refreshes `sitemap.xml` `<lastmod>`, reports
  `SW_VERSION` (bump with `--bump-sw`) and `security.txt` expiry, then runs
  every gate below in order and stops on the first failure.
