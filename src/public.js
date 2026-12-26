const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const multer = require('multer');
const db = require('./db');
const pay = require('./payments');
const L = require('./lib');
const { config, esc, naira, paras, fmtDate, code, digits, clip, isEmail, layout, pageHead, icon, flash, t } = L;
const F = require('./features');
const PLACE_CATS = { Education: '#1F6B5F', 'Flood relief': '#2F7FB8', Health: '#B5542D', Youth: '#D9A441', Culture: '#7A4FA0', Office: '#0E3B36' };

const router = express.Router();
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PRIVATE_UPLOADS = path.join(DATA_DIR, 'private-uploads');
fs.mkdirSync(PRIVATE_UPLOADS, { recursive: true });

const photoUpload = multer({
  dest: PRIVATE_UPLOADS, limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)),
});
const docUpload = multer({
  dest: PRIVATE_UPLOADS,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => cb(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(f.mimetype)),
});

const LGAS = ['Brass', 'Ekeremor', 'Kolokuma/Opokuma', 'Nembe', 'Ogbia', 'Sagbama', 'Southern Ijaw', 'Yenagoa', 'Outside Bayelsa'];
const LEVELS = ['Primary', 'Junior Secondary', 'Senior Secondary', 'University / Polytechnic', 'Vocational'];
const opts = (list, sel) => list.map((o) => `<option${o === sel ? ' selected' : ''}>${esc(o)}</option>`).join('');

// Raised totals: demo gifts only count while payments are in demo mode.
const raisedSql = `SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM donations WHERE status='success' AND campaign_id=? ${pay.live() ? "AND mode='live'" : ''}`;
const raised = (id) => db.prepare(raisedSql).get(id);

function campaignCard(c, big = false, src = '') {
  const r = raised(c.id);
  const pct = c.goal > 0 ? Math.min(100, Math.round((r.s / c.goal) * 100)) : null;
  return `<article class="camp${big ? ' camp-big' : ''}">
    <h3><a href="/campaigns/${esc(c.slug)}">${esc(c.title)}</a></h3>
    <p>${esc(c.summary)}</p>
    ${pct !== null && config.staticMode ? `<div class="bar-meta">Goal: <b>${naira(c.goal)}</b></div>` : pct !== null ? `<div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${pct}% of goal"><span style="width:${pct}%"></span></div>
      <div class="bar-meta"><b>${naira(r.s)}</b> raised of ${naira(c.goal)} <span>${pct}%</span></div>`
      : config.staticMode ? '' : `<div class="bar-meta"><b>${naira(r.s)}</b> raised · ${r.n} gift${r.n === 1 ? '' : 's'}</div>`}
    <a class="btn btn-dark btn-sm" href="/donate?campaign=${esc(c.slug)}${src ? '&src=' + encodeURIComponent(src) : ''}">Give to this</a>
  </article>`;
}

function statsBlock() {
  const stats = db.prepare('SELECT * FROM stats ORDER BY sort').all();
  if (!stats.some((s) => s.value > 0)) return '';
  return `<section class="stats-sec"><div class="wrap"><div class="stats">${stats.filter((s) => s.value > 0).map((s) =>
    `<div class="reveal"><b data-count="${s.value}">${Number(s.value).toLocaleString('en-NG')}</b>${esc(s.suffix)}<span>${esc(s.label)}</span></div>`).join('')}</div></div></section>`;
}

function postCard(p) {
  return `<article class="post reveal"><a href="/stories/${esc(p.slug)}">
    <div class="post-img"${p.image ? ` style="background-image:url('${esc(p.image)}')"` : ''}>${p.image ? '' : logoMark()}</div>
    <div class="post-body"><span class="chip">${esc(p.category)}</span><h3>${esc(p.title)}</h3><p>${esc(p.excerpt)}</p><small>${fmtDate(p.created)}</small></div></a></article>`;
}
const logoMark = () => `<svg viewBox="10 14 100 92" width="90" aria-hidden="true"><circle cx="60" cy="30" r="10" fill="#D9A441"/><path d="M60 54C48 45 31 45 18 51l3 24c13-5 27-4 39 3z" fill="#FBF6EC"/><path d="M60 54c12-9 29-9 42-3l-3 24c-13-5-27-4-39 3z" fill="#F2E6CC"/><path d="M60 54v24" stroke="#0E3B36" stroke-width="2"/><path d="M14 80q46 22 92 0q-46 12-92 0z" fill="#D9A441"/><path d="M22 96q9.5-6 19 0t19 0t19 0t19 0" fill="none" stroke="#FBF6EC" stroke-width="4" stroke-linecap="round"/></svg>`;

function eventRow(e, user) {
  const d = new Date(e.starts.replace(' ', 'T'));
  return `<article class="event reveal">
    <div class="ev-date"><b>${d.getDate()}</b><span>${d.toLocaleDateString('en-GB', { month: 'short' })}</span></div>
    <div class="ev-body"><h3>${esc(e.title)}</h3>
      <p class="ev-meta">${icon('cal')} ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${e.location ? ` · ${icon('pin')} ${esc(e.location)}` : ''}</p>
      ${paras(e.description)}
      ${e.needs_volunteers ? '<span class="chip chip-gold">Volunteers needed</span>' : ''}
      <details class="rsvp"><summary class="btn btn-outline btn-sm">RSVP</summary>
        <form method="post" action="/events/${e.id}/rsvp" class="fields mini">
          <div><label>Name<input name="name" required value="${esc(user?.name)}"></label></div>
          <div><label>Phone<input name="phone" type="tel" required value="${esc(user?.phone)}"></label></div>
          <div class="full"><label>Email (optional)<input name="email" type="email" value="${esc(user?.email)}"></label></div>
          ${e.needs_volunteers ? '<div class="full"><label class="check"><input type="checkbox" name="volunteer" value="1"> I want to volunteer at this event</label></div>' : ''}
          <div class="full"><button class="btn btn-dark btn-sm">Confirm RSVP</button></div>
        </form></details>
      <a class="ics" href="/events/${e.id}.ics">+ Add to calendar</a>
    </div></article>`;
}

router.use((req, res, next) => { try { F.trackView(req); } catch (e) { console.error('[track]', e.message); } next(); });

