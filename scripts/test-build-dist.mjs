#!/usr/bin/env node
/** Fixture tests for scripts/build-dist.mjs (no dependencies).
 * Pins the fail-closed behaviour: junk/secrets/symlinks inside dist/ must
 * fail --check (they were previously invisible to both sides of the
 * comparison), and a symlink inside a runtime source dir must fail the
 * build instead of being copied into the deploy bundle.
 *   node scripts/test-build-dist.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUILDER = path.join(HERE, 'build-dist.mjs');
const ROOT = path.resolve(HERE, '..');
let pass = 0;
function ok(name, fn) {
  try {
    fn();
    pass++;
    console.log(`ok:   ${name}`);
  } catch (e) {
    console.error(`FAIL: ${name} — ${e.message}`);
    process.exitCode = 1;
  }
}

// Copy the real runtime tree (minus dist/) into a temp fixture so the
// builder's allowlists classify exactly as they do in the repo.
function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'naab-dist-'));
  fs.cpSync(ROOT, root, {
    recursive: true,
    filter: (s) => {
      const rel = path.relative(ROOT, s);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      return top !== 'dist' && top !== '.git' && top !== 'node_modules';
    },
  });
  return root;
}

function build(root, args = []) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', 'build-dist.mjs'), ...args], {
    cwd: root, encoding: 'utf8',
  });
}

function scenario(name, fn) {
  const root = makeFixture();
  try {
    fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  pass++;
  console.log(`ok:   ${name}`);
}

try {
  scenario('clean build passes --check', (root) => {
    assert.equal(build(root).status, 0);
    assert.equal(build(root, ['--check']).status, 0);
  });
  scenario('secret/junk files inside dist/ fail --check', (root) => {
    assert.equal(build(root).status, 0);
    fs.writeFileSync(path.join(root, 'dist', 'js', '.env.local'), 'SECRET=1\n');
    fs.writeFileSync(path.join(root, 'dist', 'js', 'evil.pem'), 'key\n');
    assert.notEqual(build(root, ['--check']).status, 0);
  });
  scenario('hidden directory inside dist/ fails --check', (root) => {
    assert.equal(build(root).status, 0);
    fs.mkdirSync(path.join(root, 'dist', 'js', '.hidden'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'js', '.hidden', 'x.js'), '// x\n');
    assert.notEqual(build(root, ['--check']).status, 0);
  });
  scenario('symlink inside dist/ fails --check', (root) => {
    assert.equal(build(root).status, 0);
    try {
      fs.symlinkSync(path.join(root, 'index.html'), path.join(root, 'dist', 'js', 'link.js'));
    } catch { return; } // platform without symlink privilege: nothing to pin
    assert.notEqual(build(root, ['--check']).status, 0);
  });
  scenario('symlink inside a runtime source dir fails the build', (root) => {
    try {
      fs.symlinkSync(path.join(root, 'index.html'), path.join(root, 'assets', 'link.txt'));
    } catch { return; }
    assert.notEqual(build(root).status, 0);
  });
  scenario('LICENSE and LEGAL/COPYRIGHT-POLICY.md ship in dist/', (root) => {
    const r = build(root);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.existsSync(path.join(root, 'dist', 'LICENSE')), 'dist/LICENSE missing');
    assert.ok(fs.existsSync(path.join(root, 'dist', 'LEGAL', 'COPYRIGHT-POLICY.md')), 'dist/LEGAL/COPYRIGHT-POLICY.md missing');
    assert.equal(build(root, ['--check']).status, 0);
  });
  scenario('unknown flag --chek fails without rebuilding dist/', (root) => {
    assert.equal(build(root).status, 0);
    fs.appendFileSync(path.join(root, 'dist', 'sw.js'), '\n// drift\n');
    const r = build(root, ['--chek']);
    assert.notEqual(r.status, 0);
    // The drift must still be there: --chek verified nothing and rebuilt nothing.
    assert.match(fs.readFileSync(path.join(root, 'dist', 'sw.js'), 'utf8'), /drift/);
  });
  scenario('unknown non-page root directory fails the build', (root) => {
    fs.mkdirSync(path.join(root, 'fonts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'fonts', 'x.txt'), 'font\n');
    assert.notEqual(build(root).status, 0);
  });
  scenario('hidden root directory with shippable contents fails', (root) => {
    fs.mkdirSync(path.join(root, '.hidden-assets'), { recursive: true });
    fs.writeFileSync(path.join(root, '.hidden-assets', 'x.js'), '// x\n');
    assert.notEqual(build(root).status, 0);
  });
  scenario('hidden directory inside a runtime dir with shippable contents fails', (root) => {
    fs.mkdirSync(path.join(root, 'js', '.hidden'), { recursive: true });
    fs.writeFileSync(path.join(root, 'js', '.hidden', 'x.js'), '// x\n');
    assert.notEqual(build(root).status, 0);
  });
  scenario('junk-named directory inside a runtime dir with shippable contents fails', (root) => {
    fs.mkdirSync(path.join(root, 'assets', 'x.bak'), { recursive: true });
    fs.writeFileSync(path.join(root, 'assets', 'x.bak', 'y.txt'), 'y\n');
    assert.notEqual(build(root).status, 0);
  });
  scenario('empty extra directory in dist/ fails --check', (root) => {
    assert.equal(build(root).status, 0);
    fs.mkdirSync(path.join(root, 'dist', 'empty-dir'));
    assert.notEqual(build(root, ['--check']).status, 0);
  });
  scenario('symlinked dist/index.html fails --check even when bytes match', (root) => {
    assert.equal(build(root).status, 0);
    try {
      fs.rmSync(path.join(root, 'dist', 'index.html'));
      fs.symlinkSync(path.join(root, 'index.html'), path.join(root, 'dist', 'index.html'));
    } catch { return; }
    assert.notEqual(build(root, ['--check']).status, 0);
  });
  scenario('symlinked source index.html fails --check', (root) => {
    assert.equal(build(root).status, 0);
    try {
      const target = path.join(root, 'real-index.html');
      fs.copyFileSync(path.join(root, 'index.html'), target);
      fs.rmSync(path.join(root, 'index.html'));
      fs.symlinkSync(target, path.join(root, 'index.html'));
    } catch { return; }
    assert.notEqual(build(root, ['--check']).status, 0);
  });
  scenario('byte drift in dist/ fails --check', (root) => {
    assert.equal(build(root).status, 0);
    fs.appendFileSync(path.join(root, 'dist', 'sw.js'), '\n// drift\n');
    assert.notEqual(build(root, ['--check']).status, 0);
  });
} catch (e) {
  console.error(`FAIL: ${e.message}`);
  process.exitCode = 1;
}
console.log(`\n${pass} passed`);
