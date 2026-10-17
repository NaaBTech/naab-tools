#!/usr/bin/env node
/**
 * NaaB Tools — one-command release runner.
 * Refreshes sitemap.xml <lastmod> (skip: --no-bump), prints/bumps SW_VERSION
 * (--bump-sw), warns on a soon-expiring security.txt, then runs all five CI
 * gates (syntax, behavioral, init smoke, static validation, E2E smoke) and
 * stops at the first failure. Zero dependencies.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const E2E_PORT = 8123;
const args = process.argv.slice(2);
const has = (f) => args.includes(f);

function collectFiles(dir, ext, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) collectFiles(p, ext, out);
    else if (ext.test(e.name)) out.push(p);
  }
  return out;
}

function pickPython() {
  for (const cmd of ['python3', 'python', 'py']) {
    const r = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
    if (r.status === 0 && /Python\s+3/i.test(`${r.stdout || ''}${r.stderr || ''}`)) return cmd;
  }
  return null;
}

const steps = [];
let failed = false;

async function step(label, fn) {
  if (failed) {
    steps.push({ label, ok: false, ms: 0, err: null, skipped: true });
    return;
  }
  const t0 = Date.now();
  let err = null;
  try {
    await fn();
  } catch (e) {
    err = e;
  }
  steps.push({ label, ok: !err, ms: Date.now() - t0, err });
  if (err) {
    failed = true;
    console.error(`\nFAIL: ${label} — ${err.message}\n`);
    return;
  }
  console.log(`ok: ${label} (${Date.now() - t0}ms)`);
}

function runNode(script, extra = []) {
  const r = spawnSync(process.execPath, [join(ROOT, script), ...extra], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${script} exited ${r.status ?? 'crash'}`);
}

console.log('== NaaB release ==\n');

if (!has('--no-bump')) {
  await step('sitemap lastmod bump', () => runNode('scripts/bump-sitemap.cjs'));
}

await step('SW_VERSION', () => {
  const swPath = join(ROOT, 'sw.js');
  const txt = readFileSync(swPath, 'utf8');
  const m = /const SW_VERSION = '(naab-v(\d+))'/.exec(txt);
  if (!m) throw new Error('SW_VERSION not found in sw.js');
  if (has('--bump-sw')) {
    writeFileSync(swPath, txt.replace(/const SW_VERSION = 'naab-v\d+'/, `const SW_VERSION = 'naab-v${Number(m[2]) + 1}'`), 'utf8');
    console.log(`   SW_VERSION bumped to naab-v${Number(m[2]) + 1}`);
  } else {
    console.log(`   SW_VERSION is naab-v${m[2]} (pass --bump-sw if shell HTML/CSS/JS changed)`);
  }
});

await step('security.txt expiry', () => {
  const txt = readFileSync(join(ROOT, '.well-known', 'security.txt'), 'utf8');
  const m = /^Expires:\s*(.+)$/im.exec(txt);
  if (!m) throw new Error('Expires field missing');
  const days = Math.floor((Date.parse(m[1].trim()) - Date.now()) / 86400000);
  console.log(`   security.txt expires in ${days} days`);
  if (days < 30) console.warn('   reminder: renew the <Expires> field within 30 days');
});

await step('node --check (syntax)', () => {
  const files = [...collectFiles(join(ROOT, 'js'), /\.(js|mjs)$/), join(ROOT, 'sw.js'), ...collectFiles(join(ROOT, 'scripts'), /\.(mjs|cjs)$/)];
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', f]);
    if (r.status !== 0) throw new Error(`syntax error: ${f}`);
  }
  console.log(`   ${files.length} files checked`);
});

await step('behavioral regression suite', () => runNode('scripts/behavioral-tests.mjs'));
await step('init smoke', () => runNode('scripts/init-smoke.mjs'));

await step('static validation (validate.py)', () => {
  const py = pickPython();
  if (!py) {
    console.error('   hint: install python 3 and/or set it on PATH (tried python3, python, py)');
    throw new Error('python 3 interpreter not found');
  }
  const r = spawnSync(py, [join(ROOT, 'scripts', 'validate.py')], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('validate.py reported errors');
});

if (!has('--skip-e2e')) {
  await step('E2E smoke (real Chrome over CDP)', async () => {
    const py = pickPython();
    if (!py) {
      console.error('   hint: python 3 is needed to serve the site (tried python3, python, py)');
      throw new Error('python 3 interpreter not found');
    }
    const server = spawn(py, ['-m', 'http.server', String(E2E_PORT)], { cwd: ROOT, stdio: 'ignore' });
    let spawnError = null;
    server.on('error', (e) => { spawnError = e; });
    try {
      let ready = false;
      for (let i = 0; i < 40 && !ready; i++) {
        if (spawnError) break;
        try {
          const res = await fetch(`http://127.0.0.1:${E2E_PORT}/index.html`);
          ready = res.ok;
          await res.arrayBuffer();
        } catch { /* not up yet */ }
        if (!ready) await new Promise((r) => setTimeout(r, 250));
      }
      if (spawnError) throw new Error(`local server spawn failed: ${spawnError.message}`);
      if (!ready) throw new Error(`local server did not start on port ${E2E_PORT}`);
      const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'e2e-smoke.mjs')], { cwd: ROOT, stdio: 'inherit' });
      if (r.status !== 0) {
        if (!process.env.E2E_CHROME) {
          console.error('   hint: set E2E_CHROME to your system Chrome, e.g.');
          console.error('         set E2E_CHROME="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"');
        }
        throw new Error('e2e-smoke.mjs failed (report note above may apply)');
      }
    } finally {
      server.kill();
    }
  });
}

console.log('\n== summary ==');
for (const s of steps) console.log(`${s.skipped ? 'SKIP' : s.ok ? 'PASS' : 'FAIL'}  ${s.label}  (${s.ms}ms)`);
const passed = steps.filter((s) => s.ok).length;
const blocked = steps.filter((s) => !s.ok && !s.skipped).length;
console.log(`\n${passed} passed, ${blocked} failed${failed ? ' — release blocked' : ' — release ready'}`);
if (failed) process.exit(1);