// ================= HOME =================
router.get('/', (req, res) => {
  const featured = db.prepare('SELECT * FROM campaigns WHERE featured=1 AND active=1 LIMIT 1').get();
  const posts = db.prepare('SELECT * FROM posts WHERE published=1 ORDER BY created DESC LIMIT 3').all();
  const events = db.prepare("SELECT * FROM events WHERE starts >= datetime('now') ORDER BY starts LIMIT 2").all();
  const tr = (k) => t(req, k);
  res.send(layout(req, { active: 'home', body: `
<section class="hero" aria-labelledby="hero-title">
  <div class="wrap hero-grid">
    <div class="reveal">
      <p class="eyebrow" style="color:var(--gold)">${t(req, 'greeting')} · Yenagoa · Bayelsa State</p>
      <h1 id="hero-title">${tr('hero_title')}</h1>
      <p>${tr('hero_sub')}</p>
      <div class="actions">
        <a href="/sponsor" class="btn btn-gold">${tr('cta_support')} <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
        <a href="/scholarships" class="btn btn-ghost">${tr('cta_apply')}</a>
      </div>
      <div class="verify"><span class="dot" aria-hidden="true"></span>
        <span>Registered Incorporated Trustee with the Corporate Affairs Commission, IT No. <strong style="color:#fff">9970709</strong> · Status: Active · <a href="/transparency" style="color:var(--gold-soft)">View documents</a></span></div>
    </div>
    <div class="hero-art reveal" aria-hidden="true">
      <div class="sun"></div>
      <div class="portrait"${fs.existsSync(path.join(__dirname, '..', 'public', 'img', 'patriarch.jpg')) ? ' style="background:url(/img/patriarch.jpg) center/cover"' : ''}>
        <div class="ph"><strong>Mr Ororowa Ebiowe</strong>Add the portrait as public/img/patriarch.jpg (800×1000px).</div>
      </div>
      <div class="badge-float"><b>Not-for-profit</b>Non-political. Every gift goes to the Foundation's objectives.</div>
    </div>
  </div>
  <div class="waves" aria-hidden="true"><svg viewBox="0 0 1440 140" preserveAspectRatio="none">
    <path class="wave-anim" d="M0 60c120-30 240-30 360 0s240 30 360 0 240-30 360 0 240 30 360 0 120-20 180-10v90H0z" fill="#14524B"/>
    <path d="M0 90c120-25 240-25 360 0s240 25 360 0 240-25 360 0 240 25 360 0v50H0z" fill="#FBF6EC"/></svg></div>
</section>
<div class="strip"><div class="wrap"><div class="strip-inner">
  <div>${icon('edu')}Education</div><div>${icon('health')}Health</div><div>${icon('flood')}Flood Relief</div><div>${icon('youth')}Youth Mentorship</div><div>${icon('culture')}Culture</div>
</div></div></div>
${statsBlock()}
<section style="padding-top:1rem">
  <div class="wrap legacy-grid">
    <div class="reveal">
      <p class="eyebrow">Our story</p>
      <h2>${t(req, 'h_story')}</h2>
      <p class="lead">The Foundation was formed by the Biowe family to honour the life and values of Mr Ororowa Ebiowe and to keep them alive in the communities of Bayelsa State and beyond.</p>
      <p style="margin-top:1.5rem;display:flex;gap:.8rem;flex-wrap:wrap"><a class="btn btn-dark" href="/about">Read our story</a><a class="btn btn-outline" href="/legacy">Visit the legacy wall</a></p>
    </div>
    <div class="mv reveal">
      <div><h3>Our mission</h3><p>To provide educational support and general humanitarian support for the less privileged in society, so that no deserving child's future is limited by their family's means.</p></div>
      <div><h3>Our vision</h3><p>Disciplined, educated and healthy young people who lead their communities and carry the Ebiowe legacy forward.</p></div>
    </div>
  </div>
</section>
${featured ? `<section class="feat-camp"><div class="wrap feat-grid reveal">
  <div><p class="eyebrow">Current appeal</p><h2>${esc(featured.title)}</h2><p class="lead">${esc(featured.body)}</p></div>
  ${campaignCard(featured, true)}</div></section>` : ''}
${programmesGrid(req)}
${transparencyFlow(req)}
${posts.length ? `<section><div class="wrap"><div class="head-row reveal"><div><p class="eyebrow">Stories</p><h2>${t(req, 'h_stories')}</h2></div><a class="btn btn-outline" href="/stories">All stories</a></div>
  <div class="posts">${posts.map(postCard).join('')}</div></div></section>` : ''}
${events.length ? `<section style="padding-top:0"><div class="wrap"><div class="head-row reveal"><div><p class="eyebrow">Upcoming</p><h2>${t(req, 'h_events')}</h2></div><a class="btn btn-outline" href="/events">All events</a></div>${events.map((e) => eventRow(e, req.user)).join('')}</div></section>` : ''}
${involvedGrid(req)}
` }));
});

function programmesGrid(req) {
  return `<section id="programs"><div class="wrap">
    <div class="head-row reveal"><div><p class="eyebrow">What we do</p><h2>${t(req, 'h_programmes')}</h2></div>
      <p class="lead" style="max-width:44ch">Each programme comes directly from the aims and objectives in our registered constitution.</p></div>
    <div class="cards">
      <article class="card feature reveal"><span class="tag">Flagship</span><div class="icon">${icon('edu')}</div>
        <h3>Education &amp; Scholarships</h3><p>Our core work. We back indigent and deserving students so they can stay in school and finish strong.</p>
        <ul><li>Scholarships and educational grants</li><li>Textbooks, uniforms and learning materials</li><li>Back-to-school support for less privileged pupils</li><li>Enlightenment campaigns that promote education</li></ul>
        <a href="/scholarships" class="btn btn-gold" style="margin-top:2rem">See how to apply</a></article>
      <article class="card reveal"><div class="icon">${icon('health')}</div><h3>Health Enlightenment</h3><p>Community campaigns on good health practices.</p><ul><li>Hygiene and sanitation outreach</li><li>Health talks in schools and communities</li></ul></article>
      <article class="card reveal"><div class="icon">${icon('flood')}</div><h3>Humanitarian &amp; Flood Relief</h3><p>Relief for victims of flooding and other natural or man-made disasters, and support for the needy.</p><ul><li>Food, water and essentials distribution</li><li>Recovery support for displaced families</li></ul></article>
      <article class="card reveal"><div class="icon">${icon('youth')}</div><h3>Leadership &amp; Mentorship</h3><p>Platforms that build leadership and a disciplined attitude to life among young people.</p><ul><li>Mentorship circles with professionals</li><li>Youth leadership workshops</li></ul></article>
      <article class="card reveal"><div class="icon">${icon('culture')}</div><h3>Culture &amp; Heritage</h3><p>Support for cultural shows, events and activities that celebrate our heritage.</p><ul><li>Sponsorship of cultural festivals</li><li>Youth cultural performances</li></ul></article>
    </div></div></section>`;
}
function transparencyFlow(req) {
  return `<section id="trust"><div class="wrap">
    <div class="reveal"><p class="eyebrow">Transparency</p><h2>${t(req, 'h_trust')}</h2>
      <p class="lead">Our constitution sets clear rules for every naira. Nothing is paid out as profit to members, and our accounts are independently audited each year.</p></div>
    <div class="flow">
      <div class="reveal"><h3>You give</h3><p>Gifts, donations and contributions are the Foundation's only source of income.</p></div>
      <div class="reveal"><h3>Secured</h3><p>Funds are held in a Nigerian bank account, with the Chairman and Secretary as joint signatories.</p></div>
      <div class="reveal"><h3>Applied</h3><p>Money goes solely to the Foundation's objectives, never to members as dividends or bonuses.</p></div>
      <div class="reveal"><h3>Audited</h3><p>Independent licensed auditors review the accounts every year.</p></div>
      <div class="reveal"><h3>Reported</h3><p>Audited statements are presented at the AGM and filed with the CAC.</p></div>
    </div>
    <div class="reg reveal"><div><span>CAC IT Number</span><b>9970709</b></div><div><span>Registered</span><b>28 Oct 2026</b></div><div><span>Type</span><b>Incorporated Trustee</b></div><div><span>Status</span><b class="active">● Active</b></div></div>
    <p style="margin-top:2rem"><a class="btn btn-gold" href="/transparency">Open the transparency hub</a></p>
  </div></section>`;
}
function involvedGrid(req) {
  return `<section id="involved"><div class="wrap">
    <div class="reveal" style="text-align:center"><p class="eyebrow">Get involved</p><h2>${t(req, 'h_involved')}</h2></div>
    <div class="inv">
      <a href="/get-involved#volunteer" class="reveal"><span class="arrow">↗</span><span class="em">🤝</span><h3>Volunteer</h3><p>Join outreach days, tutoring and relief distribution.</p></a>
      <a href="/sponsor" class="reveal"><span class="arrow">↗</span><span class="em">🎓</span><h3>Sponsor a student</h3><p>Cover one student's school year and get termly updates.</p></a>
      <a href="/get-involved#partner" class="reveal"><span class="arrow">↗</span><span class="em">🏛️</span><h3>Partner with us</h3><p>Schools, companies (CSR), churches and NGOs.</p></a>
      <a href="/get-involved#mentor" class="reveal"><span class="arrow">↗</span><span class="em">🌱</span><h3>Become a mentor</h3><p>Give a few hours a month to guide a young person.</p></a>
    </div></div></section>`;
}

