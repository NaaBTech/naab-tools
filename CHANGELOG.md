# Changelog

All notable changes to NaaB Tools are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the product version in [`VERSION`](./VERSION) follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **HSTS strengthened** to `max-age=31536000; includeSubDomains`
  (no `preload`; Apache sends it only over HTTPS via `env=HTTPS`) in
  `.htaccess`, `_headers` and `dist/`, pinned exactly by
  `scripts/validate.py` and `scripts/verify-deploy.mjs`.
  **Deploy warning:** deploy only after auditing that every
  subdomain of the host serves valid HTTPS — `includeSubDomains`
  forces HTTPS on all of them for a year in browsers that have seen
  the header.
- IP/DNS tool: when every DNS, IP-location or public-IP provider is
  unreachable (regional filtering, VPN or ad-blocker — the common case
  on Iranian networks), the error is now bilingual English/Persian,
  names the likely cause and the remedy, and notes that the other
  tools keep working offline. No new provider endpoint was added: an
  unverified endpoint would widen the CSP allowlist without evidence
  it is reachable from Iran. Shell asset changed after 1.1.2 was
  prepared but before its deploy, so `SW_VERSION` stays `naab-v16`;
  deploy the full `dist/` together (if `naab-v16` ever reaches
  production without this change, bump the SW version first).

## [1.1.2] - 2027-01-01

Patch release from the post-1.1.1 deep-review rounds (2026-12-24/25,
2026-12-28 and the 2026-12-31 round-4 audit); `SW_VERSION` is `naab-v16`.
Shell assets changed since 1.1.1, and round-4 shell fixes had landed
under `naab-v15` without a verified deploy record, so the cache name is
advanced once more: if `naab-v15` reached production, `naab-v16` prevents
clients being stranded on that shell; if it did not, skipping to
`naab-v16` is harmless and only causes a fresh precache.

### Changed

- Org consistency: brand-kit README logo (in `docs/brand/`, outside the
  shipped shell — this item alone needed no service-worker bump), evergreen
  README subtitle, "Part of NaaB Tech" footer, and `.gitignore` /
  `.gitattributes` hygiene.
- README: status and positioning at the top, cross-links to the other
  NaaB Tech projects, and a Persian quickstart (`docs/QUICKSTART-fa.md`).

### Fixed

- **Regex**: guarded inline fallback (no-Worker/`file://`) no longer accepts
  catastrophic patterns built from literal whitespace, `\cX`/octal escapes,
  or plain character classes containing `[` (v-flag nested-set parsing is
  flag-aware); Copy exports full untruncated matches; a single-space pattern
  is valid. Worker errors no longer count toward worker-unavailable.
- **Crontab**: wrapped ranges (`12-1`, `50-10`) include their final value;
  `?` is restricted to day fields; impossible dates are called out.
- **JSON**: `-0` is a fidelity hazard (verbatim Copy); duplicate keys no
  longer misreported as integer-key reordering.
- **Diff**: a truncated comparison no longer badges "Identical".
- **IP/DNS**: Teredo server IPv4 embedding blocked like the client side;
  ISATAP U-bit variant blocked; HackerTarget zone dumps truncate at the cap
  instead of being discarded.
- **JWT**: `oct` JWK `kid` must match the header (string-typed on both
  sides); duplicate keys in pasted JWK JSON are rejected; FAQ corrected —
  string NumericDates are rejected, not coerced.
- **Encoder/Contact/Dork**: HTML unescape is single-pass (decoded `&` is
  never re-scanned); email length capped at 254 and TLDs are letters only;
  bare-scheme `site:` values produce no query.
- **Hash/AES**: file mode validates the HMAC key before clearing input and
  says "File HMAC"; empty-plaintext AES payloads decrypt.
- **Stale results**: revshell/cidr/pwgen/uuid mark output stale on edit,
  like the other tools; file-drop races cannot resurrect an older file.
- **Service worker / PWA**: navigation cache writes use the same
  content-type/body guard as precache; theme/pin/share/init edge cases.
- **Release tooling**: `.htaccess` denials are case-insensitive and cover
  `.git`/`.github`, server-side code, source maps, `scripts/` and other
  dot paths; header values are pinned in validate + verify-deploy;
  unquoted-attribute and CSS subresources are scanned; robots.txt is
  exact-checked; the SW gate uses the max version ever shipped;
  build-dist fails closed on junk-named dirs and preflights before
  deleting `dist/`; a failed release no longer rebuilds `dist/` from a
  rejected tree; local E2E servers bind loopback only.

