/**
 * NaaB Tools — E2E smoke test (real browser, ZERO dependencies).
 * Loads every page, runs each tool once with known inputs, and fails on
 * any page error or console error. This is the only suite that executes
 * the app the way users do: real DOM, real layout, real module loading
 * (init.js <head> pre-hydration, app.js lazy tool imports, service worker),
 * plus a keyboard/ARIA pass with CDP-level key events — custom dropdowns
 * (including the "only one expanded at a time" invariant), the Ctrl+K
 * combobox, theme persistence across a reload, and the mobile drawer's
 * modal semantics, focus trap and Escape focus restore — and a service-worker
 * pass that proves the app shell really renders offline and that a new SW
 * version purges the previous versioned cache.
 *
 * No npm, no Playwright, no package.json — by project policy. It drives a
 * system Chrome/Chromium over the DevTools Protocol (CDP) using only Node
 * builtins (`child_process`, global `fetch`/`WebSocket`). Requires Node >= 22
 * (global WebSocket) and a Chrome/Chromium binary:
 *   Linux CI runners: preinstalled `google-chrome` (ubuntu-latest).
 *   Local override:  E2E_CHROME="C:\...\chrome.exe".
 *
 * Serve the repo root first, then run:
 *   python3 -m http.server --bind 127.0.0.1 8123
 *   E2E_BASE=http://127.0.0.1:8123 node scripts/e2e-smoke.mjs
 * Exit 1 on any failure.
 *
 * Deliberately avoids: clipboard buttons (headless clipboard needs extra
 * permissions — output text is asserted instead), "Open in Google" (would
 * leave the site), Contact submit (would open mailto:), and IP/DNS lookups
 * (they call metered third-party APIs — page load alone is asserted).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = (process.env.E2E_BASE || 'http://127.0.0.1:8123').replace(/\/+$/, '');
const FILTER_ARG = process.argv.find((a) => a.startsWith('--filter='))?.slice(9)
  ?? (() => { const i = process.argv.indexOf('--filter'); return i >= 0 ? process.argv[i + 1] : undefined; })()
  ?? process.env.E2E_FILTER
  ?? '';
const FILTER_TERMS = FILTER_ARG.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const wantSection = (name) => !FILTER_TERMS.length || FILTER_TERMS.some((t) => String(name).toLowerCase().includes(t));
const NAV_TIMEOUT = 20000;
const ACT_TIMEOUT = 10000;
const WS_TIMEOUT = 20000;
const CDP_PORT = Number(process.env.CDP_PORT) || 29223;

function findChrome() {
  // An explicit-but-wrong override must fail loudly with its value named,
  // not silently fall through to the generic "no binary found" message.
  if (process.env.E2E_CHROME) {
    if (existsSync(process.env.E2E_CHROME)) return process.env.E2E_CHROME;
    console.error(`e2e-smoke: E2E_CHROME="${process.env.E2E_CHROME}" does not exist — fix the override or unset it`);
    return null;
  }
  const cands = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  // PATH lookup after the fixed locations (per-user installs, snap/nvm shims).
  const sep = process.platform === 'win32' ? ';' : ':';
  for (const dir of String(process.env.PATH || '').split(sep)) {
    if (!dir) continue;
    for (const n of ['chrome.exe', 'chrome', 'google-chrome', 'google-chrome-stable', 'chromium']) {
      cands.push(join(dir, n));
    }
  }
  for (const c of cands) {
    try {
      if (existsSync(c)) return c;
    } catch { /* ignore */ }
  }
  return null;
}

