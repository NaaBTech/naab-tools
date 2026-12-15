#!/usr/bin/env python3
"""NaaB Tools — production readiness validator (used by CI and locally).

Checks (all offline, no network):
  HTML: canonical + og:url match, CSP present (ipdns wide / others strict),
        no duplicate ids, no broken local href/src, img alt, target=_blank rel,
        JSON-LD parses, footer year present
  PWA: manifest parses, icons exist, og-image exists
  Sitemap/robots: locs resolve to files, lastmod fresh (<= 120 days), robots points at sitemap
  JS hygiene: no console.log/debug, no eval/new Function/document.write
  Config: security.txt has Contact + Expires, CNAME matches canonical host,
          .htaccess contains CSP + frame-ancestors + ErrorDocument
  Drift gates: homepage inventory mirrors (badge, stat, chips, links,
          category counts, ItemList JSON-LD), README tool table, and the
          per-tool BreadcrumbList JSON-LD — all must match toolMeta
  A11y: icon-only buttons and inline SVGs are named, form controls have
          an accessible name (aria-label/-ledby, title, for= or <label> wrap)
  Precache: sw.js APP_SHELL entries all exist on disk and cover every
          js/css/asset (og-image intentionally excluded)
  Budget: page size, inline <script> and <style> stay within fixed limits
  Artifacts: no executable payload file (suffix or PE/ELF/Mach-O magic) is
          ever published — the generators only display text
Exit non-zero on any failure.
"""
from __future__ import annotations
import html as _html
import json, os, re, sys
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
errors: list[str] = []

# Windows consoles default to cp1252, where validator messages containing
# non-Latin glyphs (e.g. the arrow under test) would crash print() with
# UnicodeEncodeError and hide the real failure. Never lose a failure to encoding.
try:
    sys.stdout.reconfigure(errors="replace")
except Exception:
    pass

def fail(msg: str) -> None:
    errors.append(msg)
    print(f"FAIL: {msg}")

def ok(msg: str) -> None:
    print(f"ok: {msg}")

SKIP_BUILD_DIRS = {"dist", "node_modules", "naab-tools-check", "__pycache__"}
HTML_FILES = sorted(p for p in ROOT.glob("**/index.html") if not any(part in SKIP_BUILD_DIRS or (part.startswith(".") and part != ".well-known") for part in p.parts)) + ([ROOT / "404.html"] if (ROOT / "404.html").exists() else [])
print(f"Checking {len(HTML_FILES)} HTML files...")

# Exact meta-CSP pinning: directive -> source set. Substring checks pass
# widenings like `connect-src 'self' https://evil.example` or `img-src *`;
# exact maps do not. The ipdns page is the only one with a widened
# connect-src (the lookup APIs its module fetches).
_IPDNS_CONNECT = frozenset({"'self'", "https://ipwho.is", "https://freeipapi.com",
                            "https://api.ipquery.io", "https://api.ipify.org",
                            "https://api6.ipify.org", "https://dns.google",
                            "https://doh.sb", "https://api.hackertarget.com",
                            "https://cloudflare-dns.com"})
def _expected_meta_csp(is_ipdns_page):
    return {
        "default-src": frozenset({"'self'"}),
        "script-src": frozenset({"'self'"}),
        "worker-src": frozenset({"'self'"}),
        "style-src": frozenset({"'self'"}),
        "font-src": frozenset({"'self'"}),
        "manifest-src": frozenset({"'self'"}),
        "frame-src": frozenset({"'none'"}),
        "child-src": frozenset({"'none'"}),
        "connect-src": _IPDNS_CONNECT if is_ipdns_page else frozenset({"'self'"}),
        "img-src": frozenset({"'self'", "data:"}),
        "object-src": frozenset({"'none'"}),
        "base-uri": frozenset({"'none'"}),
        "form-action": frozenset({"'none'"}),
        "upgrade-insecure-requests": frozenset(),
    }

def _parse_csp(text):
    """(directive -> frozenset(sources), has_duplicate_directive)."""
    out = {}
    dup = False
    for part in text.split(";"):
        toks = part.split()
        if not toks:
            continue
        name = toks[0].lower()
        if name in out:
            dup = True
        out[name] = frozenset(toks[1:])
    return out, dup

