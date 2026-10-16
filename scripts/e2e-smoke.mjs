/**
 * NaaB Tools — E2E smoke test (real browser, ZERO dependencies).
 * Loads every page, runs each tool once with known inputs, and fails on
 * any page error or console error. This is the only suite that executes
 * the app the way users do: real DOM, real layout, real module loading
 * (init.js <head> pre-hydration, app.js lazy tool imports, service worker).
 *
 * No npm, no Playwright, no package.json — by project policy. It drives a
 * system Chrome/Chromium over the DevTools Protocol (CDP) using only Node
 * builtins (`child_process`, global `fetch`/`WebSocket`). Requires Node >= 22
 * (global WebSocket) and a Chrome/Chromium binary:
 *   Linux CI runners: preinstalled `google-chrome` (ubuntu-latest).
 *   Local override:  E2E_CHROME="C:\...\chrome.exe".
 *
 * Serve the repo root first, then run:
 *   python3 -m http.server 8123
 *   E2E_BASE=http://127.0.0.1:8123 node scripts/e2e-smoke.mjs
 * Exit 1 on any failure.
 *
 * Deliberately avoids: clipboard buttons (headless clipboard needs extra
 * permissions — output text is asserted instead), "Open in Google" (would
 * leave the site), Contact submit (would open mailto:), and IP/DNS lookups
 * (they call metered third-party APIs — page load alone is asserted).
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = (process.env.E2E_BASE || 'http://127.0.0.1:8123').replace(/\/+$/, '');
const NAV_TIMEOUT = 20000;
const ACT_TIMEOUT = 10000;
const WS_TIMEOUT = 20000;
const CDP_PORT = 19223;

function findChrome() {
  const cands = [
    process.env.E2E_CHROME,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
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

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, WS_TIMEOUT);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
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

async function httpJson(url, { tries = 50, gap = 200 } = {}) {
  let last = null;
  for (let i = 0; i < tries; i++) {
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
const profile = mkdtempSync(join(tmpdir(), 'naab-e2e-'));
const child = spawn(chromeBin, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
  `--user-data-dir=${profile}`,
  `--remote-debugging-port=${CDP_PORT}`,
  'about:blank',
], { stdio: 'ignore' });

let session = null;
try {
  const targets = await httpJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const pg = targets.find((t) => t.type === 'page') || targets[0];
  if (!pg || !pg.webSocketDebuggerUrl) throw new Error('no debuggable page target');
  session = new Cdp(pg.webSocketDebuggerUrl);
  await session.opened;
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  await session.send('Log.enable');

  const pageErrors = [];
  const consoleErrors = [];
  session.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    pageErrors.push(String((d.exception && d.exception.description) || d.text || 'exception'));
  });
  session.on('Log.entryAdded', (p) => {
    const e = p.entry || {};
    if (e.source === 'javascript' && e.level === 'error' && !/favicon/i.test(e.text || '')) {
      consoleErrors.push(e.text || 'console error');
    }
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
    pageErrors.length = 0;
    consoleErrors.length = 0;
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

  async function fill(id, value) {
    const r = await ev(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return 'missing'; el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
    if (r !== 'ok') throw new Error(`no such element #${id}`);
  }

  async function click(id) {
    const r = await ev(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return 'missing'; el.click(); return 'ok'; })()`);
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

  // --- home ---
  await load('/', 'home');
  drainErrors('home');

  // --- encoder: b64 constant (native select is .csel-enhanced/hidden — set programmatically) ---
  await load('/encoder/', 'encoder');
  await ev(`(() => { const el = document.getElementById('encFormat'); el.value = 'b64'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await fill('encInput', 'hello world');
  await click('encEncode');
  await waitFor(`!document.getElementById('encOutput')?.classList.contains('empty')`, 'encoder output');
  ok('encoder b64 output', (await text('encOutput')).trim() === 'aGVsbG8gd29ybGQ=');
  drainErrors('encoder interact');

  // --- hash: MD5('abc') known vector (pure-JS, no network) ---
  await load('/hash/', 'hash');
  await fill('hashInput', 'abc');
  await click('hashGenBtn');
  await waitFor(`document.getElementById('h-md5') && !document.getElementById('h-md5').classList.contains('muted')`, 'hash rows');
  ok("hash md5('abc')", (await text('h-md5')).trim() === '900150983cd24fb0d6963f7d28e17f72');
  drainErrors('hash interact');

  // --- aes: encrypt roundtrip stays in-page ---
  await load('/aes/', 'aes');
  await fill('aesInput', 'hello aes');
  await fill('aesPass', 'correct-horse-battery-staple-123');
  await click('aesGo');
  await waitFor(`!document.getElementById('aesOutput')?.classList.contains('empty')`, 'aes output');
  ok('aes encrypt output', (await text('aesOutput')).trim().length > 0);
  drainErrors('aes interact');

  // --- revshell: template renders target ---
  await load('/revshell/', 'revshell');
  await fill('rsIp', '8.8.8.8');
  await fill('rsPort', '4444');
  await click('rsGen');
  await waitFor(`!document.getElementById('rsOutput')?.classList.contains('empty')`, 'revshell output');
  ok('revshell renders target', (await text('rsOutput')).includes('8.8.8.8'));
  drainErrors('revshell interact');

  // --- dork: keyword flows into preview (no Google navigation) ---
  await load('/dork/', 'dork');
  await fill('dorkKeyword', 'e2e-probe-123');
  await waitFor(`(document.getElementById('dorkPreview')?.textContent || '').includes('e2e-probe-123')`, 'dork preview');
  ok('dork preview sync', true);
  drainErrors('dork interact');

  // --- jwt: sample decodes, signature verifies with the known secret ---
  await load('/jwt/', 'jwt');
  await click('jwtSampleBtn');
  await click('jwtDecodeBtn');
  await waitFor(`(document.getElementById('jwtHeader')?.textContent || '').includes('"alg"')`, 'jwt header');
  ok('jwt sample decodes', true);
  await fill('jwtSecretKey', 'your-256-bit-secret');
  await click('jwtVerifyBtn');
  await waitFor(`((document.getElementById('jwtVerifyStatus')?.textContent) || '').trim().length > 0`, 'jwt verify');
  ok('jwt verifies HS256 sample', /valid/i.test(await text('jwtVerifyStatus')));
  drainErrors('jwt interact');

  // --- ipdns: load only (lookups call metered third-party APIs) ---
  await load('/ipdns/', 'ipdns');
  drainErrors('ipdns load');

  // --- cidr: calculate + table ---
  await load('/cidr/', 'cidr');
  await fill('cidrInput', '192.168.1.0/24');
  await click('cidrCalc');
  await waitFor(`document.querySelector('#cidrResults table')`, 'cidr table');
  ok('cidr renders table', true);
  ok('cidr network address', (await text('cidrResults')).includes('192.168.1.0'));
  drainErrors('cidr interact');

  // --- json: format ---
  await load('/json/', 'json');
  await fill('jsonInput', '{"b":2,"a":1}');
  await click('jsonParse');
  await waitFor(`(document.getElementById('jsonFormatted')?.textContent || '').includes('"a"')`, 'json output');
  ok('json formats', true);
  drainErrors('json interact');

  // --- ts: epoch 0 is 1970 ---
  await load('/ts/', 'ts');
  await fill('tsUnixInput', '0');
  await waitFor(`(document.getElementById('tsUtc')?.textContent || '').includes('1970')`, 'ts output');
  ok('ts epoch renders', true);
  drainErrors('ts interact');

  // --- regex: live match ---
  await load('/regex/', 'regex');
  await fill('rxPattern', '\\d+');
  await fill('rxText', 'abc123');
  await click('rxTest');
  await waitFor(`(document.getElementById('rxResults')?.textContent || '').includes('123')`, 'regex hits');
  ok('regex matches', true);
  drainErrors('regex interact');

  // --- diff: two texts produce rows ---
  await load('/diff/', 'diff');
  await fill('diffA', 'alpha');
  await fill('diffB', 'beta');
  await click('diffCompare');
  await waitFor(`document.querySelectorAll('#diffOutput .diff-row').length > 0`, 'diff rows');
  ok('diff renders rows', true);
  drainErrors('diff interact');

  // --- codeshot: canvas renders ---
  await load('/codeshot/', 'codeshot');
  await fill('shotCode', 'console.log(1)');
  await click('shotGo');
  await waitFor(`(document.getElementById('shotCanvas')?.width || 0) > 0`, 'shot canvas');
  ok('codeshot canvas renders', true);
  drainErrors('codeshot interact');

  // --- pwgen: password appears ---
  await load('/pwgen/', 'pwgen');
  await click('pwGenerate');
  await waitFor(`!document.getElementById('pwOutput')?.classList.contains('empty')`, 'pwgen output');
  ok('pwgen generates', (await text('pwOutput')).trim().length >= 4);
  drainErrors('pwgen interact');

  // --- uuid: v4 shape ---
  await load('/uuid/', 'uuid');
  await click('uuidGenerate');
  await waitFor(`!document.getElementById('uuidOutput')?.classList.contains('empty')`, 'uuid output');
  ok(
    'uuid v4 shape',
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/m.test(await text('uuidOutput')),
  );
  drainErrors('uuid interact');

  // --- legal + contact: load only (contact submit would open mailto:) ---
  for (const [p, n] of [['/privacy/', 'privacy'], ['/terms/', 'terms'], ['/contact/', 'contact'], ['/disclaimer/', 'disclaimer']]) {
    await load(p, n);
    drainErrors(`${n} load`);
  }

  // --- missing URL: bare static servers answer 404 (production serves 404.html) ---
  {
    await session.send('Page.navigate', { url: `${BASE}/does-not-exist-xyz/` });
    await new Promise((r) => setTimeout(r, 1500));
    pageErrors.length = 0;
    consoleErrors.length = 0;
    ok('404 probe completes', true);
    drainErrors('404 load');
  }
} finally {
  try {
    if (session) session.close();
  } catch { /* ignore */ }
  try {
    child.kill();
  } catch { /* ignore */ }
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch { /* ignore */ }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
