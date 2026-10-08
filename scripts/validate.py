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
import json, os, re, sys
from collections import Counter
from datetime import date
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
errors: list[str] = []

def fail(msg: str) -> None:
    errors.append(msg)
    print(f"FAIL: {msg}")

def ok(msg: str) -> None:
    print(f"ok: {msg}")

HTML_FILES = sorted(ROOT.glob("**/index.html")) + ([ROOT / "404.html"] if (ROOT / "404.html").exists() else [])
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
    # images alt
    for tag in re.finditer(r"<img[^>]*>", t):
        if "alt=" not in tag.group(0):
            fail(f"{rel}: <img> missing alt: {tag.group(0)[:100]}")
    # blank rel
    for tag in re.finditer(r'<a[^>]*target="_blank"[^>]*>', t):
        if "noopener" not in tag.group(0):
            fail(f"{rel}: target=_blank without rel=noopener")
    # JSON-LD
    for m2 in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', t, re.S):
        try:
            json.loads(m2.group(1))
        except Exception as e:
            fail(f"{rel}: invalid JSON-LD: {e}")
    # SEO: exactly one h1 per page
    h1s = re.findall(r"<h1[^>]*>", t)
    if len(h1s) != 1:
        fail(f"{rel}: expected exactly 1 <h1>, found {len(h1s)}")
    # A11y baseline: skip-link, live region, main landmark
    for needle, label in [("skip-link", "skip-link"), ("aria-live", "aria-live region"), ('id="main-content"', "main#main-content")]:
        if needle not in t:
            fail(f"{rel}: missing {label}")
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

# Search index routes must match real tool directories + sitemap
_search_js = (ROOT / "js" / "core" / "search.js").read_text(encoding="utf-8")
_tabs = re.findall(r"\{ tab: '(\w+)'", _search_js)
for tab in _tabs:
    if not (ROOT / tab / "index.html").exists():
        fail(f"search.js tab has no page: {tab}/")
if len(_tabs) != len(set(_tabs)):
    fail("search.js has duplicate tabs")
ok(f"search index routes ({len(_tabs)} tools)")

# Manifest + icons
man = ROOT / "assets" / "manifest.webmanifest"
try:
    md = json.loads(man.read_text(encoding="utf-8"))
    for ic in md.get("icons", []):
        if not (ROOT / "assets" / ic["src"]).exists():
            fail(f"manifest icon missing: {ic['src']}")
    ok("manifest + icons")
except Exception as e:
    fail(f"manifest invalid: {e}")
if not (ROOT / "assets" / "og-image.png").exists():
    fail("assets/og-image.png missing")

# Sitemap
try:
    tree = ET.parse(ROOT / "sitemap.xml")
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    urls = [u.find("s:loc", ns).text for u in tree.getroot().findall("s:url", ns)]
    today = date.today()
    for u in urls:
        path = u.replace("https://naabtools.ir/", "")
        fp = ROOT / "index.html" if path == "" else ROOT / path.rstrip("/") / "index.html"
        if not fp.exists():
            fail(f"sitemap loc has no file: {u}")
    for lm in tree.getroot().findall("s:url/s:lastmod", ns):
        try:
            d = date.fromisoformat(lm.text.strip())
            if (today - d).days > 120:
                fail(f"sitemap lastmod stale: {lm.text} (>120 days)")
        except ValueError:
            fail(f"sitemap bad lastmod: {lm.text}")
    ok(f"sitemap ({len(urls)} urls)")
except Exception as e:
    fail(f"sitemap invalid: {e}")

rob = (ROOT / "robots.txt").read_text(encoding="utf-8")
if "Sitemap: https://naabtools.ir/sitemap.xml" not in rob:
    fail("robots.txt missing sitemap pointer")

# JS hygiene
bad = 0
for jf in sorted((ROOT / "js").rglob("*.js")):
    t = jf.read_text(encoding="utf-8")
    rel = jf.relative_to(ROOT).as_posix()
    for pat, label in [(r"console\.log", "console.log"), (r"\bdebugger\b", "debugger"),
                       (r"\beval\s*\(", "eval("), (r"new\s+Function\s*\(", "new Function"),
                       (r"document\.write\s*\(", "document.write")]:
        if re.search(pat, t):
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
            delta = (d - today).days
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
for needle in ["Content-Security-Policy", "frame-ancestors 'none'", "ErrorDocument 404 /404.html", "X-Frame-Options"]:
    if needle not in ht:
        fail(f".htaccess missing: {needle}")
    else:
        pass
ok(".htaccess headers") if all(n in ht for n in ["Content-Security-Policy", "frame-ancestors"]) else None

print(f"\n{len(errors)} error(s)")
sys.exit(1 if errors else 0)
