#!/usr/bin/env node
/**
 * Fixture tests for the release.mjs cache-version gate (--gate-only).
 * Exercises the Git states that can strand users on a stale service-worker
 * cache: dirty/staged/untracked resources, deletions, renames, new HTML,
 * committed bumps and changes committed after a bump.
 *   node scripts/test-release-gate.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RELEASE = path.join(HERE, 'release.mjs');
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

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_DATE: '2031-01-01T12:00:00Z', GIT_COMMITTER_DATE: '2031-01-01T12:00:00Z' },
  });
}

function write(root, rel, text) {
  const fp = path.join(root, rel);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, text, 'utf8');
}

function sw(version) {
  return `const SW_VERSION = 'naab-${version}';\nconst APP_SHELL = [\n  './',\n  './index.html',\n  './css/style.css',\n  './js/app.js',\n  './pages/index.html',\n];\n`;
}

function makeRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'naab-release-'));
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.copyFileSync(RELEASE, path.join(root, 'scripts', 'release.mjs'));
  write(root, 'sw.js', sw('v1'));
  write(root, 'index.html', '<title>home</title>\n');
  write(root, 'css/style.css', 'body{}\n');
  write(root, 'js/app.js', '// app\n');
  write(root, 'pages/index.html', '<title>pages</title>\n');
  git(root, ['init', '-q']);
  git(root, ['config', 'core.autocrlf', 'false']);
  git(root, ['config', 'user.email', 'fixture@example.invalid']);
  git(root, ['config', 'user.name', 'Fixture']);
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'base']);
  return root;
}

function gate(root) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', 'release.mjs'), '--gate-only'], { cwd: root, encoding: 'utf8' });
}

function scenario(name, expected, mutate) {
  let root;
  try {
    root = makeRepo();
    if (mutate) mutate(root);
    const r = gate(root);
    assert.equal(r.status, expected, `expected exit ${expected}, got ${r.status}\n${r.stdout}\n${r.stderr}`);
    pass++;
    console.log(`ok:   ${name}`);
  } catch (e) {
    console.error(`FAIL: ${name} — ${e.message}`);
    process.exitCode = 1;
  } finally {
    if (root) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ } }
  }
}

scenario('clean tree with an unchanged version passes', 0);
scenario('unstaged CSS change without a bump fails', 1, (root) => fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n'));
scenario('working-tree version bump covers a CSS change', 0, (root) => {
  fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v2'));
});
scenario('staged-only CSS change is still detected', 1, (root) => {
  fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n');
  git(root, ['add', 'css/style.css']);
});
scenario('untracked JS is still detected', 1, (root) => write(root, 'js/tools/new.js', '// new\n'));
scenario('deleting a precached page fails', 1, (root) => fs.unlinkSync(path.join(root, 'pages/index.html')));
scenario('renaming a cached file fails', 1, (root) => git(root, ['mv', 'css/style.css', 'css/theme.css']));
scenario('a new route HTML page fails', 1, (root) => write(root, 'newpage/index.html', '<title>new</title>\n'));
scenario('changing root shell HTML fails', 1, (root) => fs.appendFileSync(path.join(root, 'index.html'), '<!-- shell -->\n'));
scenario('a committed CSS change after a committed bump still fails', 1, (root) => {
  fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v2'));
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'bump v2 + css']);
  fs.appendFileSync(path.join(root, 'js/app.js'), '// later\n');
});
scenario('a second working-tree bump covers post-bump changes', 0, (root) => {
  fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v2'));
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'bump v2 + css']);
  fs.appendFileSync(path.join(root, 'js/app.js'), '// later\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v3'));
});
scenario('a bump committed together with its change passes', 0, (root) => {
  fs.appendFileSync(path.join(root, 'js/app.js'), '// changed\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v2'));
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'bump v2 + app']);
});

scenario('rolling back below the max shipped version fails even when clean', 1, (root) => {
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v5'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'bump v5']);
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v3'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'rollback v3']);
});
scenario('reusing the max shipped version for new changes fails', 1, (root) => {
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v5'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'bump v5']);
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v3'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'rollback v3']);
  fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v5')); // reuse, not > max
});
scenario('bumping past the max shipped version covers changes', 0, (root) => {
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v5'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'bump v5']);
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v3'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'rollback v3']);
  fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v6'));
});
scenario('rollback chain v14 -> v9 -> v10: shell change + v11 still fails (max is v14)', 1, (root) => {
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v14'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'bump v14']);
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v9'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'rollback v9']);
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v10'));
  git(root, ['add', '.']); git(root, ['commit', '-q', '-m', 'bump v10']);
  fs.appendFileSync(path.join(root, 'css/style.css'), 'h1{}\n');
  fs.writeFileSync(path.join(root, 'sw.js'), sw('v11'));
});
ok('--gate-only refuses --bump-sw without mutating sw.js', () => {
  const root = makeRepo();
  try {
    const before = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'release.mjs'), '--gate-only', '--bump-sw'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

console.log(`\n${pass} passed${process.exitCode ? ', failures above' : ''}`);
