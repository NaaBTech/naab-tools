#!/usr/bin/env node
/**
 * NaaB Tools — one-command release runner.
 * Regenerates Git-based sitemap.xml <lastmod> (skip: --no-bump), prints/bumps SW_VERSION
 * (--bump-sw), refuses to proceed when shell resources changed without the
 * required service-worker cache bump, warns on a soon-expiring security.txt,
 * then runs the CI gates (syntax, behavioral, init smoke, static validation,
 * precache budget, E2E smoke) and stops at the first failure. Zero dependencies.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const E2E_PORT = 8123;
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
// Reject unknown flags: a typo like --skip-e2 or --no-bum was previously
// ignored silently, so the operator believed a step was skipped (or the
// sitemap untouched) when it was not.
const KNOWN_FLAGS = new Set(['--bump-sw', '--gate-only', '--no-bump', '--skip-e2e']);
for (const a of args) {
  if (!KNOWN_FLAGS.has(a)) {
    console.error(`release: unknown flag "${a}" (known: ${[...KNOWN_FLAGS].join(' ')})`);
    process.exit(2);
  }
}
// --gate-only is a read-only test hook: combining it with --bump-sw would
// rewrite sw.js and then "test" the gate against the rewritten tree.
if (has('--gate-only') && has('--bump-sw')) {
  console.error('release: --gate-only refuses --bump-sw (the gate test must not mutate sw.js)');
  process.exit(2);
}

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

// --- service-worker cache-version gate -----------------------------------
// sw.js pre-caches whole-app-shell URLs and clients keep the LAST installed
// version until the version string changes, so any release that ships a
// modified shell resource (css/*, js/*, a precached HTML/asset path) with an
// unchanged SW_VERSION strands real users on the old app shell — often while
// the HTML loads fresh. The gate therefore compares the *release surface*
// (derived from APP_SHELL itself, so the sw.js precache list stays the single
// source of truth) against the git commit that last changed the version.
//
// Baseline rule: walk sw.js history newest-first; the newest commit whose
// SW_VERSION differs from its older sibling is the "last shipped version"
// commit. Everything changed from that commit up to the current working tree
// (staged + unstaged + untracked precache-relevant files) needs a version
// that differs from that commit's version. A bump that exists only in the
// working tree counts (it changes the version clients will receive).
//
// Extra relevance rule: any changed or untracked file under css/ or js/ is
// precache-relevant even if not literally listed in APP_SHELL — that keeps a
// NEW tool/js file (whose name cannot be known to the old APP_SHELL) from
// being silently ignored while stale.

function gitOutput(gitArgs, { allowFail = false } = {}) {
  const r = spawnSync('git', ['-C', ROOT, ...gitArgs], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0 && !allowFail) {
    throw new Error(`git ${gitArgs.join(' ')} failed: ${String(r.stderr || r.stdout || '').trim().slice(0, 200) || `exit ${r.status}`}`);
  }
  return r.stdout || '';
}

function swVersionIn(text) {
  const m = /^const SW_VERSION = 'naab-v(\d+)'/m.exec(text || '');
  return m ? Number(m[1]) : null;
}

function precacheSurface() {
  const txt = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const block = /const APP_SHELL = \[([\s\S]*?)\];/.exec(txt);
  if (!block) throw new Error('APP_SHELL list not found in sw.js');
  // Strip // comments first (the block's explanatory comment quotes paths),
  // then take every quoted entry — shared semantics with validate.py and
  // precache-budget.mjs, so a reflowed APP_SHELL cannot undercount here.
  const stripped = block[1].replace(/\/\/[^\n]*/g, '');
  const entries = [...stripped.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  if (!entries.length) throw new Error('APP_SHELL list is empty in sw.js');
  const paths = new Set();
  for (let e of entries) {
    let p = e.startsWith('./') ? e.slice(2) : e;
    if (p === '') p = 'index.html';
    else if (p.endsWith('/')) p += 'index.html';
    paths.add(p);
  }
  return paths;
}

function isCacheRelevant(path, cachedPaths) {
  if (path === 'sw.js') return true; // version bump itself, or any sw.js edit
  if (path.startsWith('css/') || path.startsWith('js/')) return true;
  if (cachedPaths.has(path)) return true;
  // A new/modified/deleted shell HTML page (root or one route level) must be
  // covered even before it is added to APP_SHELL: otherwise a brand-new page
  // could ship without a cache bump and without offline coverage.
  if (path === 'index.html' || /^[^/]+\/index\.html$/.test(path)) return true;
  return false;
}