// ================= ABOUT =================
router.get('/about', (req, res) => res.send(layout(req, { title: 'Our Story', active: 'about', body: `
${pageHead('Our story', 'A family\'s gratitude, turned into opportunity.', 'The Foundation honours the life and values of Mr Ororowa Ebiowe by opening doors for the less privileged.')}
<section style="padding-top:2rem"><div class="wrap legacy-grid">
  <div class="reveal">
    <h2>Who was Mr Ororowa Ebiowe?</h2>
    <div class="note"><strong>Content to add:</strong> a short biography: where he was from, what he did, the values he lived by, and a favourite saying of his. Staff can also share his story through a post under Stories.</div>
    <p style="margin-top:1.5rem">The Foundation was formed by the Biowe family to keep his values alive in the communities of Bayelsa State and beyond. It was registered with the Corporate Affairs Commission on 28 October 2026 as a not-for-profit, non-political Incorporated Trustee.</p>
    <p style="margin-top:1.5rem"><a class="btn btn-dark" href="/legacy">Share a memory on the legacy wall</a></p>
  </div>
  <div class="mv reveal">
    <div><h3>Our mission</h3><p>To provide educational support and general humanitarian support for the less privileged in society.</p></div>
    <div><h3>Our vision</h3><p>Disciplined, educated and healthy young people who lead their communities and carry the Ebiowe legacy forward.</p></div>
    <div><h3>Our values</h3><p><strong>Integrity</strong> in every naira, <strong>dignity</strong> for every beneficiary, <strong>discipline</strong> in all we do, and <strong>community</strong> at the heart of it.</p></div>
  </div>
</div></section>
<section class="objectives"><div class="wrap">
  <div class="reveal"><p class="eyebrow">From our constitution</p><h2>Our nine aims and objectives.</h2></div>
  <ol class="obj reveal">
    <li>To provide educational support to less privileged members of society.</li>
    <li>To provide scholarships, educational grants, learning materials and other forms of educational support to indigent and deserving students.</li>
    <li>To engage in humanitarian services to the needy in society.</li>
    <li>To carry out enlightenment campaigns on good health practices.</li>
    <li>To carry out enlightenment campaigns to promote education.</li>
    <li>To provide opportunities for, and create platforms for, leadership and mentorship.</li>
    <li>To promote a disciplined attitude to life among young people.</li>
    <li>To join hands in the fight against natural disasters and provide relief to victims of flooding and other natural or man-made disasters.</li>
    <li>To support cultural shows, events and activities.</li>
  </ol>
</div></section>
<section id="team"><div class="wrap">
  <div class="reveal"><p class="eyebrow">Governance</p><h2>Our Board of Trustees.</h2>
    <p class="lead">The Foundation is governed by its Trustees, elected at a General Meeting under the Companies and Allied Matters Act. Trustees serve terms of up to five years.</p></div>
  <div class="team">
    <div class="person reveal"><div class="avatar">AB</div><div><b>Arepate Bonaparte Biowe</b><span>Chairman, Board of Trustees</span></div></div>
    <div class="person reveal"><div class="avatar">KB</div><div><b>Kurokinyinanya Ororowa Biowe</b><span>Trustee &amp; Secretary</span></div></div>
  </div>
</div></section>` })));

// ================= LEGACY WALL =================
router.get('/legacy', (req, res) => {
  const tributes = db.prepare('SELECT * FROM tributes WHERE approved=1 ORDER BY created DESC').all();
  res.send(layout(req, { title: 'Legacy Wall', active: 'about', body: `
${pageHead('Legacy wall', t(req, 'h_legacy'), 'Family, friends and community members share what he meant to them. Every tribute is read by our team before it appears.')}
<section style="padding-top:2rem"><div class="wrap tribute-grid">
  <div class="tributes">${tributes.length ? tributes.map((x) => `<blockquote class="tribute reveal">${x.photo ? `<img src="${esc(x.photo)}" alt="Photo shared by ${esc(x.name)}" loading="lazy">` : ''}${paras(x.message)}<footer><b>${esc(x.name)}</b>${x.relation ? ` · ${esc(x.relation)}` : ''}<small>${fmtDate(x.created)}</small></footer></blockquote>`).join('')
    : '<div class="empty">No tributes yet. Be the first to share a memory.</div>'}</div>
  <form class="panel sticky" method="post" action="/legacy" enctype="multipart/form-data">
    <h3>Share a memory</h3>
    <div class="fields">
      <div class="full"><label>Your name<input name="name" required maxlength="80"></label></div>
      <div class="full"><label>How you knew him (optional)<input name="relation" maxlength="80" placeholder="e.g. Grandson, neighbour, colleague"></label></div>
      <div class="full"><label>Your tribute<textarea name="message" required maxlength="1500"></textarea></label></div>
      ${config.staticMode ? '' : '<div class="full"><label>A photo of him or a shared memory (optional, JPG/PNG, max 5MB)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label></div>'}
      <input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
    </div>
    <div class="form-foot"><span>Shown after review.</span><button class="btn btn-dark">Submit tribute</button></div>
  </form>
</div></section>` }));
});
router.post('/legacy', (req, res, next) => photoUpload.single('photo')(req, res, (err) => {
  if (err) { flash(res, 'The photo must be a JPG, PNG or WebP under 5MB.', 'err'); return res.redirect('/legacy'); }
  next();
}), (req, res) => {
  const drop = () => req.file && fs.unlink(req.file.path, () => {});
  if (req.body.website) { drop(); return res.redirect('/legacy'); }
  const name = clip(req.body.name, 80), message = clip(req.body.message, 1500);
  if (!name || !message) { drop(); flash(res, 'Please add your name and tribute.', 'err'); return res.redirect('/legacy'); }
  db.prepare('INSERT INTO tributes (name,relation,message,photo) VALUES (?,?,?,?)').run(name, clip(req.body.relation, 80), message, req.file ? 'private:' + path.basename(req.file.path) + ':' + req.file.mimetype : null);
  flash(res, 'Thank you. Your tribute will appear once our team has reviewed it.');
  res.redirect('/legacy');
});

// ================= PROGRAMMES =================
router.get('/programmes', (req, res) => {
  const camps = db.prepare('SELECT * FROM campaigns WHERE active=1 ORDER BY featured DESC, id').all();
  res.send(layout(req, { title: 'Programmes', active: 'programmes', body: `
${pageHead('What we do', 'Five programmes, one purpose.', 'Every programme comes from our registered constitution, and every gift can be directed to the work you care about most.')}
${programmesGrid(req).replace('<section id="programs">', '<section id="programs" style="padding-top:2rem">')}
<section><div class="wrap"><div class="reveal"><p class="eyebrow">Funds</p><h2>Give to a specific programme.</h2></div>
  <div class="camps">${camps.map((c) => campaignCard(c)).join('')}</div></div></section>` }));
});

// ================= CAMPAIGN PAGE =================
router.get('/campaigns/:slug', (req, res, next) => {
  const c = db.prepare('SELECT * FROM campaigns WHERE slug=? AND active=1').get(req.params.slug);
  if (!c) return next();
  const src = F.sourceOf(req);
  const url = config.baseUrl + '/campaigns/' + c.slug;
  const recent = db.prepare(`SELECT name, anonymous, amount, paid_at FROM donations WHERE campaign_id=? AND status='success' ${pay.live() ? "AND mode='live'" : ''} ORDER BY paid_at DESC LIMIT 8`).all(c.id);
  res.send(layout(req, { title: c.title, description: c.summary, body: `
${pageHead('Appeal', esc(c.title), esc(c.summary))}
<section style="padding-top:2rem"><div class="wrap feat-grid">
  <div class="reveal">${paras(c.body)}
    ${recent.length ? `<h3 style="margin-top:2rem">Recent supporters</h3><ul class="supporters">${recent.map((d) => `<li><b>${d.anonymous ? 'Anonymous' : esc(String(d.name || 'A friend').split(' ')[0])}</b> gave ${naira(d.amount)} <small>${fmtDate(d.paid_at, { day: 'numeric', month: 'short' })}</small></li>`).join('')}</ul>` : ''}
    ${c.slug === 'flood-relief' ? `<p style="margin-top:1.5rem"><a class="btn btn-outline btn-sm" href="/alerts">📲 ${t(req, 'alerts_cta')}</a></p>` : ''}
    <div class="share">Share: <a href="https://wa.me/?text=${encodeURIComponent(c.title + ' ' + F.tagged(url, 'whatsapp'))}" target="_blank" rel="noopener">WhatsApp</a> · <a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(F.tagged(url, 'facebook'))}" target="_blank" rel="noopener">Facebook</a> · <a href="https://twitter.com/intent/tweet?url=${encodeURIComponent(F.tagged(url, 'x'))}&text=${encodeURIComponent(c.title)}" target="_blank" rel="noopener">X</a></div>
  </div>
  ${campaignCard(c, true, src === 'This website' ? '' : src)}
</div></section>` }));
});

