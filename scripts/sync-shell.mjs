#!/usr/bin/env node
/**
 * NaaB Tools — Shared shell synchronizer (zero dependencies).
 * Keeps <header class="topbar">, <aside class="sidebar" id="sidebar">, and
 * <footer> identical across 404.html and all subpages using index.html as the
 * canonical source, adjusting relative path prefixes and sidebar active state.
 *
 * Usage:
 *   node scripts/sync-shell.mjs --check   # exit 1 on drift
 *   node scripts/sync-shell.mjs --write   # sync drifted files (preserving EOL)
 */
import { readFileSync, writeFileSync, readdirSync, statSync, lstatSync, renameSync, rmSync, chmodSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
// Reject unknown flags: a typo like --writ previously fell through to
// check mode, so the operator believed pages were synced when nothing
// was written. --check and --write together are contradictory.
for (const a of argv) {
  if (a !== '--check' && a !== '--write') {
    console.error(`sync-shell: unknown flag "${a}" (known: --check --write)`);
    process.exit(2);
  }
}
if (argv.includes('--check') && argv.includes('--write')) {
  console.error('sync-shell: --check and --write are mutually exclusive');
  process.exit(2);
}
const args = new Set(argv);
const mode = args.has('--write') ? 'write' : 'check';

const TOOL_TABS = new Set([
  'encoder', 'hash', 'aes', 'revshell', 'dork', 'jwt', 'pwgen',
  'ipdns', 'cidr', 'ts', 'regex', 'diff', 'codeshot', 'uuid',
  'json', 'crontab', 'chmod'
]);

const SKIP_DIRS = new Set(['.git', '.github', '.freebuff', 'assets', 'css', 'dist', 'docs', 'js', 'LEGAL', 'scripts', '.well-known']);

// Exactly one header/aside/footer per page: extract/replace operate on the
// FIRST block, so a duplicated shell block would drift forever while
// --check stayed green.
function assertSingleShell(file, html) {
  // Shell blocks specifically (dork/index.html legitimately carries a
  // second content <aside class="dork-sidebar">): one topbar header, one
  // sidebar aside, one footer.
  const shell = [
    ['header.topbar', /<header\b[^>]*\bclass="(?:[^"]*\s)?topbar(?:\s[^"]*)?"[^>]*>/gi, /<\/header(?=[\s>])/gi],
    ['aside.sidebar#sidebar', /<aside\b[^>]*\bclass="(?:[^"]*\s)?sidebar(?:\s[^"]*)?"[^>]*>/gi, null],
    ['footer', /<footer(?=[\s>/])/gi, /<\/footer(?=[\s>])/gi],
  ];
  for (const [label, openRe, closeRe] of shell) {
    const opens = (html.match(openRe) || []).length;
    if (opens !== 1) {
      throw new Error(`${file}: expected exactly one ${label} shell block, found ${opens}`);
    }
    if (closeRe) {
      const closes = (html.match(closeRe) || []).length;
      if (closes !== 1) {
        throw new Error(`${file}: expected exactly one closing tag for ${label}, found ${closes}`);
      }
    }
  }
}

function extractBlock(html, openRe, closeTag) {
  const m = openRe.exec(html);
  if (!m) throw new Error(`Missing opening block ${openRe}`);
  const start = m.index;
  const endIdx = html.indexOf(closeTag, start);
  if (endIdx < 0) throw new Error(`Missing closing tag ${closeTag}`);
  return html.slice(start, endIdx + closeTag.length);
}

function replaceBlock(html, openRe, closeTag, nextBlock) {
  const m = openRe.exec(html);
  if (!m) throw new Error(`Target missing opening block ${openRe}`);
  const start = m.index;
  const endIdx = html.indexOf(closeTag, start);
  if (endIdx < 0) throw new Error(`Target missing closing tag ${closeTag}`);
  return html.slice(0, start) + nextBlock + html.slice(endIdx + closeTag.length);
}

function rewriteRelativeUrls(block, prefix) {
  let out = block
    .replace(/href="\.\/"/g, `href="${prefix}"`)
    .replace(/src="(?!https?:|\/)([^"]+)"/g, `src="${prefix}$1"`)
    .replace(/href="(?!https?:|\/|#|\.\.\/)([a-z0-9-]+\/)"/g, `href="${prefix}$1"`);
  return out;
}

