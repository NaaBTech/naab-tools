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
  readFileSync, statSync, lstatSync
} from 'node:fs';
import { basename, join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
// Reject unknown flags BEFORE anything is rebuilt: `--chek` previously
// fell through to a full rebuild, destroying the dist/ the operator meant
// only to verify.
for (const a of process.argv.slice(2)) {
  if (a !== '--check') {
    console.error(`build-dist: unknown flag "${a}" (known: --check)`);
    process.exit(2);
  }
}
const checkOnly = process.argv.includes('--check');

const RUNTIME_DIRS = [
  '.well-known',
  'aes', 'assets', 'chmod', 'cidr', 'codeshot', 'contact', 'crontab',
  'css', 'diff', 'disclaimer', 'dork', 'encoder', 'hash', 'ipdns', 'js',
  'json', 'jwt', 'privacy', 'pwgen', 'regex', 'revshell', 'terms', 'ts', 'uuid'
];

const RUNTIME_FILES = [
  '.htaccess', '.nojekyll', '404.html', 'CNAME', 'favicon.ico', 'index.html',
  // LICENSE + the Section 7 terms ship with the deploy: AGPL recipients of
  // the hosted bundle must receive the licence text, not just the code.
  'LICENSE', 'LEGAL/COPYRIGHT-POLICY.md',
  'robots.txt', 'sitemap.xml', 'sw.js', '_headers'
];

// Never ship editor/OS junk or local secrets that happen to sit inside a
// runtime directory (js/.env.local, assets/notes.txt.bak, .DS_Store…).
// Files are allowlisted by extension (the denylist used to copy e.g.
// assets/key.pem or js/x.py into dist/ silently); directories keep the
// name-based junk rules. Applied identically by the copy filter and the
// --check expected-set walk, so the two sides can never drift apart.
const SHIPPABLE_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.svg', '.png', '.ico', '.webmanifest', '.txt']);
function isShippable(name, isDir = false, atRoot = false) {
  if (name === '.DS_Store') return false;
  if (name.startsWith('.') && !(atRoot && name === '.well-known')) return false;
  if (name.endsWith('.bak') || name.endsWith('~')) return false;
  if (isDir) return true;
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  return SHIPPABLE_EXTS.has(ext);
}

function walkFiles(baseDir, rel = '', distRoot = false) {
  const entries = readdirSync(join(baseDir, rel), { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    // At the dist/ root, dotfiles are legitimate runtime files (.htaccess,
    // .nojekyll) — the junk filter applies to names INSIDE runtime dirs.
    if (!(distRoot && rel === '') && !isShippable(e.name, e.isDirectory(), rel === '')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) files.push(...walkFiles(baseDir, r, distRoot));
    else if (e.isFile()) files.push(r);
  }
  return files;
}

// Fail closed on unshippable REGULAR files inside runtime dirs: the copy
// filter and the --check walk use the same allowlist, so a future
// assets/font.woff2 would otherwise be dropped by BOTH sides while
// --check stays green and the deployed site 404s it. Explicit junk
// (.DS_Store, dotfiles, backups) stays exempt by design.
function assertNoUnshippableFiles() {
  const bad = [];
  const visit = (rel) => {
    for (const e of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      // A symlink inside a runtime dir must never ship: cpSync would copy the
      // link and a dereferencing upload would pull build-machine files into
      // the deploy bundle. Dirent isFile/isDirectory are both false for
      // links, so without this check they are invisible to every gate.
      if (e.isSymbolicLink()) bad.push(`${r} (symlink)`);
      else if (e.isDirectory()) {
        // A directory the copy filter rejects by NAME (hidden/dot, *.bak,
        // *~, .DS_Store) holding shippable files would be silently dropped
        // by BOTH the copy filter and --check while the site 404s it. Fail
        // closed instead; such dirs with only junk/editor state stay exempt.
        if (!isShippable(e.name, true) && hasShippable(join(ROOT, r))) {
          bad.push(`${r}/ (excluded-name directory with shippable contents)`);
        } else visit(r);
      }
      else if (e.isFile() && !isShippable(e.name, false)) {
        const junk = e.name === '.DS_Store' || e.name.startsWith('.') || e.name.endsWith('.bak') || e.name.endsWith('~');
        if (!junk) bad.push(r);
      }
    }
  };
  for (const d of RUNTIME_DIRS) visit(d);
  if (bad.length) {
    throw new Error(`build-dist: unshippable file(s) inside runtime directories (extend SHIPPABLE_EXTS or remove them): ${bad.slice(0, 10).join(', ')}${bad.length > 10 ? ` (+${bad.length - 10} more)` : ''}`);
  }
}
function hasShippable(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink()) return true;
    if (e.isDirectory() && hasShippable(join(dir, e.name))) return true;
    if (e.isFile() && isShippable(e.name, false)) return true;
  }
  return false;
}
// Preflight BEFORE assertNoUnshippableFiles() and BEFORE dist/ is deleted:
// every runtime dir/file (and any parent dir of a nested runtime file) must
// exist as a regular non-symlink entry so missing sources fail with a clear
// message instead of raw ENOENT, and dist/ is always left untouched.
for (const dir of RUNTIME_DIRS) {
  const src = join(ROOT, dir);
  let st = null;
  try { st = lstatSync(src); } catch { /* reported below */ }
  if (!st || st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`build-dist: missing runtime directory: ${dir} (dist/ left untouched)`);
  }
}
for (const file of RUNTIME_FILES) {
  const parts = file.split('/');
  for (let i = 1; i < parts.length; i++) {
    const parent = join(ROOT, ...parts.slice(0, i));
    let pst = null;
    try { pst = lstatSync(parent); } catch { /* reported below */ }
    if (!pst || pst.isSymbolicLink() || !pst.isDirectory()) {
      throw new Error(`build-dist: invalid runtime parent directory for ${file} (dist/ left untouched)`);
    }
  }
  const src = join(ROOT, file);
  let st = null;
  try { st = lstatSync(src); } catch { /* reported below */ }
  if (!st || st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`build-dist: missing runtime file: ${file} (dist/ left untouched)`);
  }
}
assertNoUnshippableFiles();