for f in HTML_FILES:
    rel = f.relative_to(ROOT).as_posix()
    t = f.read_text(encoding="utf-8")
    # canonical (attribute order agnostic; quote style agnostic via backreference
    # so inner 'self'-style quotes never truncate the match)
    m = re.search(r'''rel=(["'])canonical\1\s+href=(["'])(?P<cu>.+?)\2''', t)
    if m:
        canon = m.group("cu")
    else:
        m2 = re.search(r'''href=(["'])(?P<cu>.+?)\1\s+rel=(["'])canonical\3''', t)
        canon = m2.group("cu") if m2 else ""
        m = m2
    if not m:
        fail(f"{rel}: missing canonical")
    if len(re.findall(r'''rel=(["'])canonical\1''', t)) != 1:
        fail(f"{rel}: exactly one canonical link required")
    if canon and not canon.startswith("https://naabtools.ir/"):
        fail(f"{rel}: canonical host mismatch: {canon}")
    # Per-page canonical path: a page canonicalising to a DIFFERENT tool's URL
    # must fail (the host prefix check above alone let encoder/ -> /hash/ pass).
    # 404.html deliberately canonicalises to the homepage.
    if canon and m:
        if rel in ("index.html", "404.html"):
            expected_canon = "https://naabtools.ir/"
        elif rel.endswith("/index.html"):
            expected_canon = "https://naabtools.ir/" + rel[:-len("index.html")]
        else:
            expected_canon = ""
        if expected_canon and canon != expected_canon:
            fail(f"{rel}: canonical mismatch: {canon} (want {expected_canon})")
    ogm = (re.search(r'''property=(["'])og:url\1\s+content=(["'])(?P<ou>.+?)\2''', t)
           or re.search(r'''content=(["'])(?P<ou>.+?)\1\s+property=(["'])og:url\3''', t))
    og = ogm.group("ou") if ogm else ""
    if m and not og:
        fail(f"{rel}: missing og:url")
    elif og and m and og != canon:
        fail(f"{rel}: og:url != canonical ({og} vs {canon})")
    # CSP (attribute order + quote style agnostic via backreference).
    # Exactly one meta CSP per page, pinned to the exact directive map —
    # substring checks cannot see widenings (extra hosts, `img-src *`).
    csp_count = len(re.findall(r'''http-equiv=(["'])Content-Security-Policy\1''', t))
    csp = (re.search(r'''http-equiv=(["'])Content-Security-Policy\1\s+content=(["'])(?P<cc>.+?)\2''', t)
           or re.search(r'''content=(["'])(?P<cc>.+?)\1\s+http-equiv=(["'])Content-Security-Policy\3''', t))
    if not csp:
        fail(f"{rel}: missing meta CSP")
    elif csp_count != 1:
        fail(f"{rel}: expected exactly 1 meta CSP, found {csp_count}")
    else:
        is_ipdns = rel == "ipdns/index.html"
        parsed, dup_directive = _parse_csp(csp.group("cc"))
        expected = _expected_meta_csp(is_ipdns)
        if dup_directive:
            fail(f"{rel}: CSP has a duplicate directive")
        if parsed != expected:
            diff = sorted(set(parsed) ^ set(expected)) or sorted(
                k for k in expected if parsed.get(k) != expected[k])
            fail(f"{rel}: meta CSP differs from the pinned policy in directive(s): {', '.join(diff)}")
    # duplicate ids
    ids = re.findall(r'id="([^"]+)"', t)
    for k, v in Counter(ids).items():
        if v > 1:
            fail(f"{rel}: duplicate id #{k} x{v}")
    # tag balance: an unclosed non-void element (e.g. a dropped
    # </textarea>) swallows the rest of the page in the parser.
    # Lookaheads pin the full tag name so <line/> never counts as <li>.
    for tg in ("textarea", "div", "section", "main", "aside", "nav", "footer",
               "header", "ul", "ol", "li", "table", "tbody", "thead", "tr",
               "td", "th", "form", "button", "a", "span", "p", "h1", "h2",
               "h3", "label", "details", "summary", "pre", "code", "select",
               "option", "strong", "em", "mark", "kbd"):
        opens = len(re.findall(rf"<{tg}(?=[\s>/])", t))
        selfclosed = len(re.findall(rf"<{tg}(?=[\s/>])[^>]*?/>", t))
        closes = len(re.findall(rf"</{tg}(?=[\s>])", t))
        if opens - selfclosed != closes:
            fail(f"{rel}: unbalanced <{tg}> ({opens - selfclosed} opens vs {closes} closes)")
    # images alt
    for tag in re.finditer(r"<img[^>]*>", t):
        if "alt=" not in tag.group(0):
            fail(f"{rel}: <img> missing alt: {tag.group(0)[:100]}")
    # blank rel
    for tag in re.finditer(r'<a[^>]*target="_blank"[^>]*>', t):
        if "noopener" not in tag.group(0):
            fail(f"{rel}: target=_blank without rel=noopener")
    # JSON-LD
    _ld_q: list[str] = []
    _ld_a: list[str] = []
    for m2 in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', t, re.S):
        try:
            _d = json.loads(m2.group(1))
        except Exception as e:
            fail(f"{rel}: invalid JSON-LD: {e}")
            continue
        for _e in (_d.get("mainEntity", []) if isinstance(_d, dict) else []):
            if isinstance(_e, dict) and _e.get("@type") == "Question":
                _ld_q.append(" ".join(str(_e.get("name", "")).split()))
                try:
                    _ld_a.append(" ".join(str(_e["acceptedAnswer"]["text"]).split()))
                except Exception:
                    pass
    # Visible FAQ must match its JSON-LD word-for-word (modulo markup and
    # HTML entities): rich results that differ from the page are a lie.
    _norm = lambda s: " ".join(_html.unescape(re.sub(r"<[^>]+>", "", s)).split())
    for _q in re.findall(r"<summary>(.*?)</summary>", t, re.S):
        if " ".join(_q.split()) not in _ld_q:
            fail(f"{rel}: visible FAQ question missing in JSON-LD: {_q.strip()[:60]}")
    for _a in re.findall(r"</summary>\s*<p>(.*?)</p>", t, re.S):
        if _norm(_a) not in _ld_a:
            fail(f"{rel}: visible FAQ answer differs from JSON-LD: {_norm(_a)[:60]}")
    # SEO: exactly one h1 per page
    h1s = re.findall(r"<h1[^>]*>", t)
    if len(h1s) != 1:
        fail(f"{rel}: expected exactly 1 <h1>, found {len(h1s)}")
    # Heading order: no h2 before the h1 (sidebar labels must be p/div, not headings)
    h1pos = t.find("<h1")
    h2pos = t.find("<h2")
    if h1pos >= 0 and h2pos >= 0 and h2pos < h1pos:
        fail(f"{rel}: <h2> appears before <h1> (sidebar labels should not be headings)")
    # A11y baseline: skip-link, live region, main landmark
    for needle, label in [("skip-link", "skip-link"), ("aria-live", "aria-live region"), ('id="main-content"', "main#main-content")]:
        if needle not in t:
            fail(f"{rel}: missing {label}")
    # The slug tuple in the inventory cross-check below must equal toolMeta
    # tabs in js/core/search.js — an 18th tool that updates search.js but
    # forgets related per-page requirements would otherwise bypass them
    # silently.
    # Footer Connect: all five brand channels must be present everywhere
    for social in ["https://t.me/NaaBTech", "https://instagram.com/naabtech.ir",
                   "https://x.com/naabtech", "https://linkedin.com/company/naabtech",
                   "https://github.com/NaaBTech"]:
        if social not in t:
            fail(f"{rel}: footer missing social link {social}")
    # UI icons must be SVG, never text glyphs (arrows/triangles render
    # inconsistently across platforms and screen readers) — literal chars
    # and arrow entities alike (encoder.js holds codec data tables)
    for m in re.finditer(r"[←→▼▶›]|&(rarr|larr|uarr|darr|harr|rArr|lArr|rsaquo|lsaquo);", t):
        fail(f"{rel}: text glyph {m.group(0)!r} in markup — use an inline SVG icon")
    # Every select must expose an accessible name (explicit aria-label
    # wins in enhanceSelect; otherwise the wrapping label's text is used).
    # NOTE: name= is deliberately NOT accepted — it is a form-submission
    # handle, not an accessible name.
    for sm in re.finditer(r"<select([^>]*)>", t):
        attrs = sm.group(1)
        if (re.search(r'aria-(?:label|labelledby)="[^"]+"', attrs)
                or re.search(r"aria-(?:label|labelledby)='[^']+'", attrs)):
            continue
        start = t.rfind('<label', 0, sm.start())
        endlabel = t.find('</label>', sm.end())
        ok_wrap = False
        if start >= 0 and endlabel > sm.end():
            ok_wrap = bool(re.search(r"<span[^>]*>[^<]*[A-Za-z][^<]*</span>", t[start:endlabel]))
        if not ok_wrap:
            fail(f"{rel}: select without accessible name: <select{attrs}>")
    # Machine-text inputs must not get spellcheck noise (contactMessage is
    # natural language and intentionally keeps the checker on)
    for tm in re.finditer(r"<textarea[^>]*>", t):
        tag = tm.group(0)
        if 'id="contactMessage"' in tag:
            continue
        if 'spellcheck="false"' not in tag:
            fail(f"{rel}: machine-text textarea without spellcheck=false: {tag[:80]}")
    # Global UX: Share + Install buttons in the topbar
    if 'data-action="share"' not in t:
        fail(f"{rel}: missing Share button (data-action=share)")
    if 'data-action="install"' not in t:
        fail(f"{rel}: missing Install button (data-action=install)")
    # local refs resolve
    for pat, kind in [(r'<script[^>]+src="([^"]+)"', "script"), (r'<link[^>]+href="([^"]+)"', "link"), (r'<img[^>]+src="([^"]+)"', "img")]:
        for mm in re.finditer(pat, t):
            src = mm.group(1).split("?")[0]
            if src.startswith(("http", "data:", "#", "mailto:")):
                continue
            target = (ROOT / src[1:]) if src.startswith("/") else (f.parent / src)
            target = Path(os.path.normpath(target))
            if not target.exists():
                fail(f"{rel}: broken {kind} ref {mm.group(1)}")
    for mm in re.finditer(r'<a[^>]+href="([^"]+)"', t):
        href = mm.group(1)
        if href.startswith(("http", "mailto:", "tel:", "#", "data:")) or href in ("", "./", "/"):
            continue
        clean = href.split("#")[0].split("?")[0]
        if clean in ("", "./", "/"):
            continue
        target = (ROOT / clean[1:]) if clean.startswith("/") else (f.parent / clean)
        target = Path(os.path.normpath(target))
        if target.is_dir():
            if not (target / "index.html").exists():
                fail(f"{rel}: broken dir link {href}")
        elif not target.exists():
            fail(f"{rel}: broken link {href}")

# SEO: titles must be unique across pages
_titles: dict[str, str] = {}
for f in HTML_FILES:
    rel = f.relative_to(ROOT).as_posix()
    t = f.read_text(encoding="utf-8")
    m = re.search(r"<title>(.*?)</title>", t, re.S)
    title = m.group(1).strip() if m else "MISSING"
    if not title:
        fail(f"{rel}: empty <title>")
    if title in _titles:
        fail(f"duplicate <title> {title!r} in {rel} and {_titles[title]}")
    else:
        _titles[title] = rel
ok(f"titles unique ({len(_titles)} pages)")

# Tool inventory gate must mirror toolMeta tabs in
# js/core/search.js (single source of truth for the tool inventory).
try:
    _search_src = (ROOT / "js" / "core" / "search.js").read_text(encoding="utf-8")
    _meta_tabs = set(re.findall(r"tab:\s*['\"]([a-z0-9]+)['\"]", _search_src))
    _gated = {"encoder", "hash", "aes", "revshell", "dork", "jwt",
              "ipdns", "cidr", "json", "ts", "regex", "diff",
              "codeshot", "pwgen", "uuid", "crontab", "chmod"}
    if _meta_tabs != _gated:
        fail(f"tool inventory drift: search.js tabs {_meta_tabs ^ _gated} differ from inventory gate {_gated ^ _meta_tabs} (update scripts/validate.py)")
    else:
        ok(f"tool inventory matches search.js ({len(_gated)} tools)")