- **Round-4 audit (2026-12-31)**: tool-load errors restore the original
  placeholder and are announced to screen readers; the topbar no longer
  stays pinned open by non-search focus; file-drop toasts only on a real
  load; IDN TLDs with combining marks validate; Codeshot number
  tokenizing rejects a trailing dot; Contact length caps run before
  regex validation on Copy too; JWT PEM-header detection is stricter;
  the Regex ReDoS guard is Unicode case-fold aware (Kelvin sign, long s,
  Greek variants), treats `^` under `/m` as a line anchor, and no longer
  reads an escaped `\-` as a range; build-dist preflights runtime
  sources before touching `dist/`.

## [1.1.1] - 2026-12-23

Patch release from two deep-review rounds (`SW_VERSION` bumped to `naab-v14`).

### Fixed

- **Regex**: closed ReDoS-guard bypasses (anchored wildcard bodies, Unicode
  property escapes, v-flag nested classes, named backreferences, grouped
  adjacent/optional quantifiers).
- **JWT**: verifier now binds header `alg` to the requested algorithm, rejects
  non-object payloads and string NumericDates, supports `oct` JWKs, and warns
  on embedded-key headers.
- **Hash**: file mode honours the HMAC key instead of silently clearing it;
  binary HMAC-MD5 in the worker no longer UTF-8-decodes file bytes.
- **Encoder**: full HTML4 named-entity decoding; stale output is marked and
  Copy/Swap disabled until re-run.
- **JSON**: integer-like key reordering is detected — Copy exports the
  original verbatim with a warning.
- **IP/DNS**: provider responses are size-capped before parsing/rendering.
- **Crontab**: wrapped-range steps continue across the wrap; full-set day
  fields no longer mis-explained. **Timestamp**: DST-gap selections are
  flagged instead of silently shifted.
- **Service worker**: navigation cache stores only canonical precached shells
  (no query strings); static revalidation fetches the canonical URL.
- **Share**: prefers the canonical URL and never leaks local `file://` paths.
- **Release tooling**: `build-dist --check` rejects junk/secrets/symlinks
  anywhere in `dist/` (new fixture suite); expired/invalid TLS fails
  verify-deploy; provider shape errors are no longer "unreachable";
  release.mjs rejects unknown flags and foreign E2E servers; E2E captures
  `console.error` and CI requires axe.
- Assorted: manifest paths are subfolder-relative, robots no longer hides the
  404 `noindex`, chmod commands single-quote paths, text drag-and-drop works
  again, password output is not announced by screen readers.
- **Regex worker (final round)**: matching now runs in a dedicated Web Worker
  with a hard 2 s timeout (terminate + respawn), so catastrophic patterns can
  no longer freeze the tab; the heuristic guard remains as the no-Worker
  fallback and was hardened against non-ASCII, zero-width-separator,
  optional-anchor, backreference and optional-chain bypasses.
- **JSON (final round)**: key-order scan is linear (quote-heavy documents no
  longer freeze Format/Minify), the >200k-key blind spot is gone, tree filter
  reveals matched subtrees and restores collapse state, file drop no longer
  overwrites typing during the read.
- **JWT (final round)**: algorithm-confusion guard covers JWK Sets and
  OpenSSH cert/security-key formats; verify-only path shows the same header
  warnings as Decode; `oct` JWK metadata validated; private JWKs rejected
  like private PEMs; weak RSA and `kid` mismatch flagged.
- **Service worker (final round)**: precache and static revalidation validate
  content type/body, so captive-portal or SPA-fallback HTML cannot poison the
  cache; offline `/tool` and `/tool/index.html` resolve to the tool shell.
- **Apache (final round)**: backup/log/secret-file `RedirectMatch` patterns
  actually match the files they name; `X-Robots-Tag` only on error responses.
- **Tooling (final round)**: verify-deploy pins the full CSP and header
  values and refuses cross-origin/downgrade redirects; validate.py catches
  commented-out CSP, nested HTML and case/quote variants; check-providers
  requires the full provider matrix; build-dist rejects unknown flags,
  unclassified/hidden dirs and symlinked sources, and now ships `LICENSE`;
  release gate uses the max SW version ever shipped, blocks on the precache
  warning, and restores sitemap/sw.js after a failed gate.
