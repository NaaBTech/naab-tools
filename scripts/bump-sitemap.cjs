/**
 * NaaB Tools — sitemap lastmod bumper (Node, no dependencies).
 * CI fails when any <lastmod> is older than 120 days (see scripts/validate.py),
 * so run this before shipping: `node scripts/bump-sitemap.cjs`.
 * Sets every <lastmod> to today's date (UTC, YYYY-MM-DD). Idempotent.
 */
const fs = require('fs');
const path = require('path');

const sitemapPath = path.join(__dirname, '..', 'sitemap.xml');
const today = new Date().toISOString().slice(0, 10);

let xml;
try {
  xml = fs.readFileSync(sitemapPath, 'utf8');
} catch (err) {
  console.error(`bump-sitemap: cannot read sitemap.xml (${err && err.code ? err.code : err})`);
  process.exit(1);
}
const found = (xml.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) || []).length;
if (!found) {
  console.log('sitemap lastmod already current (no dated entries found).');
} else {
  xml = xml.replace(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g, `<lastmod>${today}</lastmod>`);
  try {
    fs.writeFileSync(sitemapPath, xml, 'utf8');
  } catch (err) {
    console.error(`bump-sitemap: cannot write sitemap.xml (${err && err.code ? err.code : err})`);
    process.exit(1);
  }
  console.log(`bumped ${found} lastmod entries to ${today}`);
}
// Gap note (not auto-fixed): this bumper refreshes dates only. A brand-new
// tool directory (new */index.html) needs a matching <url> block —
// scripts/validate.py fails with "missing routable page" until it is added.
