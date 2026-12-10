/**
 * NaaB Tools — init smoke test (Node, no dependencies).
 * Boots every tool init (`init*Tool`) and every core init under a
 * Proxy-free minimal DOM stub, catching ReferenceError/TypeError that
 * syntax checks cannot see (undefined variables, bad imports, top-level
 * throws — all fail at *evaluation* time, not parse time). The stub
 * fabricates elements for any requested id, so missing-element wiring is
 * NOT covered here; the real-DOM e2e smoke owns that.
 * Run: `node scripts/init-smoke.mjs` (exit 1 on failure). Wired into CI
 * after `node --check` / behavioral tests. Pure init-path only: no clicks,
 * no network, no timers left behind (explicit process.exit at the end).
 * Requires Node >= 18.
 */

function fakeEl(tag = 'div') {
  const el = {
    tagName: String(tag).toUpperCase(),
    value: '',
    textContent: '',
    checked: false,
    disabled: false,
    hidden: false,
    dataset: {},
    style: {},
    parentNode: null,
    options: [],
    selectedIndex: -1,
    files: [],
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; },
    },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    hasAttribute() { return false; },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    appendChild(c) { return c; },
    insertBefore(c) { return c; },
    removeChild(c) { return c; },
    remove() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains() { return false; },
    focus() {},
    blur() {},
    click() {},
    getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0 }; },
    getContext() { return null; },
    select() {},
    setSelectionRange() {},
  };
  return el;
}

const byId = new Map();
function elById(id) {
  const k = String(id);
  if (!byId.has(k)) {
    const el = fakeEl('input');
    el.id = k;
    byId.set(k, el);
  }
  return byId.get(k);
}

const mem = new Map();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.location = { hash: '', pathname: '/', search: '', href: 'https://x.test/', protocol: 'https:' };
globalThis.history = { replaceState() {} };
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
};
try {
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
} catch { /* keep built-in */ }
globalThis.document = {
  getElementById: elById,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (t) => fakeEl(t),
  addEventListener() {},
  removeEventListener() {},
  hidden: false,
  title: 't',
  body: fakeEl('body'),
  documentElement: fakeEl('html'),
};
globalThis.document.body.dataset = {};
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
globalThis.IntersectionObserver = class {
  constructor() {}
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.matchMedia = (q) => ({ matches: false, addEventListener() {}, addListener() {} });

const root = new URL('../js/', import.meta.url);
const suites = [
  ['tools/encoder.js', 'initEncoderTool'],
  ['tools/hash.js', 'initHashTool'],
  ['tools/aes.js', 'initAesTool'],
  ['tools/revshell.js', 'initRevshellTool'],
  ['tools/dork.js', 'initDorkTool'],
  ['tools/jwt.js', 'initJwtTool'],
  ['tools/ipdns.js', 'initIpdnsTool'],
  ['tools/cidr.js', 'initCidrTool'],
  ['tools/json.js', 'initJsonTool'],
  ['tools/ts.js', 'initTsTool'],
  ['tools/regex.js', 'initRegexTool'],
  ['tools/diff.js', 'initDiffTool'],
  ['tools/codeshot.js', 'initCodeshotTool'],
  ['tools/pwgen.js', 'initPwgenTool'],
  ['tools/uuid.js', 'initUuidTool'],
  ['tools/crontab.js', 'initCrontabTool'],
  ['tools/chmod.js', 'initChmodTool'],
  ['tools/contact.js', 'initContactTool'],
  ['core/theme.js', 'initTheme'],
  ['core/search.js', 'initSearch'],
  ['core/navigation.js', 'initNavigation'],
  ['core/share.js', 'initShare'],
  ['core/pwa.js', 'initPwa'],
  ['core/counters.js', 'initCounters'],
  ['core/pins.js', 'initPins'],
  ['core/toolnav.js', 'initToolnav'],
  // NOTE: core/init.js (synchronous <head> IIFE on window/document) and
  // app.js (reads document.readyState at import) need a real DOM — they are
  // covered by the CDP E2E smoke instead (scripts/e2e-smoke.mjs).
];

let bad = 0;
for (const [rel, fn] of suites) {
  byId.clear();
  try {
    const mod = await import(new URL(rel, root).href);
    if (typeof mod[fn] !== 'function') {
      console.log(`NOEXPORT ${rel}:${fn}`);
      bad++;
      continue;
    }
    await mod[fn]();
    console.log(`INIT OK ${rel}:${fn}`);
  } catch (e) {
    bad++;
    console.log(`INIT FAIL ${rel}:${fn} :: ${String((e && e.message) || e).split('\n')[0]}`);
  }
}
console.log(bad ? `\n${bad} FAILURES` : '\nALL INITS OK');
process.exit(bad ? 1 : 0);