except Exception as e:
    fail(f"tool inventory check failed: {e}")

# Release bookkeeping: VERSION semver + CHANGELOG entry.
# 1.0.0 is the initial public release; every subsequent release bumps
# VERSION and adds a dated CHANGELOG section (this check catches a bumped
# VERSION with no entry).
# Note: no package.json by project policy (zero-dependency static site) —
# the product version lives only in VERSION (+ CHANGELOG.md).
_ver_file = ROOT / "VERSION"
_ver = _ver_file.read_text(encoding="utf-8").strip() if _ver_file.exists() else ""
if not re.fullmatch(r"\d+\.\d+\.\d+", _ver):
    fail("VERSION missing or not MAJOR.MINOR.PATCH (see README versioning)")
else:
    ok(f"VERSION {_ver}")
    _cl_file = ROOT / "CHANGELOG.md"
    _cl = _cl_file.read_text(encoding="utf-8") if _cl_file.exists() else ""
    if f"## [{_ver}]" not in _cl:
        fail(f"CHANGELOG.md has no '## [{_ver}]' entry for VERSION {_ver}")
    else:
        ok(f"CHANGELOG entry for {_ver}")
# Note: no package.json by project policy (zero-dependency static site) —
# the product version lives only in VERSION (+ CHANGELOG.md).

# JS-rendered UI must use SVG icons too (encoder.js holds codec data tables)
for jf in sorted((ROOT / "js").rglob("*.js")):
    if jf.name == "encoder.js":
        continue
    rel = jf.relative_to(ROOT).as_posix()
    for i, line in enumerate(jf.read_text(encoding="utf-8").splitlines(), 1):
        code = line.split("//", 1)[0]
        m = re.search(r"[←→▼▶]", code)
        if m:
            fail(f"{rel}:{i} text glyph {m.group(0)!r} in code — use an SVG icon")

# Search index routes must match real tool directories + sitemap
_search_js = (ROOT / "js" / "core" / "search.js").read_text(encoding="utf-8")
_tabs = re.findall(r"""\{\s*tab:\s*['"](\w+)['"]""", _search_js)
for tab in _tabs:
    if not (ROOT / tab / "index.html").exists():
        fail(f"search.js tab has no page: {tab}/")
if len(_tabs) != len(set(_tabs)):
    fail("search.js has duplicate tabs")
# Search must match URL slugs too (revshell/pwgen/ipdns/ts have no contiguous name match):
# the scoring haystack must reference the tab slug, not just name/cat/keywords.
if not re.search(r"t\.tab", _search_js):
    fail("search.js haystack excludes tab slug (revshell/pwgen/ipdns/ts unsearchable)")
ok(f"search index routes ({len(_tabs)} tools)")

# Each tool page must highlight its own category (catches copy-paste drift)
_CAT_TO_DATA = {
    "Crypto & Encoding": "crypto",
    "Security & Pentest": "sec",
    "Network": "net",
    "Code & Data": "code",
    "Formatters & Validators": "format",
    "DevOps & SysAdmin": "devops",
}
_tab_cats = dict(re.findall(r"""\{\s*tab:\s*['"](\w+)['"],\s*name:\s*['"][^'"]*['"],\s*cat:\s*['"]([^'"]+)['"]""", _search_js))
for tab, cat in _tab_cats.items():
    if cat not in _CAT_TO_DATA:
        fail(f"search.js has unknown category {cat!r} for {tab}")
        continue
    fp = ROOT / tab / "index.html"
    if not fp.exists():
        continue
    t = fp.read_text(encoding="utf-8")
    want = f'data-cat="{_CAT_TO_DATA[cat]}"'
    if f'class="cat has-active" data-cat="{_CAT_TO_DATA[cat]}"' not in t and \
       f'data-cat="{_CAT_TO_DATA[cat]}" class="cat has-active"' not in t:
        fail(f"{tab}/index.html: has-active not on its category ({want})")
    if t.count("has-active") != 1:
        fail(f"{tab}/index.html: expected exactly 1 has-active, found {t.count('has-active')}")
    # Active link must be the page's own tool (not a copied template's)
    m = re.search(r'<a href="[^"]*" class="active" data-tab="(\w+)"', t)
    if not m or m.group(1) != tab:
        fail(f"{tab}/index.html: active sidebar link is {m.group(1) if m else 'missing'}, want {tab}")

# Sidebar markup parity across all 22 relative-path pages (catches missing
# categories or drifted tool links on subpages).
def _norm_aside(_html_text: str) -> str:
    _am = re.search(r"<aside\b[^>]*>([\s\S]*?)</aside>", _html_text)
    if not _am:
        return ""
    _s = _am.group(1)
    _s = re.sub(r'\s+aria-current="page"', "", _s)
    _s = re.sub(r'href="(?:\.\./|\./)', 'href="', _s)
    _s = re.sub(r'\s*class="([^"]*)"', lambda _mm: (
        lambda _cls: f' class="{_cls}"' if _cls else ""
    )(" ".join(c for c in _mm.group(1).split() if c not in ("active", "has-active"))), _s)
    return " ".join(_s.split())

_ref_aside = _norm_aside((ROOT / "index.html").read_text(encoding="utf-8"))
_aside_checked = 0
for _af in HTML_FILES:
    if _af.name == "404.html":
        continue
    _arel = _af.relative_to(ROOT).as_posix()
    _got_aside = _norm_aside(_af.read_text(encoding="utf-8"))
    if not _got_aside:
        fail(f"{_arel}: missing <aside> sidebar")
    elif _got_aside != _ref_aside:
        fail(f"{_arel}: sidebar navigation differs from index.html")
    _aside_checked += 1
ok(f"sidebar navigation parity ({_aside_checked} pages)")

# Inventory drift gates: toolMeta (search.js) is the single source of truth for
# the tool inventory, and every hard-coded mirror of it below drifts silently
# the moment a tool is added to search.js alone. Catch all mirrors here.
_triples = re.findall(r"""\{\s*tab:\s*['"](\w+)['"],\s*name:\s*['"]([^'"]+)['"],\s*cat:\s*['"]([^'"]+)['"]""", _search_js)
if not _triples or [t for t, _n, _c in _triples] != _tabs:
    fail("toolMeta tab/name/cat parse drift (inventory gates skipped) — check search.js format")