// Fail closed on a page directory nobody listed: a new tool route absent
// from RUNTIME_DIRS would otherwise be missing from BOTH sides of --check
// (self-referential expected set) and silently never reach dist/.
const NON_PAGE_DIRS = new Set(['dist', 'scripts', 'docs', 'LEGAL', '.github', '.git']);
for (const e of readdirSync(ROOT, { withFileTypes: true })) {
  if (e.isSymbolicLink()) {
    // A symlinked root directory is unclassified by definition (Dirent
    // isDirectory() is false for links, so it was invisible before).
    throw new Error(`build-dist: unclassified root symlink "${e.name}" — remove it or classify it`);
  }
  if (!e.isDirectory() || NON_PAGE_DIRS.has(e.name)) continue;
  if (e.name.startsWith('.')) {
    // Hidden root dirs (.vscode/...) are fine as editor state, but one
    // holding shippable files must not be silently left out of dist/.
    if (e.name !== '.well-known' && hasShippable(join(ROOT, e.name))) {
      throw new Error(`build-dist: hidden directory "${e.name}" contains shippable files — move them into a runtime directory or remove them`);
    }
    continue;
  }
  // Classify EVERY root directory: an unknown non-page dir (fonts/,
  // media/...) previously shipped nothing and failed nothing.
  if (!RUNTIME_DIRS.includes(e.name)) {
    const kind = existsSync(join(ROOT, e.name, 'index.html')) ? 'page' : 'non-page';
    throw new Error(`build-dist: ${kind} directory "${e.name}" is not in RUNTIME_DIRS — add it (ship it) or NON_PAGE_DIRS (repo-only)`);
  }
}

// Fail closed on root FILES too: every root file must be either a shipped
// runtime file or a known repo-only file. An unclassified root file
// (humans.txt, about.html) is absent from BOTH sides of --check and would
// silently never ship.
const NON_SHIPPED_ROOT_FILES = new Set([
  '.editorconfig', '.gitattributes', '.gitignore', '.gitleaks.toml',
  '.markdownlint.json', '.markdownlintignore', '.yamllint.yml',
  'CHANGELOG.md', 'CONTRIBUTING.md', 'README.md', 'SECURITY.md', 'VERSION',
]);
for (const e of readdirSync(ROOT, { withFileTypes: true })) {
  if (e.isSymbolicLink() && !RUNTIME_FILES.includes(e.name)) {
    throw new Error(`build-dist: unclassified root symlink "${e.name}" — remove it or classify it`);
  }
  if (!e.isFile()) continue;
  if (RUNTIME_FILES.includes(e.name) || NON_SHIPPED_ROOT_FILES.has(e.name)) continue;
  throw new Error(`build-dist: unclassified root file "${e.name}" — add it to RUNTIME_FILES (ship it) or NON_SHIPPED_ROOT_FILES (repo-only)`);
}