// ================= DONATE =================
function donateForm(req, { campaign, student }) {
  const camps = db.prepare('SELECT * FROM campaigns WHERE active=1 ORDER BY id').all();
  const sel = campaign || 'general';
  return `<form class="donate-right" id="donateForm" method="post" action="/donate">
    <div class="toggle" role="radiogroup" aria-label="Donation frequency">
      <label class="on"><input type="radio" name="frequency" value="once" checked> One-time</label>
      <label><input type="radio" name="frequency" value="monthly"> Monthly</label>
    </div>
    <div class="amounts" role="group" aria-label="Choose an amount">
      ${[5000, 10000, 25000, 50000, 100000].map((a) => `<button type="button" data-amt="${a}"${a === 10000 ? ' class="on"' : ''}>${naira(a)}</button>`).join('')}
      <button type="button" data-amt="">Other</button>
    </div>
    <div class="fields">
      <div class="full"><label for="d-amt">Amount (₦)</label><input id="d-amt" name="amount" type="number" min="500" step="100" value="10000" required></div>
      <div class="full"><label for="d-fund">Direct my gift to</label><select id="d-fund" name="campaign">${camps.map((c) => `<option value="${esc(c.slug)}"${c.slug === sel ? ' selected' : ''}>${esc(c.title)}</option>`).join('')}</select></div>
      <input type="hidden" name="source" value="${esc(req.query.src || F.sourceOf(req))}">
      ${student ? `<input type="hidden" name="student" value="${student.id}"><div class="full note" style="margin:0">Sponsoring <b>${esc(student.public_alias)}</b>. You'll get termly progress updates in your account.</div>` : ''}
      <div><label for="d-name">Name</label><input id="d-name" name="name" required autocomplete="name" value="${esc(req.user?.name)}"></div>
      <div><label for="d-email">Email</label><input id="d-email" name="email" type="email" required autocomplete="email" value="${esc(req.user?.email)}"></div>
      <div class="full"><label class="check"><input type="checkbox" name="anonymous" value="1"> Show my gift as anonymous</label></div>
    </div>
    <button class="btn btn-gold" type="submit" id="donateBtn">Donate ₦10,000</button>
    ${config.staticMode ? '<p class="secure">You\'ll be connected with our team on WhatsApp or email to complete your gift by bank transfer.</p>' : pay.live() ? '<p class="secure">🔒 Secure payment by Paystack: card, bank transfer or USSD.</p>' : '<p class="secure demo">Demo mode: no money is taken until a Paystack key is added.</p>'}
    ${(config.stripeLink || config.paypalLink) ? `<p class="intl">Giving from abroad? ${config.stripeLink ? `<a href="${esc(config.stripeLink)}" target="_blank" rel="noopener">Pay by card (USD/GBP)</a>` : ''}${config.stripeLink && config.paypalLink ? ' · ' : ''}${config.paypalLink ? `<a href="${esc(config.paypalLink)}" target="_blank" rel="noopener">PayPal</a>` : ''}</p>` : ''}
    <div class="bank"><strong>Prefer bank transfer?</strong> Account name: ${esc(config.orgName)} · Bank: ${config.bankName ? esc(config.bankName) : '<em>[add BANK_NAME]</em>'} · Account no.: ${config.bankAccount ? esc(config.bankAccount) : '<em>[add BANK_ACCOUNT]</em>'}</div>
  </form>`;
}
router.get('/donate', (req, res) => {
  const student = req.query.student ? db.prepare("SELECT id, public_alias FROM applications WHERE id=? AND sponsor_wanted=1 AND public_alias IS NOT NULL AND public_alias<>''").get(Number(req.query.student)) : null;
  res.send(layout(req, { title: 'Donate', body: `
${pageHead('Give', t(req, 'h_donate'), 'Every donation goes straight to the Foundation\'s charitable objectives.')}
<section style="padding-top:2rem"><div class="wrap"><div class="donate-box reveal">
  <div class="donate-left">
    <p class="eyebrow">Where it goes</p><h2>What your gift makes possible.</h2>
    <ul class="uses">
      <li>${icon('doc')}Textbooks, notebooks and school bags for pupils</li>
      <li>${icon('edu')}School and exam fees for scholarship students</li>
      <li>${icon('flood')}Relief packs for flood-displaced families</li>
      <li>${icon('health')}Health enlightenment campaigns in communities</li>
    </ul>
    <p class="donate-trust">Funds are held with two signatories and audited every year. <a href="/transparency">See our documents →</a></p>
  </div>
  ${donateForm(req, { campaign: req.query.campaign, student })}
</div></div></section>` }));
});
router.post('/donate', async (req, res) => {
  const amount = Math.round(Number(req.body.amount));
  const email = clip(req.body.email, 120), name = clip(req.body.name, 100);
  if (!(amount >= 500 && amount <= 50_000_000) || !isEmail(email) || !name) {
    flash(res, 'Please enter your name, a valid email and an amount of at least ₦500.', 'err'); return res.redirect('back');
  }
  const camp = db.prepare('SELECT id FROM campaigns WHERE slug=? AND active=1').get(String(req.body.campaign)) || db.prepare("SELECT id FROM campaigns WHERE slug='general'").get();
  const student = req.body.student ? db.prepare('SELECT id FROM applications WHERE id=? AND sponsor_wanted=1').get(Number(req.body.student)) : null;
  const ref = 'OELF-' + code(10);
  const freq = req.body.frequency === 'monthly' ? 'monthly' : 'once';
  const r = db.prepare('INSERT INTO donations (ref,name,email,amount,frequency,campaign_id,application_id,anonymous,mode,source) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(ref, name, email, amount, freq, camp?.id ?? null, student?.id ?? null, req.body.anonymous ? 1 : 0, pay.live() ? 'live' : 'demo', clip(req.body.source, 40) || 'Direct');
  try {
    res.redirect(await pay.startPayment(db.prepare('SELECT * FROM donations WHERE id=?').get(r.lastInsertRowid)));
  } catch (e) {
    console.error('[donate]', e.message);
    flash(res, 'We could not reach the payment provider. Please try again, or use bank transfer.', 'err');
    res.redirect('/donate');
  }
});
router.get('/donate/thanks', async (req, res) => {
  const ref = String(req.query.reference || req.query.trxref || '');
  const d = ref && await pay.verify(ref);
  if (!d) return res.redirect('/donate');
  const ok = d.status === 'success';
  res.send(layout(req, { title: ok ? 'Thank you' : 'Payment pending', body: `
${pageHead(ok ? 'Thank you' : 'Almost there', ok ? `Thank you, ${esc(String(d.name).split(' ')[0])}!` : 'Your payment is being confirmed.',
    ok ? `Your ${d.frequency === 'monthly' ? 'monthly ' : ''}gift of ${naira(d.amount)} has been received.${d.mode === 'demo' ? ' (Demo mode: no money was taken.)' : ''}` : 'If you completed payment, this page will update shortly. You can also reach us on WhatsApp.')}
<section style="padding-top:2rem"><div class="wrap center">
  ${ok ? `<p><a class="btn btn-dark" href="/receipt/${esc(d.ref)}">View &amp; print receipt</a> <a class="btn btn-outline" href="/account/register?email=${encodeURIComponent(d.email)}">Create an account to track your giving</a></p>
  ${ok && (config.plausibleDomain || config.gaId) ? `<script>(function(){var c=${JSON.stringify(db.prepare('SELECT title FROM campaigns WHERE id=?').get(d.campaign_id)?.title || 'General').replace(/</g, '\\u003c')},a=${Number(d.amount)};
    if(window.plausible)plausible('Donation',{props:{campaign:c,frequency:'${d.frequency}'},revenue:{currency:'NGN',amount:a}});
    if(window.gtag)gtag('event','purchase',{transaction_id:'${esc(d.ref)}',value:a,currency:'NGN',items:[{item_name:c}]});})();</script>` : ''}
  <p class="share" style="margin-top:2rem">Tell a friend: <a href="https://wa.me/?text=${encodeURIComponent('I just supported the ' + config.orgName + '. Join me: ' + F.tagged(config.baseUrl + '/donate', 'whatsapp'))}" target="_blank" rel="noopener">Share on WhatsApp</a></p>` : `<p><a class="btn btn-dark" href="/donate/thanks?reference=${esc(d.ref)}">Check again</a></p>`}
</div></section>` }));
});
router.get('/receipt/:ref', (req, res, next) => {
  const d = db.prepare("SELECT d.*, c.title campaign FROM donations d LEFT JOIN campaigns c ON c.id=d.campaign_id WHERE d.ref=? AND d.status='success'").get(req.params.ref);
  if (!d) return next();
  res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt ${esc(d.ref)}</title><link rel="stylesheet" href="${L.asset('/css/print.css')}"></head><body>
<div class="doc"><header><div><h1>Donation Receipt</h1><p>${esc(config.orgName)}<br>CAC IT No. 9970709<br>${esc(config.address)}</p></div><div class="seal">OELF</div></header>
<table><tr><th>Receipt no.</th><td>${esc(d.ref)}</td></tr><tr><th>Date</th><td>${fmtDate(d.paid_at)}</td></tr><tr><th>Received from</th><td>${esc(d.name)} (${esc(d.email)})</td></tr>
<tr><th>Amount</th><td><b>${naira(d.amount)}</b>${d.frequency === 'monthly' ? ' (monthly gift)' : ''}</td></tr><tr><th>Directed to</th><td>${esc(d.campaign || 'General fund')}</td></tr>
${d.mode === 'demo' ? '<tr><th>Note</th><td>DEMO RECEIPT: no payment was taken</td></tr>' : ''}</table>
<p>Thank you for supporting educational and humanitarian work for the less privileged. As set out in our constitution, all income is applied solely to the objectives of the Foundation.</p>
<p class="sig">For: Board of Trustees</p><button onclick="print()" class="noprint">Print / Save as PDF</button></div></body></html>`);
});