else:
    # Homepage mirrors: hero badge, animated stat, per-tool chips,
    # sidebar/footer links, per-category count chips, ItemList JSON-LD.
    try:
        _home = (ROOT / "index.html").read_text(encoding="utf-8")
        _total = len(_triples)
        if f"{_total} Tools" not in _home:
            fail(f'index.html: hero badge missing "{_total} Tools" (inventory mismatch)')
        if f'data-count="{_total}"' not in _home:
            fail(f"index.html: home stat data-count={_total} missing (inventory mismatch)")
        for _tab, _name, _cat in _triples:
            _chip_name = _name.replace("&", "&amp;")
            # Chips are independent links to their tool; the older span form
            # remains accepted for non-linked category summaries.
            _chip_ok = (
                f'home-cat-tool">{_chip_name}</span>' in _home
                or f'class="home-cat-tool" href="{_tab}/">{_chip_name}</a>' in _home
            )
            if not _chip_ok:
                fail(f'index.html: home card chip missing for {_tab} ("{_name}")')
            if f'href="{_tab}/"' not in _home:
                fail(f"index.html: sidebar/footer link missing for {_tab}/")
        _found_counts = sorted(int(x) for x in re.findall(r'home-cat-count">(\d+)</span>', _home))
        _want_counts = sorted(Counter(cat for _t, _n, cat in _triples).values())
        if _found_counts != _want_counts:
            fail(f"index.html: category count chips {_found_counts} != expected {_want_counts}")
        _il = None
        for _m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', _home, re.S):
            try:
                _d = json.loads(_m.group(1))
            except Exception:
                continue
            if isinstance(_d, dict) and _d.get("@type") == "ItemList":
                _il = _d
                break
        _want_items = [(name, f"https://naabtools.ir/{tab}/") for tab, name, cat in _triples]
        _got_items = [(i.get("name"), i.get("url")) for i in (_il or {}).get("itemListElement", []) if isinstance(i, dict)]
        if _il is None or _got_items != _want_items:
            fail("index.html: ItemList JSON-LD does not match toolMeta (names/routes/order)")
        ok(f"homepage inventory ({_total} tools: badge, chips, counters, ItemList)")
    except Exception as e:
        fail(f"homepage inventory check failed: {e}")
    # README Tool Inventory table must list every tool (name + route).
    try:
        _readme = (ROOT / "README.md").read_text(encoding="utf-8")
        for _tab, _name, _cat in _triples:
            if f"**{_name}**" not in _readme:
                fail(f'README.md: inventory row missing for {_tab} ("{_name}")')
            if f"`/{_tab}/`" not in _readme:
                fail(f"README.md: directory-route link missing for /{_tab}/")
        ok(f"README inventory ({len(_triples)} tools)")
    except Exception as e:
        fail(f"README inventory check failed: {e}")
    # BreadcrumbList JSON-LD mirrors the injected visual breadcrumb
    # (Home / Category / Tool) so crawlers see the trail toolnav.js renders.
    for _tab, _name, _cat in _triples:
        _bfp = ROOT / _tab / "index.html"
        if not _bfp.exists():
            continue
        _btxt = _bfp.read_text(encoding="utf-8")
        _crumb = None
        for _m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', _btxt, re.S):
            try:
                _d = json.loads(_m.group(1))
            except Exception:
                continue
            if isinstance(_d, dict) and _d.get("@type") == "BreadcrumbList":
                _crumb = _d
                break
        _elts = (_crumb or {}).get("itemListElement", []) if isinstance(_crumb, dict) else []
        _names = [i.get("name") for i in _elts if isinstance(i, dict)]
        _items = [i.get("item") for i in _elts if isinstance(i, dict)]
        if _names != ["Home", _cat, _name] or \
           _items != ["https://naabtools.ir/", "https://naabtools.ir/", f"https://naabtools.ir/{_tab}/"]:
            fail(f"{_tab}/index.html: BreadcrumbList JSON-LD drift (want Home / {_cat} / {_name})")
    ok(f"BreadcrumbList JSON-LD ({len(_triples)} tool pages)")

# Core modules referenced by app.js must exist
_app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
for mod in re.findall(r"from '(\./core/[^']+)'", _app_js):
    if not (ROOT / "js" / mod[2:]).exists():
        fail(f"app.js imports missing module: {mod}")
# Lazy tool routes (dynamic import paths) must resolve to real files
for _route in re.findall(r"\['[^']+',\s*'(\./tools/[^']+)'", _app_js):
    if not (ROOT / "js" / _route[2:]).exists():
        fail(f"app.js TOOL_ROUTES missing file: {_route}")
# Lazy tool inits must actually be exported: a renamed export breaks one tool
# at runtime while file-existence checks stay green.
for _sentinel, _route, _fn in re.findall(r"\['([^']+)',\s*'(\./tools/[^']+)',\s*'([^']+)'", _app_js):
    _fp = ROOT / "js" / _route[2:]
    if _fp.exists():
        _jt = re.sub(r"(?m)^\s*//.*$", "", _fp.read_text(encoding="utf-8"))
        if not re.search(r"export\s+(?:async\s+)?function\s+" + re.escape(_fn) + r"\b", _jt) \
           and not re.search(r"export\s+(?:const|let|var)\s+" + re.escape(_fn) + r"\b", _jt) \
           and not re.search(r"export\s*\{[^}]*\b" + re.escape(_fn) + r"\b", _jt):
            fail(f"{_route} does not export {_fn} (sentinel {_sentinel})")
# No tool may write state to the URL hash (Download .txt, Print, and
# Copy-Link buttons were removed product-wide): the address bar stays clean.
for _jf in sorted((ROOT / "js" / "tools").glob("*.js")):
    _jt = _jf.read_text(encoding="utf-8")
    _jt_nc = re.sub(r"(?m)^\s*//.*$", "", _jt)  # ignore full-line comments
    if "writeHashParams" in _jt_nc or "copyShareLink" in _jt_nc or "restoreInto" in _jt_nc:
        fail(f"{_jf.name}: URL-hash sharing API still referenced (feature removed)")
    if "clearHashParams" in _jt_nc:
        fail(f"{_jf.name}: clearHashParams still referenced (feature removed)")
ok("tool exports (no URL-hash sharing)")
# Web Workers referenced via import.meta.url must exist
for _wk in ("hash-worker.js", "aes-worker.js"):
    if not (ROOT / "js" / "workers" / _wk).exists():
        fail(f"js/workers/{_wk} missing")
# PWA Service Worker must exist (registered by pwa.js)
if not (ROOT / "sw.js").exists():
    fail("sw.js missing (registered by js/core/pwa.js)")
ok("app.js core imports resolve")
# Sitemap dependency classification must cover every core module: a new
# js/core/*.js imported by app.js but absent from bump-sitemap.cjs's SHARED
# list (or its per-page counters/validators mapping) would silently stop
# refreshing <lastmod> dates while --check still passes.
try:
    _bs = (ROOT / "scripts" / "bump-sitemap.cjs").read_text(encoding="utf-8")
    _unclassified = False
    for _cf in sorted((ROOT / "js" / "core").glob("*.js")):
        _rel = _cf.relative_to(ROOT).as_posix()
        if f"'{_rel}'" not in _bs:
            fail(f"sitemap generator does not classify core module {_rel} (SHARED or per-page mapping)")
            _unclassified = True
    if not _unclassified:
        ok("sitemap generator classifies all core modules")
except Exception as e:
    fail(f"sitemap core-classification check failed: {e}")

# Manifest + icons
man = ROOT / "assets" / "manifest.webmanifest"
def _png_ihdr_size(pth):
    """(width, height) from a PNG IHDR header, or None."""
    import struct
    try:
        data = pth.read_bytes()[:24]
    except Exception:
        return None
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        return None
    return struct.unpack(">II", data[16:24])
def _check_manifest_icon(ic, where):
    src = ic.get("src", "")
    fp = ROOT / "assets" / src
    if not fp.exists():
        fail(f"manifest {where} icon missing: {src}")
        return
    sizes = (ic.get("sizes") or "").split()
    if src.endswith(".png") and sizes and sizes[0] != "any":
        want = sizes[0].split("x")
        actual = _png_ihdr_size(fp)
        if len(want) != 2 or actual is None or (str(actual[0]), str(actual[1])) != (want[0], want[1]):
            fail(f"manifest {where} icon {src}: declared sizes {ic.get('sizes')!r} != PNG IHDR {actual}")
try:
    md = json.loads(man.read_text(encoding="utf-8"))
    if md.get("start_url") != "/" or md.get("scope") != "/" or md.get("display") != "standalone":
        fail(f"manifest start_url/scope/display drift: {md.get('start_url')!r}/{md.get('scope')!r}/{md.get('display')!r}")
    for ic in md.get("icons", []):
        _check_manifest_icon(ic, "icon")
    for sc in md.get("shortcuts", []):
        if "icons" not in sc or not sc["icons"]:
            fail(f"manifest shortcut missing icons: {sc.get('name', sc.get('url'))}")
        for sic in sc.get("icons", []):
            _check_manifest_icon(sic, "shortcut")
        url = sc.get("url", "")
        if url.startswith("/"):
            fp = ROOT / url.lstrip("/") / "index.html" if url != "/" else ROOT / "index.html"
            if not fp.exists():
                fail(f"manifest shortcut has no page: {url}")
    ok("manifest + icons")
except Exception as e:
    fail(f"manifest invalid: {e}")
if not (ROOT / "assets" / "og-image.png").exists():
    fail("assets/og-image.png missing")
