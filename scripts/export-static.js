// Builds a static copy of the public website for GitHub Pages (no server needed).
// Usage: npm run export            -> writes ./dist
//   BASE_PATH  path the site is served under (default /Kroky-legacy-foundation)
//   SITE_URL   full public URL (default https://akighir-aondohemba.github.io/Kroky-legacy-foundation)
// Forms on the static site open WhatsApp or email with the details filled in.
// Content (stories, events, campaigns) comes from the database: run the full app,
// edit content in /admin, then point DATA_DIR at that data folder before exporting.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = (process.env.BASE_PATH ?? '/Kroky-legacy-foundation').replace(/\/$/, '');
const SITE = process.env.SITE_URL || 'https://akighir-aondohemba.github.io/Kroky-legacy-foundation';
const OUT = path.resolve(process.env.OUT_DIR || path.join(__dirname, '..', 'dist'));

process.env.STATIC_EXPORT = '1';
process.env.BASE_URL = SITE;
process.env.ADMIN_PASSWORD ||= require('node:crypto').randomBytes(12).toString('hex'); // unused; silences the warning
process.env.DATA_DIR ||= fs.mkdtempSync(path.join(os.tmpdir(), 'oelf-export-'));

const app = require('../src/server');
const db = require('../src/db');

const rewrite = (html) => html
  .replace(/(href|src|action)="\/(?!\/)/g, `$1="${BASE}/`)
  .replace(/url\((['"]?)\/(?!\/)/g, `url($1${BASE}/`);

const fileFor = (u) => (u.endsWith('.ics') || u.endsWith('.xml') || u.endsWith('.txt') ? u : path.posix.join(u, 'index.html'));

(async () => {
  const server = app.listen(0);
  const port = server.address().port;
  const get = async (u) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { redirect: 'manual' }); return { status: r.status, body: await r.text() }; };

  const pages = ['/', '/about', '/legacy', '/programmes', '/scholarships', '/donate', '/sponsor', '/stories', '/events', '/impact',
    '/transparency', '/get-involved', '/contact', '/alerts', '/privacy', '/safeguarding', '/sitemap.xml',
    ...db.prepare('SELECT slug FROM posts WHERE published=1').all().map((p) => '/stories/' + p.slug),
    ...db.prepare('SELECT slug FROM campaigns WHERE active=1').all().map((c) => '/campaigns/' + c.slug),
    ...db.prepare('SELECT id FROM events').all().map((e) => `/events/${e.id}.ics`)];

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(path.join(__dirname, '..', 'public'), OUT, { recursive: true });
  const media = path.join(process.env.DATA_DIR, 'media');
  if (fs.existsSync(media)) fs.cpSync(media, path.join(OUT, 'media'), { recursive: true });

  for (const u of pages) {
    const r = await get(u);
    if (r.status !== 200) throw new Error(`${u} returned ${r.status}`);
    const f = path.join(OUT, fileFor(u));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, u.endsWith('.html') || f.endsWith('.html') ? rewrite(r.body) : r.body);
  }
  fs.writeFileSync(path.join(OUT, '404.html'), rewrite((await get('/__not-found__')).body));
  fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nSitemap: ${SITE}/sitemap.xml\n`);
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  server.close();
  console.log(`Exported ${pages.length} pages to ${OUT} (base path "${BASE || '/'}")`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
