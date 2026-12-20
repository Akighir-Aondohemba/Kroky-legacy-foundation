const express = require('express');
const path = require('node:path');
const db = require('./db');
const pay = require('./payments');
const { config, loadSession, layout, pageHead } = require('./lib');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

// Paystack webhook needs the raw body to check its signature, so it is registered before the body parsers.
app.post('/webhooks/paystack', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  try { res.sendStatus(pay.handleWebhook(req.body, req.get('x-paystack-signature')) ? 200 : 401); }
  catch (e) { console.error('[webhook]', e.message); res.sendStatus(400); }
});

app.use(express.urlencoded({ extended: false, limit: '200kb' }));

// Cookies (tiny parser, so no extra dependency)
app.use((req, res, next) => {
  req.cookies = Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0])
    .map(([k, ...v]) => { try { return [k, decodeURIComponent(v.join('='))]; } catch { return [k, '']; } }));
  next();
});

// Security headers
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (config.baseUrl.startsWith('https')) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// Block cross-site form posts (sessions also use SameSite=Lax cookies)
app.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  const origin = req.get('origin') || req.get('referer');
  if (!origin) return next();
  try { if (new URL(origin).host === req.get('host')) return next(); } catch {}
  res.status(403).send('Forbidden');
});

app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));
app.use('/media', express.static(path.join(DATA_DIR, 'media'), { maxAge: '30d' }));

app.use((req, res, next) => {
  loadSession(req);
  req.lang = ['pcm', 'ijo'].includes(req.cookies.lang) ? req.cookies.lang : 'en';
  if (req.cookies.flash) { try { req.flash = JSON.parse(req.cookies.flash); } catch {} res.clearCookie('flash'); }
  next();
});

app.use('/account', require('./account'));
app.use('/admin', require('./admin'));
app.use('/', require('./public'));

app.get('/sitemap.xml', (req, res) => {
  const urls = ['/', '/about', '/legacy', '/programmes', '/scholarships', '/donate', '/sponsor', '/stories', '/events', '/impact', '/transparency', '/get-involved', '/contact', '/alerts',
    ...db.prepare('SELECT slug FROM posts WHERE published=1').all().map((p) => '/stories/' + p.slug),
    ...db.prepare('SELECT slug FROM campaigns WHERE active=1').all().map((c) => '/campaigns/' + c.slug)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${config.baseUrl}${u}</loc></url>`).join('')}</urlset>`);
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /account\nSitemap: ${config.baseUrl}/sitemap.xml\n`));

app.use((req, res) => res.status(404).send(layout(req, { title: 'Page not found', body: `${pageHead('404', 'We couldn\'t find that page.')}<section style="padding-top:1rem"><div class="wrap center"><a class="btn btn-dark" href="/">Back home</a></div></section>` })));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send(layout(req, { title: 'Error', body: `${pageHead('Error', 'Something went wrong.', 'Please try again. If it keeps happening, contact us on WhatsApp.')}` }));
});

// Clear expired sessions daily
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()), 864e5).unref();

module.exports = app;
if (require.main === module) app.listen(config.port, () => console.log(`Foundation site running at ${config.baseUrl} (payments: ${pay.live() ? 'LIVE' : 'demo'})`));
