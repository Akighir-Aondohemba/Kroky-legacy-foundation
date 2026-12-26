const crypto = require('node:crypto');
const fsys = require('node:fs');
const pathm = require('node:path');

// Version stamp for CSS/JS links, so browsers fetch new styles after every update
// instead of using an old cached copy.
const ASSET_V = (() => {
  const h = crypto.createHash('sha1');
  for (const f of ['css/site.css', 'css/app.css', 'css/print.css', 'js/app.js']) {
    try { h.update(fsys.readFileSync(pathm.join(__dirname, '..', 'public', f))); } catch {}
  }
  return h.digest('hex').slice(0, 10);
})();
const asset = (p) => `${p}?v=${ASSET_V}`;
const db = require('./db');
const features = require('./features');

// ---------------- Configuration (set these as environment variables when deploying) ----------------
const config = {
  port: Number(process.env.PORT) || 3000,
  baseUrl: (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  orgName: 'Mr Ororowa Ebiowe Legacy Foundation',
  email: process.env.CONTACT_EMAIL || 'kurobiowe@gmail.com',
  phone: process.env.CONTACT_PHONE || '+2348034124669',
  address: 'No. 1, Engr. Kroky Biowe Street, Opposite NAF Base Gate, Off Opolo–Elebele Road, Yenagoa, Bayelsa State, Nigeria',
  bankName: process.env.BANK_NAME || '',
  bankAccount: process.env.BANK_ACCOUNT || '',
  paystackSecret: process.env.PAYSTACK_SECRET_KEY || '',
  stripeLink: process.env.STRIPE_PAYMENT_LINK || '',       // optional: international donors
  paypalLink: process.env.PAYPAL_DONATE_LINK || '',        // optional: international donors
  whatsappChannel: process.env.WHATSAPP_CHANNEL_URL || '',
  plausibleDomain: process.env.PLAUSIBLE_DOMAIN || '',
  gaId: process.env.GA_MEASUREMENT_ID || '',
  // Set by the GitHub Pages export: no server, so forms hand off to WhatsApp or email.
  staticMode: process.env.STATIC_EXPORT === '1',
  social: {
    facebook: process.env.FACEBOOK_URL || '', instagram: process.env.INSTAGRAM_URL || '',
    x: process.env.X_URL || '', youtube: process.env.YOUTUBE_URL || '',
  },
};
let adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  adminPassword = crypto.randomBytes(9).toString('base64url');
  console.warn(`\n[admin] ADMIN_PASSWORD not set. Temporary admin password for this run: ${adminPassword}\n`);
}
config.adminPassword = adminPassword;

// ---------------- Helpers ----------------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const paras = (t) => String(t || '').split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
const fmtDate = (d, opts = { day: 'numeric', month: 'long', year: 'numeric' }) => {
  const x = new Date(String(d).replace(' ', 'T'));
  return isNaN(x) ? esc(d) : x.toLocaleDateString('en-GB', opts);
};
const slugify = (t) => String(t).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 70) || 'item';
const code = (n = 8) => crypto.randomBytes(n).toString('base64url').replace(/[-_]/g, '').toUpperCase().slice(0, n);
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const clip = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));

// ---------------- Passwords & sessions ----------------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex'), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const SESSION_DAYS = 14;
function startSession(res, kind, userId = null) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token,user_id,kind,expires) VALUES (?,?,?,?)').run(token, userId, kind, Date.now() + SESSION_DAYS * 864e5);
  res.cookie(kind === 'admin' ? 'asid' : 'sid', token, {
    httpOnly: true, sameSite: 'lax', secure: config.baseUrl.startsWith('https'), maxAge: SESSION_DAYS * 864e5,
  });
}
function endSession(req, res, kind) {
  const name = kind === 'admin' ? 'asid' : 'sid';
  const t = req.cookies[name];
  if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(t);
  res.clearCookie(name);
}
function loadSession(req) {
  const now = Date.now();
  const s = req.cookies.sid && db.prepare("SELECT * FROM sessions WHERE token=? AND kind='user' AND expires>?").get(req.cookies.sid, now);
  req.user = s ? db.prepare('SELECT id,name,email,phone FROM users WHERE id=?').get(s.user_id) : null;
  const a = req.cookies.asid && db.prepare("SELECT 1 FROM sessions WHERE token=? AND kind='admin' AND expires>?").get(req.cookies.asid, now);
  req.isAdmin = !!a;
}

// Flash messages via a short-lived cookie
function flash(res, msg, type = 'ok') { res.cookie('flash', JSON.stringify({ msg, type }), { maxAge: 15000, sameSite: 'lax', httpOnly: true }); }

