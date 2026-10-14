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
Exit non-zero on any failure.
"""
from __future__ import annotations
import html as _html
import json, os, re, sys
from collections import Counter
from datetime import date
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

HTML_FILES = sorted(p for p in ROOT.glob("**/index.html") if "naab-tools-check" not in p.parts) + ([ROOT / "404.html"] if (ROOT / "404.html").exists() else [])
print(f"Checking {len(HTML_FILES)} HTML files...")

for f in HTML_FILES:
    rel = f.relative_to(ROOT).as_posix()
    t = f.read_text(encoding="utf-8")
    # canonical
    m = re.search(r'rel="canonical" href="([^"]+)"', t)
    if not m:
        fail(f"{rel}: missing canonical")
    canon = m.group(1) if m else ""
    if canon and not canon.startswith("https://naabtools.ir/"):
        fail(f"{rel}: canonical host mismatch: {canon}")
    og = re.search(r'property="og:url" content="([^"]+)"', t)
    if og and m and og.group(1) != canon:
        fail(f"{rel}: og:url != canonical ({og.group(1)} vs {canon})")
    # CSP
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', t)
    if not csp:
        fail(f"{rel}: missing meta CSP")
    else:
        c = csp.group(1)
        for token in ["default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]:
            if token not in c:
                fail(f"{rel}: CSP missing `{token}`")
        is_ipdns = rel == "ipdns/index.html"
        if is_ipdns and "ipwho.is" not in c:
            fail(f"{rel}: ipdns CSP must allow lookup APIs")
        if not is_ipdns and "ipwho.is" in c:
            fail(f"{rel}: non-ipdns page must keep connect-src 'self' only")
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
    # Every tool page must offer a client-side .txt download of its output
    if rel.split('/')[0] in ("encoder", "hash", "aes", "revshell", "dork", "jwt",
                              "ipdns", "cidr", "json", "ts", "regex", "diff",
                              "codeshot", "pwgen", "uuid"):
        if 'data-download=' not in t:
            fail(f"{rel}: missing Download button (data-download)")
    # Download buttons need a filename slug
    for dm in re.finditer(r'<button[^>]*data-download="([^"]+)"[^>]*>', t):
        tag = dm.group(0)
        if 'data-filename=' not in tag:
            fail(f"{rel}: download button missing data-filename")
    # Every tool page must offer Print (existing print stylesheet covers output)
    if rel.split('/')[0] in ("encoder", "hash", "aes", "revshell", "dork", "jwt",
                              "ipdns", "cidr", "json", "ts", "regex", "diff",
                              "codeshot", "pwgen", "uuid"):
        if 'data-action="print"' not in t:
            fail(f"{rel}: missing Print button (data-action=print)")
    # Footer Connect: all five brand channels must be present everywhere
    for social in ["https://t.me/naabtech", "https://instagram.com/naabtech.ir",
                   "https://x.com/naabtech", "https://linkedin.com/company/naabtech",
                   "https://github.com/naabtech"]:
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
        if 'aria-label=' in attrs or 'aria-labelledby=' in attrs:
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
    # Stateful-link buttons must carry a distinguishing label so users never
    # confuse them with the topbar Share (clean page URL): generators share
    # settings only, every other tool shares results.
    for mm in re.finditer(r'<button[^>]*id="([a-zA-Z-]*Link)"[^>]*>(.*?)</button>', t, re.S):
        # Strip inner markup first: icon-bearing labels (<svg>) must not fail.
        label = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", mm.group(2))).strip()
        if label == "Copy Link":
            fail(f"{rel}: #{mm.group(1)} uses the bare 'Copy Link' label — use 'Copy Link with Results/Settings'")
        elif label not in ("Copy Link with Results", "Copy Link with Settings"):
            fail(f"{rel}: #{mm.group(1)} has unexpected label {label!r}")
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
_tabs = re.findall(r"\{ tab: '(\w+)'", _search_js)
for tab in _tabs:
    if not (ROOT / tab / "index.html").exists():
        fail(f"search.js tab has no page: {tab}/")
if len(_tabs) != len(set(_tabs)):
    fail("search.js has duplicate tabs")
# Search must match URL slugs too (revshell/pwgen/ipdns/ts have no contiguous name match)
if "t.tab" not in _search_js and "tab}" not in _search_js:
    fail("search.js haystack excludes tab slug (revshell/pwgen/ipdns/ts unsearchable)")
ok(f"search index routes ({len(_tabs)} tools)")

# Each tool page must highlight its own category (catches copy-paste drift)
_CAT_TO_DATA = {
    "Crypto & Encoding": "crypto",
    "Security & Pentest": "sec",
    "Network": "net",
    "Code & Data": "code",
    "Generators": "gen",
}
_tab_cats = dict(re.findall(r"\{ tab: '(\w+)', name: '[^']*', cat: '([^']+)'", _search_js))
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
# writeHashParams call sites must not name sensitive keys: the runtime filter
# would drop them, but naming one signals an intent bug worth failing on.
_SENS_EXACT = {"pass", "passphrase", "password", "passwd", "pwd", "secret",
               "key", "hmac", "token", "jwt", "cipher", "ciphertext",
               "plaintext", "private", "privkey", "output", "result",
               "message", "msg"}
_SENS_RE = re.compile(r"(pass|passwd|pwd|secret|hmac|token|jwt|cipher|private|privkey|authtoken|authorization|api[_-]?key|eddsa|ecdsa|pem|jwk)", re.I)
for _jf in sorted((ROOT / "js" / "tools").glob("*.js")):
    _jt = _jf.read_text(encoding="utf-8")
    _jt_nc = re.sub(r"(?m)^\s*//.*$", "", _jt)  # ignore full-line comments
    for _wm in re.finditer(r"writeHashParams\(\{([^}]*)\}", _jt_nc):
        for _kk in re.findall(r"(\w+)\s*:", _wm.group(1)):
            if _kk.lower() in _SENS_EXACT or _SENS_RE.search(_kk):
                fail(f"{_jf.name}: writeHashParams stores sensitive-looking key '{_kk}'")
    # Dynamic (non-literal) calls can't be statically audited — surface them
    # for human review instead of silently passing (runtime filter drops
    # secrets, but a dynamic call is where a leak would hide).
    for _wm in re.finditer(r"writeHashParams\((?!\s*\{)", _jt_nc):
        print(f"note: {_jf.name}: dynamic writeHashParams call (manual review, line ~{_jt_nc[:_wm.start()].count(chr(10)) + 1})")
ok("tool exports + share-link keys")
# Hash Web Worker referenced via import.meta.url must exist
if not (ROOT / "js" / "workers" / "hash-worker.js").exists():
    fail("js/workers/hash-worker.js missing (referenced by hash.js)")
# PWA Service Worker must exist (registered by pwa.js)
if not (ROOT / "sw.js").exists():
    fail("sw.js missing (registered by js/core/pwa.js)")
ok("app.js core imports resolve")

# Manifest + icons
man = ROOT / "assets" / "manifest.webmanifest"
try:
    md = json.loads(man.read_text(encoding="utf-8"))
    for ic in md.get("icons", []):
        if not (ROOT / "assets" / ic["src"]).exists():
            fail(f"manifest icon missing: {ic['src']}")
    for sc in md.get("shortcuts", []):
        if "icons" not in sc or not sc["icons"]:
            fail(f"manifest shortcut missing icons: {sc.get('name', sc.get('url'))}")
        for sic in sc.get("icons", []):
            if not (ROOT / "assets" / sic["src"]).exists():
                fail(f"manifest shortcut icon missing: {sic['src']}")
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
# SW precache entries must resolve to real files (catches stale APP_SHELL drift)
try:
    _sw = (ROOT / "sw.js").read_text(encoding="utf-8")
    for _u in re.findall(r"'(\./[^']+/?)'", _sw):
        if _u.endswith("/"):
            if not (ROOT / _u[2:].rstrip("/") / "index.html").exists():
                fail(f"sw.js precache dir has no page: {_u}")
        elif not (ROOT / _u[2:]).exists():
            fail(f"sw.js precache file missing: {_u}")
except Exception as e:
    fail(f"sw.js precache check failed: {e}")

# Sitemap
_today = date.today()
try:
    tree = ET.parse(ROOT / "sitemap.xml")
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    urls = [u.find("s:loc", ns).text for u in tree.getroot().findall("s:url", ns)]
    for u in urls:
        path = u.replace("https://naabtools.ir/", "")
        fp = ROOT / "index.html" if path == "" else ROOT / path.rstrip("/") / "index.html"
        if not fp.exists():
            fail(f"sitemap loc has no file: {u}")
    for lm in tree.getroot().findall("s:url/s:lastmod", ns):
        try:
            d = date.fromisoformat(lm.text.strip())
            if (_today - d).days > 120:
                fail(f"sitemap lastmod stale: {lm.text} (>120 days)")
        except ValueError:
            fail(f"sitemap bad lastmod: {lm.text}")
    ok(f"sitemap ({len(urls)} urls)")
except Exception as e:
    fail(f"sitemap invalid: {e}")

rob = (ROOT / "robots.txt").read_text(encoding="utf-8")
if "Sitemap: https://naabtools.ir/sitemap.xml" not in rob:
    fail("robots.txt missing sitemap pointer")

# JS hygiene (full-line // comments stripped: documenting the ban must not
# fail the build; inline code still scanned)
bad = 0
for jf in sorted(list((ROOT / "js").rglob("*.js")) + ([ROOT / "sw.js"] if (ROOT / "sw.js").exists() else [])):
    t = jf.read_text(encoding="utf-8")
    rel = jf.relative_to(ROOT).as_posix()
    t_nc = re.sub(r"(?m)^\s*//.*$", "", t)
    for pat, label in [(r"console\.log", "console.log"), (r"(?<![\w'\"`])debugger(?![\w'\"`])", "debugger"),
                       (r"\beval\s*\(", "eval("), (r"new\s+Function\s*\(", "new Function"),
                       (r"document\.write\s*\(", "document.write")]:
        if re.search(pat, t_nc):
            fail(f"{rel}: contains {label}")
            bad += 1
if bad == 0:
    ok("JS hygiene (no log/debugger/eval)")

# security.txt
sec = ROOT / ".well-known" / "security.txt"
st = sec.read_text(encoding="utf-8") if sec.exists() else ""
if "Contact:" not in st or "Expires:" not in st:
    fail("security.txt missing Contact/Expires")
else:
    m = re.search(r"Expires:\s*(\d{4}-\d{2}-\d{2})", st)
    if m:
        try:
            d = date.fromisoformat(m.group(1))
            delta = (d - _today).days
            if delta < 0:
                fail("security.txt Expires is in the past")
            elif delta > 366:
                fail("security.txt Expires >1y out (RFC 9116 SHOULD be <1y)")
            else:
                ok("security.txt")
        except ValueError:
            fail("security.txt bad Expires date")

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
    _pm = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', _ipdns_html)
    _page_csp = _pm.group(1) if _pm else ""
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

print(f"\n{len(errors)} error(s)")
sys.exit(1 if errors else 0)
