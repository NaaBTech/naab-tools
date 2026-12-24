/**
 * NaaB Tools — sitemap lastmod generator (Node, no dependencies).
 *
 * Assigns each <lastmod> from the latest Git change to that page's actual
 * sources instead of stamping every URL with today's date:
 *
 *   page HTML + the page's tool module + the shared app shell (CSS, app.js,
 *   core modules) + the hash worker for the Hash tool.
 *
 * Dependency dates are the committer dates in UTC (`git log -1 --format=%cI`
 * converted to UTC `YYYY-MM-DD`, matching `todayUtc()` and `validate.py`).
 * An uncommitted, staged or untracked dependency is not yet in any commit, so
 * it deterministically falls back to today's UTC date (override with
 * --today=YYYY-MM-DD for tests/reproducible runs). Deleted page HTML is an
 * error; other deleted dependencies also fall back to today.
 *
 * Usage:
 *   node scripts/bump-sitemap.cjs                 # write sitemap.xml
 *   node scripts/bump-sitemap.cjs --dry-run       # report, write nothing
 *   node scripts/bump-sitemap.cjs --check         # exit 1 if sitemap is out of date
 *   node scripts/bump-sitemap.cjs --root=DIR --today=YYYY-MM-DD
 *
 * Exit: 0 current/written, 1 error or --check found drift.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Genuinely global shell: every page loads these modules from app.js, and a
// change can alter layout, theme, navigation or top-bar behaviour everywhere.
const SHARED = [
  'css/style.css',
  'js/app.js',
  'js/core/init.js',
  'js/core/theme.js',
  'js/core/search.js',
  'js/core/navigation.js',
  'js/core/share.js',
  'js/core/pwa.js',
  'js/core/pins.js',
  'js/core/toolnav.js',
  'js/core/utils.js',
];

// These modules are imported globally, but their behaviour is limited to the
// pages that render the matching widgets. Mapping them per page keeps a
// counters or validator tweak from rewriting all 22 lastmod values.
const COUNTER_PAGES = new Set([
  '/encoder/', '/hash/', '/aes/', '/dork/', '/jwt/',
  '/json/', '/regex/', '/diff/', '/codeshot/', '/contact/',
]);
const VALIDATOR_PAGES = new Set(['/revshell/', '/ipdns/']);

// Explicit URL -> source mapping. Keep in sync with sitemap.xml and the
// repository layout; the generator refuses unknown or missing pages so a new
// route cannot silently inherit an unrelated date.
const PAGES = [
  { url: '/', file: 'index.html' },
  { url: '/encoder/', file: 'encoder/index.html', tool: 'js/tools/encoder.js' },
  { url: '/hash/', file: 'hash/index.html', tool: 'js/tools/hash.js', extra: ['js/workers/hash-worker.js'] },
  { url: '/aes/', file: 'aes/index.html', tool: 'js/tools/aes.js', extra: ['js/workers/aes-worker.js'] },
  { url: '/revshell/', file: 'revshell/index.html', tool: 'js/tools/revshell.js' },
  { url: '/dork/', file: 'dork/index.html', tool: 'js/tools/dork.js' },
  { url: '/jwt/', file: 'jwt/index.html', tool: 'js/tools/jwt.js' },
  { url: '/ipdns/', file: 'ipdns/index.html', tool: 'js/tools/ipdns.js' },
  { url: '/cidr/', file: 'cidr/index.html', tool: 'js/tools/cidr.js' },
  { url: '/json/', file: 'json/index.html', tool: 'js/tools/json.js' },
  { url: '/ts/', file: 'ts/index.html', tool: 'js/tools/ts.js' },
  { url: '/pwgen/', file: 'pwgen/index.html', tool: 'js/tools/pwgen.js' },
  { url: '/uuid/', file: 'uuid/index.html', tool: 'js/tools/uuid.js' },
  { url: '/regex/', file: 'regex/index.html', tool: 'js/tools/regex.js', extra: ['js/workers/regex-worker.js'] },
  { url: '/diff/', file: 'diff/index.html', tool: 'js/tools/diff.js' },
  { url: '/codeshot/', file: 'codeshot/index.html', tool: 'js/tools/codeshot.js' },
  { url: '/crontab/', file: 'crontab/index.html', tool: 'js/tools/crontab.js' },
  { url: '/chmod/', file: 'chmod/index.html', tool: 'js/tools/chmod.js' },
  { url: '/privacy/', file: 'privacy/index.html' },
  { url: '/terms/', file: 'terms/index.html' },
  { url: '/contact/', file: 'contact/index.html', tool: 'js/tools/contact.js' },
  { url: '/disclaimer/', file: 'disclaimer/index.html' },
];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function assertIsoDate(value, label) {
  if (!ISO_DATE.test(value)) throw new Error(`invalid ${label || 'date'}: ${value}`);
  const d = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new Error(`invalid calendar ${label || 'date'}: ${value}`);
  }
  return value;
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

/** Paths with staged, unstaged, untracked or rename state (both sides). */
function collectDirty(root) {
  const raw = git(root, ['status', '--porcelain=v1', '-z']);
  const dirty = new Set();
  const parts = raw.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i];
    if (!line) continue;
    const xy = line.slice(0, 2);
    const p = line.slice(3);
    if (!p) continue;
    dirty.add(p);
    // Rename/copy entries carry the source path as the next NUL token; keep
    // both sides so moving a dependency away from its mapped path is dirty.
    if (xy[0] === 'R' || xy[0] === 'C') {
      const orig = parts[++i];
      if (orig) dirty.add(orig);
    }
  }
  return dirty;
}