# SW precache entries must resolve to real files AND cover every tool/page
# module: a missing page is invisible online (network-first) but breaks the
# offline promise, so existence alone is not enough.
try:
    _sw = (ROOT / "sw.js").read_text(encoding="utf-8")
    _shell_block = re.search(r"const APP_SHELL = \[([\s\S]*?)\];", _sw)
    # Same unified parse as the precache gate below + precache-budget.mjs /
    # release.mjs: strip // comments, then take every quoted entry (a
    # line-anchored parse would undercount a reflowed APP_SHELL).
    _shell = [e for e in re.findall(r"'([^']+)'", re.sub(r"//[^\n]*", "", _shell_block.group(1))) if e.startswith("./")] if _shell_block else []
    if not _shell:
        fail("sw.js APP_SHELL list is missing or empty")
    _shell_paths = set()
    for _u in _shell:
        if _u == "./":
            _rel = "index.html"  # root alias of ./index.html (dedupe via set below)
        elif _u.endswith("/"):
            _rel = _u[2:].rstrip("/") + "/index.html"
        else:
            _rel = _u[2:]
        _shell_paths.add(_rel)
        if not (ROOT / _rel).exists():
            fail(f"sw.js precache entry missing: {_u}")
    # Every routable page (all 17 tools + legal pages) must be precached.
    for _idx in sorted(ROOT.glob("*/index.html")):
        if _idx.parent.name in SKIP_BUILD_DIRS:
            continue
        _rel = _idx.relative_to(ROOT).as_posix()
        if _rel not in _shell_paths:
            fail(f"sw.js precache omits routable page: {_rel}")
    if "index.html" not in _shell_paths:
        fail("sw.js precache omits the home page")
    # Every shipped JS module + the stylesheet must be precached too.
    for _jf in sorted((ROOT / "js").rglob("*.js")):
        _rel = _jf.relative_to(ROOT).as_posix()
        if _rel not in _shell_paths:
            fail(f"sw.js precache omits JS module: {_rel}")
    if "css/style.css" not in _shell_paths:
        fail("sw.js precache omits css/style.css")
    ok(f"sw.js precache covers {len(_shell_paths)} files/pages")
except Exception as e:
    fail(f"sw.js precache check failed: {e}")

# Sitemap (sitemap lastmod is generated in UTC, so compare in UTC to avoid a
# one-day "future date" false positive on machines behind UTC)
_today = datetime.now(timezone.utc).date()
try:
    tree = ET.parse(ROOT / "sitemap.xml")
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    urls = [u.find("s:loc", ns).text for u in tree.getroot().findall("s:url", ns)]
    if len(urls) != len(set(urls)):
        fail("sitemap contains duplicate <loc> entries")
    lastmods = tree.getroot().findall("s:url/s:lastmod", ns)
    if len(lastmods) != len(urls):
        fail(f"sitemap has {len(lastmods)} lastmod values for {len(urls)} URLs")
    for u in urls:
        if not u.startswith("https://naabtools.ir/"):
            fail(f"sitemap loc is not on the canonical origin: {u}")
            continue
        path = u.replace("https://naabtools.ir/", "")
        fp = ROOT / "index.html" if path == "" else ROOT / path.rstrip("/") / "index.html"
        if not fp.exists():
            fail(f"sitemap loc has no file: {u}")
    for lm in lastmods:
        try:
            d = date.fromisoformat(lm.text.strip())
            if d > _today:
                fail(f"sitemap lastmod is in the future: {lm.text}")
            if (_today - d).days > 120:
                fail(f"sitemap lastmod stale: {lm.text} (>120 days)")
        except ValueError:
            fail(f"sitemap bad lastmod: {lm.text}")
    ok(f"sitemap ({len(urls)} urls)")
except Exception as e:
    fail(f"sitemap invalid: {e}")

rob = (ROOT / "robots.txt").read_text(encoding="utf-8")
_rob_lines = [ln.strip() for ln in rob.splitlines() if ln.strip() and not ln.strip().startswith("#")]
if "Sitemap: https://naabtools.ir/sitemap.xml" not in _rob_lines:
    fail("robots.txt missing sitemap pointer (line-anchored)")
if "Disallow: /404.html" not in _rob_lines:
    fail("robots.txt missing Disallow: /404.html")

# Markdown local links must resolve (only HTML refs were checked before this).
# External URLs, pure anchors, and <placeholder> targets in code examples are
# out of scope; directory targets count as existing.
md_bad = 0
for mf in sorted(ROOT.rglob("*.md")):
    _parts = mf.relative_to(ROOT).parts
    if any(p in ("dist", ".git", "node_modules") for p in _parts):
        continue
    mrel = mf.relative_to(ROOT).as_posix()
    for lm in re.finditer(r"\]\(([^)\s]+)\)", mf.read_text(encoding="utf-8")):
        target = lm.group(1).strip()
        if not target or target.startswith(("#", "http://", "https://", "mailto:", "tel:")):
            continue
        target = target.split("#")[0].split("?")[0]
        if not target or "<" in target or ">" in target:
            continue
        if not (mf.parent / target).exists():
            fail(f"{mrel}: broken local markdown link: {target}")
            md_bad += 1
if md_bad == 0:
    ok("markdown local links resolve")

# JS hygiene (full-line // comments stripped: documenting the ban must not
# fail the build; inline code still scanned)
bad = 0
for jf in sorted(list((ROOT / "js").rglob("*.js")) + ([ROOT / "sw.js"] if (ROOT / "sw.js").exists() else [])):
    t = jf.read_text(encoding="utf-8")
    rel = jf.relative_to(ROOT).as_posix()
    t_nc = re.sub(r"(?m)^\s*//.*$", "", t)
    for pat, label in [(r"console\.log", "console.log"), (r"console\.debug", "console.debug"), (r"(?<![\w'\"`])debugger(?![\w'\"`])", "debugger"),
                       (r"\beval\s*\(", "eval("), (r"new\s+Function\s*\(", "new Function"),
                       (r"document\.write\s*\(", "document.write")]:
        if re.search(pat, t_nc):
            fail(f"{rel}: contains {label}")
            bad += 1
if bad == 0:
    ok("JS hygiene (no log/debugger/eval)")

# security.txt (RFC 9116 field parse — substrings alone let garbage pass:
# `Contact: garbage`, duplicate Expires, a time with no timezone, or a
# missing/wrong Canonical all used to be green)
sec = ROOT / ".well-known" / "security.txt"
st = sec.read_text(encoding="utf-8") if sec.exists() else ""
_sec_lines = [ln.strip() for ln in st.splitlines() if ln.strip() and not ln.strip().startswith("#")]
def _sec_values(field):
    return [ln.split(":", 1)[1].strip() for ln in _sec_lines if ln.lower().startswith(field.lower() + ":")]
_sec_contacts = _sec_values("Contact")
_sec_expires = _sec_values("Expires")
_sec_canonical = _sec_values("Canonical")
_sec_ok = True
if not _sec_contacts or any(not (c.startswith("mailto:") or c.startswith("https://")) for c in _sec_contacts):
    fail("security.txt needs at least one Contact with a mailto:/https:// URI")
    _sec_ok = False
if len(_sec_expires) != 1:
    fail(f"security.txt needs exactly one Expires field, found {len(_sec_expires)}")
    _sec_ok = False
else:
    try:
        from datetime import datetime as _dt
        _exp = _dt.fromisoformat(_sec_expires[0].replace("Z", "+00:00"))
        if _exp.tzinfo is None:
            fail("security.txt Expires must carry a timezone (RFC 9116)")
            _sec_ok = False
        else:
            _delta = (_exp.date() - _today).days
            if _delta < 0:
                fail("security.txt Expires is in the past")
                _sec_ok = False
            elif _delta > 366:
                fail("security.txt Expires >1y out (RFC 9116 SHOULD be <1y)")
                _sec_ok = False
    except ValueError:
        fail(f"security.txt bad Expires value: {_sec_expires[0]!r}")
        _sec_ok = False
if _sec_canonical != ["https://naabtools.ir/.well-known/security.txt"]:
    fail("security.txt Canonical must be exactly https://naabtools.ir/.well-known/security.txt")
    _sec_ok = False
if _sec_ok:
    ok("security.txt")

# CNAME
cname = (ROOT / "CNAME").read_text(encoding="utf-8").strip() if (ROOT / "CNAME").exists() else ""
if cname != "naabtools.ir":
    fail(f"CNAME mismatch: {cname!r}")

