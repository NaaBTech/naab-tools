# Manual cross-browser checklist

The automated gates (`.github/workflows/ci.yml`, `node scripts/release.mjs`) drive a
single engine: system Chrome over CDP. Firefox and Safari cannot be driven without
adding a dependency, which the project policy forbids — so this list is the coverage
for those two engines. Run it before a release that touches `css/` or `js/core/`.

Order matters: Chrome first (cheap sanity that the build is not broken), then
Firefox, then Safari (desktop) and, if the PWA surface changed, iOS Safari.

## What CI verifies vs what this list covers

CI drives Chrome over CDP on every push/PR. The following is **verified
automatically**, not assumed: page loads and console cleanliness on home, all
17 tools and the 4 legal pages; axe-core WCAG 2.0/2.1/2.2 A+AA on 68 audits
per run (both themes pinned explicitly, plus reduced motion); keyboard focus
visibility and skip-link order; custom-select combobox semantics; Ctrl+K
search; date/time-picker calendar navigation; share-menu roving focus; JSON
tree keyboard toggling; drawer focus trap; toast announcements reaching the
`#srStatus` live-region mirror; service worker registration, offline operation
of every one of the 17 tools, stale-cache purge, and the precache hard budget;
copy fallbacks under `http://127.0.0.1`.

**Forced colors is verified in Chrome emulation only** (`forced-colors:
active` over CDP): selected options/days and keyboard focus keep visible
outlines. A real Windows High Contrast session is still manual (below).

For **Firefox and Safari the items below are assumptions with documented
fallbacks**, not verified behavior. Engine-specific assumptions worth
double-checking by hand:

| Assumption | Fallback if missing | Verify |
| --- | --- | --- |
| `dvh` units | `100vh` fallback in the same declaration | Hero/sidebar height on mobile |
| `:has()` | layout drops to sequential flow | FAQ card position at ≥1024px |
| `interpolate-size` | FAQ toggles instantly | FAQ animation |
| View Transitions | scoped CSS theme transition | Theme toggle |
| `inert` | `aria-hidden` + manual tab-order removal | Drawer background |
| Clipboard API | feature-detected message ("Copy failed") | Copy button on plain http |
| `crypto.subtle` | guarded, tool shows an error instead of crashing | Hash/AES tools |
| Web Worker | main-thread fallback | 1 MB hash input responsiveness |
| `:focus-visible` | native outline shows (selector never removed) | Tab through a page |
| Service worker | app works online-only | Offline reload |

axe runs in Chrome only; Firefox/Safari accessibility is covered by the manual
keyboard + screen-reader pass in `docs/A11Y.md`.

## How to run

```bash
python -m http.server --bind 127.0.0.1 8123  # any static server; loopback counts as a secure context
# then open http://127.0.0.1:8123 in each browser
```

Check the same short path in every engine: **home → one tool (Hash) → mobile width →
theme toggle → reload**.

## Layout and CSS features

| Check | Expected | Known acceptable degradation |
| --- | --- | --- |
| Home hero fills the viewport (`min-height: 100dvh` + `100vh` fallback) | Hero centered, no clipped button | On engines without `dvh` the fallback keeps `100vh`, which is slightly taller than the visible area on mobile |
| Sticky sidebar height (`calc(100dvh - 68px)`) | Sidebar scrolls independently of the content | `100vh` fallback: the last menu item needs a small scroll on iOS |
| Breadcrumb + FAQ grid at ≥1024px (`:has(> .breadcrumbs)`) | FAQ card sits in the second row, aligned with the tool panel | Without `:has()` support the FAQ simply flows below — layout is still readable |
| FAQ expand/collapse animation (`interpolate-size`, `content-visibility`) | Smooth height animation | Instant toggle (no animation) |
| Mobile drawer at <900px | Slides in, overlay dims the page, body scroll locked | — |
| Footer columns at <1100px | Two columns | — |

## Keyboard and assistive tech

| Check | Expected |
| --- | --- |
| `Ctrl+K` opens search, `Escape` closes the list, second `Escape` clears the query | Focus never escapes to the page behind |
| Search: `↓`/`↑` move the highlight, `Enter` opens the highlighted tool | `aria-activedescendant` follows the highlight (inspect in devtools) |
| Search with an empty query | Pinned and Recent groups appear; opening a tool records it in Recent; both lists stay local (`naab_pinned`, `naab_recent`) |
| `Ctrl+Enter` in Hash, AES, JSON, Diff or JWT | Runs the primary action; it does not start a duplicate run while busy |
| Clear then Undo (Hash, AES, JSON, Diff, JWT) | Eight-second in-memory Undo bar; it restores only valid state, never a stale spinner or `computing...` rows |
| Any `.csel` dropdown: `Enter`/`Space`/`↓` opens, arrows move, `Home`/`End` jump, typing a letter jumps to that option, `Escape` closes and returns focus | Only one dropdown reports `aria-expanded="true"` at a time |
| Mobile drawer: `Tab`/`Shift+Tab` wrap inside the drawer, `Escape` closes and returns focus to the hamburger | Focus is never behind the overlay; drawer is announced as a dialog |
| Date/time picker: `Enter`/`Space` opens, arrows/`Home`/`End` move the day, `Enter`/`Space` selects, `Escape` closes | Focus returns to the picker trigger; selected day is visibly marked |
| Share button: `Enter` opens the fallback menu (when no native share sheet), `↑`/`↓` move, `Escape` closes | Focus returns to the share button; menu is announced as a menu |
| JSON tree: focus a container row, `Enter`/`Space` collapses/expands it | `aria-expanded` follows the state; leaf values are not tab stops |
| Theme toggle survives a reload | `localStorage` value wins over the system preference |