function adaptSidebar(baseSidebar, prefix, activeTab) {
  let out = baseSidebar
    .replace('<div class="cat has-active" data-cat="overview">', '<div class="cat" data-cat="overview">')
    .replace(' href="./" class="active" id="sidebarHome" data-tab="home" aria-current="page"', ' href="./" id="sidebarHome" data-tab="home"');
  out = rewriteRelativeUrls(out, prefix);
  if (activeTab) {
    const escaped = activeTab.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const linkRe = new RegExp(`<a (href="[^"]+") data-tab="${escaped}">`);
    if (!linkRe.test(out)) {
      throw new Error(`Active tab "${activeTab}" not found in canonical sidebar`);
    }
    out = out.replace(linkRe, `<a $1 class="active" data-tab="${activeTab}" aria-current="page">`);
    const parts = out.split('<div class="cat"');
    out = parts.map((seg, idx) => {
      if (idx === 0) return seg;
      if (seg.includes(`data-tab="${activeTab}"`)) return '<div class="cat has-active"' + seg;
      return '<div class="cat"' + seg;
    }).join('');
  }
  return out;
}

// A symlinked page (or page directory) must never be read as canonical
// shell or written through: --write would rewrite the link target,
// wherever it lives. Refuse loudly instead of following it.
function assertNotSymlink(fullPath, label) {
  let st;
  try {
    st = lstatSync(fullPath);
  } catch {
    return; // missing target: the read below reports it precisely
  }
  if (st.isSymbolicLink()) {
    throw new Error(`${label} is a symlink — refusing to sync through it`);
  }
}

function collectTargets() {
  const targets = [{ file: '404.html', prefix: '/', activeTab: null }];
  for (const name of readdirSync(ROOT).sort()) {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
    const p = join(ROOT, name);
    if (lstatSync(p).isSymbolicLink()) {
      throw new Error(`${name}/ is a symlink — refusing to sync through it`);
    }
    if (!statSync(p).isDirectory()) continue;
    const htmlPath = join(p, 'index.html');
    try {
      statSync(htmlPath);
      targets.push({
        file: `${name}/index.html`,
        prefix: '../',
        activeTab: TOOL_TABS.has(name) ? name : null
      });
    } catch { /* ignore non-page dir */ }
  }
  return targets;
}

assertNotSymlink(join(ROOT, 'index.html'), 'index.html');
const indexRaw = readFileSync(join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
assertSingleShell('index.html', indexRaw);
const canonHeader = extractBlock(indexRaw, /<header class="topbar">/, '</header>');
const canonSidebar = extractBlock(indexRaw, /<aside class="sidebar" id="sidebar">/, '</aside>');
const canonFooter = extractBlock(indexRaw, /<footer>/, '</footer>');

const targets = collectTargets();
const drifted = [];
let updated = 0;

for (const { file, prefix, activeTab } of targets) {
  const fullPath = join(ROOT, file);
  assertNotSymlink(fullPath, file);
  const raw = readFileSync(fullPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const norm = raw.replace(/\r\n/g, '\n');
  assertSingleShell(file, norm);

  const expectedHeader = rewriteRelativeUrls(canonHeader, prefix);
  const expectedSidebar = adaptSidebar(canonSidebar, prefix, activeTab);
  const expectedFooter = rewriteRelativeUrls(canonFooter, prefix);

  let next = replaceBlock(norm, /<header class="topbar">/, '</header>', expectedHeader);
  next = replaceBlock(next, /<aside class="sidebar" id="sidebar">/, '</aside>', expectedSidebar);
  next = replaceBlock(next, /<footer>/, '</footer>', expectedFooter);

  if (next !== norm) {
    drifted.push(file);
    if (mode === 'write') {
      // Temp file + rename in the same directory: a crash mid-write
      // never leaves a truncated page, and rename replaces the page
      // itself rather than writing through any link swapped in since
      // the lstat check above. Mode is carried over explicitly.
      const tmpPath = join(dirname(fullPath),
        `.sync-shell-${process.pid}-${Math.random().toString(36).slice(2)}.tmp`);
      try {
        writeFileSync(tmpPath, eol === '\r\n' ? next.replace(/\n/g, '\r\n') : next, 'utf8');
        try { chmodSync(tmpPath, statSync(fullPath).mode); } catch { /* mode is best-effort */ }
        assertNotSymlink(fullPath, file);
        renameSync(tmpPath, fullPath);
      } catch (e) {
        try { rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
        throw e;
      }
      updated++;
    }
  }
}

if (drifted.length === 0) {
  console.log(`sync-shell: all ${targets.length} pages match index.html`);
  process.exit(0);
}

if (mode === 'write') {
  console.log(`sync-shell: synced ${updated} file(s): ${drifted.join(', ')}`);
  process.exit(0);
}

console.error(`sync-shell: ${drifted.length} drifted file(s): ${drifted.join(', ')}`);
console.error('Run "node scripts/sync-shell.mjs --write" to sync shared header/sidebar/footer.');
process.exit(1);