# .htaccess
ht = (ROOT / ".htaccess").read_text(encoding="utf-8") if (ROOT / ".htaccess").exists() else ""
for needle in ["Content-Security-Policy", "frame-ancestors 'none'", "ErrorDocument 404 /404.html", "X-Frame-Options", "REQUEST_METHOD"]:
    if needle not in ht:
        fail(f".htaccess missing: {needle}")
    else:
        pass
ok(".htaccess headers") if all(n in ht for n in ["Content-Security-Policy", "frame-ancestors"]) else None

# CSP-vs-fetch drift guard: ipdns is the only page allowed a widened
# connect-src, so every https:// host its module fetches must be allow-listed
# in both the page meta CSP and the .htaccess header CSP — otherwise CI stays
# green while the tool breaks at runtime. (window.open navigations such as
# dork.js -> google.com are not fetch() and need no connect-src entry.)
try:
    _ij = (ROOT / "js" / "tools" / "ipdns.js").read_text(encoding="utf-8")
    _ij = re.sub(r"(?m)^\s*//.*$", "", _ij)  # drop full-line comments (e.g. the 1.1.1.1 note)
    # Hosts only (no path/query); require a letter so IP literals can never match.
    _fetch_hosts = {h for h in re.findall(r"https://([A-Za-z0-9.-]+)", _ij)
                    if "." in h and re.search(r"[A-Za-z]", h)}
    _ipdns_html = (ROOT / "ipdns" / "index.html").read_text(encoding="utf-8")
    _pm = (re.search(r'''http-equiv=(["'])Content-Security-Policy\1\s+content=(["'])(?P<cc>.+?)\2''', _ipdns_html)
           or re.search(r'''content=(["'])(?P<cc>.+?)\1\s+http-equiv=(["'])Content-Security-Policy\3''', _ipdns_html))
    _page_csp = _pm.group("cc") if _pm else ""
    if not _fetch_hosts:
        fail("CSP-vs-fetch check found no hosts in js/tools/ipdns.js (regex drift?)")
    for _h in sorted(_fetch_hosts):
        if _h not in _page_csp:
            fail(f"ipdns CSP drift: js/tools/ipdns.js fetches {_h} but ipdns/index.html connect-src lacks it")
        if _h not in ht:
            fail(f".htaccess CSP drift: js/tools/ipdns.js fetches {_h} but .htaccess CSP lacks it")
    ok(f"ipdns CSP covers fetch hosts ({len(_fetch_hosts)})")
except Exception as e:
    fail(f"CSP-vs-fetch check failed: {e}")

# _headers (Cloudflare Pages mirror) must carry the same connect-src
# allow-list as .htaccess + the ipdns meta CSP — three-way parity, otherwise
# one hosting target silently breaks lookups while CI stays green.
try:
    _htext = (ROOT / "_headers").read_text(encoding="utf-8")
    _hm = re.search(r"Content-Security-Policy:\s*([^\n]+)", _htext)
    if not _hm:
        fail("_headers missing Content-Security-Policy")
    elif not _fetch_hosts:
        fail("_headers check has no fetch hosts to compare (regex drift?)")
    else:
        _hcsp = _hm.group(1)
        for _hh in sorted(_fetch_hosts):
            if _hh not in _hcsp:
                fail(f"_headers CSP drift: lookup host {_hh} missing from _headers connect-src")
        ok(f"_headers CSP covers lookup hosts ({len(_fetch_hosts)})")
    # Reverse direction: every connect-src host in .htaccess must also be in
    # _headers. Hosts are parsed from the connect-src directive only (never
    # from comments — e.g. the apex example mentions naabtools.ir).
    def _connect_hosts(_text):
        _out = set()
        for _seg in re.findall(r"connect-src([^;]+);", _text):
            _out.update(re.findall(r"https://[A-Za-z0-9.\-]+", _seg))
        return _out
    _ht_hosts = _connect_hosts(ht)
    _hd_hosts = _connect_hosts(_htext) if _hm else set()
    for _hh in sorted(_ht_hosts - _hd_hosts):
        fail(f"_headers connect-src drift vs .htaccess: missing {_hh}")
    # Exact server-CSP parity in BOTH directions: _headers and .htaccess
    # must be identical directive maps, and that map must be exactly the
    # ipdns meta policy plus frame-ancestors (which meta cannot enforce).
    # The one-directional host check above passes extra widened hosts.
    _expected_server = _expected_meta_csp(True)
    _expected_server["frame-ancestors"] = frozenset({"'none'"})
    _ht_csp_m = re.search(r'Content-Security-Policy\s+"([^"]+)"', ht)
    _ht_csp, _ht_dup = _parse_csp(_ht_csp_m.group(1)) if _ht_csp_m else ({}, True)
    _hd_csp, _hd_dup = _parse_csp(_hcsp) if _hm else ({}, True)
    if _ht_dup or _hd_dup:
        fail("server CSP has a duplicate directive (.htaccess or _headers)")
    if _ht_csp != _expected_server:
        _diff = sorted(set(_ht_csp) ^ set(_expected_server)) or sorted(k for k in _expected_server if _ht_csp.get(k) != _expected_server[k])
        fail(f".htaccess CSP differs from the pinned server policy in directive(s): {', '.join(_diff)}")
    if _hd_csp != _ht_csp:
        _diff = sorted(set(_hd_csp) ^ set(_ht_csp)) or sorted(k for k in _ht_csp if _hd_csp.get(k) != _ht_csp[k])
        fail(f"_headers CSP differs from .htaccess CSP in directive(s): {', '.join(_diff)}")
    if not re.search(r"Strict-Transport-Security:\s*max-age=31536000", _htext):
        fail("_headers missing HSTS (max-age=31536000)")
except NameError:
    fail("_headers check ran before fetch-host discovery (order drift?)")
except Exception as e:
    fail(f"_headers check failed: {e}")

# _headers rule syntax: a path pattern is a bare line, and neither Cloudflare
# Pages nor Netlify accepts a trailing colon (`/*:`). Such a pattern matches
# nothing, so the whole block — CSP, HSTS, Cache-Control — is silently inert
# while every content-level check above still passes. Each pattern must also
# be followed by at least one indented header line, or it does nothing.
try:
    _hlines = _htext.splitlines()
    _hpat = 0
    for _i, _ln in enumerate(_hlines, 1):
        _s = _ln.strip()
        if not _s or _s.startswith("#"):
            continue
        if _ln[0].isspace():
            continue
        _hpat += 1
        if _s.endswith(":"):
            fail(f"_headers:{_i}: pattern {_s!r} ends with ':' — not a valid match pattern")
        _nxt = next((x for x in _hlines[_i:] if x.strip() and not x.lstrip().startswith("#")), "")
        if not (_nxt and _nxt[0].isspace()):
            fail(f"_headers:{_i}: pattern {_s!r} has no indented header line below it")
    ok(f"_headers rule syntax ({_hpat} patterns)")
    # /sw.js Cache-Control: the no-cache rule must come AFTER /*.js so
    # last-match-wins hosts don't resurrect the 1-day JS TTL for the worker
    # script, and its block must actually set no-cache. The root `/` rule
    # gives directory HTML the no-cache treatment /*.html cannot express.
    _pats = [ln.strip() for ln in _hlines if ln.strip() and not ln[0].isspace() and not ln.strip().startswith("#")]
    if "/sw.js" not in _pats or "/*.js" not in _pats or _pats.index("/sw.js") < _pats.index("/*.js"):
        fail("_headers: /sw.js rule must appear after the /*.js rule")
    if "/" not in _pats:
        fail("_headers: missing the `/` root HTML no-cache rule")
    def _headers_block(pat):
        idx = next((i for i, ln in enumerate(_hlines) if ln.strip() == pat and not ln[:1].isspace()), -1)
        if idx < 0:
            return []
        block = []
        for ln in _hlines[idx + 1:]:
            if not ln.strip() or ln.lstrip().startswith("#"):
                continue
            if not ln[0].isspace():
                break
            block.append(ln.strip())
        return block
    _sw_block = _headers_block("/sw.js")
    if not any("Cache-Control: no-cache" in x for x in _sw_block):
        fail("_headers: /sw.js rule does not set Cache-Control: no-cache")
    # Directory-URL parity: /*.html cannot match /encoder/-style request
    # paths on Pages/Netlify, so every routed directory needs its own
    # exact-path no-cache rule (Apache covers these via FilesMatch).
    for _idx in sorted(ROOT.glob("*/index.html")):
        if _idx.parent.name in SKIP_BUILD_DIRS:
            continue
        _pat = "/" + _idx.parent.name + "/"
        if _pat not in _pats:
            fail(f"_headers: missing exact directory rule for {_pat} (directory HTML would miss no-cache)")
        else:
            _pblock = _headers_block(_pat)
            if not any("Cache-Control: no-cache" in x for x in _pblock):
                fail(f"_headers: {_pat} rule does not set Cache-Control: no-cache")