// ---------------- Language (English / Nigerian Pidgin) ----------------
// Pidgin strings should be reviewed by a native speaker before launch.
const T = {
  en: {
    nav_story: 'Our Story', nav_programmes: 'Programmes', nav_scholarships: 'Scholarships', nav_stories: 'Stories',
    nav_events: 'Events', nav_impact: 'Impact', nav_transparency: 'Transparency', nav_involved: 'Get Involved',
    nav_contact: 'Contact', donate: 'Donate', donate_short: 'Donate', apply: 'Apply', account: 'My account', signin: 'Sign in',
    hero_title: 'Carrying a name forward by <em>lifting</em> the next generation.',
    hero_sub: 'We give educational and humanitarian support to the less privileged: scholarships and learning materials for deserving students, health enlightenment, relief for flood-affected families and mentorship for young people.',
    cta_support: 'Support a student', cta_apply: 'Apply for a scholarship',
    appeal: 'Flood season is here. Help riverine families in Bayelsa with relief supplies.', appeal_cta: 'Give to the Flood Relief Fund →',
    news_title: 'Get stories of impact in your inbox.', subscribe: 'Subscribe',
    greeting: 'Welcome', h_story: 'A family\'s gratitude, turned into opportunity.', h_programmes: 'Five programmes, one purpose.',
    h_trust: 'How your gift travels.', h_stories: 'News from the Foundation.', h_events: 'Join us at our next events.',
    h_involved: 'There\'s a place for you here.', h_legacy: 'Memories of Mr Ororowa Ebiowe.', h_donate: 'Your gift keeps a child in school.',
    h_alerts: 'Get flood alerts and relief updates on WhatsApp.', alerts_cta: 'Get WhatsApp alerts',
    footer_tag: 'A not-for-profit, non-political organisation providing educational and humanitarian support to the less privileged.',
  },
  pcm: {
    nav_story: 'Our Story', nav_programmes: 'Wetin We Dey Do', nav_scholarships: 'Scholarship', nav_stories: 'Gist',
    nav_events: 'Events', nav_impact: 'Impact', nav_transparency: 'How We Dey Use Money', nav_involved: 'Join Us',
    nav_contact: 'Contact Us', donate: 'Give Support', donate_short: 'Donate', apply: 'Apply', account: 'My Account', signin: 'Enter',
    hero_title: 'We dey carry di name go front by <em>lifting</em> di next generation.',
    hero_sub: 'We dey support people wey no get: scholarship and school materials for pikin wey deserve am, health awareness, relief for families wey flood affect, and mentorship for young people.',
    cta_support: 'Support one student', cta_apply: 'Apply for scholarship',
    appeal: 'Flood season don come. Help families for Bayelsa riverine communities with relief.', appeal_cta: 'Give to Flood Relief Fund →',
    news_title: 'Make we dey send you gist of wetin we dey do.', subscribe: 'Join',
    greeting: 'How far!', h_story: 'Family gratitude wey we turn to opportunity.', h_programmes: 'Five programmes, one purpose.',
    h_trust: 'How your money dey waka.', h_stories: 'Gist from di Foundation.', h_events: 'Come join us for our next events.',
    h_involved: 'Space dey for you here.', h_legacy: 'Memories of Mr Ororowa Ebiowe.', h_donate: 'Your support dey keep pikin for school.',
    h_alerts: 'Get flood alert and relief update for WhatsApp.', alerts_cta: 'Get WhatsApp alert',
    footer_tag: 'We be non-profit, non-political organisation wey dey support people wey no get, for education and humanitarian matter.',
  },
};
// Ijaw (Izon) text is entered by staff in /admin/languages with a native speaker; there are no built-in guesses.
T.ijo = {};
const LANGS = { en: 'English', pcm: 'Pidgin', ijo: 'Izon' };
const LANG_KEYS = Object.keys(T.en);
let overrides = null; // cached staff translations: { lang: { key: value } }
function loadOverrides() {
  overrides = { en: {}, pcm: {}, ijo: {} };
  for (const r of db.prepare('SELECT lang,key,value FROM translations').all()) if (overrides[r.lang]) overrides[r.lang][r.key] = r.value;
}
function resetTranslations() { overrides = null; }
// A language is offered once its main headline exists (Ijaw only after staff add it).
function availableLangs() {
  if (!overrides) loadOverrides();
  return Object.keys(LANGS).filter((l) => l === 'en' || (overrides[l].hero_title || T[l].hero_title));
}
const t = (req, k) => {
  if (!overrides) loadOverrides();
  const l = req.lang || 'en';
  return overrides[l]?.[k] || T[l]?.[k] || overrides.en[k] || T.en[k] || k;
};

