/*
 * NaaB Tools — Modern Privacy-First Web Tools Suite
 * Copyright (c) 2026 NaaB Tech <tools@naabtech.ir>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * Additional terms under AGPLv3 Section 7 apply; see LEGAL/COPYRIGHT-POLICY.md
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * NaaB Tools — Google Dork Builder Tool Module
 */

import { $, escapeHtml, toast, copyText, clearChildren, showUndo, onCtrlEnter } from '../core/utils.js';

export const DORK_OPS = ['site', 'intitle', 'inurl', 'intext', 'filetype'];

export function quoteIfNeeded(v) {
  // Google treats a space as AND — wrap multi-word operator values in quotes.
  // Preserve leading "-" (negation) OUTSIDE the quotes: -"my site" is valid,
  // " -my site" changes semantics (minus becomes part of the phrase).
  // Repeated leading dashes collapse to one negation (--foo is not a
  // double negation Google understands).
  let neg = '';
  let val = String(v);
  if (val.startsWith('-')) { neg = '-'; val = val.replace(/^-+/, ''); }
  // A value that is exactly one balanced quoted phrase (no inner quotes)
  // is already correct — keep it verbatim.
  if (/^"[^"]*"$/.test(val)) return `${neg}${val}`;
  // Any other embedded quote is stray: Google has no quote-escape inside a
  // phrase, so a"b / "a b"c / say "hi" there would break the phrase (or
  // leak the rest of the query into it). Strip the stray quotes, then
  // re-quote only when the result is multi-word.
  const stripped = val.replace(/"/g, '');
  if (/\s/.test(stripped)) return `${neg}"${stripped}"`;
  return `${neg}${stripped}`;
}

// Pure query builder (testable): fields -> query string
// Negation lives OUTSIDE the operator (-site:x, never site:-x).
function emitOp(op, v) {
  const raw = String(v || '').trim();
  const neg = raw.startsWith('-') ? '-' : '';
  // Collapse repeated leading dashes: --foo.com in the site field is a
  // negated site, not site:-foo.com (a value Google reads literally).
  let core = neg ? raw.replace(/^-+/, '').trim() : raw;
  if (!core) return '';
  if (op === 'site') {
    // site:https://example.com/ — strip the scheme (and a root-only
    // trailing slash); a real path is kept (site:example.com/admin).
    core = core.replace(/^https?:\/\//i, '').replace(/^([^/\s]+)\/$/, '$1');
    // A scheme-only or punctuation-only remainder ("https:///", "/",
    // "https://?a=b") has no host: emitting site:/ or site:?a=b would
    // produce a meaningless operator instead of dropping the field.
    if (!core || /^[/:?#]/.test(core) || !/[\p{L}\p{N}]/u.test(core)) return '';
  } else if (op === 'filetype') {
    // filetype:.pdf — the leading dot is extension punctuation, not part
    // of the type Google matches.
    core = core.replace(/^\.+/, '');
    if (!core) return '';
  }
  return `${neg}${op}:${quoteIfNeeded(core)}`;
}

export function buildDorkQuery({ site = '', intitle = '', inurl = '', intext = '', filetype = '', keyword = '' } = {}) {
  // Cap every input at the single choke point (not just at the DOM call
  // site): this runs per keystroke, and an uncapped caller — present or
  // future — would copy megabytes across fields/freeform/preview each time.
  const cap = (v) => String(v ?? '').slice(0, 10000);
  const parts = [];
  for (const [op, v] of [['site', cap(site)], ['intitle', cap(intitle)], ['inurl', cap(inurl)], ['intext', cap(intext)], ['filetype', cap(filetype)]]) {
    const chunk = emitOp(op, v);
    if (chunk) parts.push(chunk);
  }
  const kw = cap(keyword).trim();
  if (kw) parts.push(kw);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

// True when a query uses syntax the five structured fields cannot
// represent: parentheses, boolean operators, or extended operators
// (ext:, allintext:, before:, ...). Such queries round-trip verbatim
// through the keyword field instead of being destructured (and corrupted).
export function isUnstructuredDork(query) {
  // Quoted phrases are literal text: OR / AND / parentheses / operator-like
  // words inside "..." are phrase content, not query structure, and must
  // not force the whole query into the keyword field. An unbalanced quote
  // swallows the rest of the query as phrase content, mirroring Google.
  const q = String(query || '').replace(/"[^"]*"?/g, '""');
  if (/[()]/.test(q)) return true;
  if (/(^|\s)(OR|AND)(\s|$)/.test(q)) return true;
  const found = q.match(/(?:^|\s)-?[A-Za-z][A-Za-z0-9]*:(?!\/\/)/g) || [];
  for (const t of found) {
    const op = t.trim().replace(/^-/, '').slice(0, -1).toLowerCase();
    if (!DORK_OPS.includes(op)) return true;
  }
  return false;
}

// Pure query parser (testable): query -> { site, intitle, ..., keyword }
export function parseDorkQuery(query) {
  const out = { site: '', intitle: '', inurl: '', intext: '', filetype: '', keyword: '' };
  // Operator-aware: keeps intitle:"admin login" as ONE token; leading "-" (negation) stays with the token
  const tokenRe = /(-?\w+:-?"[^"]*"|-?\w+:\S+|"[^"]*"|\S+)/g;
  const remaining = [];
  let m;
  while ((m = tokenRe.exec(query)) !== null) {
    const tok = m[1];
    const neg = tok.startsWith('-');
    const core = neg ? tok.slice(1) : tok;
    const colon = core.indexOf(':');
    if (colon > 0) {
      const op = core.slice(0, colon).toLowerCase();
      const val = core.slice(colon + 1).replace(/^(-?)"(.*)"$/, '$1$2');
      if (DORK_OPS.includes(op)) {
        // First occurrence fills the structured field; repeats and
        // negations-of-repeats stay verbatim in keyword so
        // `site:a site:b` and `site:x -site:y` survive a
        // freeform -> fields -> freeform round-trip unchanged.
        if (!out[op]) out[op] = (neg ? '-' : '') + val;
        else remaining.push(tok);
        continue;
      }
    }
    remaining.push(tok);
  }
  out.keyword = remaining.join(' ').replace(/\s+/g, ' ').trim();
  return out;
}

export function initDorkTool() {
  const dorkSearchBtn = $('dorkSearchBtn');
  if (!dorkSearchBtn) return;

  const dorkLibrary = [
    { category: "Directory Listings", title: "Open directory index", dork: 'intitle:"index of"' },
    { category: "Directory Listings", title: "Parent directory", dork: 'intitle:"index of" "parent directory"' },
    { category: "Directory Listings", title: "Apache directory listing", dork: 'intitle:"index of" "server at"' },
    { category: "Directory Listings", title: "IIS directory listing", dork: 'intitle:"index of" "iis"' },
    { category: "Directory Listings", title: "Exposed /backup folders", dork: 'intitle:"index of" "/backup"' },
    { category: "Directory Listings", title: "Exposed /uploads folders", dork: 'intitle:"index of" "/uploads"' },
    { category: "Directory Listings", title: "Exposed /admin folders", dork: 'intitle:"index of" "/admin"' },
    { category: "Directory Listings", title: "Exposed /log folders", dork: 'intitle:"index of" "/logs"' },
    { category: "Directory Listings", title: "Git repos indexed", dork: '(intext:"index of /.git") ("parent directory")' },
    { category: "Configuration Files", title: "Environment (.env)", dork: 'filetype:env "DB_PASSWORD"' },
    { category: "Configuration Files", title: "Laravel .env", dork: 'filetype:env "APP_ENV"' },
    { category: "Configuration Files", title: "Django settings.py", dork: 'filetype:py intext:"SECRET_KEY"' },
    { category: "Configuration Files", title: "wp-config.php backup", dork: 'filetype:txt inurl:wp-config' },
    { category: "Configuration Files", title: "php.ini exposed", dork: 'filetype:ini inurl:php.ini' },
    { category: "Configuration Files", title: "JSON config with password", dork: 'filetype:json "password"' },
    { category: "Configuration Files", title: "YAML config with secret", dork: 'filetype:yml "password"' },
    { category: "Configuration Files", title: "Docker compose files", dork: 'filetype:yml inurl:docker-compose' },
    { category: "Configuration Files", title: "Web.config (IIS)", dork: 'filetype:config inurl:web.config' },
    { category: "Configuration Files", title: ".htpasswd files", dork: 'filetype:htpasswd' },
    { category: "Configuration Files", title: ".htaccess exposed", dork: 'filetype:htaccess' },
    { category: "Configuration Files", title: "robots.txt with paths", dork: 'inurl:robots.txt filetype:txt' },
    { category: "Database & Backups", title: "SQL dump", dork: 'filetype:sql "INSERT INTO"' },
    { category: "Database & Backups", title: "MySQL connection leak", dork: 'filetype:sql "mysql_connect"' },
    { category: "Database & Backups", title: "phpMyAdmin export", dork: 'filetype:sql "phpMyAdmin"' },
    { category: "Database & Backups", title: "Backup .bak", dork: 'filetype:bak inurl:backup' },
    { category: "Database & Backups", title: "Backup .zip", dork: 'filetype:zip inurl:backup' },
    { category: "Database & Backups", title: "Backup .tar.gz", dork: 'filetype:gz inurl:backup' },
    { category: "Database & Backups", title: "WordPress DB backup", dork: 'filetype:sql inurl:wp-content' },
    { category: "Database & Backups", title: "Exposed .mdb (Access)", dork: 'filetype:mdb inurl:database' },
    { category: "Login Panels", title: "Admin login", dork: 'intitle:"admin" inurl:login' },
    { category: "Login Panels", title: "phpMyAdmin", dork: 'intitle:phpMyAdmin' },
    { category: "Login Panels", title: "cPanel", dork: 'inurl:2082 intitle:Login' },
    { category: "Login Panels", title: "WHM", dork: 'inurl:2086 intitle:WHM' },
    { category: "Login Panels", title: "WordPress login", dork: 'inurl:wp-login.php' },
    { category: "Login Panels", title: "Magento admin", dork: 'inurl:admin intitle:"Magento"' },
    { category: "Login Panels", title: "Jenkins", dork: 'intitle:"Dashboard [Jenkins]"' },
    { category: "Login Panels", title: "Tomcat Manager", dork: 'intitle:"Tomcat Manager Application"' },
    { category: "Login Panels", title: "Webmin", dork: 'inurl:10000 intitle:Webmin' },
    { category: "Login Panels", title: "Joomla administrator", dork: 'inurl:administrator intitle:Joomla' },
    { category: "Login Panels", title: "Drupal login", dork: 'inurl:user/login intitle:"Log in"' },
    { category: "Login Panels", title: "Admin PHP portals", dork: 'site:*/admin.php inurl:admin' },
    { category: "Login Panels", title: "Admin login URLs", dork: 'inurl:admin intitle:"admin login"' },
    { category: "Sensitive Info", title: "Email lists in Excel", dork: 'filetype:xls inurl:"email.xls"' },
    { category: "Sensitive Info", title: "Password files", dork: 'filetype:txt "password"' },
    { category: "Sensitive Info", title: "Confidential PDFs", dork: 'filetype:pdf "confidential"' },
    { category: "Sensitive Info", title: "Internal use only", dork: 'filetype:pdf "internal use only"' },
    { category: "Sensitive Info", title: "SSH private keys", dork: 'filetype:pem "PRIVATE KEY"' },
    { category: "Sensitive Info", title: "VPN config (.ovpn)", dork: 'filetype:ovpn "remote"' },
    { category: "Sensitive Info", title: "Salary / HR docs", dork: 'filetype:xls intext:"salary"' },
    { category: "Sensitive Info", title: "API keys in text", dork: 'filetype:txt intext:"api_key"' },
    { category: "Sensitive Info", title: "Exposed .git config", dork: 'intitle:"index of" "/.git/config"' },
    { category: "Sensitive Info", title: "env.cgi listing", dork: 'intitle:"index of" env.cgi' },
    { category: "Sensitive Info", title: "Admin SQL files", dork: 'intext:admin ext:sql inurl:admin' },
    { category: "Sensitive Info", title: ".env listing", dork: 'intitle:"index of" .env' },
    { category: "IoT & Cameras", title: "Webcam feeds", dork: 'inurl:"viewerframe?mode=motion"' },
    { category: "IoT & Cameras", title: "Network printers", dork: 'inurl:"hp/device/this.LCDispatcher"' },
    { category: "IoT & Cameras", title: "CCTV panels", dork: 'inurl:"/cgi-bin/" intitle:"Network Camera"' },
    { category: "IoT & Cameras", title: "Hikvision DVR", dork: 'intitle:"Hikvision" inurl:"login"' },
    { category: "IoT & Cameras", title: "Router config", dork: 'intitle:"status" inurl:"/cgi-bin/"' },
    { category: "IoT & Cameras", title: "Axis cameras", dork: 'inurl:"view/view.shtml"' },
    { category: "Server Info", title: "Apache server-status", dork: 'intitle:"Apache Status"' },
    { category: "Server Info", title: "phpinfo()", dork: 'intitle:"phpinfo()"' },
    { category: "Server Info", title: "Error logs", dork: 'filetype:log intext:"error"' },
    { category: "Server Info", title: "MySQL error", dork: 'intext:"mysql_fetch_array"' },
    { category: "Server Info", title: "PHP errors/warnings", dork: 'intext:"Warning: include("' },
    { category: "Server Info", title: "Stack traces", dork: 'intext:"Stack trace:"' },
    { category: "Server Info", title: "ASP.NET error pages", dork: 'intext:"Server Error in \'/\' Application"' },
    { category: "Server Info", title: "PHP fatal errors", dork: 'filetype:log "PHP Fatal error"' },
    { category: "Vulnerabilities", title: "Exposed .git folder", dork: 'intitle:"index of" ".git"' },
    { category: "Vulnerabilities", title: "Exposed .svn folder", dork: 'intitle:"index of" ".svn"' },
    { category: "Vulnerabilities", title: "WordPress wp-content listing", dork: 'intitle:"index of" wp-content' },
    { category: "Vulnerabilities", title: "Jenkins script console", dork: 'inurl:"/script" intitle:Jenkins' },
    { category: "Vulnerabilities", title: "JBoss JMX console", dork: 'inurl:"/jmx-console/"' },
    { category: "Exposed Services", title: "Elasticsearch", dork: 'intitle:"Elasticsearch" inurl:9200' },
    { category: "Exposed Services", title: "Kibana dashboard", dork: 'intitle:"Kibana" inurl:5601' },
    { category: "Exposed Services", title: "Grafana", dork: 'intitle:"Grafana"' },
    { category: "Exposed Services", title: "RabbitMQ management", dork: 'intitle:"RabbitMQ Management"' },
    { category: "Exposed Services", title: "Mongo Express", dork: 'intitle:"Mongo Express"' },
    { category: "Recon", title: "Sitemap.xml", dork: 'inurl:sitemap.xml filetype:xml' },
    { category: "Recon", title: "Crossdomain.xml", dork: 'inurl:crossdomain.xml' },
    { category: "Recon", title: "Subdomain enumeration helper", dork: 'site:*.target.com -www' },
    { category: "Misc", title: "Open FTP servers", dork: 'intitle:"index of" "ftp"' },
    { category: "Misc", title: "WebDAV enabled", dork: 'inurl:"/webdav/"' },
    { category: "Misc", title: "phpSysInfo", dork: 'intitle:phpSysInfo' },
    { category: "Misc", title: "Adminer database tool", dork: 'intitle:Adminer' },
    { category: "Misc", title: "Test pages left open", dork: 'intitle:"Test Page for Apache"' },
    { category: "Footholds", title: "PHP web shells", dork: '(intitle:"phpshell" OR intitle:"c99shell" OR intitle:"r57shell" OR intitle:"PHP Shell") "uname"' },
    { category: "Footholds", title: "C99 shell marker", dork: 'filetype:php intext:"!C99Shell v. 1.0 beta"' },
    { category: "Footholds", title: "Shell in path", dork: 'inurl:sh3llZ/c99/' },
    { category: "Footholds", title: "SSI Web Shell", dork: 'intitle:"(SSI Web Shell)" intext:"(ls -al)"' },
    { category: "Footholds", title: "Mini Shell upload", dork: 'intitle:("Mini Shell") intext:("Upload File")' },
    { category: "Footholds", title: "Shell txt index", dork: 'intitle:("Index of") intext:("c99.txt" OR "c100.txt")' },
    { category: "Files Containing Passwords", title: "htpasswd index", dork: 'intitle:"Index of" htpasswd' },
    { category: "Files Containing Passwords", title: "pwd.db index", dork: 'intitle:"Index of" pwd.db' },
    { category: "Files Containing Passwords", title: "Password archives", dork: 'intitle:"index of" intext:"password.zip"' },
    { category: "Files Containing Passwords", title: "Pastebin admin passwords", dork: 'site:pastebin.com "admin password"' },
    { category: "Files Containing Passwords", title: "Passwords in logs", dork: 'allintext:password filetype:log' },
    { category: "Files Containing Passwords", title: "DB passwords in source", dork: 'intitle:"database.php" intext:"db_password" -git -gitlab' },
    { category: "Files Containing Passwords", title: "ENV database pair", dork: 'intext:"db_database" ext:env intext:"db_password"' },
  ];

  const dorkFields = ['dorkSite', 'dorkIntitle', 'dorkInurl', 'dorkIntext', 'dorkFiletype', 'dorkKeyword'];
  let dorkFromFree = false;
  let dorkFromFields = false;

  function syncDorkActions() {
    const q = ($('dorkFreeform')?.value || '').trim();
    const copy = $('dorkCopyBtn');
    const clear = $('dorkClearBtn');
    const search = $('dorkSearchBtn');
    if (copy) copy.disabled = !q;
    if (clear) clear.disabled = !q;
    if (search) search.disabled = !q;
  }

  function dorkBuild() {
    const val = (id) => { const el = $(id); return el ? el.value : ''; };
    return buildDorkQuery({
      site: val('dorkSite'),
      intitle: val('dorkIntitle'),
      inurl: val('dorkInurl'),
      intext: val('dorkIntext'),
      filetype: val('dorkFiletype'),
      keyword: val('dorkKeyword'),
    });
  }

  // NOTE: typing never touches the URL — queries stay in the page.
  function dorkUpdateFromFields() {
    if (dorkFromFree) return;
    dorkFromFields = true;
    const q = dorkBuild();
    const ff = $('dorkFreeform');
    const pv = $('dorkPreview');
    if (ff) {
      ff.value = q;
      // Notify live listeners (counter, freeform parser guard skips us safely)
      ff.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (pv) pv.textContent = q || '(empty query)';
    dorkFromFields = false;
    syncDorkActions();
  }

  function dorkParseFreeform(query) {
    const parsed = parseDorkQuery(query);
    const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
    setVal('dorkSite', parsed.site);
    setVal('dorkIntitle', parsed.intitle);
    setVal('dorkInurl', parsed.inurl);
    setVal('dorkIntext', parsed.intext);
    setVal('dorkFiletype', parsed.filetype);
    setVal('dorkKeyword', parsed.keyword);
  }

  function dorkUpdateFromFree() {
    if (dorkFromFields) return;
    dorkFromFree = true;
    const ff = $('dorkFreeform');
    let q = ff ? ff.value.trim() : '';
    // DoS guard: cap freeform parsing (structured fields are small; huge
    // pastes would run tokenRe + unstructured heuristics on every keystroke).
    if (q.length > 10000) q = q.slice(0, 10000);
    if (q && isUnstructuredDork(q)) {
      // Groups, OR/AND and extended operators (ext:, allintext:, ...) have
      // no structured field — keep the query verbatim in keyword so field
      // edits rebuild it unchanged instead of corrupting it.
      const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
      setVal('dorkSite', '');
      setVal('dorkIntitle', '');
      setVal('dorkInurl', '');
      setVal('dorkIntext', '');
      setVal('dorkFiletype', '');
      setVal('dorkKeyword', q);
    } else {
      dorkParseFreeform(q);
    }
    const pv = $('dorkPreview');
    if (pv) pv.textContent = q || '(empty query)';
    dorkFromFree = false;
    syncDorkActions();
  }

  dorkFields.forEach(id => {
    if ($(id)) $(id).addEventListener('input', dorkUpdateFromFields);
  });
  if ($('dorkFreeform')) $('dorkFreeform').addEventListener('input', dorkUpdateFromFree);
  syncDorkActions();

  dorkSearchBtn.addEventListener('click', () => {
    const ff = $('dorkFreeform');
    if (!ff) return;
    const q = ff.value.trim();
    if (!q) {
      toast('Build a query first');
      return;
    }
    if (q.length > 2048) {
      toast('Query is very long (>2048 chars) — Google may truncate it');
    }
    // Open via a real anchor instead of window.open(..., 'noopener'): the
    // spec makes window.open return null whenever noopener is requested, so
    // the old return-value check announced "Popup blocked" on every success.
    // An anchor keeps the user gesture, the noopener isolation and never lies
    // about the outcome (a blocked popup is simply the browser's choice).
    const a = document.createElement('a');
    a.href = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  if ($('dorkCopyBtn')) {
    $('dorkCopyBtn').addEventListener('click', async () => {
      const ffEl = $('dorkFreeform');
      if (!ffEl) return;
      const q = ffEl.value.trim();
      if (!q) {
        toast('Nothing to copy — build a query first');
        return;
      }
      const ok = await copyText(q);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  }

  if ($('dorkClearBtn')) {
    $('dorkClearBtn').addEventListener('click', () => {
      const ff = $('dorkFreeform');
      const snapshot = {
        fields: Object.fromEntries(dorkFields.map((id) => [id, $(id) ? $(id).value : ''])),
        freeform: ff ? ff.value : ''
      };
      const hadContent = Boolean(snapshot.freeform || Object.values(snapshot.fields).some(Boolean));
      dorkFields.forEach(id => { if ($(id)) $(id).value = ''; });
      if (ff) {
        ff.value = '';
        ff.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const pv = $('dorkPreview');
      if (pv) pv.textContent = '(empty query)';
      syncDorkActions();
      if (hadContent) {
        showUndo('Dork query cleared', () => {
          dorkFromFields = true;
          dorkFields.forEach((id) => {
            if ($(id)) $(id).value = snapshot.fields[id] || '';
          });
          if (ff) {
            ff.value = snapshot.freeform;
            ff.dispatchEvent(new Event('input', { bubbles: true }));
          }
          dorkFromFields = false;
          if (!snapshot.freeform) dorkUpdateFromFields();
          else dorkUpdateFromFree();
          (ff || $(dorkFields[0]))?.focus();
        });
      }
    });
  }

  function renderDorkLibrary(filter = '') {
    const norm = filter.toLowerCase().trim();
    const filtered = dorkLibrary.filter(i =>
      i.title.toLowerCase().includes(norm) ||
      i.dork.toLowerCase().includes(norm) ||
      i.category.toLowerCase().includes(norm)
    );
    const grouped = {};
    filtered.forEach(i => { (grouped[i.category] = grouped[i.category] || []).push(i); });
    const c = $('dorkLibrary');
    if (!c) return;
    clearChildren(c);
    Object.keys(grouped).forEach(cat => {
      const h = document.createElement('div');
      h.className = 'dork-cat';
      h.textContent = cat;
      c.appendChild(h);
      grouped[cat].forEach(item => {
        const d = document.createElement('div');
        d.className = 'dork-item';
        d.setAttribute('role', 'button');
        d.setAttribute('tabindex', '0');
        d.setAttribute('aria-label', 'Use dork: ' + item.title);
        d.innerHTML = `<div class="dtitle">${escapeHtml(item.title)}</div><div class="dquery">${escapeHtml(item.dork)}</div>`;
        const apply = () => {
          const ff = $('dorkFreeform');
          if (ff) {
            ff.value = item.dork;
            // Notify live listeners (counter); the direct parse below
            // already synced fields, the event only refreshes readouts
            ff.dispatchEvent(new Event('input', { bubbles: true }));
          }
          dorkUpdateFromFree();
        };
        d.addEventListener('click', apply);
        d.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            apply();
          }
        });
        c.appendChild(d);
      });
    });
    if (filtered.length === 0) {
      const e = document.createElement('div');
      e.className = 'muted';
      e.style.fontSize = '12px';
      e.textContent = 'No matching entries';
      c.appendChild(e);
    }
  }

  if ($('dorkSearch')) {
    $('dorkSearch').addEventListener('input', (e) => renderDorkLibrary(e.target.value));
  }
  renderDorkLibrary();

  const dorkCopy = $('dorkCopyBtn');
  if (dorkCopy) {
    onCtrlEnter($('dorkFreeform'), () => { if (!dorkCopy.disabled) dorkCopy.click(); });
    dorkFields.forEach((id) => {
      onCtrlEnter($(id), () => { if (!dorkCopy.disabled) dorkCopy.click(); });
    });
  }
}
