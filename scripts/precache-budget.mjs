#!/usr/bin/env node
/**
 * NaaB Tools — offline precache budget (zero dependencies).
 *
 * The Service Worker pre-caches the whole app shell so all 17 tools work
 * offline. That guarantee has a real download cost, so this script measures
 * the exact uncompressed APP_SHELL payload, compares it with the recorded
 * baseline and enforces a centrally configured budget:
 *
 *   scripts/precache-budget.json
 *     baselineBytes  recorded APP_SHELL baseline (see precache-budget.json)
 *     warningBytes   report growth and its largest contributors
 *     hardBytes      fail CI/release until the growth is justified
 *
 * Uncompressed bytes are the cache-content budget; transfer size is smaller
 * on hosts with compression, but it is host-dependent and is not used here.
 *
 *   node scripts/precache-budget.mjs            # report + enforce
 *   node scripts/precache-budget.mjs --json     # machine-readable report
 *   node scripts/precache-budget.mjs --root=DIR
 *
 * Exit: 0 within budget (warning may still be printed), 1 hard limit or error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CONFIG = path.join(DEFAULT_ROOT, 'scripts', 'precache-budget.json');

export function parseAppShell(source) {
  const block = /const APP_SHELL = \[([\s\S]*?)\];/.exec(source);
  if (!block) throw new Error('APP_SHELL not found in sw.js');
  // Strip // comments first (the block contains an explanatory comment
  // quoting paths that are not entries), then take every quoted entry —
  // shared semantics with validate.py/release.mjs, so a reflowed APP_SHELL
  // (multiple entries per line) cannot silently undercount the budget.
  const stripped = block[1].replace(/\/\/[^\n]*/g, '');
  const entries = [...stripped.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  if (!entries.length) throw new Error('APP_SHELL is empty');
  return entries;
}

export function entryToFile(entry) {
  let file = entry.startsWith('./') ? entry.slice(2) : entry;
  if (file === '' || file.endsWith('/')) file += 'index.html';
  return file;
}

export function measure(root, entries) {
  const rootAbs = path.resolve(root);
  let rootReal = rootAbs;
  try { rootReal = fs.realpathSync(rootAbs); } catch { /* stat below reports */ }
  const rows = [];
  for (const entry of entries) {
    const file = entryToFile(entry);
    // Confine measured entries to the repo root: a '../' (or absolute,
    // or backslash) APP_SHELL entry must not measure — or bless —
    // files outside the tree that will actually ship.
    if (file.includes('\\')) {
      throw new Error(`precache entry escapes the repo root: ${entry} (${file})`);
    }
    const fp = path.resolve(rootAbs, file);
    if (fp !== rootAbs && !fp.startsWith(rootAbs + path.sep)) {
      throw new Error(`precache entry escapes the repo root: ${entry} (${file})`);
    }
    let stat;
    try {
      stat = fs.statSync(fp);
    } catch {
      throw new Error(`precache entry does not resolve to a file: ${entry} (${file})`);
    }
    if (!stat.isFile()) throw new Error(`precache entry is not a file: ${entry} (${file})`);
    const real = fs.realpathSync(fp);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
      throw new Error(`precache entry escapes the repo root (symlink): ${entry} (${file})`);
    }
    rows.push({ entry, file, bytes: stat.size });
  }
  const unique = new Map();
  for (const row of rows) unique.set(row.file, row.bytes);
  const total = rows.reduce((sum, row) => sum + row.bytes, 0);
  const categories = { html: 0, css: 0, js: 0, images: 0, other: 0 };
  for (const [file, bytes] of unique) {
    if (file.endsWith('.html')) categories.html += bytes;
    else if (file.endsWith('.css')) categories.css += bytes;
    else if (file.endsWith('.js')) categories.js += bytes;
    else if (/\.(png|jpe?g|gif|webp|svg|ico|webmanifest)$/i.test(file) || file.startsWith('assets/')) categories.images += bytes;
    else categories.other += bytes;
  }
  const largest = [...unique.entries()]
    .map(([file, bytes]) => ({ file, bytes }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 10);
  return { entries: rows.length, uniqueFiles: unique.size, total, rows, unique, categories, largest };
}