// ---------------- Layout ----------------
const icons = {
  edu: '<path d="M2 8l10-5 10 5-10 5z"/><path d="M6 10v5c3 2.5 9 2.5 12 0v-5"/>',
  health: '<path d="M12 21s-7-4.5-9.5-9A5 5 0 0 1 12 6a5 5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z"/>',
  flood: '<path d="M2 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M2 20c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M12 3v9M8 7l4-4 4 4"/>',
  youth: '<circle cx="12" cy="7" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  culture: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  pin: '<path d="M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  doc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
};
const icon = (k, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${icons[k] || ''}</svg>`;

const logo = `<svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#0E3B36"/><circle cx="24" cy="17" r="7" fill="#D9A441"/><path d="M6 29c4-3 8-3 12 0s8 3 12 0 8-3 12 0" stroke="#F2D9A0" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M8 35c4-3 8-3 12 0s8 3 12 0 6-2 8-1" stroke="#1F9A86" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>`;

function layout(req, { title, description, body, active = '', head = '', bodyClass = '' }) {
  const L = (k) => t(req, k);
  const nav = [['/about', 'nav_story', 'about'], ['/programmes', 'nav_programmes', 'programmes'], ['/scholarships', 'nav_scholarships', 'scholarships'],
    ['/stories', 'nav_stories', 'stories'], ['/events', 'nav_events', 'events'],
    ['/get-involved', 'nav_involved', 'involved'], ['/contact', 'nav_contact', 'contact']];
  const flash = req.flash ? `<div class="flash flash-${esc(req.flash.type)}" role="status">${esc(req.flash.msg)}</div>` : '';
  const analytics = [
    config.plausibleDomain && `<script defer data-domain="${esc(config.plausibleDomain)}" src="https://plausible.io/js/script.js"></script>`,
    config.gaId && `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(config.gaId)}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${esc(config.gaId)}');</script>`,
  ].filter(Boolean).join('');
  const s = config.social;
  const socials = [['facebook', 'f'], ['instagram', 'ig'], ['x', 'x'], ['youtube', '▶']].filter(([k]) => s[k])
    .map(([k, l]) => `<a href="${esc(s[k])}" target="_blank" rel="noopener" aria-label="${k}">${l}</a>`).join('');
  const featured = db.prepare('SELECT slug FROM campaigns WHERE featured=1 AND active=1 LIMIT 1').get();
  const pageTitle = title ? `${title} | ${config.orgName}` : `${config.orgName} | Education & Humanitarian Support, Bayelsa`;
  return `<!DOCTYPE html>
<html lang="${{ pcm: 'pcm', ijo: 'ijo' }[req.lang] || 'en'}">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(description || 'Mr Ororowa Ebiowe Legacy Foundation is a registered not-for-profit in Yenagoa, Bayelsa State, Nigeria, providing scholarships, learning materials, health enlightenment, flood relief and youth mentorship.')}">
<meta property="og:title" content="${esc(pageTitle)}"><meta property="og:type" content="website">
<meta name="theme-color" content="#0E3B36">
<link rel="icon" href="/img/logo.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${asset('/css/site.css')}"><link rel="stylesheet" href="${asset('/css/app.css')}">
${head}${analytics}
</head>
<body class="${esc(bodyClass)}"${config.staticMode ? ` data-static="1" data-wa="${esc(config.phone.replace(/\D/g, ''))}" data-email="${esc(config.email)}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
${(() => { const al = features.activeAlert(); return al ? `<div class="site-alert site-alert-${esc(al.level)}" role="alert"><b>${al.level === 'urgent' ? '⚠️ ' : '📢 '}${esc(al.title)}</b> <span>${esc(al.body.length > 140 ? al.body.slice(0, 140) + '…' : al.body)}</span> <a href="/alerts">More →</a></div>` : ''; })()}
${featured ? `<div class="appeal" role="region" aria-label="Current appeal">🌊 ${L('appeal')} <a href="/campaigns/${esc(featured.slug)}">${L('appeal_cta')}</a></div>` : ''}
<header>
  <nav class="nav wrap" aria-label="Main">
    <a href="/" class="brand" aria-label="${esc(config.orgName)}, home">${logo}<span class="brand-name">Ororowa Ebiowe<small>Legacy Foundation</small></span></a>
    <ul id="menu">${nav.map(([h, k, a]) => `<li><a href="${h}"${active === a ? ' aria-current="page"' : ''}>${L(k)}</a></li>`).join('')}
      ${config.staticMode ? '' : `<li class="menu-extra"><a href="${req.user ? '/account' : '/account/login'}">${req.user ? L('account') : L('signin')}</a></li>`}</ul>
    <div class="nav-cta">
      ${config.staticMode ? '' : `${availableLangs().length > 1 ? `<details class="langdd"><summary aria-label="Language: ${LANGS[req.lang] || 'English'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18"/></svg>${{ en: 'EN', pcm: 'PCM', ijo: 'IZN' }[req.lang] || 'EN'}</summary>
        <form method="post" action="/lang" class="lang" aria-label="Language"><input type="hidden" name="back" value="${esc(req.originalUrl)}">${availableLangs().map((l) => `<button name="lang" value="${l}"${l === (req.lang || 'en') ? ' aria-pressed="true"' : ''}>${LANGS[l]}</button>`).join('')}</form></details>` : ''}
      <a href="${req.user ? '/account' : '/account/login'}" class="acct" aria-label="${req.user ? L('account') : L('signin')}" title="${req.user ? L('account') : L('signin')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg></a>`}
      <a href="/donate" class="btn btn-gold nav-donate"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.2 5.2 3 1.6-1.8 3.1-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z"/></svg>${L('donate_short')}</a>
      <button class="menu-btn" aria-label="Open menu" aria-expanded="false" aria-controls="menu"><span></span><span></span><span></span></button>
    </div>
  </nav>
</header>
${flash}
<main id="main">
${body}
</main>
<div class="news">
  <div class="wrap">
    <h2>${L('news_title')}</h2>
    <form method="post" action="/subscribe"><label for="n-email" class="vh">Email</label>
      <input id="n-email" name="email" type="email" placeholder="Your email address" required>
      <button class="btn btn-dark" type="submit">${L('subscribe')}</button></form>
  </div>
</div>
<footer>
  <div class="wrap">
    <div class="foot">
      <div>
        <span class="brand-name" style="color:#fff;font-size:1.2rem">Mr Ororowa Ebiowe<small style="color:var(--gold)">Legacy Foundation</small></span>
        <p style="margin-top:1rem;max-width:34ch">${L('footer_tag')}</p>
        ${socials ? `<div class="socials">${socials}</div>` : ''}
        ${config.whatsappChannel ? `<p style="margin-top:1rem"><a class="wa-channel" href="${esc(config.whatsappChannel)}" target="_blank" rel="noopener">Follow our WhatsApp channel for flood alerts →</a></p>` : ''}
      </div>
      <div><h4>Explore</h4><ul><li><a href="/about">Our story</a></li><li><a href="/legacy">Legacy wall</a></li><li><a href="/programmes">Programmes</a></li><li><a href="/stories">Stories</a></li><li><a href="/impact">Impact map</a></li><li><a href="/transparency">Transparency hub</a></li></ul></div>
      <div><h4>Act</h4><ul><li><a href="/donate">Donate</a></li><li><a href="/sponsor">Sponsor a student</a></li><li><a href="/scholarships">Apply for a scholarship</a></li>${config.staticMode ? '' : '<li><a href="/scholarships/track">Track an application</a></li>'}<li><a href="/get-involved">Volunteer or mentor</a></li><li><a href="/events">Events</a></li><li><a href="/alerts">WhatsApp flood alerts</a></li></ul></div>
      <div><h4>Registration</h4><ul><li>CAC IT No. 9970709</li><li>Incorporated Trustee</li><li>Registered 28 Oct 2026</li><li>Yenagoa, Bayelsa State</li></ul></div>
    </div>
    <div class="legal"><span>© ${new Date().getFullYear()} ${esc(config.orgName)}. All rights reserved.</span><span><a href="/privacy">Privacy policy</a> · <a href="/safeguarding">Safeguarding policy</a>${config.staticMode ? '' : ' · <a href="/admin">Staff</a>'}</span></div>
  </div>
</footer>
<a class="wa" href="https://wa.me/${esc(config.phone.replace(/\D/g, ''))}?text=${encodeURIComponent('Hello ' + config.orgName)}" target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp">
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg></a>
<script src="${asset('/js/app.js')}" defer></script>
</body></html>`;
}

// Page hero banner used by inner pages
const pageHead = (eyebrow, title, lead = '') => `<section class="page-head"><div class="wrap"><p class="eyebrow">${eyebrow}</p><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}</div>
<div class="waves" aria-hidden="true"><svg viewBox="0 0 1440 80" preserveAspectRatio="none"><path d="M0 40c120-25 240-25 360 0s240 25 360 0 240-25 360 0 240 25 360 0v40H0z" fill="#FBF6EC"/></svg></div></section>`;

module.exports = {
  asset,
  config, esc, naira, paras, fmtDate, slugify, code, digits, clip, isEmail,
  hashPassword, checkPassword, safeEqual, startSession, endSession, loadSession, flash,
  layout, pageHead, icon, t, LANGS, LANG_KEYS, T, availableLangs, resetTranslations,
};
