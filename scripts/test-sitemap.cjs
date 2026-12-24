/**
 * Fixture tests for scripts/bump-sitemap.cjs (no dependencies).
 * Creates a throwaway Git repository, then verifies per-page dates, dirty-tree
 * fallback, staged-only changes, deleted dependencies and --check drift.
 *   node scripts/test-sitemap.cjs
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { PAGES, dependenciesFor } = require('./bump-sitemap.cjs');

const SCRIPT = path.resolve(__dirname, 'bump-sitemap.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'naab-sitemap-'));

function git(args, env = {}) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

function write(rel, text) {
  const fp = path.join(root, rel);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, text, 'utf8');
}

function run(args, today) {
  const r = spawnSync(process.execPath, [SCRIPT, `--root=${root}`, ...(today ? [`--today=${today}`] : []), ...args], { encoding: 'utf8' });
  return r;
}

function lastmods() {
  const xml = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const out = {};
  for (const block of xml.match(/<url>[\s\S]*?<\/url>/g) || []) {
    const loc = /<loc>([^<]+)<\/loc>/.exec(block)[1];
    const url = new URL(loc).pathname;
    out[url] = (/<lastmod>([^<]+)<\/lastmod>/.exec(block) || [])[1];
  }
  return out;
}

let pass = 0;
function ok(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`ok:   ${name}`);
  } else {
    console.error(`FAIL: ${name}${extra ? ` — ${extra}` : ''}`);
    process.exitCode = 1;
  }
}

try {
  // --- fixture: every mapped page + actual dependency, all committed 2030-01-01 ---
  for (const p of PAGES) {
    for (const dep of dependenciesFor(p)) {
      if (!fs.existsSync(path.join(root, dep))) write(dep, `/* ${dep} */\n`);
    }
  }
  for (const p of PAGES) write(p.file, `<title>${p.url}</title>\n`);
  for (const p of PAGES) if (p.tool) write(p.tool, `// ${p.tool}\n`);

  const sitemap = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
  for (const p of PAGES) {
    sitemap.push(`  <url>\n    <loc>https://naabtools.ir${p.url}</loc>\n    <lastmod>2030-01-01</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.5</priority>\n  </url>`);
  }
  sitemap.push('</urlset>');
  write('sitemap.xml', sitemap.join('\n') + '\n');

  git(['init', '-q']);
  git(['config', 'core.autocrlf', 'false']);
  git(['config', 'user.email', 'fixture@example.invalid']);
  git(['config', 'user.name', 'Fixture']);
  git(['add', '.']);
  git(['commit', '-q', '-m', 'base'], {
    GIT_AUTHOR_DATE: '2030-01-01T12:00:00Z',
    GIT_COMMITTER_DATE: '2030-01-01T12:00:00Z',
  });

  // A page-specific commit must move only that page's date.
  write('encoder/index.html', '<title>/encoder/ v2</title>\n');
  write('js/tools/encoder.js', '// encoder v2\n');
  git(['add', '.']);
  git(['commit', '-q', '-m', 'encoder update'], {
    GIT_AUTHOR_DATE: '2030-03-03T12:00:00Z',
    GIT_COMMITTER_DATE: '2030-03-03T12:00:00Z',
  });

  let r = run(['--check'], '2030-06-06');
  ok('--check detects a stale sitemap after a real commit', r.status === 1, `status=${r.status}`);
  r = run([], '2030-06-06');
  ok('generator exits 0', r.status === 0, r.stderr);
  let dates = lastmods();
  ok('page-specific change updates only that page', dates['/encoder/'] === '2030-03-03', JSON.stringify(dates['/encoder/']));
  ok('home keeps its last real change date', dates['/'] === '2030-01-01', JSON.stringify(dates['/']));
  ok('legal page keeps its last real change date', dates['/privacy/'] === '2030-01-01', JSON.stringify(dates['/privacy/']));
  ok('hash page tracks its own commit', dates['/hash/'] === '2030-01-01', JSON.stringify(dates['/hash/']));
  ok('every mapped page got a date', Object.keys(dates).length === PAGES.length, String(Object.keys(dates).length));

  // --check must be clean immediately after writing.
  r = run(['--check'], '2030-06-06');
  ok('--check passes on a current sitemap', r.status === 0, r.stderr);

  // Unstaged shared-CSS edit: every page depends on it -> today.
  fs.appendFileSync(path.join(root, 'css/style.css'), 'body{}\n');
  r = run([], '2030-06-07');
  dates = lastmods();
  ok('dirty shared CSS moves every page to today', ['/', '/encoder/', '/privacy/'].every((u) => dates[u] === '2030-06-07'), JSON.stringify(dates['/']));
  git(['checkout', '--', 'css/style.css']);

  // A changed global top-bar module is genuinely on every page.
  fs.appendFileSync(path.join(root, 'js/core/share.js'), '// share\n');
  r = run([], '2030-06-07');
  dates = lastmods();
  ok('dirty global share module moves every page to today', ['/', '/ts/', '/privacy/'].every((u) => dates[u] === '2030-06-07'), JSON.stringify(dates['/ts/']));
  git(['checkout', '--', 'js/core/share.js']);

  // Counters only affect pages that actually render a [data-count-for] widget.
  fs.appendFileSync(path.join(root, 'js/core/counters.js'), '// counters\n');
  r = run([], '2030-06-08');
  dates = lastmods();
  ok('dirty counters update counter pages', ['/encoder/', '/json/', '/contact/'].every((u) => dates[u] === '2030-06-08'), JSON.stringify(dates['/encoder/']));
  ok('dirty counters leave non-counter tools alone', ['/ts/', '/pwgen/', '/uuid/'].every((u) => dates[u] === '2030-01-01'), JSON.stringify(dates['/ts/']));
  ok('dirty counters leave legal pages alone', dates['/privacy/'] === '2030-01-01', JSON.stringify(dates['/privacy/']));
  git(['checkout', '--', 'js/core/counters.js']);

  // Shared validators load globally via utils.js, but only tools that call them
  // should get a new date.
  fs.appendFileSync(path.join(root, 'js/core/validators.js'), '// validators\n');
  r = run([], '2030-06-09');
  dates = lastmods();
  ok('dirty validators update revshell and ipdns', ['/revshell/', '/ipdns/'].every((u) => dates[u] === '2030-06-09'), JSON.stringify({ revshell: dates['/revshell/'], ipdns: dates['/ipdns/'] }));
  ok('dirty validators leave encoder alone', dates['/encoder/'] === '2030-03-03', JSON.stringify(dates['/encoder/']));
  ok('dirty validators leave legal pages alone', dates['/privacy/'] === '2030-01-01', JSON.stringify(dates['/privacy/']));
  git(['checkout', '--', 'js/core/validators.js']);

  // The Hash worker belongs to Hash only.
  write('js/workers/hash-worker.js', '// worker v2\n');
  git(['add', 'js/workers/hash-worker.js']);
  git(['commit', '-q', '-m', 'hash worker update'], {
    GIT_AUTHOR_DATE: '2030-04-04T12:00:00Z',
    GIT_COMMITTER_DATE: '2030-04-04T12:00:00Z',
  });
  r = run([], '2030-06-10');
  dates = lastmods();
  ok('hash worker change updates only hash', dates['/hash/'] === '2030-04-04' && dates['/encoder/'] === '2030-03-03' && dates['/privacy/'] === '2030-01-01', JSON.stringify({ hash: dates['/hash/'], encoder: dates['/encoder/'] }));

  // Staged-only tool change counts, even before it is committed.
  fs.appendFileSync(path.join(root, 'js/tools/encoder.js'), '// staged\n');
  git(['add', 'js/tools/encoder.js']);
  r = run([], '2030-06-11');
  dates = lastmods();
  ok('staged change moves the affected page', dates['/encoder/'] === '2030-06-11', JSON.stringify(dates['/encoder/']));
  ok('staged change leaves unrelated pages alone', dates['/hash/'] === '2030-04-04', JSON.stringify(dates['/hash/']));
  git(['reset', '-q', '--', 'js/tools/encoder.js']);
  git(['checkout', '--', 'js/tools/encoder.js']);

  // A deleted dependency is not silently ignored: affected page -> today.
  fs.unlinkSync(path.join(root, 'js/tools/encoder.js'));
  r = run([], '2030-06-12');
  dates = lastmods();
  ok('deleted tool dependency falls back to today', dates['/encoder/'] === '2030-06-12', JSON.stringify(dates['/encoder/']));
  ok('deleted dependency is reported', /dependency is (missing|deleted)/.test(r.stderr), r.stderr.slice(0, 200));
  git(['checkout', '--', 'js/tools/encoder.js']);

  // A missing page HTML is an error, not a guessed date.
  fs.unlinkSync(path.join(root, 'privacy/index.html'));
  r = run([], '2030-06-13');
  ok('missing page source fails closed', r.status === 1 && /page source is missing/.test(r.stderr), r.stderr.slice(0, 200));
  git(['checkout', '--', 'privacy/index.html']);

  // Non-UTC commit timestamps across midnight normalize to UTC YYYY-MM-DD
  // so local commits just after midnight never drift ahead of UTC/CI.
  write('privacy/index.html', '<title>/privacy/ tz</title>\n');
  git(['add', 'privacy/index.html']);
  git(['commit', '-q', '-m', 'privacy midnight tz update'], {
    GIT_AUTHOR_DATE: '2030-05-02T00:30:00+03:30',
    GIT_COMMITTER_DATE: '2030-05-02T00:30:00+03:30',
  });
  r = run([], '2030-06-14');
  dates = lastmods();
  ok('cross-midnight offset commit date normalizes to UTC', dates['/privacy/'] === '2030-05-01', JSON.stringify(dates['/privacy/']));

  // A foreign-host loc with a familiar pathname must be rejected, not
  // inherit the mapped page's lastmod.
  const goodXml = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  write('sitemap.xml', goodXml.replace('https://naabtools.ir/hash/', 'https://evil.example/hash/'));
  r = run([], '2030-06-15');
  ok('foreign-host loc is rejected', r.status === 1 && /canonical origin/.test(r.stderr), r.stderr.slice(0, 200));
  write('sitemap.xml', goodXml);
} finally {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(`\n${pass} passed${process.exitCode ? ', failures above' : ''}`);