## Forced colors / Windows High Contrast

Chrome CDP emulation is automated; run this section in a **real Windows High
Contrast theme** before shipping forced-colors CSS changes. Emulation does not
cover OS color mapping or `forced-color-adjust` quirks.

| Check | Expected |
| --- | --- |
| Text, headings, labels under any High Contrast theme | Readable against Canvas; no invisible text |
| Focus a button, link, select trigger, sidebar item with `Tab` | A 2px Highlight outline is visible (box-shadow rings are expected to disappear) |
| Open a custom select and arrow through options | Focused and selected options keep a visible outline; the checkmark is not the only cue |
| Pick a date, close and reopen the picker | The selected day keeps a visible outline; today still has a border; other-month days are GrayText |
| Switch and checkbox | Track, thumb and checked state remain distinguishable |
| SVG icons (carets, hamburger, copy/share) | Remain visible via CanvasText/currentColor |
| Disabled control | Reads as disabled (GrayText/disabled styling), not as normal |
| Menus/panels/badges | Borders remain visible against Canvas |
| Keyboard-only pass | Every interaction above still works with the OS theme active |

## Live deployment verification

`.github/workflows/deploy-verify.yml` runs `scripts/verify-deploy.mjs` manually
(workflow dispatch, `origin` input) or on a successful `deployment_status` for
a production/GitHub Pages environment. It checks deployed bytes against the
repository, content types, SW version, canonical origin, sitemap/robots/
security.txt, headers and 404 behavior. Exit 2 (DNS/connection only) is shown
as a warning, not a deployment defect; exit 1 is a real mismatch — including
TLS certificate/configuration errors (expired/untrusted cert), which are
deployment defects, never network-inconclusive. It needs no
secrets. Repository/environment variable `DEPLOY_ORIGIN` overrides the default
origin.

## Tool behavior that touches browser APIs

| Check | Expected |
| --- | --- |
| **Copy** buttons (any tool) | Works on `https` and `http://127.0.0.1`; on plain `http` the button shows "Copy failed" instead of throwing |
| **Hash** tool with a 1 MB input | Progress/spinner appears, tab stays responsive (worker-based) |
| **Code Screenshot**: generate a PNG | Canvas renders and the image copies/downloads; Safari needs a real user gesture. Editing code or options disables image actions until the debounced re-render completes |
| **Load example** (Encoder, Hash, AES, JSON, Diff, JWT, Regex, Timestamp) | Fills inputs only; no result is generated until the explicit action (Timestamp converts after the next edit) |
| **Text Diff** side-by-side at mobile width | A/B labels stay visible; rows stack without horizontal scrolling |
| **JSON tree** filter + Expand/Collapse all | Matching rows and their ancestors remain visible; clearing the filter restores the full tree |
| **Undo** bar after Clear on a long/mobile page | Stays above the footer and scroll-to-top control; restoring leaves Copy valid only for real results |
| **Timestamp** picker | Custom calendar/time picker opens, arrows move the day, Enter picks it; no locale crash |
| **IP/DNS** lookup (needs network) | 8 DNS record rows resolve across Cloudflare, Google and DNS.SB (or HackerTarget fallback); a hostile/filtered network shows the fallback message, never a blank table |
| **File input** (if the tool has one) | Drag-and-drop and the picker both work |

## PWA / service worker

| Check | Expected |
| --- | --- |
| Chrome/Edge: install button appears | Before `beforeinstallprompt` fires it stays hidden — that is correct |
| Firefox: reload with devtools → Application → Service Workers → "Offline" | Page still renders from the precached shell |
| All 17 tool routes while offline | Each page opens (precached), not the fallback shell; every local tool executes one real operation offline (see the offline E2E block) |
| Safari: reload offline | Shell renders (Safari 11.1+); the install button never appears on iOS — expected |
| Deploy a new `SW_VERSION` | After one reload the old `naab-*` cache is gone (Application → Cache Storage) |

## Print and zoom

| Check | Expected |
| --- | --- |
| `Ctrl+P` on a tool page | Chrome/sidebar/buttons hidden, tool output and FAQ printed in black on white |
| 200% zoom | No horizontal scrolling on the home page or a tool page |
| `prefers-reduced-motion: reduce` | Drawer/search/FAQ transitions become instant |

## Recording the result

Note the engine + version and any deviation in the release PR description, e.g.
`Safari 18.2 — FAQ animation absent (expected), drawer focus OK`. If a check fails,
fix the cause; do not add an engine-specific hack without a comment explaining which
engine and why.
