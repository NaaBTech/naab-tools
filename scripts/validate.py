#!/usr/bin/env python3
"""NaaB Tools — production readiness validator (used by CI and locally).

Checks (all offline, no network):
  HTML: canonical + og:url match, CSP present (ipdns wide / others strict),
        no duplicate ids, no broken local href/src, img alt, target=_blank rel,
        JSON-LD parses
  PWA: manifest parses, icons exist, og-image exists
  Sitemap/robots: locs resolve to files, lastmod fresh (<= 120 days), robots points at sitemap
  JS hygiene: no console.log/debug, no eval/new Function/document.write
  Config: security.txt has Contact + Expires, CNAME matches canonical host,
          .htaccess/_headers security headers pinned to exact values,
          CSP + frame-ancestors + ErrorDocument present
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
# EVERY *.html in the tree, not just */index.html + 404.html: a nested
# assets/evil.html (or hash/extra.html) ships in dist/ (build-dist copies
# runtime dirs by extension), so it must pass the same canonical/CSP/
# hygiene gates as a routed page — where it will fail, as it should.
HTML_FILES = sorted(
    p for p in ROOT.glob("**/*.html")
    if not any(part in SKIP_BUILD_DIRS or (part.startswith(".") and part != ".well-known")
               for part in p.relative_to(ROOT).parts)
)

def _strip_html_comments(text: str) -> str:
    """Remove <!-- ... --> so a commented-out strict CSP/canonical/id can
    never mask the live (possibly widened) markup, and vice versa."""
    return re.sub(r"<!--.*?-->", "", text, flags=re.S)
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

def _attr_value(tag: str, name: str):
    """Attribute value regardless of quoting: double, single or UNQUOTED
    (src=https://evil.example is valid HTML a browser will happily load).
    The lookbehind keeps data-action from answering for action, and
    xlink:href from answering for href. '=' is allowed inside an
    unquoted value: browsers consume it there (parse error, but
    content=0;url=https://evil.example still refreshes off-site)."""
    m = re.search(r"(?<![-\w:])" + re.escape(name) +
                  r"\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|([^\s\"'<>`]+))", tag, re.I)
    if not m:
        return None
    return next((g for g in m.groups() if g is not None), "")

def _is_external_ref(u: str) -> bool:
    u = u.strip()
    return u.startswith("//") or bool(
        re.match(r"(?i)(?:https?|javascript|data|vbscript|blob|file):", u))

for f in HTML_FILES:
    rel = f.relative_to(ROOT).as_posix()
    t = _strip_html_comments(f.read_text(encoding="utf-8"))
    # canonical (attribute order agnostic; quote style agnostic via backreference
    # so inner 'self'-style quotes never truncate the match)
    m = re.search(r'''rel=(["'])canonical\1\s+href=(["'])(?P<cu>.+?)\2''', t, re.I)
    if m:
        canon = m.group("cu")
    else:
        m2 = re.search(r'''href=(["'])(?P<cu>.+?)\1\s+rel=(["'])canonical\3''', t, re.I)
        canon = m2.group("cu") if m2 else ""
        m = m2
    if not m:
        fail(f"{rel}: missing canonical")
    if len(re.findall(r'''rel=(["'])canonical\1''', t, re.I)) != 1:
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
    ogm = (re.search(r'''property=(["'])og:url\1\s+content=(["'])(?P<ou>.+?)\2''', t, re.I)
           or re.search(r'''content=(["'])(?P<ou>.+?)\1\s+property=(["'])og:url\3''', t, re.I))
    og = ogm.group("ou") if ogm else ""
    if m and not og:
        fail(f"{rel}: missing og:url")
    elif og and m and og != canon:
        fail(f"{rel}: og:url != canonical ({og} vs {canon})")
    # CSP (attribute order + quote style agnostic via backreference).
    # Exactly one meta CSP per page, pinned to the exact directive map —
    # substring checks cannot see widenings (extra hosts, `img-src *`).
    csp_count = len(re.findall(r'''http-equiv=(["'])Content-Security-Policy\1''', t, re.I))
    csp = (re.search(r'''http-equiv=(["'])Content-Security-Policy\1\s+content=(["'])(?P<cc>.+?)\2''', t, re.I)
           or re.search(r'''content=(["'])(?P<cc>.+?)\1\s+http-equiv=(["'])Content-Security-Policy\3''', t, re.I))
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
    ids = [m.group(2) for m in re.finditer(r'''\bid\s*=\s*(["'])([^"']+)\1''', t, re.I)]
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
        opens = len(re.findall(rf"<{tg}(?=[\s>/])", t, re.I))
        selfclosed = len(re.findall(rf"<{tg}(?=[\s/>])[^>]*?/>", t, re.I))
        closes = len(re.findall(rf"</{tg}(?=[\s>])", t, re.I))
        if opens - selfclosed != closes:
            fail(f"{rel}: unbalanced <{tg}> ({opens - selfclosed} opens vs {closes} closes)")
    # images alt
    for tag in re.finditer(r"<img[^>]*>", t, re.I):
        if not re.search(r"\balt\s*=", tag.group(0), re.I):
            fail(f"{rel}: <img> missing alt: {tag.group(0)[:100]}")
    # blank rel
    for tag in re.finditer(r"<a\b[^>]*>", t, re.I):
        if (_attr_value(tag.group(0), "target") or "").lower() == "_blank":
            if "noopener" not in (_attr_value(tag.group(0), "rel") or "").lower().split():
                fail(f"{rel}: target=_blank without rel=noopener")
    # JSON-LD
    _ld_q: list[str] = []
    _ld_a: list[str] = []
    for m2 in re.finditer(r"""<script[^>]*type\s*=\s*(["'])application/ld\+json\1[^>]*>(.*?)</script(?:\s[^>]*)?>""", t, re.S | re.I):
        try:
            _d = json.loads(m2.group(2))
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
    for _q in re.findall(r"<summary[^>]*>(.*?)</summary\s*>", t, re.S | re.I):
        if " ".join(_q.split()) not in _ld_q:
            fail(f"{rel}: visible FAQ question missing in JSON-LD: {_q.strip()[:60]}")
    for _a in re.findall(r"</summary\s*>\s*<p[^>]*>(.*?)</p\s*>", t, re.S | re.I):
        if _norm(_a) not in _ld_a:
            fail(f"{rel}: visible FAQ answer differs from JSON-LD: {_norm(_a)[:60]}")
    # SEO: exactly one h1 per page
    h1s = re.findall(r"<h1[^>]*>", t, re.I)
    if len(h1s) != 1:
        fail(f"{rel}: expected exactly 1 <h1>, found {len(h1s)}")
    # Heading order: no h2 before the h1 (sidebar labels must be p/div, not headings)
    _tl = t.lower()
    h1pos = _tl.find("<h1")
    h2pos = _tl.find("<h2")
    if h1pos >= 0 and h2pos >= 0 and h2pos < h1pos:
        fail(f"{rel}: <h2> appears before <h1> (sidebar labels should not be headings)")
    # A11y baseline: skip-link, live region, main landmark
    for needle, label in [("skip-link", "skip-link"), ("aria-live", "aria-live region")]:
        if needle not in t:
            fail(f"{rel}: missing {label}")
    if not re.search(r"""\bid\s*=\s*(["'])main-content\1""", t, re.I):
        fail(f"{rel}: missing main#main-content")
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
    for sm in re.finditer(r"<select([^>]*)>", t, re.I):
        attrs = sm.group(1)
        if (re.search(r'aria-(?:label|labelledby)="[^"]+"', attrs, re.I)
                or re.search(r"aria-(?:label|labelledby)='[^']+'", attrs, re.I)):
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
    for tm in re.finditer(r"<textarea[^>]*>", t, re.I):
        tag = tm.group(0)
        if re.search(r"""\bid\s*=\s*(["'])contactMessage\1""", tag, re.I):
            continue
        if not re.search(r"""\bspellcheck\s*=\s*(["'])false\1""", tag, re.I):
            fail(f"{rel}: machine-text textarea without spellcheck=false: {tag[:80]}")
    # Global UX: Share + Install buttons in the topbar
    if not re.search(r"""data-action\s*=\s*(["'])share\1""", t, re.I):
        fail(f"{rel}: missing Share button (data-action=share)")
    if not re.search(r"""data-action\s*=\s*(["'])install\1""", t, re.I):
        fail(f"{rel}: missing Install button (data-action=install)")
    # CSP forbids inline handlers/styles; fail them here instead of shipping
    # dead controls (single- or double-quoted).
    if re.search(r"<[^>]+\son[a-z]+\s*=", t, re.I):
        fail(f"{rel}: inline event handler attribute (CSP-blocked)")
    if re.search(r"<[^>]+\sstyle\s*=", t, re.I):
        fail(f"{rel}: inline style attribute (CSP-blocked)")
    # No external navigation/subresource smuggling: meta refresh to a
    # foreign origin, a form posting off-site, formaction overrides, or
    # srcset candidates pointing off-origin all bypass the connect-src /
    # form-action 'none' intent while looking like plain markup. All
    # attribute reads are quote-agnostic: http-equiv=refresh and
    # action=https://evil.example (unquoted) are valid HTML.
    if re.search(r"<base(?=[\s>/])", t, re.I):
        fail(f"{rel}: <base> element present (rebases every relative URL; CSP base-uri 'none' intent)")
    for mm in re.finditer(r"<meta\b[^>]*>", t, re.I):
        tag = mm.group(0)
        if (_attr_value(tag, "http-equiv") or "").strip().lower() == "refresh":
            content = _attr_value(tag, "content") or ""
            um = re.search(r"(?i)url\s*=\s*(.+)$", content)
            target_url = um.group(1).strip(" '\"") if um else ""
            if target_url and (_is_external_ref(target_url) or target_url.startswith("/")):
                fail(f"{rel}: meta refresh to non-local target: {target_url[:80]}")
            elif target_url:
                fail(f"{rel}: meta refresh present (redirects belong in server config): {content[:80]}")
    for mm in re.finditer(r"<(?:form|button|input)\b[^>]*>", t, re.I):
        tag = mm.group(0)
        for attr in ("action", "formaction"):
            val = _attr_value(tag, attr)
            if val and val.strip() and _is_external_ref(val):
                fail(f"{rel}: external {attr} target: {val[:80]}")
    for mm in re.finditer(r"<(?:img|source)\b[^>]*>", t, re.I):
        srcset = _attr_value(mm.group(0), "srcset")
        if srcset:
            for cand in srcset.split(","):
                cand = cand.strip().split()[0] if cand.strip() else ""
                if cand and _is_external_ref(cand):
                    fail(f"{rel}: external srcset candidate: {cand[:80]}")
    # Inline executable script hygiene: CSP script-src 'self' blocks inline
    # script, so any non-JSON-LD inline block is dead-or-dangerous markup;
    # scan it for the same bans as js/** before failing it outright.
    for mm in re.finditer(r"<script\b([^>]*)>(.*?)</script(?:\s[^>]*)?>", t, re.S | re.I):
        attrs, body = mm.group(1), mm.group(2)
        if re.search(r"\bsrc\s*=", attrs, re.I):
            continue
        if re.search(r"type\s*=\s*(['\"])application/ld\+json\1", attrs, re.I):
            continue
        for pat, label in [(r"console\.(?:log|debug)", "console.log/debug"),
                           (r"\beval\s*\(", "eval("), (r"new\s+Function\s*\(", "new Function"),
                           (r"document\.write\s*\(", "document.write"),
                           (r"(?<![\w$])fetch\s*\(", "fetch("),
                           (r"(?<![\w$])WebSocket\s*\(", "WebSocket("),
                           (r"(?<![\w$])EventSource\s*\(", "EventSource("),
                           (r"sendBeacon\s*\(", "sendBeacon("),
                           (r"RTCPeerConnection", "RTCPeerConnection")]:
            if re.search(pat, body):
                fail(f"{rel}: inline script contains {label} (CSP-blocked, hygiene ban)")
        if body.strip():
            fail(f"{rel}: inline executable <script> present (CSP script-src 'self' blocks it; move it to js/)")
    # local refs resolve — quote-agnostic, so an UNQUOTED
    # <script src=https://evil.example/x.js> or <img src=//evil/x.png>
    # is caught exactly like its quoted form.
    _SUBRESOURCE_ATTRS = {
        "script": ("src",), "link": ("href",), "img": ("src",),
        "iframe": ("src",), "source": ("src",), "video": ("src", "poster"),
        "audio": ("src",), "embed": ("src",), "track": ("src",),
        "object": ("data",), "input": ("src",),
    }
    _DATA_OK_TAGS = {"img", "source", "video", "audio", "track", "input"}
    for tm in re.finditer(r"<([a-zA-Z][\w:-]*)\b[^>]*>", t):
        kind = tm.group(1).lower()
        if kind not in _SUBRESOURCE_ATTRS:
            continue
        tag = tm.group(0)
        for attr in _SUBRESOURCE_ATTRS[kind]:
            raw_src = (_attr_value(tag, attr) or "").strip()
            if not raw_src:
                continue
            # Canonical <link> hrefs are absolute on our own origin by
            # design; every other absolute subresource is foreign.
            if kind == "link" and "canonical" in (_attr_value(tag, "rel") or "").lower().split():
                continue
            if raw_src.lower().startswith("data:") and kind in _DATA_OK_TAGS:
                continue  # CSP img-src allows data: images/media placeholders
            # Subresources must be same-origin files: any scheme (https:,
            # javascript:, data: script, blob:, file:) or a
            # protocol-relative URL is a third-party dependency.
            if raw_src.startswith("//") or re.match(r"(?i)[a-z][a-z0-9+.-]*:", raw_src):
                fail(f"{rel}: external {kind} ref {raw_src[:80]} (zero third-party subresources)")
                continue
            src = raw_src.split("?")[0].split("#")[0]
            if src in ("", "#"):
                continue
            target = (ROOT / src[1:]) if src.startswith("/") else (f.parent / src)
            target = Path(os.path.normpath(target))
            if ROOT not in target.parents and target != ROOT:
                fail(f"{rel}: {kind} ref escapes repo root {raw_src}")
            elif not target.exists():
                fail(f"{rel}: broken {kind} ref {raw_src}")
    for tm in re.finditer(r"<(?:a|area)\b[^>]*>", t, re.I):
        href = _attr_value(tm.group(0), "href")
        if href is None:
            continue
        # href=javascript:... (quoted or not) is script execution on
        # click, never a legitimate navigation on this site.
        if re.match(r"(?i)\s*(?:javascript|vbscript|data)\s*:", href):
            fail(f"{rel}: dangerous href scheme: {href[:80]}")
            continue
        if href.startswith(("http", "mailto:", "tel:", "#")) or href in ("", "./", "/"):
            continue
        clean = href.split("#")[0].split("?")[0]
        if clean in ("", "./", "/"):
            continue
        target = (ROOT / clean[1:]) if clean.startswith("/") else (f.parent / clean)
        target = Path(os.path.normpath(target))
        if ROOT not in target.parents and target != ROOT:
            fail(f"{rel}: link escapes repo root {href}")
        elif target.is_dir():
            if not (target / "index.html").exists():
                fail(f"{rel}: broken dir link {href}")
        elif not target.exists():
            fail(f"{rel}: broken link {href}")

# SEO: titles must be unique across pages
_titles: dict[str, str] = {}
for f in HTML_FILES:
    rel = f.relative_to(ROOT).as_posix()
    t = _strip_html_comments(f.read_text(encoding="utf-8"))
    m = re.search(r"<title[^>]*>(.*?)</title\s*>", t, re.S | re.I)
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
# README version drift: badge, release link (when pinned to a tag) and
# the Versioning section must match VERSION (a bumped VERSION with a
# stale badge/release link advertises the wrong release).
if re.fullmatch(r"\d+\.\d+\.\d+", _ver):
    _readme_ver = (ROOT / "README.md").read_text(encoding="utf-8") if (ROOT / "README.md").exists() else ""
    _ver_pins = [
        (r"badge/version-(\d+\.\d+\.\d+)-", "README version badge", True),
        (r"\[Release v(\d+\.\d+\.\d+)\]\(https://github\.com/NaaBTech/naab-tools/releases/tag/v(\d+\.\d+\.\d+)\)", "README release link", False),
        (r"currently\s*\n?\s*\*\*`(\d+\.\d+\.\d+)`\*\*", "README versioning section", True),
        (r"git tag v(\d+\.\d+\.\d+)", "README git tag example", True),
    ]
    for _pat, _label, _required in _ver_pins:
        _found = re.findall(_pat, _readme_ver)
        _flat = [g for tup in _found for g in (tup if isinstance(tup, tuple) else (tup,))]
        if not _flat:
            if _required:
                fail(f"{_label} missing (must pin to VERSION {_ver})")
            elif _label == "README release link" and not re.search(
                r"\[Releases\]\(https://github\.com/NaaBTech/naab-tools/releases\)", _readme_ver
            ):
                fail(f"{_label} missing (expected Releases index link or pin to VERSION {_ver})")
        elif any(v != _ver for v in _flat):
            fail(f"{_label} drift: found {sorted(set(_flat))}, VERSION is {_ver}")
    ok(f"README version pins match VERSION {_ver} (badge, release link, versioning, tag)")

# JS-rendered UI must use SVG icons too (encoder.js holds codec data tables)
for jf in sorted(list((ROOT / "js").rglob("*.js")) + list((ROOT / "js").rglob("*.mjs"))):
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
for _wk in ("hash-worker.js", "aes-worker.js", "regex-worker.js"):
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
    if md.get("start_url") != "../" or md.get("scope") != "../" or md.get("display") != "standalone":
        fail(f"manifest start_url/scope/display drift: {md.get('start_url')!r}/{md.get('scope')!r}/{md.get('display')!r}")
    for ic in md.get("icons", []):
        _check_manifest_icon(ic, "icon")
    for sc in md.get("shortcuts", []):
        if "icons" not in sc or not sc["icons"]:
            fail(f"manifest shortcut missing icons: {sc.get('name', sc.get('url'))}")
        for sic in sc.get("icons", []):
            _check_manifest_icon(sic, "shortcut")
        url = sc.get("url", "")
        # Relative shortcut URLs resolve against the manifest location
        # (assets/), so "../encoder/" -> encoder/index.html. Previously
        # only root-absolute URLs were checked, and the shipped relative
        # shortcuts were never verified at all.
        if not url or url.startswith("//") or re.match(r"(?i)[a-z][a-z0-9+.-]*:", url):
            fail(f"manifest shortcut url must be a local relative/absolute path: {url!r}")
        else:
            clean = url.split("#")[0].split("?")[0]
            base = ROOT if clean.startswith("/") else (ROOT / "assets")
            fp = Path(os.path.normpath(base / clean.lstrip("/")))
            if ROOT not in fp.parents and fp != ROOT:
                fail(f"manifest shortcut escapes repo root: {url}")
            elif clean.endswith("/") or fp.is_dir():
                if not (fp / "index.html").exists():
                    fail(f"manifest shortcut has no page: {url}")
            elif not fp.exists():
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
    _shell = [e for e in (a or b for a, b in re.findall(r"'([^']+)'|\"([^\"]+)\"", re.sub(r"//[^\n]*", "", _shell_block.group(1)))) if e.startswith("./")] if _shell_block else []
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
    for _jf in sorted(list((ROOT / "js").rglob("*.js")) + list((ROOT / "js").rglob("*.mjs"))):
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
    for _u in tree.getroot().findall("s:url", ns):
        for _tag in ("priority", "changefreq"):
            _vals = _u.findall(f"s:{_tag}", ns)
            if len(_vals) > 1:
                fail(f"sitemap duplicate <{_tag}> for one URL")
        _pri = _u.find("s:priority", ns)
        if _pri is not None:
            try:
                _pv = float((_pri.text or "").strip())
                if not 0.0 <= _pv <= 1.0:
                    fail(f"sitemap priority out of range 0.0-1.0: {_pri.text}")
            except ValueError:
                fail(f"sitemap priority is not a number: {_pri.text}")
        _cf = _u.find("s:changefreq", ns)
        if _cf is not None and (_cf.text or "").strip() not in (
                "always", "hourly", "daily", "weekly", "monthly", "yearly", "never"):
            fail(f"sitemap changefreq not in the allowed set: {_cf.text}")
    ok(f"sitemap ({len(urls)} urls)")
except Exception as e:
    fail(f"sitemap invalid: {e}")

rob = (ROOT / "robots.txt").read_text(encoding="utf-8")
_rob_lines = [ln.strip() for ln in rob.splitlines() if ln.strip() and not ln.strip().startswith("#")]
# Exact rule-set: appending "Disallow: /" (deindex the whole site) or a
# foreign Sitemap: pointer must fail, not merely coexist with the good
# lines a substring check looked for.
_ROB_EXPECTED = ["User-agent: *", "Allow: /",
                 "Sitemap: https://naabtools.ir/sitemap.xml"]
if _rob_lines != _ROB_EXPECTED:
    fail(f"robots.txt rule-set drift: got {_rob_lines}, want exactly {_ROB_EXPECTED} "
         "(no Disallow: / — it would deindex the site, and 404.html must stay "
         "crawlable so its noindex is seen; Sitemap must be the production URL)")
else:
    ok("robots.txt exact rule-set")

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
for jf in sorted(list((ROOT / "js").rglob("*.js")) + list((ROOT / "js").rglob("*.mjs")) + ([ROOT / "sw.js"] if (ROOT / "sw.js").exists() else [])):
    t = jf.read_text(encoding="utf-8")
    rel = jf.relative_to(ROOT).as_posix()
    t_nc = re.sub(r"(?m)^\s*//.*$", "", t)
    for pat, label in [(r"console\.log", "console.log"), (r"console\.debug", "console.debug"), (r"(?<![\w'\"`])debugger(?![\w'\"`])", "debugger"),
                       (r"\beval\s*\(", "eval("), (r"\[\s*['\"]eval['\"]\s*\]", "['eval']"),
                       (r"new\s+Function\s*\(", "new Function"), (r"Function\s*\(\s*['\"]", "Function('"),
                       (r"document\.write\s*\(", "document.write")]:
        if re.search(pat, t_nc):
            fail(f"{rel}: contains {label}")
            bad += 1
if bad == 0:
    ok("JS hygiene (no log/debugger/eval)")

# Stylesheet subresources: css/style.css is precached and CSP style-src
# 'self' — an external url()/@import (webfont, tracker pixel) is a
# third-party load the HTML scan cannot see. data: URIs (the inline SVG
# chevrons) and local relative paths are the only allowed forms.
try:
    _css_bad = 0
    for _cf in sorted((ROOT / "css").rglob("*.css")):
        _crel = _cf.relative_to(ROOT).as_posix()
        _ctext = re.sub(r"/\*.*?\*/", "", _cf.read_text(encoding="utf-8"), flags=re.S)
        if re.search(r"@import\b", _ctext, re.I):
            fail(f"{_crel}: @import present (single precached stylesheet; imports are unprecached loads)")
            _css_bad += 1
        for _um in re.finditer(r"""url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)""", _ctext, re.I):
            _u = next((g for g in _um.groups() if g is not None), "").strip()
            if not _u or _u.startswith("#") or _u.lower().startswith("data:"):
                continue
            if _u.startswith("//") or re.match(r"(?i)[a-z][a-z0-9+.-]*:", _u):
                fail(f"{_crel}: external CSS url() {_u[:80]} (zero third-party subresources)")
                _css_bad += 1
        for _um in re.finditer(r"""(?:-webkit-)?image-set\(([^)]*)\)""", _ctext, re.I):
            for _sm in re.finditer(r"""["']([^"']+)["']""", _um.group(1)):
                _u = _sm.group(1).strip()
                if _u.startswith("//") or re.match(r"(?i)(?:https?|javascript|blob|file):", _u):
                    fail(f"{_crel}: external CSS image-set() {_u[:80]} (zero third-party subresources)")
                    _css_bad += 1
    if not _css_bad:
        ok("CSS has no external url()/@import")
except Exception as e:
    fail(f"CSS subresource check failed: {e}")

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
# Anchored to NON-COMMENT lines: a commented-out directive must not satisfy
# the check while the live config lacks it.
_ht_live = "\n".join(ln for ln in ht.splitlines() if not ln.strip().startswith("#"))
for needle in ["Content-Security-Policy", "frame-ancestors 'none'", "ErrorDocument 404 /404.html", "X-Frame-Options", "REQUEST_METHOD"]:
    if needle not in _ht_live:
        fail(f".htaccess missing (non-comment line): {needle}")
ok(".htaccess headers") if all(n in _ht_live for n in ["Content-Security-Policy", "frame-ancestors"]) else None

# Pinned security-header set: presence checks pass a WEAKENED value
# (X-Frame-Options SAMEORIGIN, HSTS max-age=0, a trimmed
# Permissions-Policy) and pass deletion of every header nobody named.
# Pin name+value exactly, exactly once, in BOTH server configs; the CSP
# itself is pinned by the exact directive-map check below.
_PINNED_HEADERS = {
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=(), camera=(), microphone=(), payment=(), usb=(), fullscreen=(), browsing-topics=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Permitted-Cross-Domain-Policies": "none",
    "Origin-Agent-Cluster": "?1",
}
try:
    _pin_by_lower = {k.lower(): (k, v) for k, v in _PINNED_HEADERS.items()}
    # .htaccess: exactly one `Header always set NAME "value"` per pinned
    # header (HSTS additionally carries env=HTTPS), not nested inside a
    # conditional Files/FilesMatch/If block that would scope it away,
    # and no unset/append/edit line touching a pinned name.
    _ht_records = {k: [] for k in _PINNED_HEADERS}
    _containers: list[str] = []
    for _ln in ht.splitlines():
        _s = _ln.strip()
        if not _s or _s.startswith("#"):
            continue
        _cm = re.match(r"(?i)<(/?)(IfModule|If|FilesMatch|Files|Directory|Location|Limit|LimitExcept)\b", _s)
        if _cm:
            if _cm.group(1):
                if _containers and _containers[-1].lower() == _cm.group(2).lower():
                    _containers.pop()
            else:
                _containers.append(_cm.group(2))
            continue
        _hm = re.match(r"(?i)Header\s+(?:(always|onsuccess)\s+)?(set|unset|append|merge|edit\*?|setifempty|add|echo)\s+([A-Za-z0-9-]+)\b\s*(.*)$", _s)
        if _hm and _hm.group(3).lower() in _pin_by_lower:
            _ht_records[_pin_by_lower[_hm.group(3).lower()][0]].append(
                (_hm.group(1), _hm.group(2).lower(), _hm.group(4).strip(), tuple(_containers)))
    for _name, _want in _PINNED_HEADERS.items():
        _recs = _ht_records[_name]
        _want_rest = f'"{_want}"' + (" env=HTTPS" if _name == "Strict-Transport-Security" else "")
        if len(_recs) != 1:
            fail(f".htaccess: pinned header {_name} must appear exactly once, found {len(_recs)}")
        elif (_recs[0][0] or "").lower() != "always" or _recs[0][1] != "set" or _recs[0][2] != _want_rest:
            fail(f".htaccess: pinned header {_name} weakened/altered: Header {_recs[0][1]} ... {_recs[0][2]} (want always set {_want_rest})")
        elif any(c.lower() != "ifmodule" for c in _recs[0][3]):
            fail(f".htaccess: pinned header {_name} is scoped inside {_recs[0][3]} (must apply site-wide)")
    # _headers: the /* block carries each pinned header exactly once with
    # the exact value; no other block may redefine one differently.
    _hd_text = (ROOT / "_headers").read_text(encoding="utf-8")
    _hd_blocks: dict[str, list[tuple[str, str]]] = {}
    _cur = None
    for _ln in _hd_text.splitlines():
        if not _ln.strip() or _ln.lstrip().startswith("#"):
            continue
        if not _ln[0].isspace():
            _cur = _ln.strip()
            _hd_blocks.setdefault(_cur, [])
        elif _cur is not None and ":" in _ln:
            _hn, _hv = _ln.strip().split(":", 1)
            _hd_blocks[_cur].append((_hn.strip(), _hv.strip()))
    _star = _hd_blocks.get("/*", [])
    for _name, _want in _PINNED_HEADERS.items():
        _vals = [v for n, v in _star if n.lower() == _name.lower()]
        if _vals != [_want]:
            fail(f"_headers: pinned header {_name} in /* must be exactly {_want!r} once, found {_vals}")
    for _pat, _hdrs in _hd_blocks.items():
        for _hn, _hv in _hdrs:
            _clean_hn = _hn.lstrip("!").strip().lower()
            if _clean_hn in _pin_by_lower and (_hn.startswith("!") or _hv != _pin_by_lower[_clean_hn][1]):
                fail(f"_headers: {_pat} alters/detaches pinned header {_hn} as {_hv!r} (want {_pin_by_lower[_clean_hn][1]!r})")
    ok(f"pinned security headers ({len(_PINNED_HEADERS)} exact values in .htaccess + _headers)")
except Exception as e:
    fail(f"pinned security header check failed: {e}")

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
    _ipdns_html = _strip_html_comments((ROOT / "ipdns" / "index.html").read_text(encoding="utf-8"))
    _pm = (re.search(r'''http-equiv=(["'])Content-Security-Policy\1\s+content=(["'])(?P<cc>.+?)\2''', _ipdns_html)
           or re.search(r'''content=(["'])(?P<cc>.+?)\1\s+http-equiv=(["'])Content-Security-Policy\3''', _ipdns_html))
    _page_csp = _pm.group("cc") if _pm else ""
    if not _fetch_hosts:
        fail("CSP-vs-fetch check found no hosts in js/tools/ipdns.js (regex drift?)")
    for _h in sorted(_fetch_hosts):
        if _h not in _page_csp:
            fail(f"ipdns CSP drift: js/tools/ipdns.js fetches {_h} but ipdns/index.html connect-src lacks it")
        if _h not in _ht_live:
            fail(f".htaccess CSP drift: js/tools/ipdns.js fetches {_h} but .htaccess CSP lacks it")
    ok(f"ipdns CSP covers fetch hosts ({len(_fetch_hosts)})")
except Exception as e:
    fail(f"CSP-vs-fetch check failed: {e}")

# _headers (Cloudflare Pages mirror) must carry the same connect-src
# allow-list as .htaccess + the ipdns meta CSP — three-way parity, otherwise
# one hosting target silently breaks lookups while CI stays green.
try:
    _htext = (ROOT / "_headers").read_text(encoding="utf-8")
    # Anchored to indented NON-COMMENT header lines, exactly one: a
    # commented-out strict CSP must not mask a widened live one, and a
    # second CSP header (browsers intersect, hosts may replace) is drift.
    _hd_csps = [ln.strip().split(":", 1)[1].strip() for ln in _htext.splitlines()
                if ln[:1].isspace() and ln.strip().lower().startswith("content-security-policy:")]
    if len(_hd_csps) != 1:
        fail(f"_headers must carry exactly one Content-Security-Policy header line, found {len(_hd_csps)}")
    _hm = re.match(r"(.+)", _hd_csps[0]) if _hd_csps else None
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
    _ht_hosts = _connect_hosts(_ht_live)
    _hd_hosts = _connect_hosts(_hcsp) if _hm else set()
    for _hh in sorted(_ht_hosts - _hd_hosts):
        fail(f"_headers connect-src drift vs .htaccess: missing {_hh}")
    # Exact server-CSP parity in BOTH directions: _headers and .htaccess
    # must be identical directive maps, and that map must be exactly the
    # ipdns meta policy plus frame-ancestors (which meta cannot enforce).
    # The one-directional host check above passes extra widened hosts.
    _expected_server = _expected_meta_csp(True)
    _expected_server["frame-ancestors"] = frozenset({"'none'"})
    # .htaccess CSP anchored to non-comment Header lines, exactly one.
    _ht_csps = re.findall(r'(?im)^[ \t]*Header\s+(?:always\s+)?set\s+Content-Security-Policy\s+"([^"]+)"', _ht_live)
    if len(_ht_csps) != 1:
        fail(f".htaccess must carry exactly one Content-Security-Policy Header line, found {len(_ht_csps)}")
    _ht_csp, _ht_dup = _parse_csp(_ht_csps[0]) if _ht_csps else ({}, True)
    _hd_csp, _hd_dup = _parse_csp(_hcsp) if _hm else ({}, True)
    if _ht_dup or _hd_dup:
        fail("server CSP has a duplicate directive (.htaccess or _headers)")
    if _ht_csp != _expected_server:
        _diff = sorted(set(_ht_csp) ^ set(_expected_server)) or sorted(k for k in _expected_server if _ht_csp.get(k) != _expected_server[k])
        fail(f".htaccess CSP differs from the pinned server policy in directive(s): {', '.join(_diff)}")
    if _hd_csp != _ht_csp:
        _diff = sorted(set(_hd_csp) ^ set(_ht_csp)) or sorted(k for k in _ht_csp if _hd_csp.get(k) != _ht_csp[k])
        fail(f"_headers CSP differs from .htaccess CSP in directive(s): {', '.join(_diff)}")
    if not any(ln[:1].isspace() and re.match(r"(?i)Strict-Transport-Security:\s*max-age=31536000; includeSubDomains$", ln.strip())
               for ln in _htext.splitlines()):
        fail("_headers missing exact HSTS (max-age=31536000; includeSubDomains, no preload)")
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
# connect-src 'self', so a new fetch()/XHR there would break at runtime
# while CI stays green. WebSocket/EventSource/sendBeacon are banned in
# EVERY module including ipdns.js (and sw.js): no page's CSP allows a
# socket/stream/beacon channel, and ipdns's fetch allowlist must not
# become a side door for one.
for _jf in sorted(list((ROOT / "js").rglob("*.js")) + list((ROOT / "js").rglob("*.mjs"))
                  + ([ROOT / "sw.js"] if (ROOT / "sw.js").exists() else [])):
    _jt = _jf.read_text(encoding="utf-8")
    _jt_nc = re.sub(r"(?m)^\s*//.*$", "", _jt)  # ignore full-line comments
    for _pat, _label in [(r"(?<![\w$])WebSocket\s*\(", "WebSocket("),
                         (r"(?<![\w$])EventSource\s*\(", "EventSource("),
                         (r"sendBeacon\s*\(", "sendBeacon(")]:
        if re.search(_pat, _jt_nc):
            fail(f"{_jf.relative_to(ROOT).as_posix()}: uses {_label} (banned in all JS, ipdns.js included)")
    if _jf.name in ("ipdns.js", "sw.js"):
        continue
    for _pat, _label in [(r"(?<![\w$])fetch\s*\(", "fetch("),
                         (r"(?<![\w$])XMLHttpRequest", "XMLHttpRequest"),
                         (r"(?<![\w$])import\s*\(", "dynamic import("),
                         (r"importScripts\s*\(", "importScripts("),
                         (r"new\s+Image\s*\(", "new Image("),
                         (r"(?<![\w$])RTCPeerConnection\s*\(", "RTCPeerConnection("),
                         (r"(?<![\w$])WebTransport\s*\(", "WebTransport(")]:
        if _label == "dynamic import(" and _jf.name in ("app.js", "revshell.js"):
            continue  # app.js lazy-loads tool modules; revshell is Go template text
        if re.search(_pat, _jt_nc):
            fail(f"{_jf.relative_to(ROOT).as_posix()}: uses {_label} outside ipdns.js (needs CSP connect-src update)")
ok("no off-origin calls outside ipdns.js; no WebSocket/EventSource/sendBeacon anywhere")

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
    _shell_items = [a or b for a, b in re.findall(r"'([^']+)'|\"([^\"]+)\"", re.sub(r"//[^\n]*", "", _sw[_s0:_s1]))]
    if not _shell_items:
        fail("sw.js: APP_SHELL not found or empty (precache gate skipped)")
    else:
        for _e, _n in Counter(_shell_items).items():
            if _n > 1:
                fail(f"sw.js: duplicate APP_SHELL entry {_e} x{_n}")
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
        _t = _strip_html_comments(_f.read_text(encoding="utf-8"))
        for _m in re.finditer(r"<button\b[^>]*>", _t, re.I):
            _close_m = re.search(r"</button\s*>", _t[_m.end():], re.I)
            _close = _m.end() + _close_m.start() if _close_m else -1
            if _close < 0:
                continue
            _inner = re.sub(r"<[^>]+>", "", _t[_m.end():_close])
            if _inner.strip() or re.search(r'aria-(?:label|labelledby)\s*=\s*(?:"[^"]*\S[^"]*"|\'[^\']*\S[^\']*\')', _m.group(0), re.I):
                continue
            fail(f"{_rel}: icon-only <button> lacks aria-label: {_m.group(0)[:80]}")
        _svg_pos = 0
        while True:
            _sm = re.search(r"<svg\b", _t[_svg_pos:], re.I)
            if not _sm:
                break
            _sstart = _svg_pos + _sm.start()
            _send_m = re.search(r"</svg\s*>", _t[_sstart:], re.I)
            if not _send_m:
                break
            _send = _sstart + _send_m.end()
            _sv = _t[_sstart:_send]
            _svg_pos = _send
            if re.search(r"aria-hidden=[\"']?true", _sv, re.I) or re.search(r"<title\b", _sv, re.I) or (re.search(r"role=(['\"])img\1", _sv, re.I) and re.search(r"aria-label", _sv, re.I)):
                continue
            fail(f"{_rel}: inline SVG is neither hidden nor titled: {_sv[:80]}")
        _label_opens = [(_m.start(), _m.group(0)) for _m in re.finditer(r"<label\b[^>]*>", _t, re.I)]
        _label_closes = [_m.start() for _m in re.finditer(r"</label\s*>", _t, re.I)]
        _events = sorted([(p, "o", tag) for p, tag in _label_opens] + [(p, "c", "") for p in _label_closes])
        _stack: list[int] = []
        _wraps: list[tuple[int, int]] = []
        for _pos, _kind, _tag in _events:
            if _kind == "o":
                _stack.append(_pos)
            elif _stack:
                _wraps.append((_stack.pop(), _pos))
        for _m in re.finditer(r"<(?:input|select|textarea)\b[^>]*>", _t, re.I):
            _tg = _m.group(0)
            if re.search(r'''aria-(?:label|labelledby)=("[^"]+"|'[^']+')|title=("[^"]+"|'[^']+')''', _tg, re.I):
                continue
            _m2 = re.search(r"""\bid\s*=\s*(["'])([^"']+)\1""", _tg, re.I)
            if _m2 and re.search(r"<label\b[^>]*\bfor\s*=\s*(['\"])" + re.escape(_m2.group(2)) + r"\1", _t, re.I):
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
        _t = _strip_html_comments(_f.read_text(encoding="utf-8"))
        _heads = [
            (int(_m.group(1)), re.sub(r"<[^>]+>", "", _m.group(2)).strip())
            for _m in re.finditer(r"<h([1-6])\b[^>]*>(.*?)</h\1\s*>", _t, re.S | re.I)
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


# Org consistency (NaaBTech standard): README brand logo + footer cannot
# drift back to the old text-only header. Logos live in docs/brand/ so
# they never enter dist/precache (no SW bump for a README-only change).
try:
    _readme_org = (ROOT / "README.md").read_text(encoding="utf-8")
    for _req in ('srcset="docs/brand/logo-dark.svg"',
                 'src="docs/brand/logo-light.svg" alt="NaaB Tools" width="520"',
                 'Part of [NaaB Tech](https://github.com/NaaBTech)'):
        if _req not in _readme_org:
            fail(f"README.md: org consistency missing {_req!r}")
    _missing = [x for x in ("docs/brand/logo-light.svg", "docs/brand/logo-dark.svg", ".editorconfig") if not (ROOT / x).exists()]
    for _logo in _missing:
        fail(f"{_logo}: missing (org consistency standard)")
    if not _missing and all(x in _readme_org for x in ('srcset="docs/brand/logo-dark.svg"', 'Part of [NaaB Tech](https://github.com/NaaBTech)')):
        ok("org consistency (README brand logo, Part of NaaB Tech, .editorconfig)")
except Exception as e:
    fail(f"org consistency check failed: {e}")

print(f"\n{len(errors)} error(s)")
sys.exit(1 if errors else 0)