function lastShippedVersionCommit() {
  const commits = gitOutput(['log', '--format=%H', '--', 'sw.js']).split('\n').filter(Boolean);
  if (!commits.length) throw new Error('sw.js has no git history — cannot determine the release baseline');
  let baseline = null;
  let prevVal = null;
  let foundBump = false;
  // Rollback guard: the baseline for "is this version new?" is the MAXIMUM
  // version ever shipped in history, not merely the newest bump. A history
  // v1 -> v5 -> v3 (rollback) must not let v3/v4 pass as "bumped": clients
  // still holding the v5 cache would keep serving it (or collide with the
  // reused version) while new HTML loads.
  let maxVersion = null;
  for (const c of commits) {
    const shown = gitOutput(['show', `${c}:sw.js`], { allowFail: true });
    const v = shown ? swVersionIn(shown) : null;
    if (v === null) continue; // commit predates sw.js, or SW_VERSION line absent
    if (maxVersion === null || v > maxVersion) maxVersion = v;
    if (prevVal === null) {
      prevVal = v;
      baseline = c;
      continue;
    }
    if (foundBump) {
      // Baseline is already the newest bump commit; keep scanning the
      // FULL history for maxVersion only. Breaking here missed an older
      // higher version behind a rollback chain (v14 -> v9 -> v10 let a
      // v11 bump pass although v14 clients still hold that cache).
      prevVal = v;
      continue;
    }
    if (v !== prevVal) {
      foundBump = true; // `baseline` now points at the newest bump commit
      prevVal = v;
      continue;
    }
    baseline = c;
    prevVal = v;
  }
  if (!baseline) throw new Error("sw.js history contains no SW_VERSION line — cannot determine the release baseline");
  if (!foundBump) {
    // The version has never changed in this history. Falling back to the
    // oldest commit would flag every css/js change ever committed and refuse
    // a perfectly clean tree forever, so treat the current branch tip as the
    // shipped baseline: only uncommitted, staged or untracked changes then
    // need a bump. Mixed histories (the normal case) still resolve to the
    // newest version-changing commit above.
    const head = gitOutput(['rev-parse', 'HEAD']).trim();
    if (head) {
      const shown = gitOutput(['show', `${head}:sw.js`], { allowFail: true });
      const v = shown ? swVersionIn(shown) : null;
      if (v !== null) return { commit: head, version: v, maxVersion };
    }
  }
  return { commit: baseline, version: swVersionIn(gitOutput(['show', `${baseline}:sw.js`])), maxVersion };
}

function changedSinceBaseline(baselineCommit, cachedPaths) {
  const out = new Set();
  const add = (text) => { for (const p of text.split('\0')) if (p) out.add(p); };
  // Tracked files: baseline -> working tree (all commits since the baseline
  // plus unstaged edits). --no-renames lists BOTH sides of a rename, so
  // moving a cached file away from its precached path is still detected;
  // with rename detection `--name-only` would print only the new path.
  add(gitOutput(['diff', '--name-only', '-z', '--no-renames', baselineCommit]));
  // Index (staged) state: `git diff <commit>` reads the worktree, so a change
  // that was staged and then reverted in the worktree would otherwise be
  // invisible — yet a commit would still ship it. The index is part of the
  // release surface.
  add(gitOutput(['diff', '--cached', '--name-only', '-z', '--no-renames', baselineCommit]));
  // Untracked files that would ship (respects .gitignore)
  add(gitOutput(['ls-files', '--others', '--exclude-standard', '-z']));
  return [...out].filter((p) => isCacheRelevant(p, cachedPaths));
}

async function cacheVersionGate() {
  const swPath = join(ROOT, 'sw.js');
  const txt = readFileSync(swPath, 'utf8');
  const current = swVersionIn(txt);
  if (current === null) throw new Error("could not read `const SW_VERSION = 'naab-vN'` from sw.js");

  const cachedPaths = precacheSurface();
  const { commit: baselineCommit, version: baselineVersion, maxVersion } = lastShippedVersionCommit();
  const changed = changedSinceBaseline(baselineCommit, cachedPaths);
  // Forward-only, against the maximum version ever shipped: reusing or
  // rolling back to an older version number strands clients already on
  // that cache, so only a strictly newer-than-everything version covers
  // a change, and a bare rollback fails even with no other changes.
  if (maxVersion !== null && current < maxVersion) {
    throw new Error(
      `SW_VERSION naab-v${current} is a rollback: naab-v${maxVersion} already shipped in this history. ` +
      `Clients holding the naab-v${maxVersion} cache would keep serving it. Fix: bump past naab-v${maxVersion} (--bump-sw may need several runs, or edit sw.js directly).`,
    );
  }
  const bumped = current > Math.max(baselineVersion, maxVersion ?? baselineVersion);

  if (changed.length && !bumped) {
    const shown = changed.slice(0, 8).join(', ') + (changed.length > 8 ? ` (+${changed.length - 8} more)` : '');
    throw new Error(
      `shell resources changed since the last SW cache version (naab-v${baselineVersion}) but SW_VERSION is still naab-v${current}: ${shown}\n` +
      `         Clients already running naab-v${baselineVersion} would keep serving the OLD cached shell while new HTML loads — a half-old app.\n` +
      `         Fix: re-run this command with --bump-sw (or revert the resource changes). The bump only rewrites the version line in sw.js.`,
    );
  }
  if (changed.length) {
    console.log(`   ${changed.length} cache-relevant change(s) since naab-v${baselineVersion}; SW_VERSION is naab-v${current} — covered`);
  } else {
    console.log(`   no cache-relevant changes since naab-v${baselineVersion} — naab-v${current} stays valid`);
  }
}