function latestCommitDate(root, rel) {
  const out = git(root, ['log', '-1', '--format=%cI', '--', rel]).trim();
  if (!out) return null;
  const iso = out.split(/\r?\n/)[0].trim();
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) throw new Error(`invalid git date for ${rel}: ${iso}`);
  return assertIsoDate(parsed.toISOString().slice(0, 10), `git date for ${rel}`);
}

function dependenciesFor(page) {
  const local = [];
  if (page.tool) local.push(page.tool);
  local.push(...(page.extra || []));
  if (COUNTER_PAGES.has(page.url)) local.push('js/core/counters.js');
  if (VALIDATOR_PAGES.has(page.url)) local.push('js/core/validators.js');
  return [...new Set([page.file, ...local, ...SHARED])];
}

function buildLastmods({ root, today = todayUtc() }) {
  assertIsoDate(today, '--today');
  const dirty = collectDirty(root);
  const dateCache = new Map();
  const warnings = [];

  const entries = PAGES.map((page) => {
    if (!fs.existsSync(path.join(root, page.file))) {
      throw new Error(`${page.url}: page source is missing (${page.file})`);
    }
    const deps = dependenciesFor(page);
    let latest = '';
    const sources = [];
    for (const dep of deps) {
      let date;
      if (dirty.has(dep)) {
        if (!fs.existsSync(path.join(root, dep))) warnings.push(`${page.url}: dependency is deleted, using today (${dep})`);
        date = today;
      } else if (!fs.existsSync(path.join(root, dep))) {
        warnings.push(`${page.url}: dependency is missing, using today (${dep})`);
        date = today;
      } else {
        if (!dateCache.has(dep)) dateCache.set(dep, latestCommitDate(root, dep));
        date = dateCache.get(dep) || today;
        if (!dateCache.get(dep)) warnings.push(`${page.url}: no Git history for ${dep}, using today`);
      }
      sources.push({ path: dep, date });
      if (date > latest) latest = date;
    }
    return { ...page, date: assertIsoDate(latest || today, `lastmod for ${page.url}`), sources };
  });
  return { entries, warnings };
}