export function evaluate(measurement, config) {
  const baselineBytes = Number(config.baselineBytes);
  const warningBytes = Number(config.warningBytes);
  const hardBytes = Number(config.hardBytes);
  if (![baselineBytes, warningBytes, hardBytes].every((n) => Number.isFinite(n) && n > 0)) {
    throw new Error('precache budget config needs positive baselineBytes, warningBytes and hardBytes');
  }
  if (!(baselineBytes <= warningBytes && warningBytes < hardBytes)) {
    throw new Error('precache budget must satisfy baselineBytes <= warningBytes < hardBytes');
  }
  const sizes = config.sizes || {};
  const delta = measurement.total - baselineBytes;
  const percent = baselineBytes ? (delta / baselineBytes) * 100 : 0;
  const newEntries = [...measurement.unique.keys()].filter((f) => !(f in sizes)).map((file) => ({ file, bytes: measurement.unique.get(file) }));
  const removedEntries = Object.keys(sizes).filter((f) => !measurement.unique.has(f));
  const enlarged = [...measurement.unique.entries()]
    .filter(([file]) => file in sizes)
    .map(([file, bytes]) => ({ file, bytes, before: sizes[file], delta: bytes - sizes[file] }))
    .filter((r) => r.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 10);
  const status = measurement.total > hardBytes ? 'hard' : measurement.total > warningBytes ? 'warning' : 'ok';
  return { status, baselineBytes, warningBytes, hardBytes, delta, percent, newEntries, removedEntries, enlarged };
}

function bytes(n) {
  return `${n.toLocaleString('en-US')} B (${(n / 1024).toFixed(1)} KiB)`;
}

function main(argv) {
  const opts = { root: DEFAULT_ROOT, config: DEFAULT_CONFIG, json: false };
  for (const arg of argv) {
    if (arg === '--json') opts.json = true;
    else if (arg.startsWith('--root=')) opts.root = path.resolve(arg.slice(7));
    else if (arg.startsWith('--config=')) opts.config = path.resolve(arg.slice(9));
    else if (arg === '--help' || arg === '-h') {
      console.log('usage: node scripts/precache-budget.mjs [--json] [--root=DIR] [--config=FILE]');
      return 0;
    } else throw new Error(`unknown argument: ${arg}`);
  }
  const sw = fs.readFileSync(path.join(opts.root, 'sw.js'), 'utf8');
  const config = JSON.parse(fs.readFileSync(opts.config, 'utf8'));
  const measurement = measure(opts.root, parseAppShell(sw));
  const report = evaluate(measurement, config);

  if (opts.json) {
    console.log(JSON.stringify({ ...report, entries: measurement.entries, uniqueFiles: measurement.uniqueFiles, total: measurement.total, categories: measurement.categories, largest: measurement.largest }, null, 2));
    return report.status === 'hard' ? 1 : 0;
  }

  console.log('== NaaB precache budget ==\n');
  console.log(`entries:   ${measurement.entries} (${measurement.uniqueFiles} unique files)`);
  console.log(`total:     ${bytes(measurement.total)}`);
  console.log(`baseline:  ${bytes(report.baselineBytes)} (measured ${config.measuredAt || 'n/a'})`);
  console.log(`growth:    ${report.delta >= 0 ? '+' : ''}${report.delta.toLocaleString('en-US')} B (${report.percent >= 0 ? '+' : ''}${report.percent.toFixed(2)}%)`);
  console.log(`warning:   ${bytes(report.warningBytes)}`);
  console.log(`hard:      ${bytes(report.hardBytes)}`);
  console.log('\nby type:   ' + Object.entries(measurement.categories).map(([k, v]) => `${k} ${bytes(v)}`).join(' · '));
  console.log('\nlargest:');
  for (const r of measurement.largest) console.log(`  ${bytes(r.bytes).padStart(24)}  ${r.file}`);
  if (report.newEntries.length) {
    console.log('\nnew precache entries:');
    for (const r of report.newEntries) console.log(`  + ${bytes(r.bytes)}  ${r.file}`);
  }
  if (report.enlarged.length) {
    console.log('\nlargest increases:');
    for (const r of report.enlarged) console.log(`  + ${bytes(r.delta)}  ${r.file} (${bytes(r.before)} -> ${bytes(r.bytes)})`);
  }
  if (report.removedEntries.length) {
    console.log('\nremoved from APP_SHELL (check offline access):');
    for (const f of report.removedEntries) console.log(`  - ${f}`);
  }

  if (report.status === 'hard') {
    console.error(`\nFAIL: precache is ${bytes(measurement.total)}, over the ${bytes(report.hardBytes)} hard budget.`);
    console.error('Fix: reduce payload safely, or raise hardBytes in scripts/precache-budget.json with a recorded release justification.');
    return 1;
  }
  if (report.status === 'warning') {
    console.warn(`\nWARN: precache is ${bytes(measurement.total)}, over the ${bytes(report.warningBytes)} warning budget but under the hard limit.`);
    console.warn('Review the new/enlarged resources above before release.');
    return 0;
  }
  console.log('\nprecache is within budget');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`precache-budget: ${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  }
}