// Snapshot sitemap.xml + sw.js before this runner mutates either, so a
// failed gate restores the tree exactly as found (including any
// uncommitted edits the operator already had) instead of leaving a
// half-bumped release behind. Restored at the summary when failed.
const releaseSnapshot = ['sitemap.xml', 'sw.js'].map((rel) => {
  const fp = join(ROOT, rel);
  return { rel, fp, existed: existsSync(fp), text: existsSync(fp) ? readFileSync(fp, 'utf8') : null };
});
function restoreSnapshot() {
  for (const { rel, fp, existed, text } of releaseSnapshot) {
    try {
      if (existed) {
        if (!existsSync(fp) || readFileSync(fp, 'utf8') !== text) {
          writeFileSync(fp, text, 'utf8');
          console.error(`release: restored ${rel} to its pre-release state (gate failed)`);
        }
      } else if (existsSync(fp)) {
        rmSync(fp, { force: true });
        console.error(`release: removed ${rel} created during the failed release`);
      }
    } catch (e) {
      console.error(`release: WARNING could not restore ${rel}: ${e.message}`);
    }
  }
}

if (has('--bump-sw')) {
  const swPath = join(ROOT, 'sw.js');
  const txt = readFileSync(swPath, 'utf8');
  const m = /const SW_VERSION = 'naab-v(\d+)'/.exec(txt);
  if (!m) throw new Error("could not read `const SW_VERSION = 'naab-vN'` from sw.js");
  const next = Number(m[1]) + 1;
  writeFileSync(swPath, txt.replace(/const SW_VERSION = 'naab-v\d+'/, `const SW_VERSION = 'naab-v${next}'`), 'utf8');
  console.log(`   SW_VERSION bumped to naab-v${next}`);
}

// Test hook: evaluate only the cache-version gate against the current Git
// state. Used by scripts/test-release-gate.mjs; normal releases never pass it.
if (has('--gate-only')) {
  await step('cache version drift', () => cacheVersionGate());
  console.log(`\n${failed ? 'FAIL' : 'PASS'}  cache version drift`);
  process.exit(failed ? 1 : 0);
}

console.log('== NaaB release ==\n');

if (!has('--no-bump')) {
  await step('sitemap lastmod bump', () => runNode('scripts/bump-sitemap.cjs'));
}

await step('SW_VERSION', () => {
  const swPath = join(ROOT, 'sw.js');
  const txt = readFileSync(swPath, 'utf8');
  const m = /const SW_VERSION = 'naab-v(\d+)'/.exec(txt);
  if (!m) throw new Error("could not read `const SW_VERSION = 'naab-vN'` from sw.js");
  console.log(`   SW_VERSION is naab-v${m[1]}`);
});

await step('cache version drift', () => cacheVersionGate());