// ================= SCHOLARSHIPS =================
router.get('/scholarships', (req, res) => res.send(layout(req, { title: 'Scholarships', active: 'scholarships', body: `
${pageHead('Scholarships', 'Is your education being held back by money?', 'We support indigent and deserving students with scholarships, grants and learning materials.')}
<section style="padding-top:2rem"><div class="wrap sch-grid">
  <div class="reveal">
    <ol class="steps">
      <li><span class="n">1</span><div><b>Apply online</b><span>Fill the form and upload a supporting document. You'll get a reference number.</span></div></li>
      <li><span class="n">2</span><div>${config.staticMode ? '<b>Send your documents</b><span>After you submit, send your school result or admission letter to us on WhatsApp.</span>' : '<b>Track your application</b><span>Check your status any time with your reference and phone number.</span>'}</div></li>
      <li><span class="n">3</span><div><b>Interview</b><span>Shortlisted applicants meet our selection panel.</span></div></li>
      <li><span class="n">4</span><div><b>Award &amp; mentorship</b><span>Scholars receive support and are paired with a mentor.</span></div></li>
    </ol>
    ${config.staticMode ? '' : '<a class="btn btn-outline" href="/scholarships/track">Track an existing application</a>'}
    <div class="note">Staff: set the application window, eligibility rules and levels supported on this page before launch.</div>
  </div>
  <form class="panel reveal" method="post" action="/scholarships" enctype="multipart/form-data">
    <h3 style="margin-bottom:1.3rem">Scholarship application</h3>
    <div class="fields">
      <div><label for="s-name">Full name</label><input id="s-name" name="name" required maxlength="100" autocomplete="name"></div>
      <div><label for="s-phone">Phone / WhatsApp</label><input id="s-phone" name="phone" type="tel" required placeholder="+234" autocomplete="tel"></div>
      <div class="full"><label for="s-email">Email (optional)</label><input id="s-email" name="email" type="email" autocomplete="email"></div>
      <div><label for="s-level">Level of study</label><select id="s-level" name="level" required><option value="">Select…</option>${opts(LEVELS)}</select></div>
      <div><label for="s-lga">Local Government Area</label><select id="s-lga" name="lga" required><option value="">Select…</option>${opts(LGAS)}</select></div>
      <div class="full"><label for="s-school">School / Institution</label><input id="s-school" name="school" required maxlength="150"></div>
      <div class="full"><label for="s-story">Tell us your story</label><textarea id="s-story" name="story" required maxlength="3000" placeholder="Your circumstances, your goals and how support would help you."></textarea></div>
      ${config.staticMode ? '' : `<div class="full"><label for="s-doc">Supporting document (optional): school result, admission letter or ID. PDF, JPG or PNG, max 5MB</label><input id="s-doc" name="document" type="file" accept=".pdf,.jpg,.jpeg,.png"></div>`}
      <div class="full"><label class="check"><input type="checkbox" required name="consent" value="1"> I confirm this information is true, and I agree to the Foundation using it to assess my application (<a href="/privacy">privacy policy</a>). If I am under 18, my parent or guardian agrees.</label></div>
    </div>
    <div class="form-foot"><span>Your details are kept private.</span><button class="btn btn-dark" type="submit">Submit application</button></div>
  </form>
</div></section>` })));

router.post('/scholarships', (req, res, next) => docUpload.single('document')(req, res, (err) => {
  if (err) { flash(res, 'The document must be a PDF, JPG or PNG under 5MB.', 'err'); return res.redirect('/scholarships'); }
  next();
}), (req, res) => {
  const b = req.body;
  if (!clip(b.name) || digits(b.phone).length < 10 || !LEVELS.includes(b.level) || !LGAS.includes(b.lga) || !clip(b.school) || !clip(b.story) || !b.consent) {
    if (req.file) fs.unlink(req.file.path, () => {});
    flash(res, 'Please complete all required fields with a valid phone number.', 'err'); return res.redirect('/scholarships');
  }
  const ref = 'SCH-' + code(6);
  db.prepare('INSERT INTO applications (ref,name,phone,email,level,lga,school,story,doc_path,doc_name) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(ref, clip(b.name, 100), clip(b.phone, 30), clip(b.email, 120), b.level, b.lga, clip(b.school, 150), clip(b.story, 3000),
      req.file ? path.basename(req.file.path) : null, req.file ? clip(req.file.originalname, 120) : null);
  res.send(layout(req, { title: 'Application received', body: `
${pageHead('Application received', 'Thank you. We have your application.', 'Keep your reference number safe. You will need it with your phone number to check your status.')}
<section style="padding-top:2rem"><div class="wrap center"><div class="refbox">Your reference<b>${ref}</b></div>
<p style="margin-top:2rem"><a class="btn btn-dark" href="/scholarships/track?ref=${ref}">Track my application</a></p></div></section>` }));
});

const STATUSES = ['Received', 'Under review', 'Shortlisted', 'Interview', 'Awarded'];
router.get('/scholarships/track', (req, res) => res.send(layout(req, { title: 'Track application', active: 'scholarships', body: `
${pageHead('Scholarships', 'Track your application.', 'Enter the reference number you were given and the phone number you applied with.')}
<section style="padding-top:2rem"><div class="wrap narrow"><form class="panel" method="post" action="/scholarships/track">
  <div class="fields"><div><label>Reference number<input name="ref" required value="${esc(req.query.ref)}" placeholder="SCH-XXXXXX" style="text-transform:uppercase"></label></div>
  <div><label>Phone number<input name="phone" type="tel" required></label></div></div>
  <div class="form-foot"><span></span><button class="btn btn-dark">Check status</button></div></form></div></section>` })));