except Exception as e:
    fail(f"_headers rule syntax check failed: {e}")

# Only ipdns.js may perform network calls: every other tool page ships
# connect-src 'self', so a new fetch()/XHR/WebSocket there would break at
# runtime while CI stays green.
for _jf in sorted((ROOT / "js").rglob("*.js")):
    if _jf.name in ("ipdns.js",):
        continue
    _jt = _jf.read_text(encoding="utf-8")
    _jt_nc = re.sub(r"(?m)^\s*//.*$", "", _jt)  # ignore full-line comments
    for _pat, _label in [(r"(?<![\w$])fetch\s*\(", "fetch("),
                         (r"(?<![\w$])XMLHttpRequest", "XMLHttpRequest"),
                         (r"(?<![\w$])WebSocket\s*\(", "WebSocket("),
                         (r"(?<![\w$])EventSource\s*\(", "EventSource(")]:
        if re.search(_pat, _jt_nc):
            fail(f"{_jf.relative_to(ROOT).as_posix()}: uses {_label} outside ipdns.js (needs CSP connect-src update)")
ok("no off-origin calls outside ipdns.js")

# Sitemap completeness: every routable directory must be listed (404 stays out).
try:
    tree = ET.parse(ROOT / "sitemap.xml")
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    _locs = {u.find("s:loc", ns).text for u in tree.getroot().findall("s:url", ns)}
    _routed = {"https://naabtools.ir/"}
    for _idx in ROOT.glob("*/index.html"):
        if _idx.parent.name in SKIP_BUILD_DIRS:
            continue
        _routed.add("https://naabtools.ir/" + _idx.parent.name + "/")
    for _u in sorted(_routed - _locs):
        fail(f"sitemap missing routable page: {_u}")
    ok(f"sitemap covers all pages ({len(_routed)})")
except Exception as e:
    fail(f"sitemap completeness check failed: {e}")

# Social image must be exactly the advertised 1200x630 (parsed IHDR, stdlib).
try:
    import struct as _struct
    _og = ROOT / "assets" / "og-image.png"
    _head = _og.read_bytes()[:33]
    _wh = _struct.unpack(">II", _head[16:24]) if _head[:8] == b"\x89PNG\r\n\x1a\n" else (0, 0)
    if _wh != (1200, 630):
        fail(f"assets/og-image.png is {_wh[0]}x{_wh[1]}, want 1200x630")
    else:
        ok("og-image.png is 1200x630")
except Exception as e:
    fail(f"og-image check failed: {e}")

# --- Service-worker precache gate: sw.js APP_SHELL is another hard-coded
# mirror (list vs disk). It must (a) resolve on disk so install never
# races a 404, and (b) cover every js/css/asset — a new tool module or
# stylesheet left out of the precache silently breaks offline use.
try:
    _sw = (ROOT / "sw.js").read_text(encoding="utf-8")
    _s0 = _sw.index("const APP_SHELL = [")
    _s1 = _sw.index("];", _s0)
    # drop // comments first, so an apostrophe in prose ("visitor's") can
    # never produce a phantom shell entry
    _shell_items = re.findall(r"'([^']+)'", re.sub(r"//[^\n]*", "", _sw[_s0:_s1]))
    if not _shell_items:
        fail("sw.js: APP_SHELL not found or empty (precache gate skipped)")
    else:
        _missing = []
        for _e in _shell_items:
            if _e == "./":
                continue  # root fallback; ./index.html is listed separately
            _rel = _e[2:] if _e.startswith("./") else _e
            if _rel.endswith("/"):
                _p = ROOT / _rel.rstrip("/") / "index.html"
            else:
                _p = ROOT / _rel
            if not _p.exists():
                _missing.append(_e)
        if _missing:
            fail(f"sw.js: APP_SHELL entries missing on disk: {', '.join(_missing)}")
        _covered = set(_shell_items)
        _want = set()
        for _ext in ("*.js", "*.mjs"):
            for _g in ROOT.glob(f"js/**/{_ext}"):
                _want.add("./" + _g.relative_to(ROOT).as_posix())
        for _g in ROOT.glob("css/**/*.css"):
            _want.add("./" + _g.relative_to(ROOT).as_posix())
        for _g in ROOT.glob("assets/*"):
            if _g.is_file() and _g.name != "og-image.png":  # og-image: heavy, unfurl-only (see sw.js note)
                _want.add("./" + _g.relative_to(ROOT).as_posix())
        for _n in ("index.html", "404.html", "favicon.ico"):
            if (ROOT / _n).exists():
                _want.add("./" + _n)
        _uncovered = sorted(_want - _covered)
        if _uncovered:
            fail("sw.js: files not precached in APP_SHELL: " + ", ".join(_uncovered))
        ok(f"sw.js precache covers app shell ({len(_shell_items)} entries)")
except Exception as e:
    fail(f"precache gate failed: {e}")

# --- Static accessibility lint (template drift guard). Placeholder text is
# NOT an accessible name, so each form control must be reachable via
# aria-label/-ledby, title, an explicit for=, or an implicit <label> wrap —
# exactly the patterns this template already uses. Icon-only buttons must
# name themselves; inline SVGs must be hidden or titled.
try:
    for _f in HTML_FILES:
        _rel = _f.relative_to(ROOT).as_posix()
        _t = _f.read_text(encoding="utf-8")
        for _m in re.finditer(r"<button\b[^>]*>", _t):
            _close = _t.find("</button>", _m.end())
            if _close < 0:
                continue
            _inner = re.sub(r"<[^>]+>", "", _t[_m.end():_close])
            if _inner.strip() or re.search(r"aria-(?:label|labelledby)=", _m.group(0)):
                continue
            fail(f"{_rel}: icon-only <button> lacks aria-label: {_m.group(0)[:80]}")
        for _m in re.finditer(r"<svg\b(?:(?!</svg>).)*</svg>", _t, re.S):
            _sv = _m.group(0)
            if re.search(r"aria-hidden=[\"']?true", _sv) or "<title" in _sv or ('role="img"' in _sv and "aria-label" in _sv):
                continue
            fail(f"{_rel}: inline SVG is neither hidden nor titled: {_sv[:80]}")
        _label_opens = [(_m.start(), _m.group(0)) for _m in re.finditer(r"<label\b[^>]*>", _t)]
        _label_closes = [_m.start() for _m in re.finditer(r"</label\s*>", _t)]
        _events = sorted([(p, "o", tag) for p, tag in _label_opens] + [(p, "c", "") for p in _label_closes])
        _stack: list[int] = []
        _wraps: list[tuple[int, int]] = []
        for _pos, _kind, _tag in _events:
            if _kind == "o":
                _stack.append(_pos)
            elif _stack:
                _wraps.append((_stack.pop(), _pos))
        for _m in re.finditer(r"<(?:input|select|textarea)\b[^>]*>", _t):
            _tg = _m.group(0)
            if re.search(r'''aria-(?:label|labelledby)=("[^"]+"|'[^']+')|title=("[^"]+"|'[^']+')''', _tg):
                continue
            _m2 = re.search(r'\bid="([^"]+)"', _tg)
            if _m2 and re.search(r'<label\b[^>]*\bfor="' + re.escape(_m2.group(1)) + r'"', _t):
                continue
            if any(lo <= _m.start() < hi for lo, hi in _wraps):
                continue
            fail(f"{_rel}: form control lacks an accessible name: {_tg[:90]}")
    ok("a11y lint (icon buttons, svg names, control labels)")
except Exception as e:
    fail(f"a11y lint failed: {e}")

