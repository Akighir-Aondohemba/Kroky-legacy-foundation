// Accounts for donors, sponsors, volunteers and mentors (one account type; the dashboard shows what applies).
const express = require('express');
const db = require('./db');
const { config, esc, naira, paras, fmtDate, clip, isEmail, layout, pageHead, flash, hashPassword, checkPassword, startSession, endSession, asset } = require('./lib');

const router = express.Router();
const need = (req, res, next) => (req.user ? next() : res.redirect('/account/login'));

// Simple in-memory rate limit for sign-in attempts
const attempts = new Map();
function limited(key) {
  const now = Date.now(), a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60e3);
  a.push(now); attempts.set(key, a);
  return a.length > 10;
}

const authPage = (req, mode) => layout(req, { title: mode === 'login' ? 'Sign in' : 'Create account', body: `
${pageHead('My account', mode === 'login' ? 'Welcome back.' : 'Create your account.', 'See your giving history and receipts, follow the student you sponsor, and log your volunteer hours.')}
<section style="padding-top:2rem"><div class="wrap narrow"><form class="panel" method="post" action="/account/${mode}">
  <div class="fields">
    ${mode === 'register' ? '<div class="full"><label>Full name<input name="name" required autocomplete="name"></label></div><div class="full"><label>Phone (optional)<input name="phone" type="tel" autocomplete="tel"></label></div>' : ''}
    <div class="full"><label>Email<input name="email" type="email" required autocomplete="email" value="${esc(req.query.email)}"></label></div>
    <div class="full"><label>Password${mode === 'register' ? ' (at least 8 characters)' : ''}<input name="password" type="password" required minlength="${mode === 'register' ? 8 : 1}" autocomplete="${mode === 'login' ? 'current' : 'new'}-password"></label></div>
  </div>
  <div class="form-foot">${mode === 'login' ? '<a href="/account/register">New here? Create an account</a>' : '<a href="/account/login">Already have an account? Sign in</a>'}
  <button class="btn btn-dark">${mode === 'login' ? 'Sign in' : 'Create account'}</button></div>
  ${mode === 'login' ? `<p class="muted" style="margin-top:1rem;font-size:.85rem">Forgot your password? Message us on WhatsApp or email ${esc(config.email)} and we'll reset it.</p>` : ''}
</form></div></section>` });

router.get('/login', (req, res) => (req.user ? res.redirect('/account') : res.send(authPage(req, 'login'))));
router.get('/register', (req, res) => (req.user ? res.redirect('/account') : res.send(authPage(req, 'register'))));
router.post('/register', (req, res) => {
  const { name, email, password, phone } = req.body;
  if (!clip(name) || !isEmail(email) || String(password || '').length < 8) { flash(res, 'Please give your name, a valid email and a password of at least 8 characters.', 'err'); return res.redirect('/account/register'); }
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) { flash(res, 'An account with that email already exists. Please sign in.', 'err'); return res.redirect('/account/login'); }
  const r = db.prepare('INSERT INTO users (name,email,phone,pass_hash) VALUES (?,?,?,?)').run(clip(name, 100), clip(email, 120), clip(phone, 30), hashPassword(String(password)));
  startSession(res, 'user', r.lastInsertRowid);
  flash(res, 'Welcome! Your account is ready.');
  res.redirect('/account');
});
router.post('/login', (req, res) => {
  if (limited('u:' + req.ip)) { flash(res, 'Too many attempts. Please wait 15 minutes.', 'err'); return res.redirect('/account/login'); }
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(req.body.email || ''));
  if (!u || !checkPassword(String(req.body.password || ''), u.pass_hash)) { flash(res, 'Email or password is incorrect.', 'err'); return res.redirect('/account/login'); }
  startSession(res, 'user', u.id);
  res.redirect('/account');
});
router.post('/logout', (req, res) => { endSession(req, res, 'user'); res.redirect('/'); });

router.get('/', need, (req, res) => {
  const e = req.user.email;
  const gifts = db.prepare("SELECT d.*, c.title campaign FROM donations d LEFT JOIN campaigns c ON c.id=d.campaign_id WHERE d.email=? COLLATE NOCASE AND d.status='success' ORDER BY d.paid_at DESC").all(e);
  const total = gifts.reduce((a, g) => a + g.amount, 0);
  const sponsored = db.prepare(`SELECT DISTINCT a.id, a.public_alias, a.level, a.lga FROM donations d JOIN applications a ON a.id=d.application_id
     WHERE d.email=? COLLATE NOCASE AND d.status='success'`).all(e);
  const updates = (id) => db.prepare('SELECT * FROM student_updates WHERE application_id=? ORDER BY created DESC LIMIT 5').all(id);
  const roles = db.prepare('SELECT DISTINCT kind FROM people WHERE email=?').all(e).map((r) => r.kind);
  const mentorIds = db.prepare("SELECT id FROM people WHERE email=? AND kind='mentor'").all(e).map((r) => r.id);
  const mentees = mentorIds.length ? db.prepare(`SELECT ref, name, level, school, lga FROM applications WHERE mentor_id IN (${mentorIds.map(() => '?').join(',')})`).all(...mentorIds) : [];
  const hours = db.prepare('SELECT h.*, ev.title event FROM volunteer_hours h LEFT JOIN events ev ON ev.id=h.event_id WHERE h.email=? ORDER BY h.created DESC').all(e);
  const approvedHours = hours.filter((h) => h.approved).reduce((a, h) => a + h.hours, 0);
  const pastEvents = db.prepare("SELECT id,title,starts FROM events WHERE starts <= datetime('now') ORDER BY starts DESC LIMIT 20").all();
  const rsvps = db.prepare("SELECT r.*, ev.title, ev.starts FROM rsvps r JOIN events ev ON ev.id=r.event_id WHERE r.email=? COLLATE NOCASE AND ev.starts >= datetime('now') ORDER BY ev.starts").all(e);
  const needVols = db.prepare(`SELECT * FROM events WHERE needs_volunteers=1 AND starts >= datetime('now')
     AND id NOT IN (SELECT event_id FROM rsvps WHERE email=? COLLATE NOCASE) ORDER BY starts LIMIT 6`).all(e);
  const years = [...new Set(gifts.map((g) => String(g.paid_at).slice(0, 4)))];
  const latest = db.prepare('SELECT slug,title,created FROM posts WHERE published=1 ORDER BY created DESC LIMIT 3').all();

  res.send(layout(req, { title: 'My account', body: `
${pageHead('My account', `Hello, ${esc(req.user.name.split(' ')[0])}.`, 'Thank you for being part of the Ebiowe legacy.')}
<section style="padding-top:2rem"><div class="wrap dash">
  <div class="dash-stats"><div><b>${naira(total)}</b><span>Total given</span></div><div><b>${gifts.length}</b><span>Gifts</span></div><div><b>${approvedHours}</b><span>Volunteer hours</span></div><div><b>${sponsored.length}</b><span>Students sponsored</span></div></div>

  <div class="panel"><h3>My giving</h3>
    ${gifts.length ? `<table class="tbl"><thead><tr><th>Date</th><th>Fund</th><th>Amount</th><th></th></tr></thead><tbody>${gifts.map((g) => `<tr><td>${fmtDate(g.paid_at)}</td><td>${esc(g.campaign || 'General')}${g.frequency === 'monthly' ? ' <span class="chip">Monthly</span>' : ''}${g.mode === 'demo' ? ' <span class="chip">Demo</span>' : ''}</td><td>${naira(g.amount)}</td><td><a href="/receipt/${esc(g.ref)}" target="_blank">Receipt</a></td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">No gifts yet with ${esc(e)}. Gifts made with this email appear here automatically.</p>`}
    <p style="margin-top:1rem"><a class="btn btn-gold btn-sm" href="/donate">Give again</a>${years.map((y) => ` <a class="btn btn-outline btn-sm" href="/account/statement/${y}" target="_blank">${y} giving statement</a>`).join('')}</p></div>

  ${sponsored.length ? `<div class="panel"><h3>Students I sponsor</h3>${sponsored.map((s) => `<div class="sp"><b>${esc(s.public_alias || 'Scholar')}</b> · ${esc(s.level)} · ${esc(s.lga)}
    ${updates(s.id).map((u) => `<div class="update"><small>${fmtDate(u.created)}</small>${paras(u.body)}</div>`).join('') || '<p class="muted">The first termly update will appear here.</p>'}</div>`).join('')}</div>` : ''}

  ${mentees.length ? `<div class="panel"><h3>My mentees</h3><p class="muted">Our coordinator will introduce you. Please follow the <a href="/safeguarding">safeguarding policy</a> in every interaction.</p>
    <ul class="past">${mentees.map((m) => `<li><b>${esc(m.name.split(' ')[0])}</b> · ${esc(m.level)} · ${esc(m.school)} (${esc(m.lga)})</li>`).join('')}</ul></div>` : ''}

  <div class="panel"><h3>Volunteering</h3>
    ${needVols.length ? `<h4 class="sub">Outreach days that need volunteers</h4><div class="vol-days">${needVols.map((v) => `<form method="post" action="/account/volunteer/${v.id}" class="vol-day">
      <div><b>${esc(v.title)}</b><span>${fmtDate(v.starts, { weekday: 'short', day: 'numeric', month: 'short' })}${v.location ? ' · ' + esc(v.location) : ''}</span></div>
      <button class="btn btn-gold btn-sm">I'll volunteer</button></form>`).join('')}</div>` : ''}
    ${rsvps.length ? `<p><b>Upcoming:</b> ${rsvps.map((r) => `${esc(r.title)} (${fmtDate(r.starts, { day: 'numeric', month: 'short' })})`).join(', ')}</p>` : ''}
    ${hours.length ? `<table class="tbl"><thead><tr><th>Date</th><th>Activity</th><th>Hours</th><th>Status</th></tr></thead><tbody>${hours.map((h) => `<tr><td>${fmtDate(h.created)}</td><td>${esc(h.event || h.activity)}</td><td>${h.hours}</td><td>${h.approved ? '✅ Approved' : 'Pending'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Log the hours you give at outreach days, and download a certificate once they are approved.</p>'}
    <form method="post" action="/account/hours" class="fields mini" style="margin-top:1rem">
      <div><label>Event<select name="event_id"><option value="">Other activity</option>${pastEvents.map((v) => `<option value="${v.id}">${esc(v.title)} (${fmtDate(v.starts, { day: 'numeric', month: 'short', year: 'numeric' })})</option>`).join('')}</select></label></div>
      <div><label>Hours<input name="hours" type="number" min="0.5" max="24" step="0.5" required></label></div>
      <div class="full"><label>What did you do?<input name="activity" maxlength="150" placeholder="e.g. Distributed relief packs"></label></div>
      <div class="full"><button class="btn btn-dark btn-sm">Log hours</button> ${approvedHours > 0 ? '<a class="btn btn-outline btn-sm" href="/account/certificate" target="_blank">Download certificate</a>' : ''}
      ${!roles.includes('volunteer') ? ' <a href="/get-involved#volunteer">Register as a volunteer</a>' : ''}</div>
    </form></div>

  ${latest.length ? `<div class="panel"><h3>Latest impact updates</h3><ul class="past">${latest.map((p) => `<li><a href="/stories/${esc(p.slug)}">${esc(p.title)}</a> · ${fmtDate(p.created)}</li>`).join('')}</ul></div>` : ''}
  <form method="post" action="/account/logout"><button class="btn btn-outline btn-sm">Sign out</button></form>
</div></section>` }));
});

router.post('/volunteer/:id', need, (req, res) => {
  const ev = db.prepare("SELECT * FROM events WHERE id=? AND starts >= datetime('now')").get(Number(req.params.id));
  if (!ev) { flash(res, 'That event is no longer open.', 'err'); return res.redirect('/account'); }
  if (!db.prepare('SELECT 1 FROM rsvps WHERE event_id=? AND email=? COLLATE NOCASE').get(ev.id, req.user.email))
    db.prepare('INSERT INTO rsvps (event_id,name,email,phone,volunteer) VALUES (?,?,?,?,1)').run(ev.id, req.user.name, req.user.email, req.user.phone || '');
  flash(res, `Thank you! You're down as a volunteer for ${ev.title}.`);
  res.redirect('/account');
});

router.get('/statement/:year', need, (req, res) => {
  const y = String(req.params.year).replace(/\D/g, '').slice(0, 4);
  const gifts = db.prepare(`SELECT d.*, c.title campaign FROM donations d LEFT JOIN campaigns c ON c.id=d.campaign_id
    WHERE d.email=? COLLATE NOCASE AND d.status='success' AND substr(d.paid_at,1,4)=? ORDER BY d.paid_at`).all(req.user.email, y);
  if (!gifts.length) return res.redirect('/account');
  const total = gifts.reduce((a, g) => a + g.amount, 0);
  res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${y} Giving Statement</title><link rel="stylesheet" href="${asset('/css/print.css')}"></head><body>
<div class="doc"><header><div><h1>${y} Giving Statement</h1><p>${esc(config.orgName)}<br>CAC IT No. 9970709<br>${esc(config.address)}</p></div><div class="seal">OELF</div></header>
<p><b>${esc(req.user.name)}</b> (${esc(req.user.email)})</p>
<table><tr><th>Date</th><th>Receipt</th><th>Fund</th><th>Amount</th></tr>${gifts.map((g) => `<tr><td>${fmtDate(g.paid_at)}</td><td>${esc(g.ref)}</td><td>${esc(g.campaign || 'General')}${g.mode === 'demo' ? ' (demo)' : ''}</td><td>${naira(g.amount)}</td></tr>`).join('')}
<tr><th colspan="3">Total given in ${y}</th><th>${naira(total)}</th></tr></table>
<p>Thank you for your generosity. All income is applied solely to the objectives of the Foundation, as set out in its constitution.</p>
<p class="sig">For: Board of Trustees</p><button onclick="print()" class="noprint">Print / Save as PDF</button></div></body></html>`);
});

router.post('/hours', need, (req, res) => {
  const h = Number(req.body.hours);
  if (!(h > 0 && h <= 24)) { flash(res, 'Please enter between 0.5 and 24 hours.', 'err'); return res.redirect('/account'); }
  const ev = req.body.event_id ? db.prepare('SELECT id FROM events WHERE id=?').get(Number(req.body.event_id)) : null;
  db.prepare('INSERT INTO volunteer_hours (email,event_id,activity,hours) VALUES (?,?,?,?)').run(req.user.email, ev?.id ?? null, clip(req.body.activity, 150), h);
  flash(res, 'Hours logged. They will count once a coordinator approves them.');
  res.redirect('/account');
});

router.get('/certificate', need, (req, res) => {
  const total = db.prepare('SELECT COALESCE(SUM(hours),0) h FROM volunteer_hours WHERE email=? AND approved=1').get(req.user.email).h;
  if (!total) return res.redirect('/account');
  res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Volunteer Certificate</title><link rel="stylesheet" href="${asset('/css/print.css')}"></head>
<body class="cert-body"><div class="cert"><div class="seal">OELF</div><p class="cert-k">Certificate of Volunteer Service</p><p>This certifies that</p><h1>${esc(req.user.name)}</h1>
<p>has generously given <b>${total} hour${total === 1 ? '' : 's'}</b> of volunteer service to the</p><h2>${esc(config.orgName)}</h2>
<p>in support of educational and humanitarian work for the less privileged.</p><p class="cert-d">Issued ${fmtDate(new Date().toISOString())} · CAC IT No. 9970709</p>
<div class="cert-sig"><span>Chairman, Board of Trustees</span><span>Secretary</span></div><button onclick="print()" class="noprint">Print / Save as PDF</button></div></body></html>`);
});

module.exports = router;