// --- minimal CDP session (events + request/response matching) ---
class Cdp {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.ws = new WebSocket(url);
    this.opened = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP connect timeout')), WS_TIMEOUT);
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', () => { clearTimeout(t); reject(new Error('CDP connect failed')); }, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg = null;
      try {
        msg = JSON.parse(String(ev.data));
      } catch { return; }
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(timer);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.handlers.get(msg.method) || [];
        for (const fn of list) {
          try { fn(msg.params || {}); } catch { /* listener errors must not break the pump */ }
        }
      }
    });
  }

  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }

  // sessionId targets an attached sub-target (service worker). Flattened
  // sessions share this socket, so protocol messages carry the id.
  send(method, params = {}, sessionId = undefined) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, WS_TIMEOUT);
      this.pending.set(id, { resolve, reject, timer });
      try {
        const msg = { id, method, params };
        if (sessionId) msg.sessionId = sessionId;
        this.ws.send(JSON.stringify(msg));
      } catch (e) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(e);
      }
    });
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function httpJson(url, { tries = 150, gap = 200, onAbort = null } = {}) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    if (onAbort) {
      const reason = onAbort();
      if (reason) throw new Error(reason);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
      last = new Error(`HTTP ${res.status}`);
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, gap));
  }
  throw last || new Error(`unreachable: ${url}`);
}

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`);
  }
}

const chromeBin = findChrome();
if (!chromeBin) {
  console.log('FAIL no Chrome/Chromium binary found (set E2E_CHROME=... to override)');
  process.exit(1);
}
// Foreign CDP port guard: if something already answers on CDP_PORT, it is
// somebody else's Chrome — attaching to it would run the suite against a
// foreign browser/profile and report nonsense. Refuse before spawning.
{
  let foreign = false;
  try {
    const probe = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`, { signal: AbortSignal.timeout(600) });
    foreign = probe.ok;
  } catch { /* connection refused: port is free, as expected */ }
  if (foreign) {
    console.log(`FAIL CDP port ${CDP_PORT} is already serving a foreign Chrome — stop it or set CDP_PORT to a free port`);
    process.exit(1);
  }
}
const profile = mkdtempSync(join(tmpdir(), 'naab-e2e-'));
const child = spawn(chromeBin, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
  '--remote-allow-origins=*',
  '--remote-debugging-address=127.0.0.1',
  `--user-data-dir=${profile}`,
  `--remote-debugging-port=${CDP_PORT}`,
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let chromeStderr = '';
let chromeExit = null;
child.stderr?.on('data', (chunk) => {
  chromeStderr = (chromeStderr + String(chunk)).slice(-4096);
});
child.on('exit', (code, signal) => {
  chromeExit = { code, signal };
});

let session = null;
try {
  const targets = await httpJson(`http://127.0.0.1:${CDP_PORT}/json/list`, {
    onAbort: () => (chromeExit ? `Chrome exited early (code=${chromeExit.code}, signal=${chromeExit.signal})\n${chromeStderr.trim()}` : null),
  }).catch((err) => {
    const exitNote = chromeExit ? ` (exit code=${chromeExit.code}, signal=${chromeExit.signal})` : ' (still running)';
    const stderrNote = chromeStderr.trim() ? `\nChrome stderr:\n${chromeStderr.trim()}` : '';
    throw new Error(`${err.message}${exitNote}${stderrNote}`, { cause: err });
  });
  const pg = targets.find((t) => t.type === 'page') || targets[0];
  if (!pg || !pg.webSocketDebuggerUrl) throw new Error('no debuggable page target');
  session = new Cdp(pg.webSocketDebuggerUrl);
  await session.opened;
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  await session.send('Log.enable');
  // Attach to the page's related targets so the service worker's OWN network
  // stack can be emulated offline. Without this, `Network.emulateNetworkConditions`
  // only affects the document: the SW's fetch() still reaches the server, so an
  // offline test silently passes while proving nothing.
  await session.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }).catch(() => {});

  const pageErrors = [];
  const consoleErrors = [];
  // Set by setOffline() below; Log network errors are expected while the
  // browser is deliberately offline (the ipdns probe fails on purpose).
  let offlineEmulated = false;
  // Narrow favicon suppression: ONLY the classic favicon.ico 404 resource
  // error is noise. The old /favicon/i substring also swallowed real
  // errors that merely mentioned a favicon.
  const isFaviconNoise = (text, url) =>
    /(?:^|\/)favicon\.ico(?:[?#]|$)/i.test(String(url || ''))
    || /failed to load resource[^]*favicon\.ico/i.test(String(text || ''));
  session.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    pageErrors.push(String((d.exception && d.exception.description) || d.text || 'exception'));
  });
  // console.error/assert arrive via Runtime.consoleAPICalled, NOT Log —
  // without this a page could log errors all day and stay green.
  session.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error' || p.type === 'assert') {
      const text = (p.args || []).map((a) => String(a.value ?? a.description ?? '')).join(' ');
      if (!isFaviconNoise(text)) consoleErrors.push(text || 'console error');
    }
  });
  session.on('Log.entryAdded', (p) => {
    const e = p.entry || {};
    // Capture network + security Log errors too, not just javascript:
    // CSP violations arrive as source=security and failed subresource
    // loads as source=network — both previously stayed green.
    const captured = e.level === 'error'
      && ['javascript', 'network', 'security'].includes(e.source);
    if (!captured) return;
    if (isFaviconNoise(e.text, e.url)) return;
    if (offlineEmulated && e.source === 'network') return; // deliberate offline probe
    consoleErrors.push(`[${e.source}] ${e.text || 'log error'}${e.url ? ` (${e.url})` : ''}`);
  });

  // Network emulation that also covers the service worker's own connection.
  const swSessions = new Set();
  let offlineState = false;
  const netParams = (on) => ({ offline: on, latency: 0, downloadThroughput: on ? 0 : -1, uploadThroughput: on ? 0 : -1 });
  async function emulateNet(sessionId) {
    const params = netParams(offlineState);
    if (sessionId) {
      try { await session.send('Network.enable', {}, sessionId); } catch { /* oldest targets */ }
      await session.send('Network.emulateNetworkConditions', params, sessionId);
    } else {
      await session.send('Network.emulateNetworkConditions', params);
    }
  }
  async function setOffline(on) {
    offlineState = on;
    offlineEmulated = on;
    await emulateNet();
    for (const sid of [...swSessions]) {
      try { await emulateNet(sid); } catch { /* worker already stopped */ }
    }
  }
  session.on('Target.attachedToTarget', (p) => {
    const t = p.targetInfo || {};
    if (t.type === 'service_worker' && p.sessionId) {
      swSessions.add(p.sessionId);
      // A worker that starts while the test is offline must inherit that state.
      if (offlineState) emulateNet(p.sessionId).catch(() => {});
    }
  });
  session.on('Target.detachedFromTarget', (p) => {
    if (p && p.sessionId) swSessions.delete(p.sessionId);
  });

  let loadResolve = null;
  session.on('Page.loadEventFired', () => {
    if (loadResolve) {
      const r = loadResolve;
      loadResolve = null;
      r();
    }
  });

  async function ev(expression) {
    const res = await session.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`evaluate threw: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result ? res.result.value : undefined;
  }

  async function load(path, name) {
    // Do NOT clear error buffers here: errors from the previous page would
    // be silently discarded instead of failing drainErrors.
    if (pageErrors.length || consoleErrors.length) drainErrors(`${name} (leftover from previous page)`);
    try {
      const head = await fetch(BASE + path, { method: 'HEAD' });
      ok(`${name} serves HTTP 200`, head.status === 200, `status=${head.status}`);
    } catch (e) {
      ok(`${name} serves HTTP 200`, false, String((e && e.message) || e));
    }
    const gated = new Promise((resolve, reject) => {
      const t = setTimeout(() => { loadResolve = null; reject(new Error('load timeout')); }, NAV_TIMEOUT);
      loadResolve = () => { clearTimeout(t); resolve(); };
    });
    await session.send('Page.navigate', { url: BASE + path });
    await gated;
    // Let module scripts + first paint settle (SW precache, lazy tool import).
    await new Promise((r) => setTimeout(r, 1200));
    const title = await ev('document.title || ""').catch(() => '');
    ok(`${name} loads + title`, !!title);
    ok(`${name} main landmark`, await ev('!!document.getElementById("main-content")').catch(() => false));
  }

  function drainErrors(name) {
    ok(`${name} no page errors`, pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
    ok(`${name} no console errors`, consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
    pageErrors.length = 0;
    consoleErrors.length = 0;
  }

  async function callPageFn(functionDeclaration, args) {
    const win = await session.send('Runtime.evaluate', { expression: 'window', returnByValue: false });
    const res = await session.send('Runtime.callFunctionOn', {
      objectId: win.result.objectId,
      functionDeclaration,
      arguments: args.map((v) => ({ value: v })),
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`callPageFn threw: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result ? res.result.value : undefined;
  }

  async function fill(id, value) {
    const r = await callPageFn(
      'function(targetId, targetValue) { const el = document.getElementById(targetId); if (!el) return "missing"; el.focus(); el.value = targetValue; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return "ok"; }',
      [id, value],
    );
    if (r !== 'ok') throw new Error(`no such element #${id}`);
  }

  async function click(id) {
    const r = await callPageFn(
      'function(targetId) { const el = document.getElementById(targetId); if (!el) return "missing"; el.click(); return "ok"; }',
      [id],
    );
    if (r !== 'ok') throw new Error(`no such element #${id}`);
  }

  async function text(id) {
    return String(await ev(`(document.getElementById(${JSON.stringify(id)})?.textContent) ?? ''`));
  }

  async function waitFor(jsCond, label) {
    const t0 = Date.now();
    for (;;) {
      let v = false;
      try {
        v = await ev(`!!(${jsCond})`);
      } catch { /* evaluate hiccups must not abort the wait */ }
      if (v) return;
      if (Date.now() - t0 > ACT_TIMEOUT) throw new Error(`wait timeout: ${label}`);
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  // Real key events through CDP (not synthetic dispatchEvent): Tab focus
  // traversal, Escape and modifier handling only exist at the browser level,
  // so dispatching JS KeyboardEvents would silently pass a broken UI.
  const VK = { Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, ' ': 32 };
  async function key(name, { modifiers = 0 } = {}) {
    const vk = VK[name] ?? (name.length === 1 ? name.toUpperCase().charCodeAt(0) : 0);
    const code = name === ' ' ? 'Space' : name.length === 1 ? (/[a-z]/i.test(name) ? `Key${name.toUpperCase()}` : name) : name;
    const base = { modifiers, key: name, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    // Character keys and activation keys (Enter/Space) need keyDown + text so
    // the browser performs its native default action (button click, option
    // commit). rawKeyDown is for arrows/Tab/Escape, which only need keydown.
    const activation = name === 'Enter' || name === ' ';
    const text = name === 'Enter' ? '\r' : name === ' ' ? ' ' : undefined;
    await session.send('Input.dispatchKeyEvent', activation
      ? { ...base, type: 'keyDown', text, unmodifiedText: text }
      : { ...base, type: 'rawKeyDown' });
    await session.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    // Input.dispatchKeyEvent resolves once the event is queued for the
    // renderer, not after its handlers ran. Focus moves and default-action
    // cancellations land on the next task, so settle before asserting them.
    await new Promise((r) => setTimeout(r, 120));
  }
  // Focusable items exactly as js/core/navigation.js builds them (visible only),
  // so the focus-trap assertions test the same list the app walks.
  const DRAWER_ITEMS = `[...document.getElementById('sidebar').querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0 || el === document.activeElement)`;

  // --- accessibility: axe-core, WCAG 2.0 / 2.1 / 2.2 A + AA ---
  // Test-time only. The bundle is fetched once (pinned version + integrity
  // check, cached in the OS temp dir) and evaluated over CDP, which bypasses
  // the page's `script-src 'self'` CSP — so the audit costs the product no
  // dependency and no CSP widening. Offline runs point AXE_PATH at a local
  // copy; with neither network nor AXE_PATH the pass reports SKIP and adds no
  // assertion (a silent pass would look identical to a clean audit).
  const AXE_URL = 'https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js';
  const AXE_SHA384 = 'sha384-3NYxCdpLKVHfNs2FHPtg3qqaYuhq85m4mMnlHBlN0JzSpKYKct2PMGYfsKGaKIj4';
  const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  async function loadAxe() {
    // Integrity-pin EVERY source (network, cache, AXE_PATH): a stale or
    // tampered cache file previously ran its audit unchecked.
    const verify = (buf, from) => {
      const got = 'sha384-' + createHash('sha384').update(buf).digest('base64');
      if (got !== AXE_SHA384) throw new Error(`integrity mismatch (${from}), got ${got}`);
      return { src: buf.toString('utf8'), from };
    };
    if (process.env.AXE_PATH) return verify(readFileSync(process.env.AXE_PATH), 'AXE_PATH');
    const cache = join(tmpdir(), 'naab-axe-4.10.2.min.js');
    if (existsSync(cache)) return verify(readFileSync(cache), 'cache');
    const res = await fetch(AXE_URL, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const verified = verify(buf, 'network');
    writeFileSync(cache, buf);
    return verified;
  }

  let axeSrc = null;
  try {
    const a = await loadAxe();
    axeSrc = a.src;
    console.log(`a11y: axe-core ready (${a.from}, ${Math.round(a.src.length / 1024)} KB)`);
  } catch (e) {
    if (process.env.E2E_REQUIRE_AXE === '1') throw new Error(`axe-core required (E2E_REQUIRE_AXE=1) but unavailable: ${(e && e.message) || e}`);
    console.log(`SKIP a11y audit — axe-core unavailable (${(e && e.message) || e}); set AXE_PATH=<axe.min.js> to run offline`);
  }

  async function a11y(name) {
    // Snapshot error buffers: the audit must neither clear pre-existing
    // errors (they belong to drainErrors) nor leave its own behind.
    const pageErrAtStart = pageErrors.length;
    const consoleErrAtStart = consoleErrors.length;
    // Live-region contract, checked in the real browser on every audited page
    // (validate.py checks presence in the files; this keeps the ATTRIBUTES
    // honest: tool completion must reach screen readers through #srStatus,
    // and visual toasts through #toast, with the polite/status roles intact).
    const live = await ev(`(() => {
      const t = document.getElementById('toast');
      const s = document.getElementById('srStatus');
      return !!t && !!s && t.getAttribute('role') === 'status' && t.getAttribute('aria-live') === 'polite' && s.getAttribute('role') === 'status' && s.getAttribute('aria-live') === 'polite';
    })()`).catch((e) => String((e && e.message) || e));
    ok(`${name} live-region plumbing`, live === true, String(live));
    if (!axeSrc) {
      // No audit ran; buffers untouched (pre-existing errors still drain).
      return;
    }
    const label = `${name} a11y (WCAG A/AA)`;
    try {
      // Settle before auditing: routine UI still has CSS transitions in
      // flight at this point (.btn: .15s hover/active/disabled fade,
      // .reveal: .6s opacity). Auditing a mid-transition frame samples
      // alpha-blended colours (page bg shows through the element) and
      // reports contrast false-positives that do not exist in the resting
      // state — pinned for the toast below for the same reason.
      await new Promise((r) => setTimeout(r, 700));
      // A navigation creates a new document, so the global must be re-injected.
      const resident = await ev('typeof window.axe !== "undefined"').catch(() => false);
      if (!resident) {
        const inj = await session.send('Runtime.evaluate', { expression: axeSrc });
        if (inj && inj.exceptionDetails) {
          throw new Error(`inject failed: ${inj.exceptionDetails.text || 'exception'}`);
        }
      }
      const res = await ev(`(async () => {
        if (typeof window.axe === 'undefined') return { error: 'axe global missing after inject' };
        // The toast pill is transient: mid-fade its colours are blended with
        // the page, so an audit that happens to land inside the 250ms
        // transition reports a contrast failure that does not exist in the
        // final state. Pin it to its designed (shown, transition-free) look
        // for the duration of the run, then put the DOM back exactly as found.
        const toast = document.getElementById('toast');
        const toastWasShown = toast ? toast.classList.contains('show') : false;
        const toastInline = toast ? toast.getAttribute('style') || '' : '';
        if (toast) { toast.style.transition = 'none'; toast.classList.add('show'); }
        let r;
        try {
          r = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ${JSON.stringify(AXE_TAGS)} },
            resultTypes: ['violations'],
          });
        } finally {
          if (toast) {
            if (toastInline) toast.setAttribute('style', toastInline);
            else toast.removeAttribute('style');
            if (!toastWasShown) toast.classList.remove('show');
          }
        }
        return {
          violations: r.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.length,
            target: (v.nodes[0] && v.nodes[0].target && v.nodes[0].target.join(' ')) || '',
            // Contrast/failure payload for the first node: without it a failure
            // says "colour contrast" but not which ratio was measured.
            detail: (() => {
              const d = v.nodes[0] && v.nodes[0].any && v.nodes[0].any[0] && v.nodes[0].any[0].data;
              if (!d) return '';
              if (d.contrastRatio) return d.contrastRatio + ':1 vs ' + d.expectedContrastRatio + ' (' + d.fgColor + ' on ' + d.bgColor + ')';
              return String(d.message || '').slice(0, 120);
            })(),
          })),
        };
      })()`);
      if (res && res.error) throw new Error(res.error);
      const vs = (res && res.violations) || [];
      ok(label, vs.length === 0, vs
        .map((v) => `${v.id}${v.impact ? '[' + v.impact + ']' : ''}x${v.nodes} ${v.target}${v.detail ? ' — ' + v.detail : ''}`)
        .slice(0, 4).join(' | '));
      // Non-blocking WCAG AAA color report (color-contrast-enhanced, 7:1):
      // strictly ADVISORY — printed for humans, never counted as a pass/fail
      // assertion, so it can never weaken the AA gate above. It documents
      // where the AA-compliant design could still be tuned up.
      try {
        const aaa = await ev(`(async () => {
          const r = await window.axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast-enhanced'] }, resultTypes: ['violations'] });
          return r.violations.map((v) => ({ nodes: v.nodes.length, target: (v.nodes[0].target && v.nodes[0].target.join(' ')) || '' }));
        })()`);
        const n = (aaa || []).reduce((s, x) => s + (Number(x.nodes) || 0), 0);
        console.log(n
          ? `a11y: ${name} AAA color-contrast-enhanced (advisory, not a gate): ${n} node(s) under 7:1 — ${(aaa || []).map((x) => `${x.nodes}x ${String(x.target || '?').slice(0, 60)}`).join(' | ')}`
          : `a11y: ${name} AAA color-contrast-enhanced (advisory): clean`);
      } catch { /* advisory source unavailable — the mandatory AA result is already recorded */ }
    } catch (e) {
      ok(label, false, String((e && e.message) || e));
    }
    // Report (and remove) only errors the audit itself introduced;
    // pre-existing errors stay buffered for drainErrors.
    const auditPageErrors = pageErrors.splice(pageErrAtStart);
    const auditConsoleErrors = consoleErrors.splice(consoleErrAtStart);
    ok(`${name} a11y audit logged no page/console errors`,
      auditPageErrors.length === 0 && auditConsoleErrors.length === 0,
      [...auditPageErrors, ...auditConsoleErrors].slice(0, 3).join(' | '));
  }

  // --- home + scroll-through + focus indicators ---
  if (wantSection('home')) {
  await load('/', 'home');
  drainErrors('home');
  await a11y('home');
  // Contrast stays valid THROUGH animations: decorative motion must never
  // blend text against the page (WCAG 1.4.3 has no animation exemption for
  // readable text), so .reveal slides instead of fading.
  ok('reveal animates transform only (no opacity fade)', !/opacity/.test(await ev(`(getComputedStyle(document.querySelector('.reveal') || document.body).transitionProperty)`)), String(await ev(`(getComputedStyle(document.querySelector('.reveal') || document.body).transitionProperty)`)));

  // --- scroll-through: audit home AFTER dynamic content is fully revealed ---
  // A top-of-page audit succeeds on the initial render; sections that land
  // later through the IntersectionObserver must also be audited at their
  // RESTING state. Drive REAL wheel events down the page (CDP mouseWheel, not
  // synthetic scrollTo-only class manipulation), wait for every .reveal to
  // settle, then re-audit the same document in that state.
  {
    await ev('window.scrollTo(0, 0)');
    const total = Number(await ev(`document.querySelectorAll('.reveal').length`) || 0);
    let shown = 0;
    for (let w = 0; w < 60 && shown < total; w++) {
      await session.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 480, y: 420, deltaX: 0, deltaY: 600 });
      await new Promise((r) => setTimeout(r, 130));
      shown = Number(await ev(`document.querySelectorAll('.reveal.visible').length`) || 0);
    }
    ok('scroll-through reveals every section (real wheel events)', total > 0 && shown === total, `${shown}/${total}`);
    // After the observer + transition, the last revealed section must rest at
    // full opacity with no slide offset — the state real users read.
    await new Promise((r) => setTimeout(r, 700));
    const resting = await ev(`(() => {
      const els = [...document.querySelectorAll('.reveal.visible')];
      const last = els[els.length - 1];
      if (!last) return 'none revealed';
      const s = getComputedStyle(last);
      const settled = Number(s.opacity) === 1 && (s.transform === 'none' || s.transform === 'matrix(1, 0, 0, 1, 0, 0)');
      return settled ? true : \`opacity=\${s.opacity} transform=\${s.transform}\`;
    })()`);
    ok('revealed sections reach their resting render state', resting === true, String(resting));
    await a11y('home after scroll-through');
    await ev('window.scrollTo(0, 0)');
    await new Promise((r) => setTimeout(r, 400));
    drainErrors('scroll-through');
  }

  // --- keyboard focus must paint a visible indicator ---
  // Real Tab (CDP key events) means :focus-visible actually matches; a mouse
  // click focus normally must NOT glow, which is why Tab is used here.
  await key('Tab');
  ok('first Tab focuses the skip link', await ev(`!!document.activeElement && document.activeElement.classList.contains('skip-link')`));
  const ring = await ev(`(() => {
    const el = document.activeElement; if (!el) return 'nothing focused';
    const s = getComputedStyle(el);
    const alphaOf = (col) => { const m = /rgba?\\(([^)]+)\\)/.exec(col); if (!m) return 1; const a = m[1].split(',').map((x) => parseFloat(x.trim())); return a.length === 4 ? a[3] : 1; };
    // This site paints keyboard focus with EITHER an outline ring OR the
    // :focus-visible glow ring (outline:none + box-shadow) — both are valid
    // visible indicators; only "neither" is a failure.
    if (s.outlineStyle !== 'none' && Number(s.outlineWidth) > 0 && alphaOf(s.outlineColor) > 0) return null;
    if (s.boxShadow && s.boxShadow !== 'none') return null;
    return 'no visible focus indicator (outline absent, box-shadow absent)';
  })()`);
  ok('keyboard focus paints a visible indicator', ring === null, String(ring));
  drainErrors('focus indicators');
  }

  // --- encoder: b64 constant (native select is .csel-enhanced/hidden — set programmatically) ---
  if (wantSection('encoder')) {
  // Enabling Live mode on an empty input must arm it so subsequent typing converts immediately
  await load('/encoder/', 'encoder live-empty');
  await ev(`(() => { const el = document.getElementById('encFormat'); el.value = 'b64'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click('encLive');
  await fill('encInput', 'hello');
  await waitFor(`(document.getElementById('encOutput')?.textContent || '').trim() === 'aGVsbG8='`, 'encoder live after empty toggle');
  ok('encoder live mode works when toggled before input', (await text('encOutput')).trim() === 'aGVsbG8=');

  await load('/encoder/', 'encoder');
  await ev(`(() => { const el = document.getElementById('encFormat'); el.value = 'b64'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await fill('encInput', 'hello world');
  await click('encEncode');
  await waitFor(`!document.getElementById('encOutput')?.classList.contains('empty')`, 'encoder output');
  ok('encoder b64 output', (await text('encOutput')).trim() === 'aGVsbG8gd29ybGQ=');
  await click('encBatch');
  await fill('encInput', 'alpha\r\nbeta\rgamma');
  await click('encEncode');
  await waitFor(`(document.getElementById('encOutput')?.textContent || '').includes('YWxwaGE=')`, 'encoder batch multiline');
  ok('encoder batch encodes each line cleanly', (await text('encOutput')).trim() === 'YWxwaGE=\nYmV0YQ==\nZ2FtbWE=');
  drainErrors('encoder interact');
  await a11y('encoder');
  }

  // --- hash: MD5('abc') + HMAC-SHA3 known vectors (pure-JS, no network) ---
  if (wantSection('hash')) {
  await load('/hash/', 'hash');
  await fill('hashInput', 'abc');
  await fill('hmacKey', 'secret-key');
  await click('hashGenBtn');
  await waitFor(`document.getElementById('h-sha3_256') && /^[0-9a-f]{64}$/.test((document.getElementById('h-sha3_256').textContent || '').trim())`, 'hmac-sha3 rows');
  ok('hash computes HMAC-SHA3-256 and HMAC-SHA3-512', /^[0-9a-f]{64}$/.test((await text('h-sha3_256')).trim()) && /^[0-9a-f]{128}$/.test((await text('h-sha3_512')).trim()));
  // Editing the key toggle must swap the SVG icon as well as aria-pressed.
  const toggleBeforeSvg = await ev(`document.getElementById('hashKeyToggle')?.innerHTML || ''`);
  await click('hashKeyToggle');
  const toggleShownSvg = await ev(`document.getElementById('hashKeyToggle')?.innerHTML || ''`);
  ok('hash key toggle swaps eye icon SVG when shown', toggleBeforeSvg !== toggleShownSvg && toggleShownSvg.length > 20 && await ev(`document.getElementById('hmacKey')?.type === 'text'`));
  await click('hashKeyToggle');
  ok('hash key toggle restores original eye icon SVG when hidden', (await ev(`document.getElementById('hashKeyToggle')?.innerHTML || ''`)) === toggleBeforeSvg && await ev(`document.getElementById('hmacKey')?.type === 'password'`));
  await fill('hmacKey', 'short');
  await click('hashGenBtn');
  await waitFor(`(document.getElementById('hashStatus')?.textContent || '').includes('Short HMAC key')`, 'short hmac key warning');
  ok('hash preserves Short HMAC key warning in status', /Short HMAC key/.test(await text('hashStatus')));
  await fill('hmacKey', '');
  await fill('hashInput', 'abc');
  await click('hashGenBtn');
  await waitFor(`document.getElementById('h-md5') && !document.getElementById('h-md5').classList.contains('muted')`, 'hash rows');
  ok("hash md5('abc')", (await text('h-md5')).trim() === '900150983cd24fb0d6963f7d28e17f72');
  // Editing the text mid-run must detach the old digest: results belong to the
  // exact input captured at Generate, never to whatever is typed later.
  const textDigestHooked = await ev(`(() => {
    const subtle = crypto.subtle;
    const orig = subtle.digest.bind(subtle);
    crypto.subtle.digest = async (...args) => {
      await new Promise((r) => setTimeout(r, 500));
      return orig(...args);
    };
    window.__naabTextDigestRestore = () => { crypto.subtle.digest = orig; };
    return true;
  })()`);
  ok('test can delay text digest work', textDigestHooked === true);
  if (textDigestHooked) {
    await fill('hashInput', 'first input');
    await click('hashGenBtn');
    await waitFor(`document.getElementById('h-sha256').textContent === 'computing...'`, 'text hash started');
    await fill('hashInput', 'edited input');
    ok('editing hash input cancels the pending run', await ev(`document.getElementById('hashGenBtn').disabled === false`));
    ok('editing hash input resets pending rows', await ev(`['h-md5','h-sha1','h-sha256','h-sha512','h-sha3_256','h-sha3_512'].every((id) => document.getElementById(id).textContent === '—')`));
    await new Promise((r) => setTimeout(r, 800));
    ok('late digest cannot repopulate rows after an input edit', await ev(`['h-md5','h-sha1','h-sha256','h-sha512','h-sha3_256','h-sha3_512'].every((id) => document.getElementById(id).textContent === '—')`));
    await fill('hashInput', 'undo after clear');
    await click('hashGenBtn');
    await waitFor(`document.getElementById('h-sha256').textContent === 'computing...'`, 'hash undo race started');
    await click('hashClear');
    await waitFor(`document.querySelector('.undo-bar.show button')`, 'hash busy undo bar');
    await ev(`document.querySelector('.undo-bar.show button').click()`);
    await new Promise((r) => setTimeout(r, 100));
    ok('hash busy-clear undo restores fields but not transient rows', await ev(`
      document.getElementById('hashInput').value === 'undo after clear'
      && ['h-md5','h-sha1','h-sha256','h-sha512','h-sha3_256','h-sha3_512'].every((id) => document.getElementById(id).textContent === '—')
      && document.getElementById('hashStatus').children.length === 0
      && document.getElementById('hashGenBtn').disabled === false
    `));
    await ev(`window.__naabTextDigestRestore()`);
    drainErrors('hash input edit race');
  }
  // Text above the worker threshold takes the off-thread path (MD5 + SHA-3 in
  // hash-worker.js). The digests must still match the known vectors — a
  // transfer/encoding mistake there would only show up for big pastes.
  await ev(`(() => {
    const inp = document.getElementById('hashInput');
    inp.value = 'a'.repeat(300 * 1024);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('hashGenBtn').click();
  })()`);
  await waitFor(
    `document.getElementById('h-md5').textContent.trim() === '55561b565c6ea49ed080d10b945753d2'
      && document.getElementById('h-sha3_256').textContent.trim() === '8e9153bd353424c9b87cb08c47a95c6aadef9fa7434a599ede02d61903fbb2f1'`,
    'hash large text in worker'
  );
  ok('hash large text matches MD5 + SHA3-256 vectors', true);
  ok('hash cancel button hidden again after the run', await ev(`document.getElementById('hashCancel').classList.contains('is-hidden')`));
  // Large HMAC above the worker threshold takes the same off-thread path
  // (HMAC-MD5 + HMAC-SHA3 in hash-worker.js) — vectors computed independently
  // (Python hmac/hashlib over the same 300 KiB of 'a' with key 'e2e-hmac-key').
  await ev(`(() => {
    const inp = document.getElementById('hashInput');
    const key = document.getElementById('hmacKey');
    inp.value = 'a'.repeat(300 * 1024);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    if (key) { key.value = 'e2e-hmac-key'; key.dispatchEvent(new Event('input', { bubbles: true })); }
    document.getElementById('hashGenBtn').click();
  })()`);
  await waitFor(
    `document.getElementById('h-md5').textContent.trim() === '063b72d2ce0794c86fdd952547cb5980'
      && document.getElementById('h-sha3_256').textContent.trim() === '669e211cd474d102d83118c7a1d78dd01956a0335dfb1c838167e006b02eeac0'
      && document.getElementById('h-sha256').textContent.trim() === '61d42732a14ecf024a82eaa026b704d9d20160daf39b4d600bde1532836d5b01'`,
    'hash large HMAC in worker'
  );
  ok('hash large HMAC matches MD5/HMAC-SHA3/HMAC-SHA256 vectors', true);
  await ev(`(() => { const k = document.getElementById('hmacKey'); if (k) k.value = ''; })()`);
  // Deterministic file input helper for the Clear lifecycle tests.
  await ev(`window.__naabHashFile = (body, delay = 0, fail = false) => {
    const f = new File([body], 'race-' + Date.now() + '.txt', { type: 'text/plain' });
    const orig = f.arrayBuffer.bind(f);
    f.arrayBuffer = () => new Promise((resolve, reject) => {
      setTimeout(() => {
        if (fail) reject(new Error('deliberate read failure'));
        else orig().then(resolve, reject);
      }, delay);
    });
    const dt = new DataTransfer();
    dt.items.add(f);
    const inp = document.getElementById('hashFileInput');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    return f.name;
  }`);

  // Clear during the file-read phase: the button must release immediately,
  // and a new hash must be able to start before the obsolete read resolves.
  await ev(`window.__naabHashFile('old-file-content', 700, false)`);
  await waitFor(`document.getElementById('h-sha256').textContent === 'computing...'`, 'hash file read started');
  await click('hashClear');
  ok('hash Clear releases Generate immediately during a file read', await ev(`document.getElementById('hashGenBtn').disabled === false`));
  ok('hash Clear resets rows immediately during a file read', await ev(`['h-md5','h-sha1','h-sha256','h-sha512','h-sha3_256','h-sha3_512'].every((id) => document.getElementById(id).textContent === '—')`));
  ok('hash Clear during a file read offers no transient-state Undo', await ev(`!document.querySelector('.undo-bar.show')`));
  await click('hashClear');
  ok('repeated hash Clear remains safe and available', await ev(`document.getElementById('hashGenBtn').disabled === false`));
  await fill('hashInput', 'abc');
  await click('hashGenBtn');
  await waitFor(`document.getElementById('h-sha256').textContent.trim() === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'`, 'new hash after clear');
  ok('new hash starts while the obsolete file read is still pending', true);
  await new Promise((r) => setTimeout(r, 1000));
  ok('old file read cannot overwrite a newer hash', await ev(`document.getElementById('h-md5').textContent.trim() === '900150983cd24fb0d6963f7d28e17f72' && document.getElementById('h-sha256').textContent.trim() === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'`));
  ok('Generate remains available after the stale read resolves', await ev(`document.getElementById('hashGenBtn').disabled === false`));
  drainErrors('hash clear during file read');

  // Clear during SHA-2 processing: delay crypto.subtle.digest so the race is
  // deterministic, then prove the late digest cannot repopulate the rows.
  const digestHooked = await ev(`(() => {
    const subtle = crypto.subtle;
    const orig = subtle.digest;
    const delayed = async function (...args) {
      await new Promise((r) => setTimeout(r, 500));
      return orig.apply(subtle, args);
    };
    try { Object.defineProperty(subtle, 'digest', { configurable: true, writable: true, value: delayed }); }
    catch { try { subtle.digest = delayed; } catch { return false; } }
    window.__naabDigestRestore = () => { try { delete subtle.digest; } catch { /* ignore */ } };
    return true;
  })()`);
  ok('test can delay Web Crypto SHA-2 work', digestHooked === true);
  if (digestHooked) {
    await ev(`window.__naabHashFile('sha-race', 0, false)`);
    await waitFor(`document.getElementById('h-sha256').textContent === 'computing...'`, 'hash SHA-2 started');
    await click('hashClear');
    ok('hash Clear releases Generate immediately during SHA-2', await ev(`document.getElementById('hashGenBtn').disabled === false`));
    await new Promise((r) => setTimeout(r, 800));
    ok('late SHA-2 results cannot repopulate cleared rows', await ev(`['h-md5','h-sha1','h-sha256','h-sha512','h-sha3_256','h-sha3_512'].every((id) => document.getElementById(id).textContent === '—')`));
    await ev(`window.__naabDigestRestore()`);
    drainErrors('hash clear during SHA-2');
  }

  // Clear during the worker phase: cancel the worker and leave the rows clear.
  await ev(`(() => {
    const inp = document.getElementById('hashInput');
    inp.value = 'w'.repeat(300 * 1024);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('hashGenBtn').click();
  })()`);
  await waitFor(`!document.getElementById('hashCancel').classList.contains('is-hidden')`, 'hash worker started');
  await click('hashClear');
  ok('hash Clear releases Generate immediately during a worker run', await ev(`document.getElementById('hashGenBtn').disabled === false`));
  await new Promise((r) => setTimeout(r, 900));
  ok('cleared worker results stay cleared', await ev(`['h-md5','h-sha1','h-sha256','h-sha512','h-sha3_256','h-sha3_512'].every((id) => document.getElementById(id).textContent === '—')`));
  ok('worker cancel button is hidden after Clear', await ev(`document.getElementById('hashCancel').classList.contains('is-hidden')`));
  drainErrors('hash clear during worker');

  // A failed obsolete read must also stay silent after Clear.
  await ev(`window.__naabHashFile('will-fail', 300, true)`);
  await waitFor(`document.getElementById('h-sha256').textContent === 'computing...'`, 'hash failing read started');
  await click('hashClear');
  await new Promise((r) => setTimeout(r, 600));
  ok('failed obsolete file read cannot repopulate cleared rows', await ev(`['h-md5','h-sha1','h-sha256','h-sha512','h-sha3_256','h-sha3_512'].every((id) => document.getElementById(id).textContent === '—')`));
  ok('failed obsolete file read leaves Generate available', await ev(`document.getElementById('hashGenBtn').disabled === false`));
  drainErrors('hash failed clear path');
  // The disabled->enabled cycle must not composite the button below its
  // resting contrast (6.43:1 dark) while clickable: re-enable is an opacity
  // SNAP, so no active frame dips. A future "transition: all" would regress.
  ok('primary button transitions exclude opacity (contrast-safe re-enable)', !/opacity/.test(await ev(`(getComputedStyle(document.getElementById('hashGenBtn') || document.querySelector('button.btn')).transitionProperty)`)), String(await ev(`(getComputedStyle(document.getElementById('hashGenBtn') || document.querySelector('button.btn')).transitionProperty)`)));
  drainErrors('hash interact');
  // Structural companion to the a11y pass: the picker must stay OUTSIDE the
  // role="button" zone (a control nested in a button is unreachable to
  // assistive tech). Asserted here too so the invariant still holds on runs
  // where axe is skipped for lack of network.
  ok('hash file picker sits outside the button zone', await ev(`(() => {
    const dz = document.getElementById('hashDropZone');
    const inp = document.getElementById('hashFileInput');
    return !!dz && !!inp && dz.getAttribute('role') === 'button' && !dz.contains(inp);
  })()`));
  // ...and the move must not have cut the wire: the zone still opens the picker.
  ok('hash drop zone still opens the picker', await ev(`(() => {
    const dz = document.getElementById('hashDropZone');
    const inp = document.getElementById('hashFileInput');
    if (!dz || !inp) return false;
    const orig = inp.click;
    let opened = false;
    inp.click = () => { opened = true; };
    try { dz.click(); } finally { inp.click = orig; }
    return opened;
  })()`));
  await a11y('hash');
  }

  // --- aes: encrypt roundtrip + worker cancellation stay in-page ---
  if (wantSection('aes')) {
  await load('/aes/', 'aes');
  await fill('aesInput', 'hello aes');
  await fill('aesPass', 'correct-horse-battery-staple-123');
  await click('aesGo');
  await waitFor(`!document.getElementById('aesOutput')?.classList.contains('empty')`, 'aes output');
  ok('aes encrypt output', (await text('aesOutput')).trim().length > 0);
  // Clear / Mode-switch / Edit during a slow run must immediately cancel
  // and terminate the active Worker (or abort fallback deriveKey).
  await ev(`(() => {
    const origDerive = crypto.subtle.deriveKey.bind(crypto.subtle);
    const OrigWorker = window.Worker;
    crypto.subtle.deriveKey = async (...args) => {
      await new Promise((r) => setTimeout(r, 800));
      return origDerive(...args);
    };
    if (OrigWorker) {
      window.Worker = class SlowAesWorker extends OrigWorker {
        postMessage(...args) {
          this.__slowTimers = this.__slowTimers || [];
          const t = setTimeout(() => { if (!this.__terminated) super.postMessage(...args); }, 800);
          this.__slowTimers.push(t);
        }
        terminate() {
          this.__terminated = true;
          if (this.__slowTimers) this.__slowTimers.forEach(clearTimeout);
          super.terminate();
        }
      };
    }
    window.__aesRestoreCrypto = () => {
      crypto.subtle.deriveKey = origDerive;
      if (OrigWorker) window.Worker = OrigWorker;
    };
  })()`);
  await fill('aesInput', 'clear-race probe');
  await fill('aesPass', 'clear-race-passphrase-123');
  await click('aesGo');
  await waitFor(`document.getElementById('aesGo')?.disabled === true`, 'aes clear race started');
  await click('aesClear');
  ok('aes Clear cancels an in-flight operation', await ev(`(() => {
    const out = document.getElementById('aesOutput');
    return document.getElementById('aesGo').disabled === false &&
      !!out && out.classList.contains('empty') &&
      out.textContent.trim() === 'Output will appear here.' &&
      (document.getElementById('aesStatus')?.textContent || '').trim() === '';
  })()`));
  await new Promise((r) => setTimeout(r, 1100));
  ok('aes late result cannot refill cleared output', await ev(`(() => {
    const out = document.getElementById('aesOutput');
    return document.getElementById('aesGo').disabled === false &&
      !!out && out.classList.contains('empty') &&
      out.textContent.trim() === 'Output will appear here.' &&
      (document.getElementById('aesStatus')?.textContent || '').trim() === '' &&
      !document.querySelector('#aesMeta .meta-row');
  })()`));

  await fill('aesInput', 'mode-race probe');
  await fill('aesPass', 'mode-race-passphrase-123');
  await click('aesGo');
  await waitFor(`document.getElementById('aesGo')?.disabled === true`, 'aes mode race started');
  await ev(`(() => { const el = document.getElementById('aesMode'); el.value = 'decrypt'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok('aes mode switch cancels an in-flight operation', await ev(`(() => {
    const out = document.getElementById('aesOutput');
    return document.getElementById('aesGo').disabled === false &&
      !!out && out.classList.contains('empty') &&
      out.textContent.trim() === 'Output will appear here.';
  })()`));
  await new Promise((r) => setTimeout(r, 1100));
  ok('aes late result cannot refill mode-switched output', await ev(`(() => {
    const out = document.getElementById('aesOutput');
    return document.getElementById('aesGo').disabled === false &&
      !!out && out.classList.contains('empty') &&
      out.textContent.trim() === 'Output will appear here.' &&
      !document.querySelector('#aesMeta .meta-row');
  })()`));

  await ev(`(() => { const el = document.getElementById('aesMode'); el.value = 'encrypt'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await fill('aesInput', 'edit-race probe');
  await fill('aesPass', 'edit-race-passphrase-123');
  await click('aesGo');
  await waitFor(`document.getElementById('aesGo')?.disabled === true`, 'aes edit race started');
  await fill('aesInput', 'edited while running');
  ok('aes input edit cancels an in-flight operation', await ev(`(() => {
    const out = document.getElementById('aesOutput');
    return document.getElementById('aesGo').disabled === false &&
      !!out && out.classList.contains('empty') &&
      out.textContent.trim() === 'Output will appear here.' &&
      /Cancelled/.test(document.getElementById('aesStatus')?.textContent || '');
  })()`));
  await new Promise((r) => setTimeout(r, 1100));
  ok('aes late result cannot refill edit-cancelled output', await ev(`(() => {
    const out = document.getElementById('aesOutput');
    return !!out && out.classList.contains('empty') &&
      out.textContent.trim() === 'Output will appear here.' &&
      /Cancelled/.test(document.getElementById('aesStatus')?.textContent || '') &&
      !document.querySelector('#aesMeta .meta-row');
  })()`));
  await ev(`window.__aesRestoreCrypto()`);
  // Undo after Clear must sync the .csel dropdown label AND keep Salt/IV Copy buttons alive.
  await ev(`(() => { const el = document.getElementById('aesMode'); el.value = 'encrypt'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await fill('aesInput', 'undo salt copy');
  await fill('aesPass', 'undo-passphrase-123');
  await click('aesGo');
  await waitFor(`!!document.querySelector('#aesMeta button')`, 'aes salt copy seed');
  const saltBefore = await ev(`document.querySelector('#aesMeta .meta-row:nth-child(2) .meta-val')?.textContent || ''`);
  await click('aesClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'aes salt undo bar');
  await ev(`(() => { const el = document.getElementById('aesMode'); el.value = 'decrypt'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('aes undo restores mode dropdown label', await ev(`document.getElementById('aesMode').value === 'encrypt' && document.querySelector('.csel .csel-label')?.textContent === 'Encrypt'`));
  await ev(`(() => {
    window.__naabCopied = null;
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__naabCopied = t; } } });
    } catch { /* best-effort */ }
    document.querySelector('#aesMeta .meta-row:nth-child(2) button')?.click();
  })()`);
  await waitFor(`window.__naabCopied !== null`, 'aes salt undo copy');
  ok('aes undo preserves Salt copy button handler', (await ev(`window.__naabCopied`)) === saltBefore && saltBefore.length > 0);
  drainErrors('aes interact');
  await a11y('aes');
  }

  // --- revshell: template renders target ---
  if (wantSection('revshell')) {
  await load('/revshell/', 'revshell');
  await fill('rsIp', '8.8.8.8');
  await fill('rsPort', '4444');
  await click('rsGen');
  await waitFor(`!document.getElementById('rsOutput')?.classList.contains('empty')`, 'revshell output');
  ok('revshell renders target', (await text('rsOutput')).includes('8.8.8.8'));
  // RFC 6874 %25 zone: emitted socket form must be the literal %zone.
  await fill('rsIp', 'fe80::1%25eth0');
  await fill('rsPort', '4444');
  await click('rsGen');
  await waitFor(`(document.getElementById('rsOutput')?.textContent || '').includes('fe80::1%eth0')`, 'revshell zone normalized');
  ok('revshell %25 zone normalized to literal zone', !(await text('rsOutput')).includes('%25eth0'));
  drainErrors('revshell interact');
  await a11y('revshell');
  }

  // --- dork: keyword flows into preview & Undo after Clear ---
  if (wantSection('dork')) {
  await load('/dork/', 'dork');
  await fill('dorkKeyword', 'e2e-probe-123');
  await waitFor(`(document.getElementById('dorkPreview')?.textContent || '').includes('e2e-probe-123')`, 'dork preview');
  ok('dork preview sync', true);
  await click('dorkClearBtn');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'dork clear undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('dork Undo restores cleared keyword', (await ev(`document.getElementById('dorkKeyword')?.value || ''`)) === 'e2e-probe-123');
  drainErrors('dork interact');
  await a11y('dork');
  }

  // --- jwt: sample decodes, HS256 & ES256 JWK signature verification ---
  if (wantSection('jwt')) {
  await load('/jwt/', 'jwt');
  await click('jwtSampleBtn');
  await click('jwtDecodeBtn');
  await waitFor(`(document.getElementById('jwtHeader')?.textContent || '').includes('"alg"')`, 'jwt header');
  ok('jwt sample decodes', true);
  await fill('jwtSecretKey', 'your-256-bit-secret');
  await click('jwtVerifyBtn');
  await waitFor(`((document.getElementById('jwtVerifyStatus')?.textContent) || '').trim().length > 0`, 'jwt verify');
  ok('jwt verifies HS256 sample', /valid/i.test(await text('jwtVerifyStatus')));
  await fill('jwtSecretKey', 'short');
  await click('jwtVerifyBtn');
  await waitFor(`(document.getElementById('jwtVerifyStatus')?.textContent || '').includes('Weak Secret')`, 'jwt weak secret warning');
  ok('jwt preserves Weak Secret warning after verification completes', /Invalid Signature/i.test(await text('jwtVerifyStatus')) && /Weak Secret/.test(await text('jwtVerifyStatus')));
  // Clear during a delayed signature verification must cancel the write-back.
  await ev(`(() => {
    const orig = crypto.subtle.verify.bind(crypto.subtle);
    crypto.subtle.verify = async (...args) => {
      await new Promise((r) => setTimeout(r, 800));
      return orig(...args);
    };
    window.__jwtRestoreCrypto = () => { crypto.subtle.verify = orig; };
  })()`);
  await click('jwtSampleBtn');
  await click('jwtDecodeBtn');
  await fill('jwtSecretKey', 'your-256-bit-secret');
  await click('jwtVerifyBtn');
  await waitFor(`document.getElementById('jwtVerifyBtn')?.disabled === true`, 'jwt clear race started');
  await click('jwtClear');
  ok('jwt Clear cancels an in-flight verification', await ev(`(() => {
    return document.getElementById('jwtVerifyBtn').disabled === false &&
      document.getElementById('jwtInput').value === '' &&
      document.getElementById('jwtVerifyStatus').getAttribute('aria-busy') === 'false' &&
      (document.getElementById('jwtVerifyStatus')?.textContent || '').trim() === '';
  })()`));
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'jwt busy undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  await new Promise((r) => setTimeout(r, 100));
  ok('jwt busy-clear undo restores inputs without a phantom spinner', await ev(`(() => {
    const st = document.getElementById('jwtVerifyStatus');
    return !!document.getElementById('jwtInput').value &&
      !!st && !st.querySelector('.spinner') &&
      st.getAttribute('aria-busy') === 'false';
  })()`));
  await click('jwtClear');
  await new Promise((r) => setTimeout(r, 1100));
  ok('jwt late verification cannot refill cleared status', await ev(`(() => {
    return document.getElementById('jwtVerifyBtn').disabled === false &&
      document.getElementById('jwtInput').value === '' &&
      (document.getElementById('jwtVerifyStatus')?.textContent || '').trim() === '';
  })()`));

  await click('jwtSampleBtn');
  await click('jwtDecodeBtn');
  await fill('jwtSecretKey', 'your-256-bit-secret');
  await click('jwtVerifyBtn');
  await waitFor(`document.getElementById('jwtVerifyBtn')?.disabled === true`, 'jwt edit race started');
  await fill('jwtSecretKey', 'a-different-secret');
  ok('jwt secret edit cancels an in-flight verification', await ev(`(() => {
    return document.getElementById('jwtVerifyBtn').disabled === false &&
      (document.getElementById('jwtVerifyStatus')?.textContent || '').trim() === '';
  })()`));
  await new Promise((r) => setTimeout(r, 1100));
  ok('jwt late verification cannot refill edit-cancelled status', await ev(`(() => {
    return document.getElementById('jwtVerifyBtn').disabled === false &&
      (document.getElementById('jwtVerifyStatus')?.textContent || '').trim() === '';
  })()`));
  await ev(`window.__jwtRestoreCrypto()`);
  // Whitespace-only HMAC secret is preserved byte-for-byte in the UI.
  const wsJwt = await ev(`(async () => {
    const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    const te = new TextEncoder();
    const hdr = b64u(te.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
    const pay = b64u(te.encode(JSON.stringify({ sub: 'ws-secret' })));
    const key = await crypto.subtle.importKey('raw', te.encode('   '), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, te.encode(hdr + '.' + pay));
    return hdr + '.' + pay + '.' + b64u(sig);
  })()`);
  await fill('jwtInput', wsJwt);
  await click('jwtDecodeBtn');
  await waitFor(`(document.getElementById('jwtHeader')?.textContent || '').includes('"HS256"')`, 'jwt ws-secret decode');
  await fill('jwtSecretKey', '   ');
  ok('jwt Clear enables for whitespace-only secret', await ev(`!document.getElementById('jwtClear').disabled`));
  await click('jwtVerifyBtn');
  await waitFor(`/Valid HS256 signature/.test(document.getElementById('jwtVerifyStatus')?.textContent || '')`, 'jwt ws-secret verify');
  ok('jwt UI verifies whitespace-only HMAC secret', /Valid HS256 signature/.test(await text('jwtVerifyStatus')) && /Weak Secret/.test(await text('jwtVerifyStatus')));
  // Verify ES256 JWT using JWK JSON directly in the browser UI
  const esJwkToken = await ev(`(async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    const te = new TextEncoder();
    const hdr = b64u(te.encode(JSON.stringify({ alg: 'ES256', typ: 'JWT' })));
    const pay = b64u(te.encode(JSON.stringify({ sub: 'e2e-es256' })));
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, te.encode(hdr + '.' + pay));
    return { token: hdr + '.' + pay + '.' + b64u(sig), jwk: JSON.stringify(jwk) };
  })()`);
  await fill('jwtInput', esJwkToken.token);
  await click('jwtDecodeBtn');
  await waitFor(`(document.getElementById('jwtHeader')?.textContent || '').includes('"ES256"')`, 'jwt ES256 decode');
  await fill('jwtSecretKey', esJwkToken.jwk);
  await click('jwtVerifyBtn');
  await waitFor(`/Valid ES256 signature/.test(document.getElementById('jwtVerifyStatus')?.textContent || '')`, 'jwt ES256 verify');
  ok('jwt verifies ES256 with JWK public key', true);
  // Non-object JSON JWT header/payload must not misclassify as missing/valid claims.
  await fill('jwtInput', 'MTIz.MTIz.sig');
  await click('jwtDecodeBtn');
  await waitFor(`/Invalid header/.test(document.getElementById('jwtAlgWarning')?.textContent || '')`, 'jwt non-object header warning');
  ok('jwt rejects non-object JSON header safely', /JSON object/i.test(await text('jwtAlgWarning')) && /not a JSON object/i.test(await text('jwtTokenClaims')));
  // crit enforcement (UI): a correctly-signed token carrying an unsupported
  // critical extension must warn on decode and refuse verification.
  const critToken = await ev(`(async () => {
    const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    const te = new TextEncoder();
    const hdr = b64u(te.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT', crit: ['exp2'], exp2: 1 })));
    const pay = b64u(te.encode(JSON.stringify({ sub: 'e2e-crit' })));
    const key = await crypto.subtle.importKey('raw', te.encode('your-256-bit-secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, te.encode(hdr + '.' + pay));
    return hdr + '.' + pay + '.' + b64u(sig);
  })()`);
  await fill('jwtInput', critToken);
  await click('jwtDecodeBtn');
  await waitFor(`/Critical|crit/i.test(document.getElementById('jwtAlgWarning')?.textContent || '')`, 'jwt crit warning');
  ok('jwt crit header warns on decode', /Critical|crit/i.test(await text('jwtAlgWarning')));
  await fill('jwtSecretKey', 'your-256-bit-secret');
  await click('jwtVerifyBtn');
  await waitFor(`/Critical/.test(document.getElementById('jwtVerifyStatus')?.textContent || '')`, 'jwt crit verify refusal');
  ok('jwt crit token refused at verify', !/Signature Valid/.test(await text('jwtVerifyStatus')));
  // Non-canonical base64url (non-zero pad bits in the signature segment)
  // decodes tolerantly but is flagged for strict verifiers.
  await click('jwtSampleBtn');
  await ev(`(() => { const el = document.getElementById('jwtInput'); el.value = el.value.slice(0, -1) + 'd'; })()`);
  await click('jwtDecodeBtn');
  await waitFor(`/Non-canonical/.test(document.getElementById('jwtAlgWarning')?.textContent || '')`, 'jwt non-canonical warning');
  ok('jwt non-canonical base64url flagged', /Non-canonical/.test(await text('jwtAlgWarning')));
  drainErrors('jwt interact');
  await a11y('jwt');
  }

  // --- ipdns / cidr / json / ts ---
  if (wantSection('ipdns') || wantSection('cidr') || wantSection('json') || wantSection('ts')) {
  // --- ipdns: lookups are stubbed locally; no metered provider is called ---
  await load('/ipdns/', 'ipdns');
  drainErrors('ipdns load');
  await a11y('ipdns');
  await ev(`(() => {
    let calls = 0;
    const orig = window.fetch;
    window.__naabIpdnsFallbackCalls = () => calls;
    window.__naabIpdnsRestoreFallbackFetch = () => { window.fetch = orig; };
    window.fetch = async (url, init = {}) => {
      calls++;
      return new Promise((resolve, reject) => {
        const sig = init && init.signal;
        if (sig && sig.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (sig) sig.addEventListener('abort', onAbort, { once: true });
        setTimeout(() => {
          if (sig) sig.removeEventListener('abort', onAbort);
          resolve(new Response(JSON.stringify({ success: false }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }, 400);
      });
    };
  })()`);
  await fill('lookupInput', '9.9.9.9');
  await click('lookupBtn');
  await waitFor(`document.getElementById('lookupBtn').disabled === true`, 'ip fallback abort race started');
  await fill('lookupInput', '8.8.4.4');
  await new Promise((r) => setTimeout(r, 600));
  ok('cancelling IP lookup stops sequential fallback providers from firing', (await ev(`window.__naabIpdnsFallbackCalls()`)) === 1);
  await ev(`window.__naabIpdnsRestoreFallbackFetch()`);
  await ev(`(() => {
    const orig = window.fetch;
    window.__naabIpdnsRestoreFetch = () => { window.fetch = orig; };
    window.fetch = async () => {
      await new Promise((r) => setTimeout(r, 500));
      return new Response(JSON.stringify({ ip: '8.8.8.8', success: true, country: 'US' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  })()`);
  await fill('lookupInput', '8.8.8.8');
  await click('lookupBtn');
  await waitFor(`document.getElementById('lookupBtn').disabled === true`, 'ip lookup started');
  await fill('lookupInput', '1.1.1.1');
  ok('editing the IP target cancels the pending lookup', await ev(`document.getElementById('lookupBtn').disabled === false`));
  ok('editing the IP target clears the previous table', await ev(`!document.querySelector('#lookupResults table')`));
  await new Promise((r) => setTimeout(r, 750));
  ok('stale IP response cannot paint the new target', await ev(`!document.querySelector('#lookupResults table') && /Input changed/.test(document.getElementById('lookupStatus').textContent || '')`));
  await fill('lookupInput', 'typed.example');
  await click('lookupMyIp');
  await waitFor(`document.getElementById('lookupMyIp').disabled === true`, 'my-IP detection started');
  await fill('lookupInput', 'kept.example');
  await new Promise((r) => setTimeout(r, 750));
  ok('late public-IP detection cannot overwrite typed input', await ev(`document.getElementById('lookupInput').value === 'kept.example'`));
  ok('late public-IP detection leaves the controls usable', await ev(`document.getElementById('lookupMyIp').disabled === false && document.getElementById('lookupBtn').disabled === false`));
  await ev(`window.__naabIpdnsRestoreFetch()`);
  drainErrors('ipdns input race');

  // --- cidr: calculate + table ---
  await load('/cidr/', 'cidr');
  await fill('cidrInput', '192.168.1.0/24');
  await click('cidrCalc');
  await waitFor(`document.querySelector('#cidrResults table')`, 'cidr table');
  ok('cidr renders table', true);
  ok('cidr Copy appears after calculation', await ev(`getComputedStyle(document.getElementById('cidrCopy')).display !== 'none'`));
  ok('cidr network address', (await text('cidrResults')).includes('192.168.1.0'));
  drainErrors('cidr interact');
  await a11y('cidr');

  // --- json: format ---
  await load('/json/', 'json');
  await fill('jsonInput', '{"b":2,"a":1}');
  await click('jsonParse');
  await waitFor(`(document.getElementById('jsonFormatted')?.textContent || '').includes('"a"')`, 'json output');
  ok('json formats', true);
  drainErrors('json interact');
  ok('json file picker sits outside the button zone', await ev(`(() => {
    const dz = document.getElementById('jsonDropZone');
    const inp = document.getElementById('jsonFile');
    return !!dz && !!inp && dz.getAttribute('role') === 'button' && !dz.contains(inp);
  })()`));
  ok('json drop zone still opens the picker', await ev(`(() => {
    const dz = document.getElementById('jsonDropZone');
    const inp = document.getElementById('jsonFile');
    if (!dz || !inp) return false;
    const orig = inp.click;
    let opened = false;
    inp.click = () => { opened = true; };
    try { dz.click(); } finally { inp.click = orig; }
    return opened;
  })()`));
  // FileReader has no abort(): prove a late load cannot refill a cleared editor
  // or overwrite text the user typed after choosing the file.
  await ev(`window.__naabJsonFile = (body, delay = 0) => {
    const Orig = window.FileReader;
    class DelayedReader {
      readAsText() {
        setTimeout(() => { if (this.onload) this.onload({ target: { result: body } }); }, delay);
      }
    }
    window.FileReader = DelayedReader;
    try {
      const f = new File(['placeholder'], 'race-' + Date.now() + '.json', { type: 'application/json' });
      const dt = new DataTransfer();
      dt.items.add(f);
      const inp = document.getElementById('jsonFile');
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      window.FileReader = Orig;
    }
  }`);
  await ev(`window.__naabJsonFile('{"late":true}', 500)`);
  await click('jsonClear');
  await new Promise((r) => setTimeout(r, 700));
  ok('json Clear cancels a pending file read', await ev(`document.getElementById('jsonInput').value === '' && document.getElementById('jsonFormatted').textContent.trim() === ''`));
  await ev(`window.__naabJsonFile('{"late":true}', 500)`);
  await fill('jsonInput', '{"typed":true}');
  await new Promise((r) => setTimeout(r, 700));
  ok('typing supersedes a pending JSON file read', await ev(`document.getElementById('jsonInput').value === '{"typed":true}'`));
  // A second selection must win even when the first read finishes later.
  await ev(`window.__naabJsonFile('{"first":true}', 700)`);
  await new Promise((r) => setTimeout(r, 50));
  await ev(`window.__naabJsonFile('{"second":true}', 100)`);
  await new Promise((r) => setTimeout(r, 900));
  ok('newer JSON file selection wins over an older pending read', await ev(`document.getElementById('jsonInput').value === '{"second":true}' && (document.getElementById('jsonFormatted').textContent || '').includes('second')`));
  drainErrors('json file read race');
  await a11y('json');

  // JSON tree semantics: containers are buttons with a state, leaves are not.
  await fill('jsonInput', '{"a":1,"b":{"c":2}}');
  await click('jsonParse');
  await waitFor(`document.querySelectorAll('#jsonTree .json-row').length >= 3`, 'json tree rows');
  ok('json container row is an expandable button', await ev(`(() => {
    const r = document.querySelector('#jsonTree .json-row[data-path="$root.b"]');
    return !!r && r.getAttribute('role') === 'button' && r.getAttribute('aria-expanded') === 'true' && r.getAttribute('tabindex') === '0';
  })()`));
  ok('json leaf row is not a fake expanded button', await ev(`(() => {
    const r = document.querySelector('#jsonTree .json-row[data-path="$root.a"]');
    return !!r && !r.hasAttribute('aria-expanded') && !r.hasAttribute('role') && !r.hasAttribute('tabindex');
  })()`));
  // Formatted -> tree direction: clicking a bracket must reveal collapsed
  // ancestors and mark the matching tree row (not a no-op).
  await ev(`document.querySelector('#jsonTree .json-row[data-path="$root"]').click()`);
  ok('json tree collapses', await ev(`(() => {
    const root = document.querySelector('#jsonTree .json-row[data-path="$root"]');
    const kids = root && root.parentElement && root.parentElement.querySelector(':scope > .json-children');
    return !!kids && kids.style.display === 'none' && root.getAttribute('aria-expanded') === 'false';
  })()`));
  await ev(`document.querySelector('#jsonFormatted .json-region[data-path="$root.b"]').click()`);
  ok('json formatted click expands ancestors', await ev(`(() => {
    const root = document.querySelector('#jsonTree .json-row[data-path="$root"]');
    const b = document.querySelector('#jsonTree .json-row[data-path="$root.b"]');
    const kids = root && root.parentElement && root.parentElement.querySelector(':scope > .json-children');
    return !!kids && kids.style.display !== 'none' && root.getAttribute('aria-expanded') === 'true' && !!b && b.classList.contains('json-hl');
  })()`));
  // Keyboard tree operation: switch to the visible Tree view (a hidden row
  // cannot receive focus), then focus a container and toggle with real keys.
  await ev(`document.querySelector('[data-jview="tree"]').click()`);
  await waitFor(`getComputedStyle(document.getElementById('jsonTree')).display !== 'none'`, 'json tree view');
  await ev(`document.querySelector('#jsonTree .json-row[data-path="$root.b"]').focus()`);
  await key('Enter');
  ok('Enter collapses a focused JSON container', await ev(`(() => {
    const b = document.querySelector('#jsonTree .json-row[data-path="$root.b"]');
    const kids = b && b.parentElement && b.parentElement.querySelector(':scope > .json-children');
    return b.getAttribute('aria-expanded') === 'false' && !!kids && kids.style.display === 'none';
  })()`));
  await key(' ');
  ok('Space expands it again', await ev(`(() => {
    const b = document.querySelector('#jsonTree .json-row[data-path="$root.b"]');
    return b.getAttribute('aria-expanded') === 'true';
  })()`));

  // Modern V8 dropped "at position N" from JSON.parse errors; the tool must
  // still report a line/column for the offending character.
  await fill('jsonInput', '{"a": }');
  await click('jsonParse');
  await waitFor(`document.querySelector('#jsonFormatted .json-error')`, 'json error box');
  ok('json syntax error keeps a located line/column', /Line 1, Column 7/.test(await text('jsonFormatted')));

  // Regression: a failed Minify cleared only the status, leaving the previous
  // successful document visible and lastValidJsonText copyable. Clear every
  // output path, then prove Copy has nothing stale to export.
  await fill('jsonInput', '{"stale":true}');
  await click('jsonParse');
  await waitFor(`document.querySelector('#jsonFormatted .json-region[data-path="$root"]')`, 'json stale seed');
  await fill('jsonInput', '{"a": }');
  await click('jsonMinify');
  await waitFor(`/Invalid JSON/.test(document.getElementById('jsonStatus')?.textContent || '')`, 'json minify error');
  ok('json failed minify clears the stale document', await ev(`document.querySelectorAll('#jsonFormatted .json-region').length === 0 && /JSON Syntax Error/.test(document.getElementById('jsonFormatted')?.textContent || '')`));
  ok('json failed minify keeps a located line/column', /Line 1, Column 7/.test(await text('jsonFormatted')));
  ok('json failed minify clears the stale tree', await ev(`document.querySelectorAll('#jsonTree .json-row').length === 0`));
  await ev(`(() => {
    window.__naabCopied = null;
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__naabCopied = t; } } });
    } catch { /* clipboard override is best-effort */ }
    document.getElementById('jsonCopy').click();
  })()`);
  await new Promise((r) => setTimeout(r, 100));
  ok('json failed minify clears the copy buffer', (await ev('window.__naabCopied')) === null);
  drainErrors('json extras');

  // --- ts: epoch 0 is 1970 ---
  await load('/ts/', 'ts');
  await fill('tsUnixInput', '0');
  await waitFor(`(document.getElementById('tsUtc')?.textContent || '').includes('1970')`, 'ts output');
  ok('ts epoch renders', true);
  // Copy shared the old digit-only check, so it exported a 31-digit value that
  // the converter had just rejected as too large.
  await fill('tsUnixInput', '1'.repeat(31));
  await waitFor(`/30 digits or fewer/.test(document.getElementById('tsUtc')?.textContent || '')`, 'ts overflow error');
  await ev(`(() => {
    window.__naabCopied = null;
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__naabCopied = t; } } });
    } catch { /* clipboard override is best-effort */ }
    document.getElementById('tsCopy').click();
  })()`);
  await new Promise((r) => setTimeout(r, 100));
  ok('ts copy refuses an out-of-range timestamp', (await ev('window.__naabCopied')) === null);
  await fill('tsUnixInput', '0');
  await click('tsSample');
  ok('ts sample fills the input and clears the previous conversion', await ev(`document.getElementById('tsUnixInput').value === '1700000000' && document.getElementById('tsUtc').textContent.trim() === '—' && !document.getElementById('tsCopy').disabled`));
  await fill('tsUnixInput', '1700000000');
  await waitFor(`(document.getElementById('tsUtc')?.textContent || '').includes('2023')`, 'ts sample converts after edit');
  ok('ts sample produces a valid result only after the user acts', true);
  drainErrors('ts interact');
  await a11y('ts');

  // --- date/time picker: keyboard open, calendar navigation, select, Escape ---
  await ev(`document.getElementById('tsDtpTrigger').focus()`);
  await key('Enter');
  ok('Enter opens the date picker', (await ev(`document.getElementById('tsDtp').classList.contains('open')`)) && (await ev(`document.getElementById('tsDtpTrigger').getAttribute('aria-expanded')`)) === 'true');
  ok('opening focuses a calendar day', await ev(`document.activeElement.classList.contains('dtp-day')`));
  const dayBefore = await ev(`document.activeElement.getAttribute('data-d')`);
  await key('ArrowRight');
  ok('ArrowRight moves calendar focus', (await ev(`document.activeElement.getAttribute('data-d')`)) !== dayBefore);
  await key('Home');
  ok('Home moves to the first day of the month', (await ev(`document.activeElement.getAttribute('data-d')`)) === '1');
  await key('Escape');
  ok('Escape closes the date picker', (await ev(`!document.getElementById('tsDtp').classList.contains('open')`)));
  ok('Escape restores focus to the picker trigger', await ev(`document.activeElement === document.getElementById('tsDtpTrigger')`));
  await key(' ');
  ok('Space opens the date picker too', (await ev(`document.getElementById('tsDtp').classList.contains('open')`)));
  await key('End');
  await key('Enter');
  ok('Enter selects the focused day and closes', (await ev(`!document.getElementById('tsDtp').classList.contains('open')`)) && /^\d+$/.test((await text('tsFromdate')).trim()), String(await text('tsFromdate')));
  ok('picker text reflects the selection', !(await ev(`document.getElementById('tsDtpText').classList.contains('empty')`)));
  drainErrors('date picker keys');
  }

  // --- regex: live match & Undo after Clear ---
  if (wantSection('regex')) {
  await load('/regex/', 'regex');
  await fill('rxPattern', '\\d+');
  await fill('rxText', 'abc123');
  await click('rxTest');
  await waitFor(`(document.getElementById('rxResults')?.textContent || '').includes('123')`, 'regex hits');
  ok('regex matches', true);
  await fill('rxPattern', '(alpha)|(beta)');
  await fill('rxText', 'beta');
  await click('rxTest');
  await waitFor(`(document.getElementById('rxResults')?.textContent || '').includes('$2=beta')`, 'regex sparse capture group');
  ok('regex preserves capture group index when earlier group is unmatched', (await text('rxResults')).includes('$2=beta') && !(await text('rxResults')).includes('$1=beta'));
  await ev(`(() => {
    window.__naabCopied = null;
    try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__naabCopied = t; } } }); } catch {}
    document.getElementById('rxCopy').click();
  })()`);
  await waitFor(`window.__naabCopied !== null`, 'regex copy groups');
  ok('regex Copy separates match head from capture groups', (await ev(`window.__naabCopied`)) === '#1 0–4: beta\n  $2=beta', String(await ev(`window.__naabCopied`)));
  await click('rxClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'regex clear undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('regex Undo restores pattern and text', (await ev(`document.getElementById('rxPattern')?.value || ''`)) === '(alpha)|(beta)' && (await ev(`document.getElementById('rxText')?.value || ''`)) === 'beta');
  drainErrors('regex interact');
  await a11y('regex');
  }

  // --- diff: two texts produce rows ---
  if (wantSection('diff')) {
  await load('/diff/', 'diff');
  await fill('diffA', 'alpha');
  await fill('diffB', 'beta');
  await click('diffCompare');
  await waitFor(`document.querySelectorAll('#diffOutput .diff-row').length > 0`, 'diff rows');
  ok('diff renders rows', true);
  drainErrors('diff interact');
  await a11y('diff');

  // Copy must be byte-faithful: trailing spaces are content, not formatting.
  await fill('diffA', 'same  \nold   ');
  await fill('diffB', 'same  \nnew   ');
  await click('diffCompare');
  await waitFor(`document.querySelectorAll('#diffOutput .diff-row').length >= 3`, 'diff copy rows');
  await ev(`(() => {
    window.__naabCopied = null;
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__naabCopied = t; } } });
    } catch { /* clipboard override is best-effort */ }
    document.getElementById('diffCopy').click();
  })()`);
  await waitFor(`window.__naabCopied !== null`, 'diff copy');
  ok('diff copy keeps trailing whitespace', await ev(`window.__naabCopied`) === 'same  \n- old   \n+ new   ');
  // utils.copyText -> toast() mirrors the message into the aria-live mirror
  // region, so tool completion reaches screen-reader users even though the
  // visual toast pill is hidden from the a11y tree while hidden.
  ok('diff copy announcement reaches #srStatus', (await ev(`(document.getElementById('srStatus')?.textContent || '').length > 0`)));
  drainErrors('diff copy');
  }

  // --- UX pass: home chips, stale guards, undo, tree controls, side-by-side ---
  if (wantSection('ux')) {
  await load('/', 'home UX');
  ok('home category cards are containers, not whole-card links', await ev(`document.querySelector('.home-cat-card')?.tagName === 'DIV'`));
  ok('home chips navigate directly to each tool', await ev(`!!document.querySelector('.home-cat-card a.home-cat-tool[href="hash/"]') && !!document.querySelector('.home-cat-card a.home-cat-tool[href="jwt/"]')`));
  ok('home shows 6 categories with Formatters & Validators and updated DevOps/Security chips', await ev(`document.querySelectorAll('.home-cat-card').length === 6 && !document.querySelector('[data-cat="gen"]') && !!document.querySelector('[data-cat="format"] a[data-tab="json"]') && !!document.querySelector('[data-cat="sec"] a[data-tab="pwgen"]') && !!document.querySelector('[data-cat="code"] a[data-tab="uuid"]') && !!document.querySelector('[data-cat="devops"] a[data-tab="crontab"]')`));
  drainErrors('home UX');

  await load('/hash/', 'hash UX');
  ok('hash starts with Cancel hidden', await ev(`getComputedStyle(document.getElementById('hashCancel')).display === 'none'`));
  await click('hashSample');
  await waitFor(`(document.getElementById('hashInput')?.value || '').includes('quick brown fox')`, 'hash sample');
  await click('hashGenBtn');
  await waitFor(`(document.getElementById('h-sha256')?.textContent || '').length === 64`, 'hash sample digest');
  ok('hash sample produces digests', await ev(`(document.getElementById('h-md5')?.textContent || '').length === 32`));
  ok('hash copy enabled after generation', await ev(`!document.querySelector('.hash-row .copy')?.disabled`));
  await click('hashClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'hash fresh undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('hash undo restores fresh copy access and counter', await ev(`(document.getElementById('hashInput')?.value || '').includes('quick brown fox') && !/^0 chars/.test(document.querySelector('[data-count-for="hashInput"]')?.textContent || '') && !document.querySelector('.hash-row .copy')?.disabled`));
  await fill('hashInput', 'changed after hashing');
  ok('hash marks a completed digest stale on edit', await ev(`!document.getElementById('hashStale')?.classList.contains('is-hidden') && !!document.querySelector('.hash-row .copy')?.disabled`));
  await click('hashClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'hash stale undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('hash undo restores the cleared input', await ev(`(document.getElementById('hashInput')?.value || '') === 'changed after hashing'`));
  ok('hash undo restores character counter', await ev(`!/^0 chars/.test(document.querySelector('[data-count-for="hashInput"]')?.textContent || '')`));
  ok('hash undo preserves stale warning and keeps copy disabled for edited input', await ev(`!document.getElementById('hashStale')?.classList.contains('is-hidden') && !!document.querySelector('.hash-row .copy')?.disabled`));
  // Keyboard undo: Ctrl+Z restores from the empty post-Clear textarea (the
  // focus most Clear handlers leave behind — native undo has nothing there)
  // and from non-editable focus, but NOT inside a textarea with content
  // (native text undo wins there).
  await fill('hashInput', 'typed for ctrl-z');
  await click('hashClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'hash ctrl-z undo bar');
  await ev(`document.getElementById('hashInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))`);
  ok('ctrl+z in empty post-clear textarea restores input', await ev(`(document.getElementById('hashInput')?.value || '') === 'typed for ctrl-z' && !document.querySelector('.undo-bar.show')`));
  await fill('hashInput', 'second round');
  await click('hashClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'hash ctrl-z undo bar 2');
  await fill('hashInput', 'user typing');
  await ev(`document.getElementById('hashInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))`);
  ok('ctrl+z with typed content keeps native undo (no restore)', await ev(`(document.getElementById('hashInput')?.value || '') === 'user typing' && !!document.querySelector('.undo-bar.show button')`));
  await ev(`document.getElementById('hashClear').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))`);
  ok('ctrl+z outside editable fields restores cleared input', await ev(`(document.getElementById('hashInput')?.value || '') === 'second round' && !document.querySelector('.undo-bar.show')`));
  await fill('hashInput', 'ctrl-enter probe');
  await ev(`document.getElementById('hashInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))`);
  await waitFor(`(document.getElementById('h-sha1')?.textContent || '').length === 40`, 'hash ctrl+enter');
  ok('Ctrl/Cmd+Enter runs the hash generator', true);
  drainErrors('hash UX');

  await load('/encoder/', 'encoder sample');
  await ev(`(() => { const s = document.getElementById('encFormat'); s.value = 'hex'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click('encSample');
  ok('encoder sample preserves the selected format', await ev(`document.getElementById('encFormat').value === 'hex'`));
  ok('encoder sample only fills input and leaves Copy disabled', await ev(`document.getElementById('encInput').value.length > 10 && document.getElementById('encOutput').classList.contains('empty') && document.getElementById('encCopy').disabled`));
  await click('encEncode');
  await waitFor(`!document.getElementById('encCopy').disabled`, 'encoder explicit run');
  ok('encoder Encode runs after the sample is loaded', true);
  await ev(`(() => { const l = document.getElementById('encLive'); if (!l.checked) l.click(); })()`);
  await click('encSample');
  await ev(`(() => { const s = document.getElementById('encFormat'); s.value = 'b64'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`!document.getElementById('encOutput')?.classList.contains('empty')`, 'encoder live after sample');
  ok('encoder Live mode continues working after Load example', await ev(`(document.getElementById('encOutput')?.textContent || '').trim().length > 0 && !document.getElementById('encCopy').disabled`));
  drainErrors('encoder sample');

  await load('/regex/', 'regex sample');
  ok('regex starts with Copy and Clear disabled', await ev(`document.getElementById('rxCopy').disabled && document.getElementById('rxClear').disabled`));
  await click('rxSample');
  ok('regex sample only fills the fields', await ev(`document.getElementById('rxPattern').value.length > 5 && !document.querySelector('#rxResults .rx-list li') && document.getElementById('rxCopy').disabled`));
  ok('regex sample updates char counter without running live match', await ev(`!/^0 chars/.test(document.querySelector('[data-count-for="rxText"]')?.textContent || '')`));
  await click('rxTest');
  await waitFor(`document.querySelectorAll('#rxResults .rx-list li').length > 0`, 'regex explicit test');
  ok('regex Copy enables after the explicit test', await ev(`!document.getElementById('rxCopy').disabled`));
  await click('rxClear');
  await new Promise((r) => setTimeout(r, 420));
  ok('regex Clear keeps status empty after debounce', (await text('rxStatus')).trim() === '');
  // Focusing a checkbox (non-text <input> whose .value is 'on') must not
  // block Ctrl+Z restore for the Undo bar.
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'regex checkbox ctrl-z undo bar');
  await ev(`document.getElementById('rxFlagI').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))`);
  ok('ctrl+z focused on checkbox input still restores undo snapshot', await ev(`document.getElementById('rxPattern').value.length > 5 && !document.querySelector('.undo-bar.show')`));
  drainErrors('regex sample');

  await load('/json/', 'json UX');
  ok('json initial Copy, Clear and Tree actions are disabled', await ev(`document.getElementById('jsonCopy').disabled && document.getElementById('jsonClear').disabled && document.getElementById('jsonTreeBtn').disabled`));
  ok('json tree toolbar starts hidden and Tree switch starts disabled in Formatted mode', await ev(`getComputedStyle(document.getElementById('jsonToolbar')).display === 'none' && document.getElementById('jsonTreeBtn').disabled`));
  await click('jsonSample');
  ok('json sample only fills the editor', await ev(`!!document.getElementById('jsonInput').value && !document.querySelector('#jsonTree .json-row') && document.getElementById('jsonCopy').disabled`));
  await click('jsonClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'json sample undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('json undo of unparsed sample restores editor without auto-formatting', await ev(`!!document.getElementById('jsonInput').value && !document.querySelector('#jsonTree .json-row') && document.getElementById('jsonCopy').disabled`));
  await click('jsonParse');
  await waitFor(`document.querySelectorAll('#jsonTree .json-row').length > 4`, 'json sample tree');
  ok('json parse builds a tree after the explicit action', true);
  ok('json Copy and Tree enable after a valid parse', await ev(`!document.getElementById('jsonCopy').disabled && !document.getElementById('jsonTreeBtn').disabled`));
  await click('jsonTreeBtn');
  ok('json tree toolbar appears only in Tree view', await ev(`!document.getElementById('jsonToolbar').classList.contains('is-hidden')`));
  await click('jsonCollapseAll');
  ok('json collapse-all closes every branch', await ev(`Array.from(document.querySelectorAll('#jsonTree .json-children')).every((el) => el.style.display === 'none')`));
  await click('jsonExpandAll');
  ok('json expand-all reopens every branch', await ev(`Array.from(document.querySelectorAll('#jsonTree .json-children')).every((el) => el.style.display !== 'none')`));
  await fill('jsonFilter', 'tools');
  // The filter scan is debounced (150 ms) — wait for it to land.
  await waitFor(`(() => {
    const rows = Array.from(document.querySelectorAll('#jsonTree .json-row'));
    const hit = rows.find((r) => (r.textContent || '').toLowerCase().includes('tools'));
    const miss = rows.find((r) => (r.dataset.path || '') === '$root.counts');
    return !!hit && hit.parentElement.style.display !== 'none' && !!miss && miss.parentElement.style.display === 'none';
  })()`, 'json filter applied');
  ok('json filter reveals matching paths and hides unrelated nodes', true);
  ok('json filter clear action appears for a non-empty query', await ev(`!document.getElementById('jsonFilterClear').classList.contains('is-hidden')`));
  await click('jsonFilterClear');
  ok('json filter clear action resets the query', await ev(`document.getElementById('jsonFilter').value === '' && document.getElementById('jsonFilterClear').classList.contains('is-hidden')`));
  await click('jsonMinify');
  ok('json minify hides the Tree switch and tree toolbar', await ev(`document.getElementById('jsonTreeBtn').classList.contains('is-hidden') && document.getElementById('jsonToolbar').classList.contains('is-hidden') && document.getElementById('jsonFormatted').style.display !== 'none'`));
  ok('json Copy stays available for minified output', await ev(`!document.getElementById('jsonCopy').disabled`));
  await click('jsonParse');
  ok('json Format restores the Tree switch', await ev(`getComputedStyle(document.getElementById('jsonTreeBtn')).display !== 'none'`));
  await fill('jsonInput', '{"changed":true}');
  ok('json marks the formatted result stale on edit', await ev(`!document.getElementById('jsonStale')?.classList.contains('is-hidden') && document.getElementById('jsonCopy').disabled`));
  await click('jsonClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'json stale undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('json undo preserves stale state and disabled Copy when edited before clear', await ev(`document.getElementById('jsonInput').value === '{"changed":true}' && !document.getElementById('jsonStale')?.classList.contains('is-hidden') && document.getElementById('jsonCopy').disabled`));
  drainErrors('json UX');

  await load('/diff/', 'diff UX');
  ok('diff initial Compare, Clear and Copy actions are disabled', await ev(`document.getElementById('diffCompare').disabled && document.getElementById('diffClear').disabled && document.getElementById('diffCopy').disabled`));
  await click('diffSample');
  ok('diff sample only fills both editors', await ev(`!document.querySelector('#diffOutput .diff-row') && document.getElementById('diffCopy').disabled && !document.getElementById('diffClear').disabled`));
  await click('diffClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'diff sample undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('diff undo of uncompared sample restores editors without auto-comparing', await ev(`!!document.getElementById('diffA').value && !document.querySelector('#diffOutput .diff-row') && document.getElementById('diffCopy').disabled`));
  await click('diffCompare');
  await waitFor(`document.querySelectorAll('#diffOutput .diff-row').length > 0`, 'diff sample');
  await click('diffSideBySide');
  await waitFor(`document.querySelectorAll('#diffOutput .diff-side-row').length > 0`, 'diff side-by-side');
  ok('diff side-by-side renders valid table ARIA structure with two columns', await ev(`!!document.querySelector('#diffOutput .diff-side[role="table"]') && document.querySelectorAll('#diffOutput .diff-side-head [role="columnheader"]').length === 2 && document.querySelectorAll('#diffOutput .diff-side-row[role="row"]').length >= 1 && document.querySelectorAll('#diffOutput .diff-side-cell[role="cell"]').length >= 2`));
  await fill('diffB', 'changed again');
  ok('diff marks a completed comparison stale on edit', await ev(`!document.getElementById('diffStale')?.classList.contains('is-hidden') && document.getElementById('diffCopy').disabled`));
  await click('diffClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'diff stale undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('diff undo preserves stale state and disabled Copy when edited before clear', await ev(`document.getElementById('diffB').value === 'changed again' && !document.getElementById('diffStale')?.classList.contains('is-hidden') && document.getElementById('diffCopy').disabled`));
  await fill('diffA', '');
  await fill('diffB', '');
  ok('diff Clear stays enabled for a stale result after both editors are emptied', await ev(`!document.getElementById('diffClear').disabled && !document.getElementById('diffStale').classList.contains('is-hidden')`));
  await click('diffClear');
  ok('diff Clear removes the stale output', await ev(`!document.querySelector('#diffOutput .diff-row, #diffOutput .diff-side-row') && !!document.querySelector('#diffOutput .field-hint') && document.getElementById('diffClear').disabled`));
  // Reloading the same example can legitimately match the previous snapshot,
  // so only assert the explicit Compare path re-establishes the result.
  await click('diffSample');
  await click('diffCompare');
  await waitFor(`!document.getElementById('diffCopy')?.disabled`, 'diff sample refresh');
  ok('diff Compare re-enables Copy after the sample reload', true);
  drainErrors('diff UX');

  await load('/aes/', 'aes UX');
  ok('aes starts with Copy, Clear and Cancel inactive', await ev(`document.getElementById('aesCopy').disabled && document.getElementById('aesClear').disabled && getComputedStyle(document.getElementById('aesCancel')).display === 'none'`));
  await click('aesSample');
  const aesBusyShown = await ev(`(() => {
    document.getElementById('aesGo').click();
    return document.getElementById('aesGo').disabled && getComputedStyle(document.getElementById('aesCancel')).display !== 'none';
  })()`);
  ok('aes shows Cancel while the operation runs', aesBusyShown);
  await waitFor(`!document.getElementById('aesOutput')?.classList.contains('empty')`, 'aes sample output');
  ok('aes hides Cancel after completion', await ev(`getComputedStyle(document.getElementById('aesCancel')).display === 'none'`));
  await fill('aesInput', 'changed after encryption');
  ok('aes marks a completed result stale on edit', await ev(`!document.getElementById('aesStale')?.classList.contains('is-hidden') && document.getElementById('aesCopy').disabled`));
  await click('aesClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'aes undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('aes undo preserves stale warning and keeps Copy disabled when edited before clear', await ev(`document.getElementById('aesInput').value === 'changed after encryption' && !document.getElementById('aesStale')?.classList.contains('is-hidden') && document.getElementById('aesCopy').disabled`));
  await click('aesSample');
  await ev(`document.getElementById('aesGo').click()`);
  await waitFor(`document.getElementById('aesGo').disabled`, 'aes busy for clear');
  await click('aesClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'aes busy undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  await new Promise((r) => setTimeout(r, 100));
  ok('aes busy-clear undo restores inputs without a phantom spinner', await ev(`document.getElementById('aesInput').value.length > 0 && document.getElementById('aesOutput').classList.contains('empty') && document.getElementById('aesStatus').children.length === 0 && document.getElementById('aesOutput').getAttribute('aria-busy') === 'false' && getComputedStyle(document.getElementById('aesCancel')).display === 'none'`));
  ok('aesCapsHint sits outside .pw-field so eye toggle stays centered', await ev(`!!document.getElementById('aesCapsHint') && !document.getElementById('aesPass').closest('.pw-field').contains(document.getElementById('aesCapsHint'))`));
  await click('aesSample');
  await ev(`document.getElementById('aesGo').click()`);
  await waitFor(`!document.getElementById('aesOutput')?.classList.contains('empty')`, 'aes output for clear-undo');
  await fill('aesInput', '');
  await fill('aesPass', '');
  await click('aesClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'aes output-only undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('aes Clear after manual input erasure still allows Undo of output and Salt/IV', await ev(`!document.getElementById('aesOutput').classList.contains('empty') && !document.getElementById('aesMeta').classList.contains('is-hidden')`));
  drainErrors('aes UX');

  await load('/jwt/', 'jwt UX');
  ok('jwt starts with Copy and Cancel inactive', await ev(`document.getElementById('jwtCopySig').disabled && getComputedStyle(document.getElementById('jwtVerifyCancel')).display === 'none'`));
  await click('jwtSampleBtn');
  ok('jwt sample only fills fields and waits for Decode', await ev(`document.getElementById('jwtHeader').textContent.trim() === '—' && document.getElementById('jwtCopySig').disabled`));
  await click('jwtClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'jwt un-decoded undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('jwt undo of un-decoded sample restores token without auto-decoding', await ev(`!!document.getElementById('jwtInput').value && document.getElementById('jwtHeader').textContent.trim() === '—' && document.getElementById('jwtCopySig').disabled`));
  await click('jwtDecodeBtn');
  await waitFor(`(document.getElementById('jwtHeader')?.textContent || '').includes('HS256')`, 'jwt sample decode');
  ok('jwt exposes a separate signature copy action', await ev(`!!document.getElementById('jwtCopySig') && !document.getElementById('jwtCopySig').disabled`));
  await fill('jwtInput', 'changed.token.value');
  ok('jwt marks decoded output stale on token edit', await ev(`!document.getElementById('jwtStale')?.classList.contains('is-hidden') && document.getElementById('jwtCopySig').disabled`));
  await click('jwtClear');
  await waitFor(`document.querySelector('.undo-bar.show button')`, 'jwt stale undo bar');
  await ev(`document.querySelector('.undo-bar.show button').click()`);
  ok('jwt undo preserves stale warning when edited before clear', await ev(`document.getElementById('jwtInput').value === 'changed.token.value' && !document.getElementById('jwtStale')?.classList.contains('is-hidden') && document.getElementById('jwtCopySig').disabled`));
  drainErrors('jwt UX');

  await load('/crontab/', 'crontab UX');
  await waitFor(`!document.getElementById('cronCopy')?.disabled`, 'crontab initial copy enabled');
  const cronRaceBlocked = await ev(`(() => {
    const inp = document.getElementById('cronInput');
    inp.value = 'invalid-cron';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('cronCopy').click();
    return document.getElementById('cronCopy').disabled && document.getElementById('cronFullOutput').textContent === '';
  })()`);
  ok('crontab Copy flushes debounced validation synchronously instead of copying stale line', cronRaceBlocked);
  drainErrors('crontab UX');

  await load('/chmod/', 'chmod UX');
  await waitFor(`!document.getElementById('chmodCopy')?.disabled`, 'chmod initial copy enabled');
  await fill('chmodPath', '');
  ok('chmod clearing path disables Copy button', await ev(`document.getElementById('chmodCopy').disabled && document.getElementById('chmodCommandOutput').textContent === ''`));
  drainErrors('chmod UX');

  await load('/ts/', 'ts UX');
  ok('ts initial defaults match live values so pwa dirty check is clean', await ev(`document.getElementById('tsUnixInput').value === document.getElementById('tsUnixInput').defaultValue`));
  await click('tsDtpTrigger');
  await waitFor(`document.getElementById('tsDtp')?.classList.contains('open')`, 'ts picker opened');
  const dtpTrapOk = await ev(`(() => {
    const done = document.getElementById('tsDtpDone');
    done.focus();
    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    return document.getElementById('tsDtpPanel').contains(document.activeElement);
  })()`);
  ok('ts date-time dialog traps Tab inside open panel', dtpTrapOk);
  drainErrors('ts UX');

  await load('/ipdns/', 'ipdns UX');
  await ev(`window.dispatchEvent(new Event('offline'))`);
  await waitFor(`(document.getElementById('lookupStatus')?.textContent || '').includes('Offline')`, 'offline notice');
  ok('ipdns shows an immediate offline notice', true);
  drainErrors('ipdns UX');

  await load('/', 'search UX');
  await ev(`localStorage.setItem('naab_pinned', JSON.stringify(['hash']))`);
  await ev(`(() => { const el = document.getElementById('toolSearch'); el.focus(); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await waitFor(`Array.from(document.querySelectorAll('#searchResults .search-group')).some((el) => el.textContent === 'Pinned')`, 'pinned search group');
  ok('empty search shows a Pinned group', true);
  await ev(`localStorage.removeItem('naab_pinned')`);
  await ev(`localStorage.removeItem('naab_recent')`);
  await load('/uuid/', 'recent direct entry');
  await load('/', 'recent search');
  await ev(`(() => { const el = document.getElementById('toolSearch'); el.focus(); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await waitFor(`Array.from(document.querySelectorAll('#searchResults .search-group')).some((el) => el.textContent === 'Recent')`, 'recent search group');
  ok('opening a tool directly records it in Recent', await ev(`JSON.parse(localStorage.getItem('naab_recent') || '[]').includes('uuid')`));
  await ev(`localStorage.removeItem('naab_recent')`);
  drainErrors('search UX');
  }

  // --- codeshot: canvas renders and export actions follow preview state ---
  if (wantSection('codeshot')) {
  await load('/codeshot/', 'codeshot');
  ok('codeshot starts with image, code and render actions disabled', await ev(`document.getElementById('shotGo').disabled && document.getElementById('shotDownload').disabled && document.getElementById('shotCopyPng').disabled && document.getElementById('shotCopy').disabled && document.getElementById('shotClear').disabled`));
  await fill('shotFile', 'app-'.repeat(10) + '🔐'.repeat(10) + '.js');
  await fill('shotCode', 'console.log(1)');
  ok('codeshot enables code actions after input but not image export', await ev(`!document.getElementById('shotGo').disabled && !document.getElementById('shotCopy').disabled && document.getElementById('shotDownload').disabled`));
  await click('shotGo');
  await waitFor(`(document.getElementById('shotCanvas')?.width || 0) > 0`, 'shot canvas');
  ok('codeshot canvas renders', true);
  ok('codeshot enables PNG actions only after a render', await ev(`!document.getElementById('shotDownload').disabled && !document.getElementById('shotCopyPng').disabled && !document.getElementById('shotClear').disabled`));
  await fill('shotCode', 'console.log(2)');
  ok('codeshot editing invalidates the previous PNG actions', await ev(`document.getElementById('shotDownload').disabled && document.getElementById('shotCopyPng').disabled`));
  await click('shotGo');
  await waitFor(`(document.getElementById('shotCanvas')?.width || 0) > 0`, 'shot re-render');
  await click('shotClear');
  ok('codeshot Clear resets all actions', await ev(`document.getElementById('shotCode').value === '' && document.getElementById('shotGo').disabled && document.getElementById('shotDownload').disabled && document.getElementById('shotClear').disabled`));
  drainErrors('codeshot interact');
  await a11y('codeshot');
  }

  // --- remaining tools, keyboard/ARIA, responsive, full-theme WCAG, motion, forced-colors ---
  if (wantSection('ui') || wantSection('a11y') || wantSection('pwgen') || wantSection('uuid') || wantSection('crontab') || wantSection('chmod')) {
  // --- initial action states on the remaining tools ---
  await load('/uuid/', 'uuid initial');
  ok('uuid starts with Copy disabled', await ev(`document.getElementById('uuidCopy').disabled`));
  await load('/pwgen/', 'pwgen initial');
  ok('pwgen starts with Copy and Mask disabled', await ev(`document.getElementById('pwCopy').disabled && document.getElementById('pwMask').disabled`));
  await load('/revshell/', 'revshell initial');
  ok('reverse shell starts with Copy disabled', await ev(`document.getElementById('rsCopy').disabled`));
  await load('/dork/', 'dork initial');
  ok('dork starts with Search, Copy and Clear disabled', await ev(`document.getElementById('dorkSearchBtn').disabled && document.getElementById('dorkCopyBtn').disabled && document.getElementById('dorkClearBtn').disabled`));
  await load('/contact/', 'contact initial');
  ok('contact starts with Copy disabled', await ev(`document.getElementById('contactCopy').disabled`));
  await load('/ts/', 'ts initial');
  ok('timestamp Copy is enabled for the current timestamp', await ev(`!document.getElementById('tsCopy').disabled && !!document.getElementById('tsUnixInput').value`));
  await load('/cidr/', 'cidr initial');
  ok('cidr starts with Copy hidden', await ev(`getComputedStyle(document.getElementById('cidrCopy')).display === 'none'`));
  await load('/ipdns/', 'ipdns initial');
  ok('ipdns starts with Copy hidden', await ev(`getComputedStyle(document.getElementById('lookupCopy')).display === 'none'`));
  drainErrors('initial action states');

  // --- pwgen: password appears ---
  await load('/pwgen/', 'pwgen');
  await click('pwGenerate');
  await waitFor(`!document.getElementById('pwOutput')?.classList.contains('empty')`, 'pwgen output');
  ok('pwgen generates', (await text('pwOutput')).trim().length >= 4);
  drainErrors('pwgen interact');
  await a11y('pwgen');

  // --- uuid: v4 shape ---
  await load('/uuid/', 'uuid');
  await click('uuidGenerate');
  await waitFor(`!document.getElementById('uuidOutput')?.classList.contains('empty')`, 'uuid output');
  ok(
    'uuid v4 shape',
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/m.test(await text('uuidOutput')),
  );
  await click('uuidUpper');
  ok(
    'uuid uppercase live reformat',
    /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/m.test(await text('uuidOutput')),
  );
  await click('uuidHyphens');
  ok(
    'uuid hyphenless uppercase live reformat',
    /^[0-9A-F]{32}$/m.test(await text('uuidOutput')),
  );
  await click('uuidHyphens');
  await click('uuidUpper');
  ok(
    'uuid standard format restored',
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/m.test(await text('uuidOutput')),
  );
  await fill('uuidCount', '0');
  await click('uuidGenerate');
  await waitFor(`document.getElementById('uuidCount').value === '1'`, 'uuid min clamp');
  ok('uuid clamps count 0 back to 1 in input', await ev(`document.getElementById('uuidCount').value === '1'`));
  await fill('uuidCount', '250');
  await click('uuidGenerate');
  await waitFor(`document.getElementById('uuidCount').value === '100'`, 'uuid max clamp');
  ok('uuid clamps count 250 back to 100 in input', await ev(`document.getElementById('uuidCount').value === '100'`) && (await text('uuidOutput')).trim().split('\n').length === 100);
  drainErrors('uuid interact');
  await a11y('uuid');

  // --- crontab: preset, command build, validation & next runs ---
  await load('/crontab/', 'crontab');
  await waitFor(`document.querySelectorAll('#cronNextRuns li').length === 5`, 'cron initial next runs');
  await ev(`document.querySelector('[data-cron-preset="0 * * * *"]').click()`);
  ok('crontab preset updates explanation', (await text('cronExplanation')).trim() === 'Every hour, on the hour.');
  await fill('cronCommand', '/usr/local/bin/backup.sh');
  // updateUi is debounced (200 ms) — wait for the outputs to settle.
  await waitFor(`document.getElementById('cronFullOutput').textContent.trim() === '0 * * * * /usr/local/bin/backup.sh'`, 'cron command appended');
  ok('crontab command appended', (await text('cronFullOutput')).trim() === '0 * * * * /usr/local/bin/backup.sh');
  await fill('cronInput', '99 * * * *');
  await waitFor(`document.getElementById('cronExplanation').textContent.trim().startsWith('Syntax Error:')`, 'cron invalid field error');
  ok('crontab invalid field shows error', (await text('cronExplanation')).trim().startsWith('Syntax Error:'));
  ok('crontab invalid field sets aria-invalid', await ev(`document.getElementById('cronInput').getAttribute('aria-invalid') === 'true'`));
  await ev(`document.querySelector('[data-cron-preset="*/15 * * * *"]').click()`);
  ok('crontab recovery restores 5 next runs', (await ev(`document.querySelectorAll('#cronNextRuns li').length`)) === 5 && await ev(`!document.getElementById('cronInput').hasAttribute('aria-invalid')`));
  drainErrors('crontab interact');
  await a11y('crontab');

  // --- chmod: matrix, bidirectional octal/symbolic, validation & command builder ---
  await load('/chmod/', 'chmod');
  await fill('chmodSymbolic', '-rw-r--r--');
  ok('chmod symbolic updates octal to 644', (await ev(`document.getElementById('chmodOctal').value`)) === '644');
  await fill('chmodOctal', '999');
  ok('chmod invalid octal surfaces #chmodError', !(await ev(`document.getElementById('chmodError').classList.contains('is-hidden')`)));
  await ev(`document.querySelector('[data-chmod-preset="755"]').click()`);
  ok('chmod preset clears error', (await ev(`document.getElementById('chmodError').classList.contains('is-hidden')`)));
  await click('chmodRecursive');
  ok('chmod recursive command updated', (await text('chmodCommandOutput')).trim() === 'chmod -R 755 /var/www/html');
  drainErrors('chmod interact');
  await a11y('chmod');

  // --- keyboard + ARIA: custom dropdowns (.csel) ---
  // Regression: opening one dropdown used to leave every other one reporting
  // aria-expanded="true" with a stale aria-activedescendant into a hidden list.
  await load('/codeshot/', 'csel');
  const SEL_OF = (id) => `[...document.querySelectorAll('.csel')].find((c) => c.querySelector('#${id}'))`;
  ok('native select is replaced by .csel', (await ev(`getComputedStyle(document.getElementById('shotLang')).display`)) === 'none');
  // Real keyboard activation of the trigger (not a synthetic KeyboardEvent).
  await ev(`${SEL_OF('shotLang')}.focus()`);
  await key('Enter');
  ok('Enter opens a custom select', (await ev(`${SEL_OF('shotLang')}.getAttribute('aria-expanded')`)) === 'true');
  await key('Escape');
  ok('Escape closes it and restores focus', (await ev(`${SEL_OF('shotLang')}.getAttribute('aria-expanded')`)) === 'false' && await ev(`document.activeElement === ${SEL_OF('shotLang')}`) && (await ev(`${SEL_OF('shotLang')}.querySelectorAll('.csel-opt.focused').length`)) === 0);
  await ev(`${SEL_OF('shotLang')}.querySelector('.csel-trigger').click()`);
  ok('first dropdown expands', (await ev(`${SEL_OF('shotLang')}.getAttribute('aria-expanded')`)) === 'true');
  ok('expanded dropdown marks an option', !!(await ev(`${SEL_OF('shotLang')}.getAttribute('aria-activedescendant')`)));
  await ev(`${SEL_OF('shotTheme')}.querySelector('.csel-trigger').click()`);
  ok('opening a sibling collapses the first', (await ev(`${SEL_OF('shotLang')}.getAttribute('aria-expanded')`)) === 'false');
  ok('collapsed sibling drops activedescendant', (await ev(`${SEL_OF('shotLang')}.getAttribute('aria-activedescendant')`)) === null);
  ok('collapsed sibling drops focus marker', (await ev(`${SEL_OF('shotLang')}.querySelectorAll('.csel-opt.focused').length`)) === 0);
  ok('only one dropdown stays open', (await ev(`document.querySelectorAll('.csel.open').length`)) === 1);
  // Keyboard: ArrowDown moves the active option, Enter commits it to the real <select>.
  await ev(`${SEL_OF('shotTheme')}.focus()`);
  const themeBefore = await ev(`document.getElementById('shotTheme').value`);
  await key('ArrowDown');
  ok('ArrowDown sets activedescendant', !!(await ev(`${SEL_OF('shotTheme')}.getAttribute('aria-activedescendant')`)));
  await key('Enter');
  ok('Enter closes the dropdown', (await ev(`${SEL_OF('shotTheme')}.getAttribute('aria-expanded')`)) === 'false');
  ok('Enter commits a new value', (await ev(`document.getElementById('shotTheme').value`)) !== themeBefore);
  ok(
    'trigger label mirrors the selection',
    await ev(`${SEL_OF('shotTheme')}.querySelector('.csel-label').textContent === [...document.getElementById('shotTheme').options].find((o) => o.value === document.getElementById('shotTheme').value).textContent`),
  );
  // Escape closes without committing and returns focus to the control.
  await ev(`${SEL_OF('shotTheme')}.querySelector('.csel-trigger').click()`);
  const themeOpen = await ev(`document.getElementById('shotTheme').value`);
  await key('Escape');
  ok('Escape closes the dropdown', (await ev(`${SEL_OF('shotTheme')}.getAttribute('aria-expanded')`)) === 'false');
  ok('Escape keeps the selection', (await ev(`document.getElementById('shotTheme').value`)) === themeOpen);
  ok('Escape restores focus to the control', await ev(`document.activeElement === ${SEL_OF('shotTheme')}`));
  // Home/End skip disabled options just like ArrowDown/ArrowUp.
  await ev(`${SEL_OF('shotLang')}.querySelectorAll('.csel-opt')[0].dataset.disabled = '1'`);
  await ev(`${SEL_OF('shotLang')}.focus()`);
  await key('Enter');
  await key('Home');
  ok('.csel Home skips disabled first option', (await ev(`${SEL_OF('shotLang')}.querySelectorAll('.csel-opt')[1].classList.contains('focused')`)));
  await key('Escape');
  await ev(`delete ${SEL_OF('shotLang')}.querySelectorAll('.csel-opt')[0].dataset.disabled`);
  drainErrors('csel keyboard');

  // --- keyboard + ARIA: search combobox (Ctrl+K, arrows, Escape) ---
  await load('/', 'search keys');
  await key('k', { modifiers: 2 });
  ok('Ctrl+K opens the combobox', (await ev(`document.getElementById('toolSearch').getAttribute('aria-expanded')`)) === 'true');
  ok('Ctrl+K focuses the input', await ev(`document.activeElement === document.getElementById('toolSearch')`));
  await fill('toolSearch', 'hash');
  ok('search lists matches', (await ev(`document.querySelectorAll('#searchResults .search-item').length`)) >= 1);
  await key('ArrowDown');
  ok('ArrowDown sets aria-activedescendant', (await ev(`document.getElementById('toolSearch').getAttribute('aria-activedescendant')`)) === 'search-item-0');
  ok('highlighted option is aria-selected', await ev(`document.querySelector('#searchResults .search-item.selected')?.getAttribute('aria-selected') === 'true'`));
  // Regression: the input is type="search", whose native Escape default action
  // clears the field — that fired `input`, re-rendered the list and flipped
  // aria-expanded back to true, so Escape looked like a no-op that ate the query.
  await key('Escape');
  ok('Escape closes the result list', (await ev(`document.getElementById('toolSearch').getAttribute('aria-expanded')`)) === 'false');
  ok('Escape keeps the query on first press', (await ev(`document.getElementById('toolSearch').value`)) === 'hash');
  ok('Escape hides the result list', (await ev(`!document.getElementById('searchResults').classList.contains('show')`)));
  await key('Escape');
  ok('second Escape clears the query', (await ev(`document.getElementById('toolSearch').value`)) === '');
  ok('second Escape leaves the field', await ev(`document.activeElement !== document.getElementById('toolSearch')`));
  drainErrors('search keys');

  // --- share menu: keyboard open, roving focus, Escape restore ---
  // Force the privacy-safe fallback menu (headless Chrome has no native share
  // sheet); the keyboard contract is the same one users get on desktop.
  await load('/hash/', 'share keys');
  await ev(`(() => { try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch { /* already absent */ } return typeof navigator.share; })()`);
  await ev(`document.getElementById('shareBtn').focus()`);
  await key('Enter');
  await waitFor(`!!document.querySelector('.share-menu')`, 'share menu opens');
  ok('Enter opens the share menu', (await ev(`document.getElementById('shareBtn').getAttribute('aria-expanded')`)) === 'true');
  ok('share menu exposes menu semantics', (await ev(`document.querySelector('.share-menu').getAttribute('role')`)) === 'menu');
  ok('opening focuses the first menu item', await ev(`document.activeElement === document.querySelector('.share-menu .share-item')`));
  await key('ArrowDown');
  ok('ArrowDown moves to the next menu item', await ev(`document.activeElement === document.querySelectorAll('.share-menu .share-item')[1]`));
  await key('Escape');
  ok('Escape dismisses the share menu', (await ev(`!document.querySelector('.share-menu')`)));
  ok('Escape returns focus to the share button', await ev(`document.activeElement === document.getElementById('shareBtn')`));
  ok('share button reports collapsed again', (await ev(`document.getElementById('shareBtn').getAttribute('aria-expanded')`)) === 'false');
  // A blocked native share sheet must not leave the button dead: fall back to
  // the same accessible menu instead of treating NotAllowedError as dismissal.
  await ev(`(() => { try { Object.defineProperty(navigator, 'share', { value: () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' })), configurable: true }); } catch { /* already absent */ } return typeof navigator.share; })()`);
  await ev(`document.getElementById('shareBtn').click()`);
  await waitFor(`!!document.querySelector('.share-menu')`, 'blocked native share falls back to menu');
  ok('blocked native share opens the fallback menu', (await ev(`document.getElementById('shareBtn').getAttribute('aria-expanded')`)) === 'true');
  await key('Escape');
  drainErrors('share keys');

  // --- theme: toggle flips, persists to storage and survives a reload ---
  // The View Transition applies the switch in a next-frame callback, so poll
  // instead of reading the attribute synchronously after the click.
  const themeInitial = await ev(`document.documentElement.getAttribute('data-theme')`);
  const themeNow = themeInitial === 'light' ? 'dark' : 'light';
  // Regression for the intermittent #hashGenBtn contrast report (axe sampled
  // an alpha-blended frame near ~70% opacity of the .reveal fade, measured 3.65:1):
  // WCAG 1.4.3 evaluates the RESTING text/background pair, so assert the
  // --accent / --accent-contrast token pair directly in both themes. The
  // settled values are 6.43:1 (dark) and 5.96:1 (light); a token regression
  // now fails deterministically instead of depending on frame-sampling luck.
  const restingContrast = () => ev(`(() => {
    const lum = (hex) => {
      const c = [0, 2, 4].map((i) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const s = getComputedStyle(document.documentElement);
    const fg = s.getPropertyValue('--accent-contrast').trim().toLowerCase().replace('#', '');
    const bg = s.getPropertyValue('--accent').trim().toLowerCase().replace('#', '');
    const a = lum(fg);
    const b = lum(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  })()`);
  ok(`resting primary-button contrast >= 4.5:1 (initial ${themeInitial})`, (await restingContrast()) >= 4.5);
  await click('themeToggle');
  await waitFor(`document.documentElement.getAttribute('data-theme') === ${JSON.stringify(themeNow)}`, 'theme applies');
  ok('toggle switches theme', true);
  ok(`resting primary-button contrast >= 4.5:1 (toggled ${themeNow})`, (await restingContrast()) >= 4.5);
  await waitFor(`localStorage.getItem('naab_theme') === ${JSON.stringify(themeNow)}`, 'theme stored');
  ok('theme toggle reflects state', (await ev(`document.getElementById('themeToggle').getAttribute('aria-pressed')`)) === String(themeNow === 'light'));
  ok('theme-color meta follows the theme', (await ev(`document.querySelector('meta[name="theme-color"]').getAttribute('content')`)) === (themeNow === 'light' ? '#F2F5F8' : '#131922'));
  await load('/', 'theme reload');
  ok('stored theme survives reload', (await ev(`document.documentElement.getAttribute('data-theme')`)) === themeNow);
  drainErrors('theme');

  // --- mobile drawer: modal semantics, focus trap, Escape restore ---
  await session.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 900, deviceScaleFactor: 1, mobile: true });
  await load('/', 'mobile drawer');
  ok('closed drawer is removed from tab order', (await ev(`document.getElementById('sidebar').hasAttribute('inert') || document.getElementById('sidebar').getAttribute('aria-hidden') === 'true'`)));
  // Open with a REAL mouse click on the hamburger: that is also what makes the
  // button focused, which is what the drawer's focus handoff keys off.
  const ACTIVE = `(() => { const el = document.activeElement; return el ? (el.id || el.tagName) + '.' + String(el.className || '') : 'none'; })()`;
  const hamburgerBox = await ev(`(() => { const r = document.getElementById('hamburger').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: hamburgerBox.x, y: hamburgerBox.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: hamburgerBox.x, y: hamburgerBox.y, button: 'left', clickCount: 1 });
  await new Promise((r) => setTimeout(r, 200));
  ok('hamburger opens the drawer', (await ev(`document.getElementById('sidebar').classList.contains('open')`)), `active=${await ev(ACTIVE)}`);
  ok('drawer announces a modal dialog', (await ev(`document.getElementById('sidebar').getAttribute('role') === 'dialog' && document.getElementById('sidebar').getAttribute('aria-modal') === 'true'`)));
  ok('hamburger reports expanded', (await ev(`document.getElementById('hamburger').getAttribute('aria-expanded')`)) === 'true');
  ok('page scroll is locked', (await ev(`document.body.style.overflow`)) === 'hidden');
  ok('open drawer is focusable', (await ev(`!document.getElementById('sidebar').hasAttribute('inert')`)));
  ok('drawer has focusable items', (await ev(`${DRAWER_ITEMS}.length`)) > 1);
  ok('opening hands focus to the first drawer item', await ev(`document.activeElement === (${DRAWER_ITEMS})[0]`), `active=${await ev(ACTIVE)}`);
  // Focus trap at both ends, driven by real Tab events.
  await key('Tab', { modifiers: 8 });
  ok('Shift+Tab from the first wraps to the last', await ev(`(() => { const items = ${DRAWER_ITEMS}; return document.activeElement === items[items.length - 1]; })()`), `active=${await ev(ACTIVE)}`);
  await key('Tab');
  ok('Tab from the last wraps to the first', await ev(`document.activeElement === (${DRAWER_ITEMS})[0]`), `active=${await ev(ACTIVE)}`);
  await key('Escape');
  ok('Escape closes the drawer', (await ev(`!document.getElementById('sidebar').classList.contains('open')`)));
  ok('Escape restores focus to the hamburger', await ev(`document.activeElement === document.getElementById('hamburger')`), `now=${await ev(ACTIVE)}`);
  ok('page scroll is released', (await ev(`document.body.style.overflow`)) === '');
  ok('closed drawer leaves the tab order again', (await ev(`document.getElementById('sidebar').hasAttribute('inert') || document.getElementById('sidebar').getAttribute('aria-hidden') === 'true'`)));
  drainErrors('mobile drawer');
  await session.send('Emulation.clearDeviceMetricsOverride');

  // --- responsive width audit: no horizontal clipping on key pages ---
  {
    const RESPONSIVE_PAGES = [
      ['/', 'home'], ['/hash/', 'hash'], ['/json/', 'json'], ['/diff/', 'diff'],
      ['/aes/', 'aes'], ['/jwt/', 'jwt'], ['/ipdns/', 'ipdns'], ['/regex/', 'regex'],
      ['/encoder/', 'encoder'], ['/cidr/', 'cidr'], ['/crontab/', 'crontab'], ['/chmod/', 'chmod'],
    ];
    for (const width of [360, 390, 768]) {
      await session.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 700 });
      for (const [path, name] of RESPONSIVE_PAGES) {
        await load(path, `responsive ${width} ${name}`);
        const audit = await ev(`(() => {
          const de = document.documentElement;
          const clipped = Array.from(document.querySelectorAll('main, .card, .btn-row, .json-toolbar, .home-cat-tools, .result-actions'))
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1);
            })
            .map((el) => el.className || el.tagName)
            .slice(0, 5);
          return { innerW: innerWidth, scrollW: de.scrollWidth, clientW: de.clientWidth, clipped };
        })()`);
        ok(`responsive ${width}px ${name} has no horizontal overflow`, audit.scrollW <= audit.clientW + 1 && audit.clipped.length === 0, JSON.stringify(audit));
        drainErrors(`responsive ${width} ${name}`);
      }
    }

    // Deep mobile check: the side-by-side view must stay legible and labeled
    // after it collapses to one column, and primary result actions must stick.
    await session.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await load('/diff/', 'responsive diff detail');
    await click('diffSample');
    await click('diffCompare');
    await click('diffSideBySide');
    await waitFor(`document.querySelectorAll('#diffOutput .diff-side-cell').length >= 2`, 'responsive side-by-side cells');
    const diffMobile = await ev(`(() => ({
      headHidden: getComputedStyle(document.querySelector('#diffOutput .diff-side-head')).display === 'none',
      hasBLabel: !!document.querySelector('#diffOutput .diff-side-cell[data-side="B"]'),
      hasSign: Array.from(document.querySelectorAll('#diffOutput .diff-side-cell .diff-sign')).some((el) => el.textContent.trim() === '+' || el.textContent.trim() === '-'),
      stickyCopy: getComputedStyle(document.getElementById('diffCopy').closest('.result-actions')).position === 'sticky',
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }))()`);
    ok('mobile side-by-side keeps explicit side and +/- labels', diffMobile.headHidden && diffMobile.hasBLabel && diffMobile.hasSign, JSON.stringify(diffMobile));
    ok('mobile diff Copy action is sticky and fits', diffMobile.stickyCopy && diffMobile.scrollW <= diffMobile.clientW + 1, JSON.stringify(diffMobile));

    await load('/json/', 'responsive json detail');
    await click('jsonSample');
    await click('jsonParse');
    await click('jsonTreeBtn');
    await waitFor(`document.querySelectorAll('#jsonTree .json-row').length > 4`, 'responsive json tree');
    const jsonMobile = await ev(`(() => {
      const bar = document.querySelector('.json-toolbar').getBoundingClientRect();
      const filter = document.getElementById('jsonFilter').getBoundingClientRect();
      return {
        barRight: bar.right,
        filterW: filter.width,
        stickyCopy: getComputedStyle(document.getElementById('jsonCopy').closest('.result-actions')).position === 'sticky',
        innerW: innerWidth,
      };
    })()`);
    ok('mobile JSON toolbar/filter stay inside the viewport', jsonMobile.barRight <= jsonMobile.innerW + 1 && jsonMobile.filterW >= 150, JSON.stringify(jsonMobile));
    ok('mobile JSON Copy action is sticky', jsonMobile.stickyCopy, JSON.stringify(jsonMobile));

    // Mobile compact topbar + expandable search + scroll auto-hide
    await load('/', 'responsive compact topbar');
    const compactTopbar = await ev(`(() => {
      const topbar = document.querySelector('header.topbar');
      const btn = document.getElementById('mobileSearchBtn');
      const wrap = document.getElementById('toolSearchWrap');
      return {
        height: topbar ? topbar.getBoundingClientRect().height : 999,
        btnW: btn ? btn.getBoundingClientRect().width : 0,
        wrapDisplay: wrap ? getComputedStyle(wrap).display : '',
        subDisplay: getComputedStyle(document.querySelector('.brand .sub')).display,
        themeLabelDisplay: getComputedStyle(document.getElementById('themeLabel')).display,
      };
    })()`);
    ok('mobile topbar is single-row compact (<= 64px)', compactTopbar.height > 0 && compactTopbar.height <= 64 && compactTopbar.btnW > 0 && compactTopbar.wrapDisplay === 'none' && compactTopbar.subDisplay === 'none' && compactTopbar.themeLabelDisplay === 'none', JSON.stringify(compactTopbar));
    await click('mobileSearchBtn');
    const mobileSearchOpen = await ev(`(() => {
      const topbar = document.querySelector('header.topbar');
      const wrap = document.getElementById('toolSearchWrap');
      return {
        open: topbar.classList.contains('search-open'),
        expanded: document.getElementById('mobileSearchBtn').getAttribute('aria-expanded'),
        wrapW: wrap.getBoundingClientRect().width,
        focused: document.activeElement === document.getElementById('toolSearch'),
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      };
    })()`);
    ok('mobile search toggle expands and focuses input', mobileSearchOpen.open && mobileSearchOpen.expanded === 'true' && mobileSearchOpen.wrapW > 150 && mobileSearchOpen.focused && mobileSearchOpen.scrollW <= mobileSearchOpen.clientW + 1, JSON.stringify(mobileSearchOpen));
    await key('Escape');
    await key('Escape');
    const mobileSearchClosed = await ev(`({
      open: document.querySelector('header.topbar').classList.contains('search-open'),
      restored: document.activeElement === document.getElementById('mobileSearchBtn'),
    })`);
    ok('mobile search closes on Escape and restores focus', !mobileSearchClosed.open && mobileSearchClosed.restored, JSON.stringify(mobileSearchClosed));
    await ev(`window.scrollTo({ top: 320, behavior: 'instant' })`);
    await new Promise((r) => setTimeout(r, 320));
    const hiddenScroll = await ev(`({
      hidden: document.querySelector('header.topbar').classList.contains('topbar-hidden'),
      bottom: document.querySelector('header.topbar').getBoundingClientRect().bottom,
    })`);
    ok('mobile topbar hides on downward scroll', hiddenScroll.hidden && hiddenScroll.bottom <= 2, JSON.stringify(hiddenScroll));
    await ev(`window.scrollTo({ top: 120, behavior: 'instant' })`);
    await new Promise((r) => setTimeout(r, 320));
    const shownScroll = await ev(`({
      hidden: document.querySelector('header.topbar').classList.contains('topbar-hidden'),
      top: document.querySelector('header.topbar').getBoundingClientRect().top,
    })`);
    ok('mobile topbar reappears on upward scroll', !shownScroll.hidden && shownScroll.top >= -1, JSON.stringify(shownScroll));

    drainErrors('responsive detail');
    await session.send('Emulation.clearDeviceMetricsOverride');
  }

  // --- complete-theme WCAG sweep: the ambient page loop above audits the
  // environment's default theme; headless defaults are outside our control,
  // so pin naab_theme explicitly and re-audit every page in BOTH themes.
  // Every load here inherits a11y()'s settle, so audits measure the resting
  // DOM, not a transition frame.
  {
    const SWEEP_PAGES = [
      ['/', 'home'], ['/encoder/', 'encoder'], ['/hash/', 'hash'], ['/aes/', 'aes'],
      ['/revshell/', 'revshell'], ['/dork/', 'dork'], ['/jwt/', 'jwt'], ['/ipdns/', 'ipdns'],
      ['/cidr/', 'cidr'], ['/json/', 'json'], ['/ts/', 'ts'], ['/regex/', 'regex'],
      ['/diff/', 'diff'], ['/codeshot/', 'codeshot'], ['/pwgen/', 'pwgen'], ['/uuid/', 'uuid'],
      ['/crontab/', 'crontab'], ['/chmod/', 'chmod'],
      ['/privacy/', 'privacy'], ['/terms/', 'terms'], ['/contact/', 'contact'], ['/disclaimer/', 'disclaimer'],
    ];
    for (const t of ['dark', 'light']) {
      await ev(`localStorage.setItem('naab_theme', '${t}')`);
      await load('/', `${t} sweep seed`);
      drainErrors(`${t} sweep seed`);
      ok(`${t} sweep runs with data-theme ${t}`, (await ev(`document.documentElement.getAttribute('data-theme')`)) === t);
      for (const [p, n] of SWEEP_PAGES) {
        await load(p, `${t} ${n}`);
        drainErrors(`${t} ${n} load`);
        await a11y(`${t} ${n}`);
      }
    }
  }

  // --- legal + contact: load + reset check (contact submit would open mailto:) ---
  for (const [p, n] of [['/privacy/', 'privacy'], ['/terms/', 'terms'], ['/contact/', 'contact'], ['/disclaimer/', 'disclaimer']]) {
    await load(p, n);
    drainErrors(`${n} load`);
    await a11y(n);
  }
  await load('/contact/', 'contact reset');
  await fill('contactName', 'Jane Doe');
  await fill('contactEmail', 'jane@example.com');
  await fill('contactSubject', 'Bug report');
  await fill('contactMessage', 'Hello world');
  await waitFor(`document.querySelector('[data-count-for="contactSubject"]')?.textContent === '10 chars · 10 B' && !document.getElementById('contactCopy').disabled`, 'contact counters active');
  await ev(`document.querySelector('#contactForm button[type="reset"]').click()`);
  await waitFor(`document.getElementById('contactSubject').value === '' && document.querySelector('[data-count-for="contactSubject"]')?.textContent === '0 chars · 0 B' && document.getElementById('contactCopy').disabled`, 'contact reset counters and button');
  ok('contact reset clears char counters and disables Copy', await ev(`document.querySelector('[data-count-for="contactSubject"]')?.textContent === '0 chars · 0 B' && document.querySelector('[data-count-for="contactMessage"]')?.textContent === '0 chars · 0 B' && document.getElementById('contactCopy').disabled`));
  drainErrors('contact reset');

  // --- prefers-reduced-motion: the runtime contract, not just the CSS ---
  // CDP can emulate the media feature, so assert behavior: transition
  // durations collapse to 0.01ms, unrevealed .reveal content is forced
  // visible (the !important rule must beat html.js .reveal:not(.visible)),
  // interaction still works, and axe still passes. Reset the preference
  // afterwards so later sections test the default presentation.
  {
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await load('/', 'reduced motion');
    drainErrors('reduced motion');
    const rmMatches = await ev("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
    const rmTd = await ev(`getComputedStyle(document.querySelector('.reveal') || document.body).transitionDuration`);
    ok('reduced motion collapses transition durations', rmMatches && /^(0\.01ms|1e-05s)/.test(rmTd), `matches=${rmMatches} td=${rmTd}`); // Chrome reports 0.01ms as 1e-05s
    ok('reduced motion forces unrevealed content visible', (await ev(`(() => { const el = document.querySelector('.home-section.reveal'); if (!el) return 'missing'; el.classList.remove('visible'); return getComputedStyle(el).opacity; })()`)) === '1');
    ok('reduced motion removes the reveal slide offset', (await ev(`(() => { const el = document.querySelector('.home-section.reveal'); return el ? getComputedStyle(el).transform : 'missing'; })()`)) === 'none');
    // The theme path must fall back to the instant apply() (no View
    // Transition dependency) while reduced.
    await click('themeToggle');
    await waitFor(`(document.documentElement.getAttribute('data-theme') === 'dark') === true || (document.documentElement.getAttribute('data-theme') === 'light') === true`, 'reduced-motion theme flip');
    ok('theme switch still works under reduced motion', ['dark', 'light'].includes(await ev(`document.documentElement.getAttribute('data-theme')`)));
    await a11y('reduced motion');
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  }

  // --- forced colors: Windows High Contrast emulation ---
  // Chrome's CDP media emulation is the automated approximation; real Windows
  // High Contrast remains a documented manual check (docs/BROWSER_CHECKLIST.md).
  {
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    await load('/codeshot/', 'forced colors');
    ok('forced-colors emulation is active', await ev("window.matchMedia('(forced-colors: active)').matches"));
    await ev(`[...document.querySelectorAll('.csel')].find((c) => c.querySelector('#shotLang')).focus()`);
    await key('Enter');
    ok('custom select still opens with the keyboard', await ev(`[...document.querySelectorAll('.csel')].find((c) => c.querySelector('#shotLang')).getAttribute('aria-expanded') === 'true'`));
    const fcSel = await ev(`(() => { const o = document.querySelector('.csel-opt.selected'); if (!o) return null; const s = getComputedStyle(o); return { outline: parseFloat(s.outlineWidth) || 0, style: s.outlineStyle, w: o.offsetWidth, h: o.offsetHeight }; })()`);
    ok('selected custom-select option keeps a visible outline', !!fcSel && fcSel.style !== 'none' && fcSel.outline >= 1 && fcSel.w > 0, JSON.stringify(fcSel));
    const fcTrigger = await ev(`(() => { const t = [...document.querySelectorAll('.csel')].find((c) => c.querySelector('#shotLang')); const s = getComputedStyle(t); return { active: document.activeElement === t, outline: parseFloat(s.outlineWidth) || 0, style: s.outlineStyle, shadow: s.boxShadow }; })()`);
    ok('keyboard focus remains visible in forced colors', fcTrigger.active && fcTrigger.style !== 'none' && fcTrigger.outline >= 1, JSON.stringify(fcTrigger));
    await key('Escape');
    ok('Escape still closes the select in forced colors', await ev(`[...document.querySelectorAll('.csel')].find((c) => c.querySelector('#shotLang')).getAttribute('aria-expanded') === 'false'`));

    await load('/ts/', 'forced colors date');
    await ev(`document.getElementById('tsDtpTrigger').focus()`);
    await key('Enter');
    await key('End');
    await key('Enter');
    await key('Enter');
    const fcDay = await ev(`(() => { const o = document.querySelector('.dtp-day.selected'); if (!o) return null; const s = getComputedStyle(o); return { outline: parseFloat(s.outlineWidth) || 0, style: s.outlineStyle }; })()`);
    ok('selected calendar day keeps a visible outline', !!fcDay && fcDay.style !== 'none' && fcDay.outline >= 1, JSON.stringify(fcDay));
    await key('Escape');

    await load('/json/', 'forced colors tree');
    await fill('jsonInput', '{"a":{"b":1}}');
    await click('jsonParse');
    await waitFor(`document.querySelectorAll('#jsonTree .json-row').length >= 2`, 'forced colors tree rows');
    await ev(`document.querySelector('[data-jview="tree"]').click()`);
    await waitFor(`getComputedStyle(document.getElementById('jsonTree')).display !== 'none'`, 'forced colors tree view');
    await ev(`document.querySelector('#jsonTree .json-row[data-path="$root"]').focus()`);
    await key('Enter'); // real key press puts the browser in keyboard modality (focus-visible)
    const fcRow = await ev(`(() => { const r = document.querySelector('#jsonTree .json-row[data-path="$root"]'); const s = getComputedStyle(r); return { outline: parseFloat(s.outlineWidth) || 0, style: s.outlineStyle }; })()`);
    ok('focused JSON tree row keeps a visible outline', fcRow.style !== 'none' && fcRow.outline >= 1, JSON.stringify(fcRow));
    drainErrors('forced colors');

    await session.send('Emulation.setEmulatedMedia', { features: [] });
    ok('forced-colors emulation resets', !(await ev("window.matchMedia('(forced-colors: active)').matches")));
  }
  }

  // --- service worker: offline app shell + version purge ---
  if (wantSection('sw')) {
  {
    // Capture the current version from the live registration instead of
    // hard-coding it: the test must keep working across SW_VERSION bumps.
    await load('/', 'service worker seed');
    const registrations = await ev(`(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      if (!r) return null;
      await navigator.serviceWorker.ready;
      return { state: r.active ? r.active.state : 'none', scope: r.scope };
    })()`);
    ok('service worker registers and activates', registrations && registrations.state === 'activated', JSON.stringify(registrations));

    // Wait for the install pre-cache: one entry per APP_SHELL URL, so a
    // partial precache (the per-URL catch in sw.js keeps going on purpose)
    // shows up here as a too-small cache instead of a broken offline page.
    // Derive the expected number of distinct cache keys from the served
    // APP_SHELL: install is complete only when every precached URL landed.
    // Comments inside the array are ignored (they quote example paths).
    const expectedShell = Number(await ev(`fetch('/sw.js').then((r) => r.text()).then((txt) => {
      const block = /const APP_SHELL = \\[([\\s\\S]*?)\\];/.exec(txt);
      if (!block) return 0;
      const body = block[1].replace(/\\/\\/.*$/gm, '');
      const paths = new Set([...body.matchAll(/(['"])([^'"\\r\\n]+)\\1/g)].map((m) => {
        let p = m[2].replace(/^\\.\\//, '');
        if (!p || p.endsWith('/')) p += 'index.html';
        return p;
      }));
      return paths.size;
    })`) || 0);
    let shellCount = 0;
    for (let i = 0; i < 60; i++) {
      shellCount = Number(await ev(`caches.keys().then((ks) => { const k = ks.filter((x) => x.startsWith('naab-'))[0]; return k ? caches.open(k).then((c) => c.keys()).then((e) => e.length) : 0; })`) || 0);
      if (expectedShell > 0 && shellCount >= expectedShell) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    ok('service worker pre-caches every APP_SHELL URL', expectedShell > 0 && shellCount >= expectedShell, `cached=${shellCount} expected=${expectedShell}`);
    const swKeys = await ev(`caches.keys()`);
    const currentCache = (swKeys || []).filter((k) => /^naab-v\d+$/.test(k))[0];
    ok('exactly one versioned shell cache exists', (swKeys || []).filter((k) => /^naab-v\d+$/.test(k)).length === 1, JSON.stringify(swKeys));

    // Offline: precached pages must render from cache, and a path never
    // fetched online must still resolve to the cached shell (index.html)
    // rather than the browser's own error page.
    await session.send('Network.enable');
    // Wait until the SW target is attached so `setOffline` can reach it.
    for (let i = 0; i < 20 && swSessions.size === 0; i++) await new Promise((r) => setTimeout(r, 150));
    ok('service worker target is attached for network emulation', swSessions.size > 0, `sessions=${swSessions.size}`);
    const navOnly = async (path) => {
      const gated = new Promise((resolve, reject) => {
        const t = setTimeout(() => { loadResolve = null; reject(new Error('offline nav timeout')); }, NAV_TIMEOUT);
        loadResolve = () => { clearTimeout(t); resolve(); };
      });
      await session.send('Page.navigate', { url: BASE + path });
      await gated;
      await new Promise((r) => setTimeout(r, 900));
    };
    await setOffline(true);
    pageErrors.length = 0;
    consoleErrors.length = 0;
    await navOnly('/hash/');
    ok('browser reports offline', (await ev('navigator.onLine')) === false);
    ok('precached tool page renders offline', /hash/i.test(String(await ev('document.title || ""'))), String(await ev('document.title || ""')));
    ok('offline page is still fully initialised', await ev('!!document.getElementById("main-content") && !!document.getElementById("sidebar")'));
    // Offline operation, not just rendering: run a known Hash vector with the
    // worker script that was precached with the shell.
    await fill('hashInput', 'abc');
    await click('hashGenBtn');
    await waitFor(`document.getElementById('h-md5').textContent.includes('900150983cd24fb0d6963f7d28e17f72')`, 'offline hash result');
    ok('hash tool operates offline', true);

    // Every one of the 17 tools must have its own precached page (not only the
    // fallback shell): navigate all of them while the browser is offline.
    // Each tool gets a real in-page operation, run after the browser is
    // offline. These are local computations (crypto, parsing, canvas, DOM);
    // IP/DNS additionally proves that network-dependent lookups fail safely
    // rather than being mistaken for an offline-capable remote service.
    const offlineOps = {
      '/encoder/': async () => {
        await fill('encFormat', 'b64');
        await fill('encInput', 'offline');
        await click('encEncode');
        await waitFor(`document.getElementById('encOutput')?.textContent.trim() === 'b2ZmbGluZQ=='`, 'offline encoder');
        ok('offline encoder base64 conversion', true);
      },
      '/hash/': async () => {
        await fill('hashInput', 'abc');
        await click('hashGenBtn');
        await waitFor(`document.getElementById('h-sha256')?.textContent.trim() === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'`, 'offline SHA-256');
        ok('offline hash SHA-256 vector', true);
      },
      '/aes/': async () => {
        await fill('aesInput', 'offline aes');
        await fill('aesPass', 'offline-passphrase-123');
        await click('aesGo');
        await waitFor(`!document.getElementById('aesOutput')?.classList.contains('empty')`, 'offline AES ciphertext');
        const cipher = (await text('aesOutput')).trim();
        ok('offline AES encryption produces a payload', cipher.length > 20 && cipher !== 'offline aes', cipher.slice(0, 24));
        await ev(`(() => { const el = document.getElementById('aesMode'); el.value = 'decrypt'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await fill('aesInput', cipher);
        await click('aesGo');
        await waitFor(`document.getElementById('aesOutput')?.textContent.trim() === 'offline aes'`, 'offline AES roundtrip');
        ok('offline AES decrypt roundtrip', true);
      },
      '/revshell/': async () => {
        await fill('rsIp', '10.0.0.5');
        await fill('rsPort', '4444');
        await click('rsGen');
        await waitFor(`document.getElementById('rsOutput')?.textContent.includes('/dev/tcp/10.0.0.5/4444')`, 'offline revshell template');
        ok('offline reverse-shell template generation', true);
      },
      '/dork/': async () => {
        await fill('dorkSite', 'example.com');
        await fill('dorkKeyword', 'offline');
        await waitFor(`(document.getElementById('dorkPreview')?.textContent || '').includes('site:example.com offline')`, 'offline dork query');
        ok('offline dork query constructed without Google', !(await ev(`!!document.querySelector('a[href*="google.com/search"]')`)));
      },
      '/jwt/': async () => {
        await click('jwtSampleBtn');
        await click('jwtDecodeBtn');
        await waitFor(`(document.getElementById('jwtHeader')?.textContent || '').includes('"alg"')`, 'offline JWT decode');
        ok('offline JWT decode + claims analysis', /HS256/.test(await text('jwtHeaderClaims')) && /"sub"/.test(await text('jwtPayload')));
      },
      '/ipdns/': async () => {
        await fill('lookupInput', '192.168.1.10');
        await click('lookupBtn');
        await waitFor(`/Private address/.test(document.getElementById('lookupStatus')?.textContent || '')`, 'offline private-IP rejection');
        ok('offline IP validation rejects private targets locally', true);
        await fill('lookupInput', 'not a valid host !!');
        await click('lookupBtn');
        await waitFor(`/Invalid input/.test(document.getElementById('lookupStatus')?.textContent || '')`, 'offline invalid-input rejection');
        ok('offline DNS input validation rejects malformed targets', true);
        await fill('lookupInput', '1.1.1.1');
        await click('lookupBtn');
        await waitFor(`/Offline|No Response|Error|unreachable/i.test(document.getElementById('lookupStatus')?.textContent || '')`, 'offline network lookup failure');
        ok('offline public lookup fails gracefully (network-dependent)', true);
      },
      '/cidr/': async () => {
        await fill('cidrInput', '192.168.1.0/24');
        await click('cidrCalc');
        await waitFor(`document.querySelector('#cidrResults table')`, 'offline CIDR table');
        const cidrText = await text('cidrResults');
        ok('offline CIDR subnet calculation', cidrText.includes('192.168.1.255') && /254/.test(cidrText), cidrText.slice(0, 120));
      },
      '/json/': async () => {
        await fill('jsonInput', '{"offline":true,"n":2}');
        await click('jsonParse');
        await waitFor(`(document.getElementById('jsonFormatted')?.textContent || '').includes('"offline"')`, 'offline JSON format');
        ok('offline JSON formatting', true);
        await fill('jsonInput', '{"bad": }');
        await click('jsonParse');
        await waitFor(`document.querySelector('#jsonFormatted .json-error')`, 'offline JSON validation');
        ok('offline JSON validation reports the syntax error', /Line 1, Column \d+/.test(await text('jsonFormatted')), await text('jsonFormatted'));
      },
      '/ts/': async () => {
        await fill('tsUnixInput', '1700000000');
        await waitFor(`(document.getElementById('tsIso')?.textContent || '').includes('2023-11-14T22:13:20.000Z')`, 'offline timestamp');
        ok('offline timestamp conversion', (await text('tsUtc')).includes('2023'), await text('tsUtc'));
      },
      '/regex/': async () => {
        await fill('rxPattern', '\\d+');
        await fill('rxText', 'a1 b22');
        await click('rxTest');
        await waitFor(`(document.getElementById('rxCount')?.textContent || '').includes('2 matches')`, 'offline regex count');
        ok('offline regex matching', (await text('rxResults')).includes('b22'));
      },
      '/diff/': async () => {
        await fill('diffA', 'offline line\nold');
        await fill('diffB', 'offline line\nnew');
        await click('diffCompare');
        await waitFor(`document.querySelectorAll('#diffOutput .diff-add').length > 0`, 'offline diff rows');
        ok('offline text comparison', (await ev(`document.querySelectorAll('#diffOutput .diff-del').length`)) > 0 && (await text('diffOutput')).includes('new'));
      },
      '/codeshot/': async () => {
        await fill('shotCode', 'const offline = true;');
        await click('shotGo');
        await waitFor(`(document.getElementById('shotCanvas')?.width || 0) > 0`, 'offline canvas');
        const png = await ev(`document.getElementById('shotCanvas').toDataURL('image/png')`);
        ok('offline code-screenshot Canvas PNG generation', /^data:image\/png;base64,/.test(String(png)) && String(png).length > 1000);
      },
      '/pwgen/': async () => {
        await fill('pwLength', '20');
        await click('pwGenerate');
        await waitFor(`!document.getElementById('pwOutput')?.classList.contains('empty')`, 'offline password');
        const pwText = (await text('pwOutput')).trim();
        ok('offline CSPRNG password generation', pwText.length === 20 && /bits/.test(await text('pwEntropyBits')), `len=${pwText.length}`);
      },
      '/uuid/': async () => {
        await click('uuidGenerate');
        await waitFor(`!document.getElementById('uuidOutput')?.classList.contains('empty')`, 'offline UUID');
        ok('offline UUID v4 generation', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/m.test(await text('uuidOutput')));
      },
      '/crontab/': async () => {
        await fill('cronInput', '0 12 * * 1-5');
        await waitFor(`(document.getElementById('cronExplanation')?.textContent || '').includes('weekdays')`, 'offline crontab explain');
        ok('offline crontab schedule parsing + next runs', (await ev(`document.querySelectorAll('#cronNextRuns li').length`)) === 5);
      },
      '/chmod/': async () => {
        await fill('chmodOctal', '640');
        await waitFor(`(document.getElementById('chmodCommandOutput')?.textContent || '').includes('chmod 640')`, 'offline chmod command');
        ok('offline chmod octal conversion', (await ev(`document.getElementById('chmodSymbolic')?.value`)) === '-rw-r-----');
      },
    };
    const OFFLINE_TOOLS = [
      ['/encoder/', /encoder/i], ['/hash/', /hash/i], ['/aes/', /aes/i],
      ['/revshell/', /reverse shell/i], ['/dork/', /dork/i], ['/jwt/', /jwt/i],
      ['/ipdns/', /ip.*dns/i], ['/cidr/', /cidr/i], ['/json/', /json/i],
      ['/ts/', /timestamp/i], ['/regex/', /regex/i], ['/diff/', /diff/i],
      ['/codeshot/', /screenshot/i], ['/pwgen/', /password/i], ['/uuid/', /uuid/i],
      ['/crontab/', /crontab/i], ['/chmod/', /chmod/i],
    ];
    for (const [path, title] of OFFLINE_TOOLS) {
      await navOnly(path);
      const titleText = String(await ev('document.title || ""'));
      ok(`offline tool page ${path}`, title.test(titleText) && (await ev('!!document.querySelector("h1") && !!document.getElementById("main-content")')), titleText);
      await offlineOps[path]();
      drainErrors(`offline ${path}`);
    }
    await navOnly('/never-visited-offline-probe/');
    ok('unseen path falls back to the cached shell', /naab/i.test(String(await ev('document.title || ""'))), String(await ev('document.title || ""')));
    drainErrors('offline navigation');

    await setOffline(false);
    await load('/', 'back online');
    ok('online navigation works again after the offline pass', /naab/i.test(String(await ev('document.title || ""'))));

    // Version purge: plant a stale cache under our namespace and force a fresh
    // install+activate cycle. Activate must delete every `naab-*` cache that is
    // not the current version (that is how a deploy invalidates old JS).
    //
    // A plain unregister + register('/sw.js') does NOT work here: Chromium
    // restores the byte-identical script from its script cache and the new
    // registration comes up already-active, so install/activate never run.
    // Registering the same worker under a distinct URL forces a real update.
    const planted = await ev(`(async () => {
      const c = await caches.open('naab-v0-stale');
      await c.put('/stale-probe', new Response('stale'));
      return (await caches.keys()).includes('naab-v0-stale');
    })()`);
    ok('stale cache planted for the purge test', planted === true);
    const purge = await ev(`(async () => {
      const r = await navigator.serviceWorker.register('/sw.js?e2e-purge');
      await navigator.serviceWorker.ready;
      return { ok: !!r.active, state: r.active ? r.active.state : 'none' };
    })()`);
    ok('a new service worker version installs and activates', purge && purge.ok === true, JSON.stringify(purge));
    let purged = false;
    for (let i = 0; i < 50; i++) {
      const keys = await ev('caches.keys()');
      purged = !!keys && !keys.includes('naab-v0-stale') && keys.includes(currentCache);
      if (purged) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    ok('activate purges the stale cache and keeps the current one', purged, `current=${currentCache} keys=${JSON.stringify(await ev('caches.keys()'))}`);
    drainErrors('service worker');
  }
  }

  // --- missing URL: bare static servers answer 404 (production serves 404.html) ---
  if (wantSection('404')) {
  {
    await session.send('Page.navigate', { url: `${BASE}/does-not-exist-xyz/` });
    await new Promise((r) => setTimeout(r, 1500));
    pageErrors.length = 0;
    consoleErrors.length = 0;
    // Not a tautology: the error page must actually SAY 404 (custom 404.html
    // on production hosts, the server's own page locally).
    const probeText = await ev(`(document.body ? document.body.innerText : '').slice(0, 400)`).catch((e) => String((e && e.message) || e));
    ok('404 probe completes', String(probeText).includes('404'), String(probeText).slice(0, 120));
    drainErrors('404 load');
  }
  }
} finally {
  try {
    if (session) session.close();
  } catch { /* ignore */ }
  try {
    child.stderr?.destroy();
    child.kill();
  } catch { /* ignore */ }
  // Chrome's child processes briefly keep the profile locked (notably on
  // Windows) — retry briefly instead of leaking the temp profile.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      rmSync(profile, { recursive: true, force: true });
      break;
    } catch {
      try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); } catch { /* best-effort */ }
    }
  }
}
if (FILTER_TERMS.length && pass === 0 && fail === 0) {
  console.log(`\n--filter "${FILTER_ARG}" matched no sections (0 assertions ran)`);
  process.exit(2);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