if (checkOnly) {
  if (!existsSync(DIST)) {
    console.error('build-dist: dist/ does not exist');
    process.exit(1);
  }
  if (lstatSync(DIST).isSymbolicLink()) {
    console.error('build-dist: dist/ itself is a symlink');
    process.exit(1);
  }
  const expected = [];
  for (const d of RUNTIME_DIRS) expected.push(...walkFiles(ROOT, d));
  for (const f of RUNTIME_FILES) expected.push(f);
  expected.sort();
  // Source side must be regular files: a symlinked runtime file
  // (index.html -> /etc/...) reads through readFileSync and byte-compares
  // "equal" to a dist/ copy of the target, shipping build-machine content.
  for (const rel of expected) {
    const st = lstatSync(join(ROOT, rel));
    if (st.isSymbolicLink() || !st.isFile()) {
      console.error(`build-dist: runtime source is not a regular file: ${rel}`);
      process.exit(1);
    }
  }
  // Directory sets must match too: an empty extra dist/ directory (or a
  // missing empty runtime directory) is invisible to a file-list compare.
  const expectedDirs = new Set(RUNTIME_DIRS);
  for (const rel of expected) {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) expectedDirs.add(parts.slice(0, i).join('/'));
  }

  // Walk dist/ UNFILTERED: applying the shippable filter here would make
  // junk, secrets, dotfiles and symlinks inside dist/ invisible to both
  // sides of the comparison, so a stale .env.local or a symlink to a
  // build-machine file would pass --check and ship on upload.
  const actual = [];
  const actualDirs = new Set();
  const walkDist = (rel) => {
    for (const e of readdirSync(join(DIST, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { actualDirs.add(r); walkDist(r); }
      else actual.push(r); // files, symlinks and anything else must match expected
    }
  };
  walkDist('');
  actual.sort();
  const dirDrift = [
    ...[...expectedDirs].filter((d) => !actualDirs.has(d)).map((d) => `missing dist/${d}/`),
    ...[...actualDirs].filter((d) => !expectedDirs.has(d)).map((d) => `extra dist/${d}/`),
  ];
  if (dirDrift.length) {
    console.error(`build-dist: directory set in dist/ does not match runtime source: ${dirDrift.slice(0, 10).join(', ')}`);
    process.exit(1);
  }
  // lstat the dist side as well: a symlinked dist/index.html whose target
  // happens to byte-match must still fail (upload dereference hazard).
  for (const rel of actual) {
    const st = lstatSync(join(DIST, rel));
    if (st.isSymbolicLink() || !st.isFile()) {
      console.error(`build-dist: dist entry is not a regular file: dist/${rel}`);
      process.exit(1);
    }
  }
  if (actual.length !== expected.length || actual.some((f, i) => f !== expected[i])) {
    console.error('build-dist: file list in dist/ does not match runtime source');
    process.exit(1);
  }
  const drifted = [];
  for (const rel of expected) {
    const srcBuf = readFileSync(join(ROOT, rel));
    const dstBuf = readFileSync(join(DIST, rel));
    if (!srcBuf.equals(dstBuf)) drifted.push(rel);
  }
  if (drifted.length) {
    console.error(`build-dist: byte drift detected in ${drifted.length} file(s):`);
    for (const rel of drifted.slice(0, 10)) console.error(`  dist/${rel}`);
    if (drifted.length > 10) console.error(`  … and ${drifted.length - 10} more`);
    process.exit(1);
  }
  console.log(`build-dist: dist/ is up to date (${expected.length} files)`);
  process.exit(0);
}

// Refuse a symlinked dist/ before any recursive delete or Windows fallback
// cleanup can follow the link and erase/overwrite the target directory.
try {
  if (lstatSync(DIST).isSymbolicLink()) {
    throw new Error('build-dist: dist/ itself is a symlink — refusing to clean or rebuild');
  }
} catch (err) {
  if (err && err.code !== 'ENOENT') throw err;
}
try {
  rmSync(DIST, { recursive: true, force: true });
} catch (err) {
  // On Windows, an open directory handle (e.g. Explorer/terminal in dist/) locks
  // removing dist/ itself even when every entry inside it can be cleared cleanly.
  if ((err.code === 'EPERM' || err.code === 'EBUSY') && existsSync(DIST)) {
    if (lstatSync(DIST).isSymbolicLink()) {
      throw new Error('build-dist: dist/ itself is a symlink — refusing to clear target');
    }
    for (const name of readdirSync(DIST)) {
      rmSync(join(DIST, name), { recursive: true, force: true });
    }
  } else {
    throw err;
  }
}
mkdirSync(DIST, { recursive: true });

let copied = 0;
for (const dir of RUNTIME_DIRS) {
  const src = join(ROOT, dir);
  if (!existsSync(src) || !statSync(src).isDirectory()) {
    throw new Error(`Missing runtime directory: ${dir}`);
  }
  cpSync(src, join(DIST, dir), {
    recursive: true,
    filter: (s) => {
      if (lstatSync(s).isSymbolicLink()) return false; // assertNoUnshippableFiles already throws; belt-and-braces
      let isDir = false;
      try { isDir = statSync(s).isDirectory(); } catch { /* treat as file */ }
      if (s === src) return true;
      if (isDir) return isShippable(basename(s), true, false) && hasShippable(s);
      return isShippable(basename(s), false, false);
    },
  });
  copied += walkFiles(ROOT, dir).length;
}
for (const file of RUNTIME_FILES) {
  const src = join(ROOT, file);
  if (!existsSync(src)) throw new Error(`Missing runtime file: ${file}`);
  const st = lstatSync(src);
  if (st.isSymbolicLink() || !st.isFile()) throw new Error(`Runtime file is not a regular file: ${file}`);
  mkdirSync(dirname(join(DIST, file)), { recursive: true });
  cpSync(src, join(DIST, file));
  copied++;
}

console.log(`build-dist: wrote ${copied} production files to dist/`);
