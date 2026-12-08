#!/usr/bin/env node
/**
 * NaaB Tools — Static dist/ bundle builder (zero dependencies).
 * Populates gitignored dist/ cleanly with production runtime assets and pages.
 *
 * Usage:
 *   node scripts/build-dist.mjs          # rebuild dist/ cleanly
 *   node scripts/build-dist.mjs --check  # exit 1 if dist/ is out of sync
 */
import {
  existsSync, mkdirSync, rmSync, cpSync, readdirSync,
  readFileSync, statSync
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const checkOnly = process.argv.includes('--check');

const RUNTIME_DIRS = [
  '.well-known',
  'aes', 'assets', 'chmod', 'cidr', 'codeshot', 'contact', 'crontab',
  'css', 'diff', 'disclaimer', 'dork', 'encoder', 'hash', 'ipdns', 'js',
  'json', 'jwt', 'privacy', 'pwgen', 'regex', 'revshell', 'terms', 'ts', 'uuid'
];

const RUNTIME_FILES = [
  '.htaccess', '404.html', 'favicon.ico', 'index.html',
  'robots.txt', 'sitemap.xml', 'sw.js', '_headers'
];

function walkFiles(baseDir, rel = '') {
  const entries = readdirSync(join(baseDir, rel), { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) files.push(...walkFiles(baseDir, r));
    else if (e.isFile()) files.push(r);
  }
  return files;
}

if (checkOnly) {
  if (!existsSync(DIST)) {
    console.error('build-dist: dist/ does not exist');
    process.exit(1);
  }
  const expected = [];
  for (const d of RUNTIME_DIRS) expected.push(...walkFiles(ROOT, d));
  for (const f of RUNTIME_FILES) expected.push(f);
  expected.sort();

  const actual = walkFiles(DIST).sort();
  if (actual.length !== expected.length || actual.some((f, i) => f !== expected[i])) {
    console.error('build-dist: file list in dist/ does not match runtime source');
    process.exit(1);
  }
  for (const rel of expected) {
    const srcBuf = readFileSync(join(ROOT, rel));
    const dstBuf = readFileSync(join(DIST, rel));
    if (!srcBuf.equals(dstBuf)) {
      console.error(`build-dist: byte drift detected in dist/${rel}`);
      process.exit(1);
    }
  }
  console.log(`build-dist: dist/ is up to date (${expected.length} files)`);
  process.exit(0);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

let copied = 0;
for (const dir of RUNTIME_DIRS) {
  const src = join(ROOT, dir);
  if (!existsSync(src) || !statSync(src).isDirectory()) {
    throw new Error(`Missing runtime directory: ${dir}`);
  }
  cpSync(src, join(DIST, dir), { recursive: true });
  copied += walkFiles(src).length;
}
for (const file of RUNTIME_FILES) {
  const src = join(ROOT, file);
  if (!existsSync(src)) throw new Error(`Missing runtime file: ${file}`);
  cpSync(src, join(DIST, file));
  copied++;
}

console.log(`build-dist: wrote ${copied} production files to dist/`);