await step('security.txt expiry', () => {
  const txt = readFileSync(join(ROOT, '.well-known', 'security.txt'), 'utf8');
  const m = /^Expires:\s*(.+)$/im.exec(txt);
  if (!m) throw new Error('Expires field missing');
  const when = Date.parse(m[1].trim());
  if (Number.isNaN(when)) throw new Error(`Expires value unparseable: ${m[1].trim()}`);
  const days = Math.floor((when - Date.now()) / 86400000);
  console.log(`   security.txt expires in ${days} days`);
  if (days < 0) throw new Error(`security.txt expired ${-days} day(s) ago — renew the <Expires> field`);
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

await step('precache budget', () => {
  // A warning BLOCKS the release: previously only the hard limit failed,
  // so the shell could grow past the warning budget release after release
  // with nobody recording why. Refresh the baseline in
  // scripts/precache-budget.json (with the reason in the release notes)
  // or shrink the shell.
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'precache-budget.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  let report = null;
  try { report = JSON.parse(r.stdout || ''); } catch { /* handled below */ }
  if (!report) {
    process.stdout.write(r.stdout || '');
    process.stderr.write(r.stderr || '');
    throw new Error(`precache-budget.mjs exited ${r.status ?? 'crash'} without a JSON report`);
  }
  console.log(`   precache ${report.total} B (baseline ${report.baselineBytes} B, warning ${report.warningBytes} B, hard ${report.hardBytes} B) — ${report.status}`);
  if (r.status !== 0 || report.status !== 'ok') {
    throw new Error(`precache budget status is "${report.status}" (exit ${r.status}) — warning and hard both block the release; refresh scripts/precache-budget.json baseline with a recorded justification or reduce the shell`);
  }
});

// Gates the README release checklist promises but this file previously
// skipped: shared-shell drift, legal compliance, the fixture suites for the
// three generators above, and a from-scratch dist/ bundle verify.
await step('shared shell sync', () => runNode('scripts/sync-shell.mjs', ['--check']));

await step('legal compliance audit', () => {
  const py = pickPython();
  if (!py) throw new Error('python 3 interpreter not found');
  const r = spawnSync(py, [join(ROOT, 'scripts', 'compliance-check.py')], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('compliance-check.py reported errors');
});

await step('sitemap generator fixtures', () => runNode('scripts/test-sitemap.cjs'));
await step('precache budget fixtures', () => runNode('scripts/test-precache-budget.mjs'));
await step('release gate fixtures', () => runNode('scripts/test-release-gate.mjs'));
await step('dist builder fixtures', () => runNode('scripts/test-build-dist.mjs'));

let distBuilt = false;
await step('dist bundle build + verify', () => {
  runNode('scripts/build-dist.mjs');
  distBuilt = true;
  runNode('scripts/build-dist.mjs', ['--check']);
});

if (!has('--skip-e2e')) {
  await step('E2E smoke (real Chrome over CDP)', async () => {
    const py = pickPython();
    if (!py) {
      console.error('   hint: python 3 is needed to serve the site (tried python3, python, py)');
      throw new Error('python 3 interpreter not found');
    }
    const server = spawn(py, ['-m', 'http.server', '--bind', '127.0.0.1', String(E2E_PORT)], { cwd: ROOT, stdio: 'ignore' });
    let spawnError = null;
    server.on('error', (e) => { spawnError = e; });
    try {
      // Verify the bytes served are THIS repo's index.html: if another
      // server already listens on E2E_PORT, our http.server dies on bind
      // (not a spawn error) and readiness would succeed against the
      // foreign site, running E2E against the wrong tree.
      const expectedIndex = readFileSync(join(ROOT, 'index.html'), 'utf8');
      let ready = false;
      let foreign = false;
      for (let i = 0; i < 40 && !ready; i++) {
        if (spawnError) break;
        try {
          const res = await fetch(`http://127.0.0.1:${E2E_PORT}/index.html`);
          const body = await res.text();
          if (res.ok && body === expectedIndex) ready = true;
          else if (res.ok) foreign = true;
        } catch { /* not up yet */ }
        if (!ready) await new Promise((r) => setTimeout(r, 250));
      }
      if (spawnError) throw new Error(`local server spawn failed: ${spawnError.message}`);
      if (!ready && foreign) throw new Error(`port ${E2E_PORT} is already serving a different site — stop it or free the port before releasing`);
      if (!ready) throw new Error(`local server did not start on port ${E2E_PORT}`);
      // Explicit environment: the release E2E must run the FULL suite
      // against THIS server with the axe audit mandatory. An inherited
      // E2E_FILTER would silently shrink it to one section, an inherited
      // E2E_BASE would point it at another site, and a missing axe bundle
      // must fail the release instead of reporting SKIP.
      const e2eEnv = { ...process.env, E2E_BASE: `http://127.0.0.1:${E2E_PORT}`, E2E_REQUIRE_AXE: '1' };
      delete e2eEnv.E2E_FILTER;
      const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'e2e-smoke.mjs')], { cwd: ROOT, stdio: 'inherit', env: e2eEnv });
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
if (failed) {
  restoreSnapshot();
  // Rebuild dist/ after restoring sitemap.xml/sw.js so a failed POST-build
  // gate (e.g. E2E) never leaves dist/ reflecting the reverted release bump.
  // Only when the dist step actually ran: on an early gate failure the tree
  // just failed validation, and building (or deleting an operator's dist/)
  // from it would ship the very bytes the gate rejected.
  if (distBuilt) {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'build-dist.mjs')], { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) console.error('WARNING: dist/ rebuild after snapshot restore failed — dist/ may not match the restored tree; rerun scripts/build-dist.mjs');
  }
  process.exit(1);
}