/** Rewrite only <lastmod> values, leaving all other XML bytes untouched. */
function applyLastmods(xml, entries) {
  const byUrl = new Map(entries.map((e) => [e.url, e]));
  const seen = new Set();
  let updated = 0;
  let blocks = 0;

  const out = xml.replace(/<url>([\s\S]*?)<\/url>/g, (block, inner) => {
    const loc = /<loc>([^<]+)<\/loc>/.exec(inner);
    if (!loc) throw new Error('sitemap <url> block has no <loc>');
    blocks++;
    const locUrl = loc[1].trim();
    // Assert the loc ORIGIN, not just its path: a foreign-host loc with a
    // familiar pathname (https://evil.example/hash/) previously inherited
    // the mapped page's lastmod and shipped in the sitemap.
    let parsed;
    try { parsed = new URL(locUrl); } catch { throw new Error(`sitemap <loc> is not an absolute URL: ${locUrl}`); }
    if (parsed.origin !== 'https://naabtools.ir' || parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error(`sitemap <loc> is not on the canonical origin https://naabtools.ir: ${locUrl}`);
    }
    const url = parsed.pathname;
    const entry = byUrl.get(url);
    if (!entry) throw new Error(`sitemap URL has no source mapping: ${locUrl}`);
    if (seen.has(url)) throw new Error(`duplicate sitemap URL: ${locUrl}`);
    seen.add(url);
    if (/<lastmod>[^<]*<\/lastmod>/.test(inner)) {
      const next = inner.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${entry.date}</lastmod>`);
      if (next !== inner) updated++;
      return `<url>${next}</url>`;
    }
    // Tolerate a sitemap entry that predates this generator: insert after loc
    // using the indentation of the loc line.
    updated++;
    const indent = /(^|\n)([ \t]*)<loc>/.exec(inner);
    const pad = indent ? indent[2] + '  ' : '    ';
    const next = inner.replace(/(<loc>[^<]+<\/loc>)/, `$1\n${pad}<lastmod>${entry.date}</lastmod>`);
    return `<url>${next}</url>`;
  });

  for (const entry of entries) {
    if (!seen.has(entry.url)) throw new Error(`sitemap is missing mapped URL: ${entry.url}`);
  }
  if (blocks !== entries.length) {
    throw new Error(`sitemap contains ${blocks} <url> blocks for ${entries.length} mapped pages`);
  }
  return out;
}

function parseArgs(argv) {
  const opts = { root: path.join(__dirname, '..'), today: process.env.SITEMAP_TODAY || todayUtc(), dryRun: false, check: false };
  for (const arg of argv) {
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--check') opts.check = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg.startsWith('--root=')) opts.root = path.resolve(arg.slice(7));
    else if (arg === '--root') throw new Error('use --root=DIR (a value keeps argument parsing unambiguous)');
    else if (arg.startsWith('--today=')) opts.today = arg.slice(8);
    else throw new Error(`unknown argument: ${arg}`);
  }
  return opts;
}

function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log('usage: node scripts/bump-sitemap.cjs [--dry-run] [--check] [--root=DIR] [--today=YYYY-MM-DD]');
    return 0;
  }
  const sitemapPath = path.join(opts.root, 'sitemap.xml');
  const xml = fs.readFileSync(sitemapPath, 'utf8');
  const { entries, warnings } = buildLastmods(opts);
  for (const w of warnings) console.warn(`warn: ${w}`);

  const next = applyLastmods(xml, entries);
  const changed = next !== xml;
  for (const e of entries) console.log(`${e.date}  ${e.url}`);

  if (opts.check) {
    if (changed) {
      console.error(`\nsitemap.xml lastmod values are stale (${entries.length} mapped pages). Run: node scripts/bump-sitemap.cjs`);
      return 1;
    }
    console.log(`\nsitemap.xml lastmod values are current (${entries.length} pages)`);
    return 0;
  }
  if (opts.dryRun) {
    console.log(changed ? '\n(dry run) sitemap.xml would change' : '\n(dry run) sitemap.xml is current');
    return 0;
  }
  if (changed) {
    fs.writeFileSync(sitemapPath, next, 'utf8');
    console.log(`\nwrote ${entries.length} lastmod entries to sitemap.xml`);
  } else {
    console.log(`\nsitemap.xml already current (${entries.length} pages)`);
  }
  return 0;
}

module.exports = {
  PAGES,
  SHARED,
  COUNTER_PAGES,
  VALIDATOR_PAGES,
  buildLastmods,
  applyLastmods,
  dependenciesFor,
  collectDirty,
  latestCommitDate,
  todayUtc,
  assertIsoDate,
};

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`bump-sitemap: ${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  }
}