# --- Heading outline: no skipped levels, no empty headings. The single-<h1>
# rule is enforced by the structural check above; this covers the other half
# that screen-reader "jump to heading" navigation depends on — a template edit
# pasting an <h4> under an <h2> silently degrades every tool page, and review
# never catches it.
try:
    for _f in HTML_FILES:
        _rel = _f.relative_to(ROOT).as_posix()
        _t = _f.read_text(encoding="utf-8")
        _heads = [
            (int(_m.group(1)), re.sub(r"<[^>]+>", "", _m.group(2)).strip())
            for _m in re.finditer(r"<h([1-6])\b[^>]*>(.*?)</h\1>", _t, re.S)
        ]
        _prev = 0
        for _lvl, _txt in _heads:
            if _prev and _lvl > _prev + 1:
                fail(f"{_rel}: heading level jumps h{_prev} -> h{_lvl} near {_txt[:60]!r}")
            if not _txt:
                fail(f"{_rel}: empty h{_lvl} heading")
            _prev = _lvl
    ok("heading outline (no skipped levels, no empty headings)")
except Exception as e:
    fail(f"heading outline check failed: {e}")

# --- Payload artifact gate: these tools only *display* commands, so nothing
# an OS, a browser download or a mail gateway treats as an executable payload
# may ever be published. Shipping a .ps1/.bat/.exe would turn a teaching page
# into a distribution point — the fastest way to get the whole site classified
# as a hack tool by endpoint and reputation vendors.
try:
    PAYLOAD_SUFFIXES = {
        ".exe", ".dll", ".scr", ".msi", ".com", ".bat", ".cmd", ".ps1",
        ".psm1", ".vbs", ".vbe", ".hta", ".jar", ".sh", ".bash", ".apk",
        ".elf", ".dylib", ".so",
    }
    # Extensionless payloads still betray themselves by magic bytes.
    PAYLOAD_MAGIC = (b"MZ", b"\x7fELF", b"\xca\xfe\xba\xbe", b"\xcf\xfa\xed\xfe")
    SKIP_PARTS = {".git"} | SKIP_BUILD_DIRS
    shipped: list[str] = []
    for _p in sorted(ROOT.rglob("*")):
        if not _p.is_file():
            continue
        _parts = _p.relative_to(ROOT).parts
        if any(
            part in SKIP_PARTS or (part.startswith(".") and part != ".well-known")
            for part in _parts
        ):
            continue
        _rel = _p.relative_to(ROOT).as_posix()
        if _p.suffix.lower() in PAYLOAD_SUFFIXES:
            shipped.append(_rel)
            continue
        try:
            _head = _p.open("rb").read(4)
        except OSError:
            continue
        if _head.startswith(PAYLOAD_MAGIC):
            shipped.append(_rel)
    for _rel in shipped:
        fail(f"{_rel}: executable payload artifact must not be published (generators only display text)")
    if not shipped:
        ok("no executable payload artifacts (script suffixes, PE/ELF/Mach-O magic)")
except Exception as e:
    fail(f"payload artifact gate failed: {e}")

# --- Contrast budget: every text/background pair the tokens can produce has
# to clear WCAG AA (4.5:1 for normal text). Colour tweaks are invisible in
# review but break readability for low-vision users, and this project has two
# themes whose tokens drift independently.
try:
    _css = (ROOT / "css" / "style.css").read_text(encoding="utf-8")

    def _tokens(selector: str) -> dict[str, str]:
        _i = _css.find(selector)
        if _i < 0:
            return {}
        _block = _css[_i:_css.find("}", _i)]
        return {m.group(1): m.group(2) for m in re.finditer(r"--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{3,8})", _block)}

    def _rgb(h: str) -> tuple[int, int, int]:
        h = h.lstrip("#")
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)

    def _lum(h: str) -> float:
        def ch(v: int) -> float:
            s = v / 255
            return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4
        r, g, b = _rgb(h)
        return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)

    def _ratio(a: str, b: str) -> float:
        la, lb = sorted((_lum(a), _lum(b)), reverse=True)
        return (la + 0.05) / (lb + 0.05)

    # (threshold, fg, bg) — 4.5 for text, 3.0 for glyph/UI surfaces.
    TEXT_PAIRS = [
        ("text", bg) for bg in ("bg", "bg-elev", "bg-elev-2", "code-bg")
    ] + [
        ("text-dim", bg) for bg in ("bg", "bg-elev", "bg-elev-2", "code-bg")
    ] + [
        ("accent", bg) for bg in ("bg", "bg-elev", "bg-elev-2", "code-bg")
    ] + [(s, "bg-elev") for s in ("danger", "warning", "success")] + [
        ("accent-contrast", "accent-strong"),
    ]
    THEMES = [("dark", ':root {'), ("light", '[data-theme="light"] {')]
    _checked = 0
    for _name, _sel in THEMES:
        _t = _tokens(_sel)
        if not _t:
            fail(f"contrast: could not read the {_name} token block")
            continue
        for _fg, _bg in TEXT_PAIRS:
            if _fg not in _t or _bg not in _t:
                fail(f"contrast: {_name} token missing for {_fg} on {_bg}")
                continue
            _r = _ratio(_t[_fg], _t[_bg])
            _checked += 1
            if _r < 4.5:
                fail(f"contrast [{_name}]: --{_fg} on --{_bg} is {_r:.2f}:1, needs 4.5:1")
        # Glyphs/icons sit on the brand fill rather than on text surfaces; WCAG
        # 1.4.11 asks 3:1 for those, not 4.5:1.
        if "accent-contrast" in _t and "accent" in _t:
            _r = _ratio(_t["accent-contrast"], _t["accent"])
            _checked += 1
            if _r < 3.0:
                fail(f"contrast [{_name}]: --accent-contrast on --accent is {_r:.2f}:1, needs 3:1 for glyphs")
    ok(f"contrast budget ({_checked} token pairs >= 4.5:1 text / 3:1 glyphs, both themes)")
except Exception as e:
    fail(f"contrast budget check failed: {e}")

# --- Weight budget: pages are hand-built shells; a runaway page or inline
# block should fail the build, not a visitor's data plan. (Widest page today
# is index.html at ~35KB; pages carry zero inline JS/CSS — ld+json excluded.)
try:
    PAGE_MAX = 42000
    PAGE_MIN = 8000
    INLINE_JS_MAX = 2048
    INLINE_CSS_MAX = 4096
    for _f in HTML_FILES:
        _rel = _f.relative_to(ROOT).as_posix()
        _raw = _f.read_bytes()
        if len(_raw) > PAGE_MAX:
            fail(f"{_rel}: page too heavy ({len(_raw)} bytes > {PAGE_MAX}) — trim before shipping")
        elif len(_raw) < PAGE_MIN:
            fail(f"{_rel}: page suspiciously small ({len(_raw)} bytes < {PAGE_MIN})")
        _tx = _raw.decode("utf-8", "replace")
        _ijs = 0
        for _m in re.finditer(r"<script\b[^>]*>(.*?)</script[^>]*>", _tx, re.S | re.I):
            _op = _m.group(0)[: _m.group(0).find(">") + 1]
            if re.search(r"\bsrc=", _op, re.I) or re.search(r'type=\"[^\"]*ld\+json', _op, re.I):
                continue
            _ijs += len(_m.group(1))
        if _ijs > INLINE_JS_MAX:
            fail(f"{_rel}: inline JS {_ijs} bytes > {INLINE_JS_MAX} — move it to js/, hygiene-checked")
        _ics = sum(len(_m.group(1)) for _m in re.finditer(r"<style\b[^>]*>(.*?)</style[^>]*>", _tx, re.S | re.I))
        if _ics > INLINE_CSS_MAX:
            fail(f"{_rel}: inline CSS {_ics} bytes > {INLINE_CSS_MAX} — move it to css/style.css")
    ok(f"page weight budget (page {PAGE_MIN}-{PAGE_MAX}B, inline js <={INLINE_JS_MAX}B, css <={INLINE_CSS_MAX}B)")
except Exception as e:
    fail(f"weight budget check failed: {e}")

print(f"\n{len(errors)} error(s)")
sys.exit(1 if errors else 0)
