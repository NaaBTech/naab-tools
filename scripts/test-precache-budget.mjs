#!/usr/bin/env node
/** Fixture tests for scripts/precache-budget.mjs (no dependencies). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAppShell, entryToFile, measure, evaluate } from './precache-budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

ok('parses APP_SHELL entries', () => {
  assert.deepEqual(parseAppShell("const APP_SHELL = [\n  './',\n  './css/style.css',\n];"), ['./', './css/style.css']);
});
ok('maps directory entries to index.html', () => {
  assert.equal(entryToFile('./'), 'index.html');
  assert.equal(entryToFile('./hash/'), 'hash/index.html');
  assert.equal(entryToFile('./js/app.js'), 'js/app.js');
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'naab-budget-'));
try {
  fs.mkdirSync(path.join(dir, 'css'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), 'x'.repeat(100));
  fs.writeFileSync(path.join(dir, 'css/style.css'), 'y'.repeat(50));
  const m = measure(dir, ['./', './index.html', './css/style.css']);
  ok('measures duplicate entries and unique files correctly', () => {
    assert.equal(m.entries, 3);
    assert.equal(m.uniqueFiles, 2);
    assert.equal(m.total, 250);
    assert.equal(m.categories.html, 100);
    assert.equal(m.categories.css, 50);
  });
  ok('rejects a precache entry without a file', () => {
    assert.throws(() => measure(dir, ['./missing.js']), /does not resolve/);
  });

  const cfg = { baselineBytes: 200, warningBytes: 240, hardBytes: 300, sizes: { 'index.html': 100, 'css/style.css': 50 } };
  const warned = evaluate({ ...m, total: 250 }, cfg);
  ok('warns above the warning budget', () => {
    assert.equal(warned.status, 'warning');
    assert.equal(warned.delta, 50);
    assert.equal(warned.percent, 25);
  });
  const hard = evaluate({ ...m, total: 301 }, cfg);
  ok('fails above the hard budget', () => assert.equal(hard.status, 'hard'));
  const okReport = evaluate({ ...m, total: 200 }, cfg);
  ok('stays ok at the baseline', () => {
    assert.equal(okReport.status, 'ok');
    assert.equal(okReport.delta, 0);
  });
  ok('reports new and enlarged resources', () => {
    const r = evaluate({ ...m, total: 280, unique: new Map([['index.html', 120], ['new.js', 60], ['css/style.css', 100]]), entries: 3 }, cfg);
    assert.deepEqual(r.newEntries.map((x) => x.file), ['new.js']);
    assert.equal(r.enlarged[0].file, 'css/style.css');
    assert.equal(r.enlarged[0].delta, 50);
  });
  ok('rejects inconsistent thresholds', () => {
    assert.throws(() => evaluate({ ...m, total: 1 }, { baselineBytes: 100, warningBytes: 50, hardBytes: 40 }), /baselineBytes/);
  });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

const cli = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'precache-budget.mjs')], { encoding: 'utf8' });
ok('repo precache is inside the hard budget', () => {
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout + cli.stderr, /precache is (within budget|.*over the .* warning budget)/);
});

console.log(`\n${pass} passed${process.exitCode ? ', failures above' : ''}`);