- **Assorted (final round)**: AES passphrase NFC normalization with legacy
  retry, encoder post-Swap stale marking + HTML5 entities, hash empty-input
  and file-mode short-key warning, crontab full-set day explanation, DST
  fold note, print palette, search zero-token/Ctrl+Shift+K, pins cross-tab
  repaint, privacy claims qualified with the user-triggered-lookup exception.

## [1.1.0] - 2026-12-16

Minor release combining post-1.0.0 feature additions (compact mobile topbar,
AES/HMAC Web Workers, HMAC-SHA3, RS*/PS*/ES* JWT verification, in-memory Undo
with `Ctrl/Cmd+Z`, Contact Open Issue option, and release/deploy tooling) with
multiple rounds of deep-audit security, correctness, accessibility, and CI
hardening (`SW_VERSION` bumped to `naab-v12`).

### Added

- **Compact mobile topbar**: single-row responsive header on mobile screens with
  scroll auto-hide and expandable search (`feat(ui)`, #11).
- **JWT asymmetric verification & diagnostics**: browser-native `RS*`, `PS*`, and
  `ES*` signature verification (single/multi-line SPKI PEM and JWK), live
  expiration countdown, and strict security checks (#17, #20, #23).
- **AES & Hash Web Workers + HMAC-SHA3**: cancellable background Web Workers for
  AES-256-GCM and large HMAC computations plus HMAC-SHA3 (256/512) (#17, #20).
- **In-memory Undo (`Ctrl/Cmd+Z`)**: 8-second Undo bar after Clear actions and
  layout-independent `KeyZ` shortcut support (#17, #20, #23).
- **Contact page**: added an **Open an Issue** card linking to GitHub issue
  templates for bug reports and feature requests.
- **Release & deploy engineering**: added `dist/` bundle builder & verifier
  (`build-dist.mjs`), live origin verifier (`verify-deploy.mjs`), shared-shell
  synchronizer (`sync-shell.mjs`), precache budget tracker
  (`precache-budget.mjs`), and safe Dependabot auto-merge (#13, #20).

### Security

- **IP/DNS privacy gate closed against IDNA bypass**: the private/reserved
  target check now also runs on the IDNA-normalized wire name (fullwidth
  digits and ideographic separators previously normalized into a private IP
  *after* the raw-string check passed) and inside `lookupDomain` itself.
- **"My Public IP" detection** no longer forwards provider-returned private
  or reserved addresses into the geo-IP providers — they are ignored in
  favour of the remaining detectors.
- **Regex tester ReDoS guard bypasses closed**: whole `\xHH` / `\uHHHH` escape
  atoms are now recognized by the adjacent-quantifier detector, exact
  `{m≥2}` repeats of variable bodies (`(a+){2}`) count as nested, and a
  backreference next to a variable group (`(a+)\1`) is flagged. Sticky-only
  `y` now returns a single native match instead of iterating like `g`.
- **Service Worker**: pages reload once when a new worker takes control
  mid-session (no stale-core/new-tool version skew after a deploy), and
  offline navigations with a query string resolve to the precached tool page
  instead of Home.

### Fixed

- **JSON Parser**: deeply nested documents no longer crash `JSON.stringify`
  (copy falls back to the original text past the safe depth); `1e999`-class
  overflow numbers are detected and copied verbatim instead of becoming
  `null`; the unsafe-integer scanner no longer false-alarms on long
  fractions; node-budget loops break out instead of rendering ~1M
  placeholders; tree filtering matches beyond the 45-char preview.
- **Crontab**: `5/15`-style value/step expands from the value (`5,20,35,50`)
  instead of collapsing to one value; `*/1` in dom/dow is unrestricted
  (Vixie star semantics), so `0 12 */1 * 1` fires on Mondays, not daily.
- **Chmod**: `buildChmodCommand` validates the octal (rejecting
  `999; rm -rf /`), accepts numeric input, and emits `--` before dash-led
  paths so they cannot become chmod options.
- **Encoder**: batch mode now encodes whitespace-only lines instead of
  leaving them raw (round-trip data loss); byte codecs preserve a leading
  U+FEFF (`ignoreBOM`); uppercase HTML entities (`&AMP;`, `&LT;`) decode and
  `&#0;` yields U+FFFD per spec.
- **IP/DNS**: DoH object record data (CAA/SRV) renders its fields instead of
  `[object Object]`; data-less records are not counted as answers; the
  HackerTarget fallback keeps TXT values that merely start with "error".
- **Code Screenshot**: block-comment state no longer leaks past >2000-char
  lines into following lines.
- **JWT**: whitespace-only HMAC secrets are accepted as legitimate keys.
- **Validators**: punycode TLD hostnames (`host.xn--p1ai`) validate for
  reverse-shell targets; maximal IPv6 zone ids fit the length cap.
- **CIDR**: multicast 224/4 classified with the other special ranges.

### Accessibility & performance

- Back-to-top button leaves the tab order while hidden (`visibility`).
- Toasts announce exactly once (visual toast pinned `aria-hidden`; the e2e
  live-region contract is unchanged).
- Removed per-keystroke `aria-live` spam (crontab outputs, chmod outputs,
  password-length readout, encoder suggestion region — the latter also no
  longer destroys a focused suggestion button); crontab updates, the JSON
  tree filter, and char counters are debounced/rAF-coalesced.
- Focus ring alpha raised to ≥3:1 in both themes; small-text opacity floors
  raised to ≥4.5:1; ethical-banner close target meets WCAG 2.5.8 (24px+).
- Search results no longer duplicate pinned/recent tools under their
  categories; stored-tab parsing dedupes case-insensitively in both
  `search.js` and `pins.js`; the date picker uses roving tabindex.
- Share button drops phantom menu semantics where native share exists;
  core init guards burn only after required elements exist.

### Infrastructure

- CI now runs the gates that previously only `release.mjs` ran locally:
  shared-shell sync, sitemap lastmod drift (full-history checkout), the
  real-tree SW_VERSION cache gate, legal compliance, and a from-scratch
  `dist/` build+verify; the e2e server bind is readiness-polled.
- `release.mjs` runs the missing compliance/sync-shell/fixture/dist gates
  and fails on an expired or unparseable `security.txt` instead of warning.
- `validate.py` hardening: per-page canonical paths and required `og:url`,
  CSP `unsafe-inline`/`unsafe-eval` ban plus exact `script-src 'self'`,
  unparseable `security.txt` Expires fails, empty `aria-label=""` fails,
  `console.debug` covered by the hygiene gate.
- `build-dist.mjs` ships `CNAME` + `.nojekyll`, filters dotfiles/backups out
  of runtime directories, and refuses to run while a page directory is
  unlisted in `RUNTIME_DIRS`.
- `security.txt`: Policy points at the GitHub security policy; the
  `security@` contact is listed. LICENSE appendix notice aligned to
  AGPL-3.0-only; DCO sign-off is now a hard failure for external PRs
  (maintainer commits warn only), with the self-test sharing the real
  decision helpers.
- E2E harness: PATH-based Chrome discovery, loud failure on a bogus
  `E2E_CHROME`, SHA-384 verification for cached/`AXE_PATH` axe bundles, a
  real 404-content probe, profile-cleanup retries, and a non-zero exit when
  `--filter` matches no sections.

### Fixed — second deep-audit pass

- **Service Worker (`naab-v12`)**: fetches now match only the current
  version's cache (the previous unscoped `caches.match` could resurrect the
  old shell during the install/activate overlap), static runtime caching is
  shell-only with canonical query-stripped keys (no unbounded growth from
  unique-query asset URLs), precache uses `cache: 'reload'` and revalidation
  `no-cache` so stale HTTP-cached bytes can no longer be stored under the new
  version, install fails closed when a critical shell entry is missing
  instead of activating a holey shell over the intact old cache, Range
  requests bypass the worker, navigation puts are registered with
  `waitUntil`, and unknown offline paths render the 404 page instead of a
  soft-200 Home, query-string offline navigations resolve via `ignoreSearch`,
  and redirected responses are skipped before caching (`!res.redirected`).
  `SW_VERSION` bumped to `naab-v12`.
- **Regex tester**: closed two ReDoS guard bypasses — lazy adjacent
  quantifiers (`a*?a*?b`, ~40s on 8k chars of live-test input) now count as
  a quantified pair, and doubly-wrapped alternations (`((a|aa))+$`) are
  unwrapped before branch analysis.
- **Crontab**: next-runs now follow the Vixie/cronie star-flag rule exactly
  (either star-led day field ⇒ AND over the expanded sets, otherwise OR),
  so `* * */2` in day-of-week means Sun/Tue/Thu/Sat instead of daily;
  minute/hour stepping uses epoch increments so the repeated fall-back
  hour is no longer skipped; the explainer now states the OR rule when
  both day fields are restricted and names the days a `*/n` dow selects.
- **JWT**: `alg` must be a string and is matched case-sensitively
  (`["HS256"]` and `hs256` no longer verify as HS256); `crit` headers are
  validated per RFC 7515 §4.3 and refused (this tool implements no critical
  extensions); duplicate header/payload JSON keys warn on decode and refuse
  verification (parser-differential guard).
- **JSON**: number-safety scan flags float64 underflow (`1e-999` → 0) and
  integer-valued exponent/decimal tokens whose re-serialization changes the
  value (`9007199254740993e0`, `…993.0`); the syntax-error locator's depth
  cap is raised to 2000 so deep documents report the real error position.
- **Hash**: large HMAC jobs now run in the cancellable hash worker instead
  of freezing the tab; pure helpers reject non-byte inputs instead of
  silently hashing empty input.
- **UUIDv7**: same-millisecond generation switched to RFC 9562 Method 1
  (12-bit `rand_a` counter + fresh 62-bit `rand_b` per UUID) so successive
  same-ms UUIDs are no longer predictable from any one of them;
  `formatOneUuid` returns non-UUID input untouched.
- **AES**: cancelling a worker run now settles its promise (no stranded
  handlers), legacy payloads with a `NAL1`-prefixed salt retry at the true
  44-byte floor, and Copy stays disabled after decrypting an empty
  plaintext.
- **Password generator**: uniform sampling over coverage-satisfying
  passwords (whole-password rejection sampling) instead of the biased
  overwrite-then-shuffle construction; the entropy readout is the exact
  `log2(valid password count)`.
- **Encoder**: HTML entity decoding follows HTML5 semantics for the
  supported set (C1 numeric remapping, U+FFFD for surrogates/out-of-range,
  case-sensitive named references with the defined uppercase forms);
  Base64URL decode rejects the standard alphabet; empty decode results show
  the placeholder instead of a blank box; the 1 MB cap message no longer
  says "live processing" on explicit clicks.
- **Reverse shell**: RFC 6874 `%25` zone ids are normalised to the literal
  `%zone` socket form; the Python payload uses `create_connection` so
  AAAA-only hostnames work.
- **IP/DNS + validators**: `.onion`/`.localdomain`/`.alt` are blocked by
  the privacy gate like other internal suffixes; HackerTarget `error …`
  values are only kept for TXT records; `isDomain` enforces the 63-byte
  limit on the punycode-encoded label.
- **Chmod/CIDR**: clearing the path field yields no command instead of
  silently targeting `/var/www/html`; `192.88.99.0/24` is classified
  consistently as (deprecated) 6to4 relay anycast.
- **Counters/undo (the e2e-visible defect)**: programmatic input events
  (Undo, Clear, samples, file drops) refresh char counters synchronously;
  trusted typing keeps rAF coalescing. The Undo bar also answers
  Ctrl/Cmd+Z outside editable fields.
- **Navigation/theme/share/pins/search**: the drawer focus trap pulls Tab
  back in when focus is outside the drawer (Safari mouse-open);
  double-clicking the theme toggle toggles twice; share-menu intent clicks
  restore focus and the fallback menu restores `aria-haspopup`; a failed
  pin write no longer paints a lying state; search quick-access lists all
  pinned tools (not just five) and Arrow keys open+select in one press;
  PWA install `prompt()` rejections are handled and a deploy-triggered
  reload never discards text being typed.
- **Accessibility**: char counters moved out of wrapping `<label>`s (the
  live counter no longer pollutes — and constantly changes — the field's
  accessible name), the toast is `aria-hidden` from first paint, the JSON
  tree filter-clear target reaches the WCAG 2.5.8 24px minimum, and hero
  entrance states use `backwards` fill so content stays visible when CSS
  animations are unavailable.
- **Second-pass follow-ups**: NAT64/6to4 addresses embedding a private IPv4
  are blocked by the IP/DNS privacy gate; the JWT decoder flags
  non-canonical base64url segments (standard alphabet / non-zero pad bits)
  while staying tolerant; search results use proper APG
  listbox → group → option structure; `.gitleaks.toml` exemptions narrowed
  from whole files to the exact published jwt.io token and the exact
  `keyUtf8.length` false positive (verified with gitleaks 8.30.1: history
  stays clean and a planted look-alike JWT is still caught); the release
  gate's sw.js history window widened to 2000 commits; E2E coverage added
  for the large-HMAC worker path and the JWT crit/non-canonical UI.
- **Third-pass (diff-review) fixes**: optional-atom chains (`a?a?a?…b`) are
  now flagged by the ReDoS guard; JWT alg lookups are prototype-safe
  (null-prototype record + `hasOwn`, exact untrimmed matching) and the
  exported verifier itself enforces header-object/duplicate-key rules;
  `&nbsp;` decodes to U+00A0 again; Ctrl/Cmd+Z undo works from the empty
  post-Clear field while typed content keeps native undo; crontab macro
  lookup is prototype-safe and `?/n` day fields are star-led consistently;
  `build-dist` fails on unshippable files inside runtime dirs instead of
  silently dropping them on both sides of `--check`; the share button's
  `aria-haspopup` is restored after the fallback menu closes; the SW
  static revalidation registers its `waitUntil` synchronously and the
  duplicate `./` precache entry is no longer install-critical.
- **Browser-compat pass**: `Object.hasOwn` fallbacks for pre-15.4 Safari;
  `-webkit-user-select` paired everywhere; same-rule `vh` fallback before
  `dvh`; hover rules split from `:focus-visible` rules so engines without
  `:focus-visible` no longer drop hover/pinned-indicator styles wholesale;
  the theme pending-hint is cleared only on actual paint (no lost toggle
  after a paint-starved transition); exact-path no-cache rules for all 21
  directory routes in `_headers` with a validate.py parity gate.
- **Infrastructure**: `validate.py` pins meta CSPs to exact directive maps
  (one per page), requires exact `_headers`↔`.htaccess` server-CSP parity,
  HSTS and `/sw.js`-after-`/*.js` ordering, a full RFC 9116
  `security.txt` parse, line-anchored `robots.txt`, PNG-IHDR-checked
  manifest icons, and sitemap classification of every core module;
  `verify-deploy.mjs` validates the origin allowlist, bounds fetches with
  timeouts, compares the deployed sitemap URL set exactly, verifies the
  site 404 page body, and supports `DEPLOY_EXPECT_HEADERS=1`;
  `build-dist.mjs` allowlists shipped extensions, fails closed on
  unclassified root files, and reports all drifted files; the release
  gate requires a strictly newer `SW_VERSION`; APP_SHELL parsers are
  unified across budget/release/validate; compliance workflow inputs pass
  through `env:`; auto-merge passes only its one optional secret instead
  of `inherit`; `.htaccess` Expires TTLs align with Cache-Control;
  `favicon.ico` trimmed from 35 KB to 6.6 KB (≤48px entries) and the
  precache baseline re-measured.

### Changed

- Dead CSS selectors removed (`.brand h1`, `.footer-col h4`,
  `.cat-menu li.active` variants); stale docstring claims corrected in
  `init-smoke.mjs`; README architecture tree and adding-a-tool checklist
  completed.
- **Round-3 deep-audit & release fixes**: added strict ASN.1 DER / X.509 /
  JWK `use` / single-line PEM protections in JWT, ES2025 `(?i:...)` and
  non-ASCII named group + `|`/`\s` fixes in Regex ReDoS checks, canonical Base64
  padding parity across `utils.js` & `aes.js`, IPv6 PHP bracket + Teredo/Discard/
  Benchmarking blocks, synchronized `crontab`/`chmod`/`hash`/`encoder` UI
  states, `#tsDtpPanel` Tab trap, side-by-side Diff table ARIA semantics, CIDR
  `scope="col"`, labelled Dork sidebar, decoupled `.field-hint` descriptions,
  FAQ/JSON-LD accuracy updates across tool pages, `verify-deploy.mjs` punycode/
  `Expires` fixes, `compliance-check.py --check-pr-head`, UTC commit-date
  normalization in `bump-sitemap.cjs`, and Windows `EPERM`/`EBUSY` cleanup
  fallback in `build-dist.mjs` (#22, #23).

## [1.0.0] - 2026-12-01

Initial public release of **NaaB Tools** — a zero-dependency, 100% client-side
suite of 17 privacy-first developer, cryptography, networking, formatting, and
DevOps utilities built with Vanilla ES Modules, HTML5, and CSS3.

### Added

#### Developer & Security Tools (17 Tools across 6 Categories)

- **Crypto & Encoding**
  - **Encoder / Decoder** (`/encoder/`): Encode and decode Base64, Base64URL, URL, Hex, HTML Entities, ROT13, Binary, Octal, and Decimal with full UTF-8 support, auto-detected format hints with one-click apply, line-by-line batch mode, 5 MB file drag-and-drop, and an ASCII & HTML entity cheatsheet.
  - **Hash Generator** (`/hash/`): Generate MD5, SHA-1, SHA-256, SHA-512, pure-JS FIPS 202 Keccak-f[1600] SHA3-256 / SHA3-512, and HMAC digests for text or files up to 100 MB (with a cancellable background Web Worker and constant-time hash comparison).
  - **AES Encrypt / Decrypt** (`/aes/`): Authenticated symmetric AES-256-GCM encryption and decryption using PBKDF2-HMAC-SHA256 (600,000 iterations), 16-byte salt, 12-byte IV, versioned `v1` payloads with legacy backward compatibility, weak-passphrase warnings, and explicit authentication failure reporting.
- **Security & Pentest**
  - **Reverse Shell** (`/revshell/`): 16 command payload templates (Bash, Python, PHP, PowerShell, Netcat, Socat, Ruby, Perl, Node.js, Go, and more) with sanitized target/port fields, explicit required inputs, and instant clipboard copy.
  - **Google Dork Builder** (`/dork/`): Interactive builder with 99 GHDB-aligned dork templates across 13 security research categories, live keyword filtering, custom operator composition, and direct Google Search launch.
  - **JWT Debugger** (`/jwt/`): Client-side JSON Web Token header/payload decoder, RFC 7519 registered claims inspector, live expiration countdown timer, and security diagnostics (`alg:none`, untrusted `kid`, missing signature, and algorithm confusion warnings).
  - **Password Generator** (`/pwgen/`): Cryptographically secure password generator (`crypto.getRandomValues()`) supporting lengths 4–256, character-class guarantees, ambiguous-character exclusion, and live Shannon entropy calculation.
- **Network**
  - **IP / DNS Lookup** (`/ipdns/`): Parallel DNS-over-HTTPS (DoH) resolution across Cloudflare, Google, and DNS.SB with NXDOMAIN/SERVFAIL handling and plain-HTTPS HackerTarget fallback (`A`, `AAAA`, `MX`, `NS`, `TXT`, `CAA`, `SOA`, `SRV`), multi-provider IP geolocation (`ipwho.is`, `freeipapi.com`, `api.ipquery.io`), IPv4-prioritized public IP detection (`api.ipify.org`, `api6.ipify.org`), private/reserved IP SSRF blocking, and a DNS/port quick reference.
  - **Subnet / CIDR** (`/cidr/`): IPv4 CIDR subnet calculator outputting network/broadcast addresses, netmask, wildcard mask, usable host ranges, binary bitmasks, subnet splitting, and an IPv4 / RFC 1918 cheatsheet.
- **Code & Data**
  - **Unix Timestamp Converter** (`/ts/`): Epoch converter with automatic seconds/milliseconds/microseconds/nanoseconds unit detection, live ticking clock, accessible custom calendar date-time picker, and explicit IANA timezone display.
  - **Regex Tester** (`/regex/`): Live regular-expression tester with highlighted matches, capture-group breakdown, flag toggles (including mutually exclusive `u` and unicode-sets `v`), nested-quantifier ReDoS detection, syntax error reporting, and regex syntax cheatsheet.
  - **Text Diff Checker** (`/diff/`): LCS line-based diff engine supporting unified and side-by-side comparison, insertion/deletion stats, input swap, and 5 MB drag-and-drop file loading on both panes.
  - **Code Screenshot** (`/codeshot/`): Zero-dependency HTML5 Canvas code-to-PNG exporter featuring Midnight/Paper themes, window chrome, right-aligned line numbers, per-language syntax highlighting, aspect ratio presets (Auto, 16:9, 1:1, 4:3), and crisp 2x retina output.
  - **UUID Generator** (`/uuid/`): Bulk generator for RFC 9562 random UUIDv4 and monotonic 48-bit millisecond UUIDv7 identifiers with clock-regression guard, hyphen/uppercase formatting toggles, and live reformatting.
- **Formatters & Validators**
  - **JSON Parser** (`/json/`): JSON formatter, minifier, syntax validator with error position diagnostics, syntax-highlighted view, collapsible tree inspector with key/path filtering, and 5 MB file drag-and-drop support.
- **DevOps & SysAdmin**
  - **Crontab Generator** (`/crontab/`): Interactive 5-field cron builder, expression validator (including step syntax and DOM/DOW semantics), human-readable schedule explainer, and upcoming execution predictor.
  - **Chmod Calculator** (`/chmod/`): Interactive 9-bit and special-bit (`setuid`, `setgid`, `sticky`) Linux permissions matrix with bidirectional octal and symbolic (`rwxr-xr-x`) conversion plus `chmod` command builder.

#### Privacy, Security & Architecture

- **Zero-Dependency Vanilla Architecture**: Built purely with Vanilla ES Modules (`31` modules under `js/` plus `sw.js`), semantic HTML5, and modular CSS3 custom design tokens — zero npm runtime packages and zero build step.
- **Strict Content Security Policy**: Three-way synced CSP (`HTML meta`, Apache `.htaccess`, and Cloudflare/Netlify `_headers`) locking scripts, styles, workers, fonts, and manifests to `'self'`, forbidding `unsafe-inline`, blocking frames (`frame-ancestors 'none'` + synchronous frame-bust in `js/core/init.js`), and isolating `connect-src` to `'self'` on 22 of 23 pages (with only the documented lookup providers allowed on `/ipdns/`).
- **Zero URL-Hash State Leakage & XSS Hygiene**: Tool inputs and outputs stay strictly in memory and DOM (`textContent` / `createTextNode` / `escapeHtml`), never entering URL fragments or history.
- **Policy & Disclosure Pages**: Standalone `/privacy/`, `/terms/`, `/contact/`, and `/disclaimer/` pages plus RFC 9116 `/.well-known/security.txt`.

#### UX, Accessibility, PWA & SEO

- **Themes & Navigation**: Dark and light themes with View Transitions and zero-FOUC pre-hydration (`js/core/init.js`), responsive mobile drawer navigation, injected `BreadcrumbList` navigation, accessible custom dropdowns (`.csel`), and numeric input steppers.
- **Keyboard-First Productivity**: `Ctrl+K` / `Cmd+K` quick switcher with opt-in local pinned tools (`naab_pinned`) and recent tools (`naab_recent`), `Ctrl+Enter` primary execution across interactive tools, focus movement to results, live `chars · size` counters, example presets, in-memory 8-second Undo after destructive clears, and native Web Share + fallback menu.
- **Offline PWA Support**: Cache-first offline Service Worker (`sw.js`, precaching `64` app-shell entries / `63` unique files), `beforeinstallprompt` install button handling, and bundled SVG/PNG/maskable/Apple touch icons via `assets/manifest.webmanifest`.
- **WCAG 2.2 AA Accessibility**: Skip links, ARIA live announcements, unique landmarks/headings, focus management, visible focus indicators, and contrast-verified color tokens.
- **Search Engine & Social Metadata**: Canonical URLs, Open Graph / X social cards (`assets/og-image.png`), JSON-LD structured data (`WebSite`, `WebApplication`, `ItemList`, `FAQPage`, `BreadcrumbList`), XML `sitemap.xml`, `robots.txt`, and branded `404.html`.

#### Licensing, Governance & Verification Tooling

- **Open-Source Licensing & Provenance**: Released under GNU `AGPL-3.0-only` with statutory Section 7 terms (`LICENSE`, `LEGAL/` policy suite), Developer Certificate of Origin (`CONTRIBUTING.md`, `Signed-off-by:`), and proprietary brand asset terms (`LEGAL/ASSET-LICENSING.md`).
- **Automated Verification & Release Engineering**: Zero-dependency scripts (`validate.py`, `compliance-check.py`, `behavioral-tests.mjs`, `init-smoke.mjs`, `e2e-smoke.mjs` over real Chrome CDP + `axe-core`, `bump-sitemap.cjs`, `precache-budget.mjs`, `release.mjs`, `verify-deploy.mjs`, `check-providers.mjs`) and GitHub Actions CI, compliance, security scanning, and deployment verification workflows.