router.post('/scholarships/track', (req, res) => {
  const a = db.prepare('SELECT * FROM applications WHERE ref=?').get(clip(req.body.ref, 20).toUpperCase());
  if (!a || digits(a.phone) !== digits(req.body.phone)) { flash(res, 'We could not find an application with those details.', 'err'); return res.redirect('/scholarships/track'); }
  const idx = STATUSES.indexOf(a.status);
  const updates = db.prepare('SELECT * FROM student_updates WHERE application_id=? ORDER BY created DESC').all(a.id);
  res.send(layout(req, { title: 'Application status', active: 'scholarships', body: `
${pageHead('Application ' + esc(a.ref), `Hello ${esc(a.name.split(' ')[0])}, here is your status.`)}
<section style="padding-top:2rem"><div class="wrap narrow">
  ${a.status === 'Not selected' ? `<div class="panel"><h3>Not selected this round</h3><p>Thank you for applying. We were not able to offer support this time, but you are welcome to apply again in the next round.</p></div>` : `
  <ol class="tracker">${STATUSES.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}"><span></span>${s}</li>`).join('')}</ol>`}
  ${a.admin_note ? `<div class="note"><b>Message from the Foundation:</b> ${esc(a.admin_note)}</div>` : ''}
  ${(() => { const m = a.mentor_id && db.prepare('SELECT name, skills FROM people WHERE id=?').get(a.mentor_id); return m ? `<div class="note" style="background:#E3F4EC;border-color:#5BB98B;color:#13553F"><b>🌱 Your mentor:</b> ${esc(m.name)}${m.skills ? ' (' + esc(m.skills) + ')' : ''}. Our coordinator will introduce you.</div>` : ''; })()}
  ${updates.length ? `<h3 style="margin-top:2rem">Updates</h3>${updates.map((u) => `<div class="update"><small>${fmtDate(u.created)}</small>${paras(u.body)}</div>`).join('')}` : ''}
  <p class="muted" style="margin-top:2rem">Last updated ${fmtDate(a.updated)}. Questions? Message us on WhatsApp.</p>
</div></section>` }));
});

// ================= SPONSOR A STUDENT =================
router.get('/sponsor', (req, res) => {
  const kids = db.prepare("SELECT id, public_alias, public_blurb, level, lga FROM applications WHERE sponsor_wanted=1 AND sponsored=0 AND public_alias IS NOT NULL AND public_alias<>'' ORDER BY updated DESC").all();
  res.send(layout(req, { title: 'Sponsor a Student', body: `
${pageHead('Sponsor a student', 'Walk with one student through their school year.', 'Choose a student, give once or monthly, and receive termly progress updates in your account. Names are changed to protect the students\' privacy.')}
<section style="padding-top:2rem"><div class="wrap">
  ${kids.length ? `<div class="kids">${kids.map((k) => `<article class="kid reveal"><div class="avatar">${esc(k.public_alias[0])}</div><h3>${esc(k.public_alias)}</h3>
    <p class="chips"><span class="chip">${esc(k.level)}</span><span class="chip">${esc(k.lga)}</span></p><p>${esc(k.public_blurb)}</p>
    <a class="btn btn-gold btn-sm" href="/donate?campaign=scholarships&student=${k.id}">Sponsor ${esc(k.public_alias)}</a></article>`).join('')}</div>`
    : `<div class="empty">All our current scholars are sponsored. Thank you! You can still give to the <a href="/donate?campaign=scholarships">Scholarships fund</a> to support the next intake.</div>`}
  <div class="how3 reveal"><div><b>1. Choose</b>Pick a student whose story moves you.</div><div><b>2. Give</b>Once, or monthly so support never stops.</div><div><b>3. Follow</b>${config.staticMode ? 'We send you termly updates on their progress.' : 'Sign in to see termly updates on their progress.'}</div></div>
</div></section>` }));
});

// ================= STORIES =================
router.get('/stories', (req, res) => {
  const cat = req.query.category;
  const posts = cat ? db.prepare('SELECT * FROM posts WHERE published=1 AND category=? ORDER BY created DESC').all(String(cat))
    : db.prepare('SELECT * FROM posts WHERE published=1 ORDER BY created DESC').all();
  const cats = db.prepare('SELECT DISTINCT category FROM posts WHERE published=1').all().map((c) => c.category);
  res.send(layout(req, { title: 'Stories', active: 'stories', body: `
${pageHead('Stories', 'News, outreach reports and stories of impact.')}
<section style="padding-top:2rem"><div class="wrap">
  ${cats.length > 1 ? `<nav class="filters"><a href="/stories"${!cat ? ' class="on"' : ''}>All</a>${cats.map((c) => `<a href="/stories?category=${encodeURIComponent(c)}"${c === cat ? ' class="on"' : ''}>${esc(c)}</a>`).join('')}</nav>` : ''}
  ${posts.length ? `<div class="posts">${posts.map(postCard).join('')}</div>` : '<div class="empty">No stories yet.</div>'}
</div></section>` }));
});
router.get('/stories/:slug', (req, res, next) => {
  const p = db.prepare('SELECT * FROM posts WHERE slug=? AND published=1').get(req.params.slug);
  if (!p) return next();
  const body = paras(p.body).replace(/<p>\[img:(\/media\/[\w.-]+)\]<\/p>/g, (_, src) => `<figure><img src="${src}" alt="" loading="lazy"></figure>`);
  res.send(layout(req, { title: p.title, description: p.excerpt, active: 'stories', body: `
<article class="article">
  ${pageHead(esc(p.category) + ' · ' + fmtDate(p.created), esc(p.title), esc(p.excerpt))}
  <div class="wrap narrow prose">${p.image ? `<figure><img src="${esc(p.image)}" alt=""></figure>` : ''}${body}
  <div class="share">Share: <a href="https://wa.me/?text=${encodeURIComponent(p.title + ' ' + config.baseUrl + '/stories/' + p.slug)}" target="_blank" rel="noopener">WhatsApp</a> · <a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(config.baseUrl + '/stories/' + p.slug)}" target="_blank" rel="noopener">Facebook</a></div>
  <p><a href="/stories">← All stories</a></p></div>
</article>` }));
});

// ================= EVENTS =================
router.get('/events', (req, res) => {
  const up = db.prepare("SELECT * FROM events WHERE starts >= datetime('now','-1 day') ORDER BY starts").all();
  const past = db.prepare("SELECT * FROM events WHERE starts < datetime('now','-1 day') ORDER BY starts DESC LIMIT 6").all();
  res.send(layout(req, { title: 'Events', active: 'events', body: `
${pageHead('Events', 'Outreach days, cultural shows and meetings.', 'RSVP in one click and add events straight to your phone\'s calendar.')}
<section style="padding-top:2rem"><div class="wrap">
  ${up.length ? up.map((e) => eventRow(e, req.user)).join('') : '<div class="empty">No upcoming events right now. Subscribe below to hear about the next one.</div>'}
  ${past.length ? `<h2 style="margin-top:4rem;font-size:1.6rem">Past events</h2><ul class="past">${past.map((e) => `<li><b>${esc(e.title)}</b> · ${fmtDate(e.starts)}${e.location ? ' · ' + esc(e.location) : ''}</li>`).join('')}</ul>` : ''}
</div></section>` }));
});
router.post('/events/:id/rsvp', (req, res) => {
  const e = db.prepare('SELECT * FROM events WHERE id=?').get(Number(req.params.id));
  if (!e || !clip(req.body.name) || digits(req.body.phone).length < 10) { flash(res, 'Please give your name and phone number.', 'err'); return res.redirect('/events'); }
  db.prepare('INSERT INTO rsvps (event_id,name,email,phone,volunteer) VALUES (?,?,?,?,?)').run(e.id, clip(req.body.name, 100), clip(req.body.email, 120), clip(req.body.phone, 30), req.body.volunteer ? 1 : 0);
  flash(res, `You're registered for ${e.title}. See you there!`);
  res.redirect('/events');
});
router.get('/events/:id.ics', (req, res, next) => {
  const e = db.prepare('SELECT * FROM events WHERE id=?').get(Number(req.params.id));
  if (!e) return next();
  // Event times are entered in Nigeria time (WAT, UTC+1)
  const start = new Date(e.starts.replace(' ', 'T') + '+01:00');
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ics = (s) => String(s || '').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  res.type('text/calendar').attachment(`event-${e.id}.ics`).send([
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OELF//Events//EN', 'BEGIN:VEVENT', `UID:event-${e.id}@oelf`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(start)}`, `DTEND:${f(new Date(start.getTime() + 2 * 36e5))}`, `SUMMARY:${ics(e.title)}`, `LOCATION:${ics(e.location)}`,
    `DESCRIPTION:${ics(e.description)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
});

// ================= IMPACT MAP =================
router.get('/impact', (req, res) => {
  const places = db.prepare('SELECT name,lat,lng,note,category,lga FROM places ORDER BY name').all()
    .map((p) => ({ ...p, category: PLACE_CATS[p.category] ? p.category : 'Education', color: PLACE_CATS[p.category] || PLACE_CATS.Education }));
  const reached = places.filter((p) => p.category !== 'Office');
  const lgas = [...new Set(reached.map((p) => p.lga).filter(Boolean))];
  const cats = Object.keys(PLACE_CATS).filter((c) => places.some((p) => p.category === c));
  res.send(layout(req, { title: 'Our Impact', active: 'impact',
    head: '<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="">',
    body: `
${pageHead('Impact', 'Where our work reaches.', 'Communities across Bayelsa State where the Foundation has delivered scholarships, relief or outreach.')}
${statsBlock() || ''}
<section style="padding-top:2rem"><div class="wrap">
  ${reached.length ? `<p class="lead" style="margin-bottom:1.2rem"><b>${reached.length}</b> communit${reached.length === 1 ? 'y' : 'ies'} reached${lgas.length ? ` across <b>${lgas.length}</b> LGA${lgas.length === 1 ? '' : 's'}: ${lgas.map(esc).join(', ')}` : ''}.</p>` : ''}
  ${cats.length > 1 ? `<div class="map-filters" role="group" aria-label="Filter by type of work"><button type="button" class="on" data-cat="">All</button>${cats.map((c) => `<button type="button" data-cat="${esc(c)}"><i style="background:${PLACE_CATS[c]}"></i>${esc(c)}</button>`).join('')}</div>` : ''}
  <div id="map" class="bigmap" data-places='${esc(JSON.stringify(places))}'></div>
  <ul class="placelist">${places.map((p) => `<li data-cat="${esc(p.category)}"><span class="dot" style="background:${p.color}"></span><div><b>${esc(p.name)}</b><span>${esc(p.category)}${p.lga ? ' · ' + esc(p.lga) : ''}${p.note ? ' · ' + esc(p.note) : ''}</span></div></li>`).join('')}</ul>
</div></section>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin="" defer></script>` }));
});

// ================= TRANSPARENCY HUB =================
router.get('/transparency', (req, res) => {
  const docs = db.prepare('SELECT * FROM documents ORDER BY year DESC, id DESC').all();
  const totals = db.prepare(`SELECT c.title, COALESCE(SUM(d.amount),0) s FROM campaigns c LEFT JOIN donations d ON d.campaign_id=c.id AND d.status='success' ${pay.live() ? "AND d.mode='live'" : ''} GROUP BY c.id ORDER BY s DESC`).all();
  const grand = totals.reduce((a, b) => a + b.s, 0);
  res.send(layout(req, { title: 'Transparency Hub', active: 'transparency', body: `
${pageHead('Transparency hub', 'Every naira, accounted for.', 'Our registration documents, constitution, annual reports and audited accounts, all in one place.')}
<section style="padding-top:2rem"><div class="wrap">
  ${['Audited accounts', 'Annual report', 'Registration', 'Governance', 'Policy'].concat([...new Set(docs.map((d) => d.category || 'Other'))]).filter((c, i, a) => a.indexOf(c) === i).map((cat) => {
    const list = docs.filter((d) => (d.category || 'Other') === cat);
    const wanted = { 'Audited accounts': 'Audited financial statements (Article 11)', 'Annual report': 'Annual reports' };
    if (!list.length && !wanted[cat]) return '';
    return `<h2 class="doc-h">${esc(wanted[cat] || cat)}</h2>` + (list.length ? `<div class="docs">${list.map((d) => `<a class="docitem reveal" href="${esc(d.file)}" target="_blank" rel="noopener">${icon('doc')}<div><b>${esc(d.title)}</b><span>${esc(d.category || 'Document')}${d.year ? ' · ' + esc(d.year) : ''} · PDF</span></div><span class="dl">Download ↓</span></a>`).join('')}</div>` : `<div class="empty doc-empty">Published after the first Annual General Meeting.</div>`);
  }).join('')}
  <div class="note">Audited financial statements are published here after each Annual General Meeting, as required by Article 11 of our constitution. The Foundation's accounts are due for filing with the CAC by 31 December 2026. Bank accounts are operated by two signatories, the Chairman and the Secretary (Article 10).</div>
  ${grand > 0 ? `<h2 style="margin-top:4rem">Online giving received</h2><p class="lead">Gifts received through this website, by fund${pay.live() ? '' : ' (demo data)'}.</p>
  <table class="tbl"><thead><tr><th>Fund</th><th>Received</th></tr></thead><tbody>${totals.filter((x) => x.s > 0).map((x) => `<tr><td>${esc(x.title)}</td><td>${naira(x.s)}</td></tr>`).join('')}<tr><th>Total</th><th>${naira(grand)}</th></tr></tbody></table>` : ''}
</div></section>
${transparencyFlow(req).replace('<p style="margin-top:2rem"><a class="btn btn-gold" href="/transparency">Open the transparency hub</a></p>', '')}` }));
});

// ================= GET INVOLVED =================
router.get('/get-involved', (req, res) => {
  const form = (kind, title, intro, extra) => `<form class="panel reveal" id="${kind}" method="post" action="/get-involved">
    <input type="hidden" name="kind" value="${kind}"><h3>${title}</h3><p class="muted">${intro}</p>
    <div class="fields"><div><label>Name<input name="name" required value="${esc(req.user?.name)}"></label></div><div><label>Phone<input name="phone" type="tel" required value="${esc(req.user?.phone)}"></label></div>
    <div class="full"><label>Email<input name="email" type="email" required value="${esc(req.user?.email)}"></label></div>${extra}
    <div class="full"><label>Anything else?<textarea name="message" maxlength="1500"></textarea></label></div></div>
    <div class="form-foot"><span></span><button class="btn btn-dark">Sign up</button></div></form>`;
  res.send(layout(req, { title: 'Get Involved', active: 'involved', body: `
${pageHead('Get involved', 'There\'s a place for you here.', 'Volunteer at outreach days, mentor a scholar, or partner with us as an organisation.')}
<section style="padding-top:2rem"><div class="wrap involve-grid">
  ${form('volunteer', '🤝 Volunteer', 'Help at outreach days, tutoring, health talks and relief distribution. ' + (config.staticMode ? 'Our coordinator will add you to the volunteer list.' : 'Create an account to log your hours and download a volunteer certificate.'),
    '<div class="full"><label>Skills or interests<input name="skills" placeholder="e.g. teaching, first aid, logistics, photography"></label></div>')}
  ${form('mentor', '🌱 Become a mentor', 'Professionals give a few hours a month to guide a scholar. We match you by field and location.',
    `<div class="full"><label>Your profession / field<input name="skills" required placeholder="e.g. Petroleum engineer, Nurse, Lawyer"></label></div>
     <div class="full"><label>Where you live or work<select name="lga"><option value="">Select…</option>${opts(LGAS)}</select></label></div>
     <div class="full"><label>Students you prefer to mentor<select name="pref_level"><option value="">Any level</option>${opts(LEVELS)}</select></label></div>
     <div class="full"><label>How many students can you mentor?<select name="capacity"><option>1</option><option selected>2</option><option>3</option><option>4</option><option>5</option></select></label></div>`)}
  ${form('partner', '🏛️ Partner with us', 'Schools, companies (CSR), churches, NGOs and government agencies.',
    '<div class="full"><label>Organisation<input name="organisation" required></label></div>')}
</div></section>` }));
});
router.post('/get-involved', (req, res) => {
  const b = req.body;
  if (!['volunteer', 'mentor', 'partner'].includes(b.kind) || !clip(b.name) || !isEmail(b.email)) { flash(res, 'Please complete the form with a valid email.', 'err'); return res.redirect('/get-involved'); }
  db.prepare('INSERT INTO people (kind,name,email,phone,organisation,skills,message,lga,pref_level,capacity) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(b.kind, clip(b.name, 100), clip(b.email, 120), clip(b.phone, 30), clip(b.organisation, 150), clip(b.skills, 200), clip(b.message, 1500),
      LGAS.includes(b.lga) ? b.lga : null, LEVELS.includes(b.pref_level) ? b.pref_level : null, Math.min(5, Math.max(1, Number(b.capacity) || 2)));
  flash(res, 'Thank you for signing up! Our team will contact you soon.');
  res.redirect(req.user ? '/account' : '/get-involved');
});

// ================= CONTACT =================
router.get('/contact', (req, res) => res.send(layout(req, { title: 'Contact', active: 'contact', body: `
${pageHead('Contact', 'Let\'s talk.', 'Questions, partnerships, volunteering or in-kind gifts: we would love to hear from you.')}
<section style="padding-top:2rem"><div class="wrap contact-grid">
  <div class="reveal"><div class="cinfo" style="margin-top:0">
    <div>${icon('pin')}<div><b>Office</b>${esc(config.address)}</div></div>
    <div>${icon('mail')}<div><b>Email</b><a href="mailto:${esc(config.email)}">${esc(config.email)}</a></div></div>
    <div>${icon('phone')}<div><b>Phone / WhatsApp</b><a href="tel:${esc(config.phone)}">${esc(config.phone)}</a></div></div></div>
    <div class="map"><iframe title="Map of Opolo–Elebele Road, Yenagoa" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=Opolo+Elebele+Road+Yenagoa+Bayelsa&output=embed"></iframe></div>
  </div>
  <form class="panel reveal" method="post" action="/contact">
    <h3 style="margin-bottom:1.3rem">Send us a message</h3>
    <div class="fields">
      <div><label for="c-name">Name</label><input id="c-name" name="name" required autocomplete="name"></div>
      <div><label for="c-email">Email</label><input id="c-email" name="email" type="email" required autocomplete="email"></div>
      <div class="full"><label for="c-subject">I'm interested in</label><select id="c-subject" name="subject">${opts(['General enquiry', 'In-kind donation', 'Partnership', 'Media', 'Scholarship question', 'Other'], req.query.subject)}</select></div>
      <div class="full"><label for="c-msg">Message</label><textarea id="c-msg" name="message" required maxlength="3000"></textarea></div>
      <input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
    </div>
    <div class="form-foot"><span>We usually reply within 2–3 working days.</span><button class="btn btn-dark" type="submit">Send message</button></div>
  </form>
</div></section>
<section style="padding-top:0"><div class="wrap">${faq()}</div></section>` })));
router.post('/contact', (req, res) => {
  if (req.body.website) return res.redirect('/contact');
  if (!clip(req.body.name) || !isEmail(req.body.email) || !clip(req.body.message)) { flash(res, 'Please complete all fields with a valid email.', 'err'); return res.redirect('/contact'); }
  db.prepare('INSERT INTO messages (name,email,subject,message) VALUES (?,?,?,?)').run(clip(req.body.name, 100), clip(req.body.email, 120), clip(req.body.subject, 60), clip(req.body.message, 3000));
  flash(res, 'Message sent. Thank you! We will reply within a few days.');
  res.redirect('/contact');
});
function faq() {
  return `<div class="reveal" style="text-align:center"><p class="eyebrow">Questions</p><h2>Frequently asked.</h2></div>
  <div class="faq reveal">
    <details><summary>Is the Foundation officially registered?</summary><p>Yes. We are registered with the Corporate Affairs Commission of Nigeria as an Incorporated Trustee (IT No. 9970709), registered on 28 October 2026. Our certificate is in the <a href="/transparency">transparency hub</a>.</p></details>
    <details><summary>Who can apply for a scholarship?</summary><p>Indigent and deserving students. <a href="/scholarships">Apply online</a> and track your status with your reference number.</p></details>
    <details><summary>How do I know my donation is used well?</summary><p>Our constitution requires all income to go solely to the Foundation's objectives. Accounts are held with two signatories, audited each year by independent licensed auditors and filed with the CAC.</p></details>
    <details><summary>Can I give monthly?</summary><p>Yes. Choose "Monthly" on the <a href="/donate">donate page</a>. You can cancel at any time by contacting us.</p></details>
    <details><summary>Is the Foundation political or religious?</summary><p>No. We are a not-for-profit, non-political organisation and serve people in need regardless of background.</p></details>
    <details><summary>Can I give in kind (books, food, clothing)?</summary><p>Yes. Contact us to arrange a drop-off or collection, especially during flood relief drives.</p></details>
  </div>`;
}

// ================= WHATSAPP ALERTS =================
router.get('/alerts', (req, res) => {
  const recent = db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT 10').all();
  res.send(layout(req, { title: 'WhatsApp Alerts', body: `
${pageHead('Flood alerts & relief updates', t(req, 'h_alerts'), 'Be the first to know when flooding is expected, where relief is being shared, and when outreach days are coming to your community.')}
<section style="padding-top:2rem"><div class="wrap sch-grid">
  <div class="reveal">
    ${config.whatsappChannel ? `<div class="panel channel"><h3>📢 Follow our WhatsApp channel</h3><p class="muted">Free, and your number stays private. Updates appear in WhatsApp's "Updates" tab.</p><a class="btn btn-gold" href="${esc(config.whatsappChannel)}" target="_blank" rel="noopener">Follow the channel</a></div>` : ''}
    <h2 style="font-size:1.6rem;margin-top:2rem">Recent alerts</h2>
    ${recent.length ? recent.map((a) => `<article class="alert-item alert-${esc(a.level)}"><small>${fmtDate(a.created)}${a.lga ? ' · ' + esc(a.lga) : ''}</small><h3>${a.level === 'urgent' ? '⚠️ ' : ''}${esc(a.title)}</h3>${paras(a.body)}</article>`).join('')
      : '<div class="empty">No alerts yet.</div>'}
  </div>
  <div>
    <form class="panel reveal" method="post" action="/alerts">
      <h3>Get alerts on WhatsApp</h3><p class="muted" style="margin:.3rem 0 1rem">We only message about floods, relief and Foundation outreach. Reply STOP at any time.</p>
      <div class="fields">
        <div class="full"><label>WhatsApp number<input name="phone" type="tel" required placeholder="0803 000 0000" value="${esc(req.user?.phone)}"></label></div>
        <div><label>First name<input name="name" maxlength="60" value="${esc(req.user?.name?.split(' ')[0])}"></label></div>
        <div><label>Your LGA<select name="lga"><option value="">All of Bayelsa</option>${opts(LGAS)}</select></label></div>
        <div class="full"><label class="check"><input type="checkbox" name="consent" value="1" required> I agree to receive WhatsApp messages from the Foundation.</label></div>
      </div>
      <div class="form-foot"><span></span><button class="btn btn-dark">Sign me up</button></div>
    </form>
    <form class="panel reveal" method="post" action="/alerts/stop" style="margin-top:1rem"><h3 style="font-size:1.05rem">Stop alerts</h3>
      <div class="fields"><div class="full"><label>Your WhatsApp number<input name="phone" type="tel" required></label></div></div>
      <div class="form-foot"><span></span><button class="btn btn-outline btn-sm">Unsubscribe</button></div></form>
  </div>
</div></section>` }));
});
router.post('/alerts', (req, res) => {
  const phone = F.normPhone(req.body.phone);
  if (!phone || !req.body.consent) { flash(res, 'Please enter a valid WhatsApp number and tick the consent box.', 'err'); return res.redirect('/alerts'); }
  db.prepare(`INSERT INTO alert_subscribers (phone,name,lga) VALUES (?,?,?)
    ON CONFLICT(phone) DO UPDATE SET name=excluded.name, lga=excluded.lga, active=1`).run(phone, clip(req.body.name, 60), LGAS.includes(req.body.lga) ? req.body.lga : null);
  flash(res, "You're signed up. We'll message you on WhatsApp when there is an alert.");
  res.redirect('/alerts');
});
router.post('/alerts/stop', (req, res) => {
  const phone = F.normPhone(req.body.phone);
  if (phone) db.prepare('UPDATE alert_subscribers SET active=0 WHERE phone=?').run(phone);
  flash(res, 'Done. You will not receive any more alerts.'); // same reply either way, so numbers can't be probed
  res.redirect('/alerts');
});

// ================= NEWSLETTER & LANGUAGE =================
router.post('/subscribe', (req, res) => {
  if (isEmail(req.body.email)) { db.prepare('INSERT OR IGNORE INTO subscribers (email) VALUES (?)').run(clip(req.body.email, 120)); flash(res, "You're subscribed. Welcome to the family!"); }
  else flash(res, 'Please enter a valid email.', 'err');
  res.redirect('back');
});
// Old language links: the site is English only now, so clear any saved choice.
router.post('/lang', (req, res) => {
  res.clearCookie('lang');
  const back = String(req.body.back || '/');
  res.redirect(back.startsWith('/') && !back.startsWith('//') ? back : '/');
});

// ================= POLICIES (templates for legal review) =================
router.get('/privacy', (req, res) => res.send(layout(req, { title: 'Privacy Policy', body: `
${pageHead('Policy', 'Privacy policy')}
<div class="wrap narrow prose" style="padding-bottom:4rem">
<div class="note">Template aligned with the Nigeria Data Protection Act 2023. Have it reviewed by a lawyer before launch.</div>
<p>${esc(config.orgName)} ("we") respects your privacy. This policy explains what personal data we collect through this website and how we use it.</p>
<h3>What we collect</h3><p>Information you give us: your name, phone, email and messages; scholarship application details and documents; donation details (payments are processed by Paystack, and we never see or store your card details); event RSVPs and volunteer sign-ups; your WhatsApp number if you sign up for alerts. We also count visits to our appeal pages and where they came from (for example WhatsApp or Facebook), without cookies and without storing IP addresses or anything that identifies you.</p>
<h3>Why we use it</h3><p>To assess scholarship applications, process and receipt donations, organise events and volunteers, reply to enquiries and, if you subscribe, send our newsletter or WhatsApp alerts. You can stop alerts at any time on the alerts page or by replying STOP. Our lawful bases are your consent and our legitimate interest in running a charity.</p>
<h3>Children's data</h3><p>Applications from people under 18 require a parent or guardian's agreement. Students' real names and photos are never shown publicly without written consent. Sponsorship profiles use changed names.</p>
<h3>Sharing</h3><p>We do not sell your data. We share it only with service providers who help us run the website and payments, or when the law requires it.</p>
<h3>Keeping it safe</h3><p>Data is stored securely and only authorised staff can access it. We keep it only as long as needed for the purposes above.</p>
<h3>Your rights</h3><p>You may ask to see, correct or delete your data, or withdraw consent, by emailing <a href="mailto:${esc(config.email)}">${esc(config.email)}</a>.</p>
</div>` })));
router.get('/safeguarding', (req, res) => res.send(layout(req, { title: 'Safeguarding Policy', body: `
${pageHead('Policy', 'Safeguarding policy')}
<div class="wrap narrow prose" style="padding-bottom:4rem">
<div class="note">Template. Review and adopt it formally at a Trustees' meeting.</div>
<p>We work with children and vulnerable people, and their safety comes first in everything we do.</p>
<h3>Our commitments</h3><ul><li>All staff, volunteers and mentors who work with children are vetted and agree to our code of conduct.</li><li>Mentoring meetings take place in open or group settings, or with a guardian's knowledge.</li><li>No photos or stories of beneficiaries are published without informed, written consent (from a parent or guardian for minors).</li><li>No beneficiary is ever asked for money or favours in exchange for support.</li></ul>
<h3>Reporting a concern</h3><p>If you are worried about the safety of anyone connected to our work, contact the Safeguarding Lead in confidence at <a href="mailto:${esc(config.email)}">${esc(config.email)}</a> or ${esc(config.phone)}. Every report is taken seriously and handled confidentially.</p>
</div>` })));

module.exports = router;
