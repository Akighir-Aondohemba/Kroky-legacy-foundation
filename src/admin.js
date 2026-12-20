// Staff dashboard: /admin  (password = ADMIN_PASSWORD environment variable)
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const multer = require('multer');
const db = require('./db');
const pay = require('./payments');
const { config, esc, naira, fmtDate, slugify, clip, layout, flash, safeEqual, startSession, endSession, hashPassword } = require('./lib');

const router = express.Router();
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const MEDIA = path.join(DATA_DIR, 'media');
const PRIVATE_UPLOADS = path.join(DATA_DIR, 'private-uploads');
fs.mkdirSync(MEDIA, { recursive: true });

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };
const mediaUpload = multer({
  storage: multer.diskStorage({ destination: MEDIA, filename: (req, f, cb) => cb(null, crypto.randomBytes(8).toString('hex') + EXT[f.mimetype]) }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, !!EXT[f.mimetype]),
});

const STATUSES = ['Received', 'Under review', 'Shortlisted', 'Interview', 'Awarded', 'Not selected'];
const TABS = [['', 'Overview'], ['applications', 'Scholarships'], ['donations', 'Donations'], ['campaigns', 'Campaigns'], ['posts', 'Stories'],
  ['events', 'Events'], ['people', 'Volunteers & partners'], ['hours', 'Hours'], ['tributes', 'Tributes'], ['messages', 'Messages'],
  ['impact', 'Impact & map'], ['documents', 'Documents'], ['subscribers', 'Subscribers'], ['users', 'Accounts']];

const back = (res, tab, msg) => { if (msg) flash(res, msg); res.redirect('/admin/' + tab); };
const sel = (list, v) => list.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
const csv = (res, name, rows) => {
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const q = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  res.type('text/csv').attachment(name).send([cols.join(','), ...rows.map((r) => cols.map((c) => q(r[c])).join(','))].join('\n'));
};

function page(req, tab, body) {
  return layout(req, { title: 'Staff dashboard', bodyClass: 'admin', body: `
<section class="admin-wrap"><div class="wrap admin-grid">
  <aside class="admin-nav"><b>Staff dashboard</b>${TABS.map(([k, l]) => `<a href="/admin/${k}"${k === tab ? ' class="on"' : ''}>${l}</a>`).join('')}
    <form method="post" action="/admin/logout"><button class="linkbtn">Sign out</button></form></aside>
  <div class="admin-main">${body}</div>
</div></section>` });
}

// ---------- auth ----------
const attempts = [];
router.get('/login', (req, res) => res.send(layout(req, { title: 'Staff sign in', body: `
<section><div class="wrap narrow"><form class="panel" method="post" action="/admin/login"><h3>Staff sign in</h3>
<div class="fields"><div class="full"><label>Admin password<input type="password" name="password" required autofocus autocomplete="current-password"></label></div></div>
<div class="form-foot"><span></span><button class="btn btn-dark">Sign in</button></div></form></div></section>` })));
router.post('/login', (req, res) => {
  const now = Date.now();
  while (attempts.length && now - attempts[0] > 15 * 60e3) attempts.shift();
  if (attempts.length > 20) { flash(res, 'Too many attempts. Try again in 15 minutes.', 'err'); return res.redirect('/admin/login'); }
  attempts.push(now);
  if (!safeEqual(String(req.body.password || ''), config.adminPassword)) { flash(res, 'Wrong password.', 'err'); return res.redirect('/admin/login'); }
  startSession(res, 'admin');
  res.redirect('/admin');
});
router.use((req, res, next) => (req.isAdmin ? next() : res.redirect('/admin/login')));
router.post('/logout', (req, res) => { endSession(req, res, 'admin'); res.redirect('/'); });

// ---------- overview ----------
router.get('/', (req, res) => {
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  const money = db.prepare("SELECT COALESCE(SUM(amount),0) n FROM donations WHERE status='success'").get().n;
  res.send(page(req, '', `
  <h1>Overview</h1>
  ${pay.live() ? '' : '<div class="note">Payments are in <b>demo mode</b>. Add PAYSTACK_SECRET_KEY to accept real donations.</div>'}
  <div class="dash-stats">
    <div><b>${n("SELECT COUNT(*) n FROM applications WHERE status IN ('Received','Under review')")}</b><span>Applications to review</span></div>
    <div><b>${naira(money)}</b><span>Total donations</span></div>
    <div><b>${n('SELECT COUNT(*) n FROM tributes WHERE approved=0')}</b><span>Tributes awaiting approval</span></div>
    <div><b>${n('SELECT COUNT(*) n FROM messages WHERE handled=0')}</b><span>Unanswered messages</span></div>
    <div><b>${n('SELECT COUNT(*) n FROM volunteer_hours WHERE approved=0')}</b><span>Hours to approve</span></div>
    <div><b>${n('SELECT COUNT(*) n FROM people')}</b><span>Volunteers, mentors &amp; partners</span></div>
    <div><b>${n('SELECT COUNT(*) n FROM subscribers')}</b><span>Newsletter subscribers</span></div>
    <div><b>${n('SELECT COUNT(*) n FROM users')}</b><span>Accounts</span></div>
  </div>`));
});

// ---------- scholarships ----------
router.get('/applications', (req, res) => {
  const st = STATUSES.includes(req.query.status) ? req.query.status : '';
  const rows = db.prepare(`SELECT * FROM applications ${st ? 'WHERE status=?' : ''} ORDER BY created DESC`).all(...(st ? [st] : []));
  res.send(page(req, 'applications', `<h1>Scholarship applications</h1>
  <nav class="filters"><a href="/admin/applications"${!st ? ' class="on"' : ''}>All</a>${STATUSES.map((s) => `<a href="?status=${encodeURIComponent(s)}"${s === st ? ' class="on"' : ''}>${s}</a>`).join('')}<a href="/admin/applications.csv">Export CSV</a></nav>
  <table class="tbl"><thead><tr><th>Ref</th><th>Name</th><th>Level</th><th>LGA</th><th>Status</th><th>Received</th></tr></thead><tbody>
  ${rows.map((a) => `<tr><td><a href="/admin/applications/${a.id}">${esc(a.ref)}</a></td><td>${esc(a.name)}</td><td>${esc(a.level)}</td><td>${esc(a.lga)}</td><td><span class="chip">${esc(a.status)}</span></td><td>${fmtDate(a.created)}</td></tr>`).join('') || '<tr><td colspan="6">No applications.</td></tr>'}</tbody></table>`));
});
router.get('/applications.csv', (req, res) => csv(res, 'applications.csv', db.prepare('SELECT ref,name,phone,email,level,lga,school,status,created FROM applications ORDER BY created DESC').all()));
router.get('/applications/:id', (req, res, next) => {
  const a = db.prepare('SELECT * FROM applications WHERE id=?').get(Number(req.params.id));
  if (!a) return next();
  const mentors = db.prepare("SELECT id,name,skills FROM people WHERE kind='mentor' ORDER BY name").all();
  const ups = db.prepare('SELECT * FROM student_updates WHERE application_id=? ORDER BY created DESC').all(a.id);
  const sponsors = db.prepare("SELECT name,email,amount,frequency,paid_at FROM donations WHERE application_id=? AND status='success'").all(a.id);
  res.send(page(req, 'applications', `<p><a href="/admin/applications">← All applications</a></p><h1>${esc(a.name)} <small>${esc(a.ref)}</small></h1>
  <div class="two">
    <div class="panel"><dl class="dl">
      <dt>Phone</dt><dd><a href="tel:${esc(a.phone)}">${esc(a.phone)}</a> · <a href="https://wa.me/${esc(a.phone.replace(/\D/g, '').replace(/^0/, '234'))}" target="_blank" rel="noopener">WhatsApp</a></dd>
      <dt>Email</dt><dd>${esc(a.email) || '-'}</dd><dt>Level</dt><dd>${esc(a.level)}</dd><dt>LGA</dt><dd>${esc(a.lga)}</dd><dt>School</dt><dd>${esc(a.school)}</dd>
      <dt>Document</dt><dd>${a.doc_path ? `<a href="/admin/applications/${a.id}/document">${esc(a.doc_name || 'Download')}</a>` : 'None'}</dd>
      <dt>Received</dt><dd>${fmtDate(a.created)}</dd></dl><h3>Their story</h3><p style="white-space:pre-wrap">${esc(a.story)}</p></div>
    <div>
      <form class="panel" method="post" action="/admin/applications/${a.id}"><h3>Decision</h3><div class="fields">
        <div><label>Status<select name="status">${sel(STATUSES, a.status)}</select></label></div>
        <div><label>Mentor<select name="mentor_id"><option value="">None</option>${mentors.map((m) => `<option value="${m.id}"${m.id === a.mentor_id ? ' selected' : ''}>${esc(m.name)}${m.skills ? ' (' + esc(m.skills) + ')' : ''}</option>`).join('')}</select></label></div>
        <div class="full"><label>Message shown to applicant on the tracker<textarea name="admin_note">${esc(a.admin_note)}</textarea></label></div>
        <div class="full"><h3 style="margin-top:.5rem">Sponsor-a-student listing</h3><p class="muted">Never use the real name or a photo without written consent.</p></div>
        <div class="full"><label class="check"><input type="checkbox" name="sponsor_wanted" value="1"${a.sponsor_wanted ? ' checked' : ''}> Show on the Sponsor a Student page</label></div>
        <div><label>Public alias<input name="public_alias" value="${esc(a.public_alias)}" placeholder="e.g. Tari"></label></div>
        <div><label class="check" style="margin-top:2rem"><input type="checkbox" name="sponsored" value="1"${a.sponsored ? ' checked' : ''}> Fully sponsored (hide from list)</label></div>
        <div class="full"><label>Public description (no identifying details)<textarea name="public_blurb">${esc(a.public_blurb)}</textarea></label></div>
      </div><button class="btn btn-dark">Save</button></form>
      <form class="panel" method="post" action="/admin/applications/${a.id}/update"><h3>Termly progress update</h3><p class="muted">Shown to the student's sponsors in their accounts and on the applicant's tracker.</p>
        <textarea name="body" required placeholder="e.g. Passed first-term exams with distinction in Mathematics."></textarea><button class="btn btn-dark btn-sm" style="margin-top:.8rem">Post update</button>
        ${ups.map((u) => `<div class="update"><small>${fmtDate(u.created)}</small><p>${esc(u.body)}</p></div>`).join('')}</form>
      ${sponsors.length ? `<div class="panel"><h3>Sponsors</h3><ul class="past">${sponsors.map((s) => `<li>${esc(s.name)} (${esc(s.email)}) · ${naira(s.amount)} ${s.frequency}</li>`).join('')}</ul></div>` : ''}
    </div></div>`));
});
router.get('/applications/:id/document', (req, res, next) => {
  const a = db.prepare('SELECT doc_path, doc_name FROM applications WHERE id=?').get(Number(req.params.id));
  if (!a?.doc_path) return next();
  res.download(path.join(PRIVATE_UPLOADS, path.basename(a.doc_path)), a.doc_name || 'document');
});
router.post('/applications/:id', (req, res) => {
  const b = req.body, id = Number(req.params.id);
  db.prepare(`UPDATE applications SET status=?, mentor_id=?, admin_note=?, sponsor_wanted=?, sponsored=?, public_alias=?, public_blurb=?, updated=CURRENT_TIMESTAMP WHERE id=?`)
    .run(STATUSES.includes(b.status) ? b.status : 'Received', b.mentor_id ? Number(b.mentor_id) : null, clip(b.admin_note, 1000),
      b.sponsor_wanted ? 1 : 0, b.sponsored ? 1 : 0, clip(b.public_alias, 40), clip(b.public_blurb, 600), id);
  back(res, 'applications/' + id, 'Saved.');
});
router.post('/applications/:id/update', (req, res) => {
  const id = Number(req.params.id);
  if (clip(req.body.body)) {
    db.prepare('INSERT INTO student_updates (application_id, body) VALUES (?,?)').run(id, clip(req.body.body, 2000));
    db.prepare('UPDATE applications SET updated=CURRENT_TIMESTAMP WHERE id=?').run(id);
  }
  back(res, 'applications/' + id, 'Update posted.');
});

// ---------- donations ----------
router.get('/donations', (req, res) => {
  const rows = db.prepare('SELECT d.*, c.title campaign FROM donations d LEFT JOIN campaigns c ON c.id=d.campaign_id ORDER BY d.id DESC LIMIT 500').all();
  res.send(page(req, 'donations', `<h1>Donations</h1><nav class="filters"><a href="/admin/donations.csv">Export CSV</a></nav>
  <table class="tbl"><thead><tr><th>Date</th><th>Donor</th><th>Fund</th><th>Amount</th><th>Status</th><th>Ref</th></tr></thead><tbody>
  ${rows.map((d) => `<tr><td>${fmtDate(d.paid_at || d.created)}</td><td>${esc(d.name)}<br><small>${esc(d.email)}</small></td><td>${esc(d.campaign)}${d.frequency === 'monthly' ? ' <span class="chip">Monthly</span>' : ''}</td><td>${naira(d.amount)}</td><td><span class="chip">${esc(d.status)}${d.mode === 'demo' ? ' · demo' : ''}</span></td><td>${d.status === 'success' ? `<a href="/receipt/${esc(d.ref)}" target="_blank">${esc(d.ref)}</a>` : esc(d.ref)}</td></tr>`).join('') || '<tr><td colspan="6">No donations yet.</td></tr>'}</tbody></table>`));
});
router.get('/donations.csv', (req, res) => csv(res, 'donations.csv', db.prepare('SELECT d.ref,d.paid_at,d.name,d.email,d.amount,d.frequency,c.title fund,d.status,d.mode FROM donations d LEFT JOIN campaigns c ON c.id=d.campaign_id ORDER BY d.id DESC').all()));

// ---------- campaigns ----------
router.get('/campaigns', (req, res) => {
  const rows = db.prepare('SELECT * FROM campaigns ORDER BY id').all();
  const form = (c = {}) => `<form class="panel" method="post" action="/admin/campaigns${c.id ? '/' + c.id : ''}"><div class="fields">
    <div><label>Title<input name="title" required value="${esc(c.title)}"></label></div><div><label>Goal (₦, 0 = no target)<input name="goal" type="number" min="0" value="${c.goal ?? 0}"></label></div>
    <div class="full"><label>One-line summary<input name="summary" value="${esc(c.summary)}"></label></div>
    <div class="full"><label>Full description<textarea name="body">${esc(c.body)}</textarea></label></div>
    <div><label class="check"><input type="checkbox" name="active" value="1"${c.active ?? 1 ? ' checked' : ''}> Active</label></div>
    <div><label class="check"><input type="checkbox" name="featured" value="1"${c.featured ? ' checked' : ''}> Featured appeal (top banner and home page)</label></div>
  </div><button class="btn btn-dark btn-sm">${c.id ? 'Save' : 'Create campaign'}</button>${c.id ? ` <a href="/campaigns/${esc(c.slug)}" target="_blank">View page</a>` : ''}</form>`;
  res.send(page(req, 'campaigns', `<h1>Campaigns &amp; funds</h1><p class="muted">Set a goal to show a progress bar. Only one campaign can be featured at a time.</p>
  ${rows.map((c) => `<details class="adm-item"><summary><b>${esc(c.title)}</b> ${c.featured ? '<span class="chip chip-gold">Featured</span>' : ''}${c.active ? '' : ' <span class="chip">Inactive</span>'}</summary>${form(c)}</details>`).join('')}
  <h2>New campaign</h2>${form()}`));
});
router.post('/campaigns/:id?', (req, res) => {
  const b = req.body;
  if (!clip(b.title)) return back(res, 'campaigns', 'Title is required.');
  if (b.featured) db.prepare('UPDATE campaigns SET featured=0').run();
  const v = [clip(b.title, 120), clip(b.summary, 200), clip(b.body, 4000), Math.max(0, Math.round(Number(b.goal) || 0)), b.active ? 1 : 0, b.featured ? 1 : 0];
  if (req.params.id) db.prepare('UPDATE campaigns SET title=?,summary=?,body=?,goal=?,active=?,featured=? WHERE id=?').run(...v, Number(req.params.id));
  else {
    let slug = slugify(b.title), i = 2;
    while (db.prepare('SELECT 1 FROM campaigns WHERE slug=?').get(slug)) slug = slugify(b.title) + '-' + i++;
    db.prepare('INSERT INTO campaigns (title,summary,body,goal,active,featured,slug) VALUES (?,?,?,?,?,?,?)').run(...v, slug);
  }
  back(res, 'campaigns', 'Campaign saved.');
});

// ---------- stories / blog ----------
router.get('/posts', (req, res) => {
  const rows = db.prepare('SELECT * FROM posts ORDER BY created DESC').all();
  const edit = req.query.edit ? db.prepare('SELECT * FROM posts WHERE id=?').get(Number(req.query.edit)) : null;
  const p = edit || {};
  res.send(page(req, 'posts', `<h1>Stories</h1>
  <form class="panel" method="post" action="/admin/posts${p.id ? '/' + p.id : ''}" enctype="multipart/form-data"><h3>${p.id ? 'Edit story' : 'New story'}</h3><div class="fields">
    <div class="full"><label>Title<input name="title" required value="${esc(p.title)}"></label></div>
    <div><label>Category<input name="category" list="cats" value="${esc(p.category || 'News')}"></label><datalist id="cats"><option>News</option><option>Outreach report</option><option>Scholar story</option><option>Flood relief</option><option>Events</option></datalist></div>
    <div><label>Cover image (JPG/PNG/WebP)<input type="file" name="image" accept="image/*"></label>${p.image ? `<small>Current: <a href="${esc(p.image)}" target="_blank">image</a></small>` : ''}</div>
    <div class="full"><label>Short summary<input name="excerpt" value="${esc(p.excerpt)}"></label></div>
    <div class="full"><label>Story. Leave a blank line between paragraphs. Add gallery photos below; they are inserted as [img:…] lines you can move.<textarea name="body" rows="12">${esc(p.body)}</textarea></label></div>
    <div class="full"><label>Gallery photos (optional, several allowed)<input type="file" name="gallery" accept="image/*" multiple></label></div>
    <div><label class="check"><input type="checkbox" name="published" value="1"${p.published ?? 1 ? ' checked' : ''}> Published</label></div>
  </div><button class="btn btn-dark btn-sm">${p.id ? 'Save' : 'Publish story'}</button>${p.id ? ' <a href="/admin/posts">Cancel</a>' : ''}</form>
  <table class="tbl"><thead><tr><th>Title</th><th>Category</th><th>Date</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.title)}${r.published ? '' : ' <span class="chip">Draft</span>'}</td><td>${esc(r.category)}</td><td>${fmtDate(r.created)}</td>
    <td><a href="?edit=${r.id}">Edit</a> · <a href="/stories/${esc(r.slug)}" target="_blank">View</a> · <form method="post" action="/admin/posts/${r.id}/delete" class="inline" onsubmit="return confirm('Delete this story?')"><button class="linkbtn">Delete</button></form></td></tr>`).join('')}</tbody></table>`));
});
router.post('/posts/:id?', mediaUpload.fields([{ name: 'image', maxCount: 1 }, { name: 'gallery', maxCount: 12 }]), (req, res) => {
  const b = req.body;
  if (!clip(b.title)) return back(res, 'posts', 'Title is required.');
  const img = req.files?.image?.[0] ? '/media/' + req.files.image[0].filename : null;
  const gallery = (req.files?.gallery || []).map((f) => `[img:/media/${f.filename}]`).join('\n\n');
  const body = [clip(b.body, 20000), gallery].filter(Boolean).join('\n\n');
  if (req.params.id) {
    db.prepare(`UPDATE posts SET title=?,category=?,excerpt=?,body=?,published=?${img ? ',image=?' : ''} WHERE id=?`)
      .run(...[clip(b.title, 160), clip(b.category, 40) || 'News', clip(b.excerpt, 300), body, b.published ? 1 : 0, ...(img ? [img] : []), Number(req.params.id)]);
  } else {
    let slug = slugify(b.title), i = 2;
    while (db.prepare('SELECT 1 FROM posts WHERE slug=?').get(slug)) slug = slugify(b.title) + '-' + i++;
    db.prepare('INSERT INTO posts (slug,title,category,excerpt,body,published,image) VALUES (?,?,?,?,?,?,?)')
      .run(slug, clip(b.title, 160), clip(b.category, 40) || 'News', clip(b.excerpt, 300), body, b.published ? 1 : 0, img);
  }
  back(res, 'posts', 'Story saved.');
});
router.post('/posts/:id/delete', (req, res) => { db.prepare('DELETE FROM posts WHERE id=?').run(Number(req.params.id)); back(res, 'posts', 'Story deleted.'); });

// ---------- events ----------
router.get('/events', (req, res) => {
  const rows = db.prepare('SELECT e.*, (SELECT COUNT(*) FROM rsvps r WHERE r.event_id=e.id) n, (SELECT COUNT(*) FROM rsvps r WHERE r.event_id=e.id AND volunteer=1) v FROM events e ORDER BY starts DESC').all();
  res.send(page(req, 'events', `<h1>Events</h1>
  <form class="panel" method="post" action="/admin/events"><h3>New event</h3><div class="fields">
    <div class="full"><label>Title<input name="title" required></label></div>
    <div><label>Date &amp; time (Nigeria time)<input name="starts" type="datetime-local" required></label></div><div><label>Location<input name="location"></label></div>
    <div class="full"><label>Description<textarea name="description"></textarea></label></div>
    <div class="full"><label class="check"><input type="checkbox" name="needs_volunteers" value="1"> Volunteers needed</label></div>
  </div><button class="btn btn-dark btn-sm">Add event</button></form>
  <table class="tbl"><thead><tr><th>Event</th><th>When</th><th>RSVPs</th><th></th></tr></thead><tbody>${rows.map((e) => `<tr><td>${esc(e.title)}</td><td>${fmtDate(e.starts)}</td><td>${e.n} (${e.v} volunteers)</td>
    <td><a href="/admin/events/${e.id}/rsvps.csv">RSVP list</a> · <form method="post" action="/admin/events/${e.id}/delete" class="inline" onsubmit="return confirm('Delete event and its RSVPs?')"><button class="linkbtn">Delete</button></form></td></tr>`).join('') || '<tr><td colspan="4">No events.</td></tr>'}</tbody></table>`));
});
router.post('/events', (req, res) => {
  const b = req.body;
  if (!clip(b.title) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(b.starts || '')) return back(res, 'events', 'Title and date are required.');
  db.prepare('INSERT INTO events (title,starts,location,description,needs_volunteers) VALUES (?,?,?,?,?)')
    .run(clip(b.title, 150), b.starts.replace('T', ' ').slice(0, 16) + ':00', clip(b.location, 200), clip(b.description, 3000), b.needs_volunteers ? 1 : 0);
  back(res, 'events', 'Event added.');
});
router.get('/events/:id/rsvps.csv', (req, res) => csv(res, `rsvps-${Number(req.params.id)}.csv`, db.prepare('SELECT name,phone,email,volunteer,created FROM rsvps WHERE event_id=?').all(Number(req.params.id))));
router.post('/events/:id/delete', (req, res) => {
  db.prepare('DELETE FROM rsvps WHERE event_id=?').run(Number(req.params.id));
  db.prepare('UPDATE volunteer_hours SET event_id=NULL WHERE event_id=?').run(Number(req.params.id));
  db.prepare('DELETE FROM events WHERE id=?').run(Number(req.params.id));
  back(res, 'events', 'Event deleted.');
});

// ---------- people ----------
router.get('/people', (req, res) => {
  const rows = db.prepare('SELECT * FROM people ORDER BY created DESC').all();
  res.send(page(req, 'people', `<h1>Volunteers, mentors &amp; partners</h1><nav class="filters"><a href="/admin/people.csv">Export CSV</a></nav>
  <table class="tbl"><thead><tr><th>Type</th><th>Name</th><th>Contact</th><th>Skills / organisation</th><th>Note</th><th>Joined</th></tr></thead><tbody>
  ${rows.map((p) => `<tr><td><span class="chip">${esc(p.kind)}</span></td><td>${esc(p.name)}</td><td>${esc(p.phone)}<br><small>${esc(p.email)}</small></td><td>${esc(p.skills || p.organisation)}</td><td>${esc(p.message)}</td><td>${fmtDate(p.created)}</td></tr>`).join('') || '<tr><td colspan="6">No sign-ups yet.</td></tr>'}</tbody></table>`));
});
router.get('/people.csv', (req, res) => csv(res, 'people.csv', db.prepare('SELECT kind,name,email,phone,organisation,skills,message,created FROM people').all()));

// ---------- volunteer hours ----------
router.get('/hours', (req, res) => {
  const rows = db.prepare('SELECT h.*, e.title event, u.name FROM volunteer_hours h LEFT JOIN events e ON e.id=h.event_id LEFT JOIN users u ON u.email=h.email ORDER BY h.approved, h.created DESC').all();
  res.send(page(req, 'hours', `<h1>Volunteer hours</h1><table class="tbl"><thead><tr><th>Volunteer</th><th>Activity</th><th>Hours</th><th>Logged</th><th></th></tr></thead><tbody>
  ${rows.map((h) => `<tr><td>${esc(h.name)}<br><small>${esc(h.email)}</small></td><td>${esc(h.event || h.activity)}</td><td>${h.hours}</td><td>${fmtDate(h.created)}</td>
   <td>${h.approved ? '✅' : `<form method="post" action="/admin/hours/${h.id}/approve" class="inline"><button class="linkbtn">Approve</button></form> · <form method="post" action="/admin/hours/${h.id}/delete" class="inline"><button class="linkbtn">Reject</button></form>`}</td></tr>`).join('') || '<tr><td colspan="5">Nothing logged.</td></tr>'}</tbody></table>`));
});
router.post('/hours/:id/approve', (req, res) => { db.prepare('UPDATE volunteer_hours SET approved=1 WHERE id=?').run(Number(req.params.id)); back(res, 'hours'); });
router.post('/hours/:id/delete', (req, res) => { db.prepare('DELETE FROM volunteer_hours WHERE id=?').run(Number(req.params.id)); back(res, 'hours'); });

// ---------- tributes ----------
router.get('/tributes', (req, res) => {
  const rows = db.prepare('SELECT * FROM tributes ORDER BY approved, created DESC').all();
  res.send(page(req, 'tributes', `<h1>Legacy wall tributes</h1>${rows.map((x) => `<div class="panel"><p style="white-space:pre-wrap">${esc(x.message)}</p><p><b>${esc(x.name)}</b> ${esc(x.relation)} · ${fmtDate(x.created)}</p>
    ${x.approved ? '<span class="chip">Live</span>' : `<form method="post" action="/admin/tributes/${x.id}/approve" class="inline"><button class="btn btn-dark btn-sm">Approve</button></form>`}
    <form method="post" action="/admin/tributes/${x.id}/delete" class="inline" onsubmit="return confirm('Delete tribute?')"><button class="btn btn-outline btn-sm">Delete</button></form></div>`).join('') || '<div class="empty">No tributes yet.</div>'}`));
});
router.post('/tributes/:id/approve', (req, res) => { db.prepare('UPDATE tributes SET approved=1 WHERE id=?').run(Number(req.params.id)); back(res, 'tributes', 'Tribute is now live.'); });
router.post('/tributes/:id/delete', (req, res) => { db.prepare('DELETE FROM tributes WHERE id=?').run(Number(req.params.id)); back(res, 'tributes', 'Deleted.'); });

// ---------- messages ----------
router.get('/messages', (req, res) => {
  const rows = db.prepare('SELECT * FROM messages ORDER BY handled, created DESC').all();
  res.send(page(req, 'messages', `<h1>Messages</h1>${rows.map((m) => `<div class="panel${m.handled ? ' dim' : ''}"><p><b>${esc(m.subject)}</b> from ${esc(m.name)} · <a href="mailto:${esc(m.email)}?subject=${encodeURIComponent('Re: ' + m.subject)}">${esc(m.email)}</a> · ${fmtDate(m.created)}</p><p style="white-space:pre-wrap">${esc(m.message)}</p>
    ${m.handled ? '<span class="chip">Handled</span>' : `<form method="post" action="/admin/messages/${m.id}/done" class="inline"><button class="btn btn-outline btn-sm">Mark handled</button></form>`}</div>`).join('') || '<div class="empty">No messages.</div>'}`));
});
router.post('/messages/:id/done', (req, res) => { db.prepare('UPDATE messages SET handled=1 WHERE id=?').run(Number(req.params.id)); back(res, 'messages'); });

// ---------- impact counters & map ----------
router.get('/impact', (req, res) => {
  const stats = db.prepare('SELECT * FROM stats ORDER BY sort').all();
  const places = db.prepare('SELECT * FROM places ORDER BY name').all();
  res.send(page(req, 'impact', `<h1>Impact counters &amp; map</h1><p class="muted">Counters only appear on the site once at least one is above zero. Use real figures from your records.</p>
  <form class="panel" method="post" action="/admin/impact/stats"><div class="fields">${stats.map((s) => `<div><label>${esc(s.label)}<input type="number" min="0" name="v_${esc(s.key)}" value="${s.value}"></label></div>`).join('')}</div><button class="btn btn-dark btn-sm">Save counters</button></form>
  <h2>Communities on the map</h2>
  <form class="panel" method="post" action="/admin/impact/places"><div class="fields"><div><label>Community name<input name="name" required placeholder="e.g. Amassoma, Southern Ijaw"></label></div><div><label>What we did<input name="note" placeholder="e.g. Flood relief, Oct 2027"></label></div>
  <div><label>Latitude<input name="lat" required type="number" step="any" placeholder="4.9267"></label></div><div><label>Longitude<input name="lng" required type="number" step="any" placeholder="6.2676"></label></div></div>
  <p class="muted">Tip: in Google Maps, right-click a place to copy its coordinates.</p><button class="btn btn-dark btn-sm">Add to map</button></form>
  <table class="tbl"><tbody>${places.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.note)}</td><td>${p.lat}, ${p.lng}</td><td><form method="post" action="/admin/impact/places/${p.id}/delete" class="inline"><button class="linkbtn">Remove</button></form></td></tr>`).join('')}</tbody></table>`));
});
router.post('/impact/stats', (req, res) => {
  for (const s of db.prepare('SELECT key FROM stats').all()) {
    const v = req.body['v_' + s.key];
    if (v !== undefined) db.prepare('UPDATE stats SET value=? WHERE key=?').run(Math.max(0, Math.round(Number(v) || 0)), s.key);
  }
  back(res, 'impact', 'Counters saved.');
});
router.post('/impact/places', (req, res) => {
  const lat = Number(req.body.lat), lng = Number(req.body.lng);
  if (!clip(req.body.name) || !(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) return back(res, 'impact', 'Name and valid coordinates are required.');
  db.prepare('INSERT INTO places (name,lat,lng,note) VALUES (?,?,?,?)').run(clip(req.body.name, 120), lat, lng, clip(req.body.note, 200));
  back(res, 'impact', 'Added to map.');
});
router.post('/impact/places/:id/delete', (req, res) => { db.prepare('DELETE FROM places WHERE id=?').run(Number(req.params.id)); back(res, 'impact'); });

// ---------- documents (transparency hub) ----------
router.get('/documents', (req, res) => {
  const rows = db.prepare('SELECT * FROM documents ORDER BY year DESC, id DESC').all();
  res.send(page(req, 'documents', `<h1>Transparency documents</h1><p class="muted">Publish annual reports and audited accounts here after each AGM.</p>
  <form class="panel" method="post" action="/admin/documents" enctype="multipart/form-data"><div class="fields">
    <div class="full"><label>Title<input name="title" required placeholder="e.g. Audited Financial Statements 2026"></label></div>
    <div><label>Category<select name="category"><option>Annual report</option><option>Audited accounts</option><option>Governance</option><option>Registration</option><option>Policy</option></select></label></div>
    <div><label>Year<input name="year" placeholder="2026"></label></div>
    <div class="full"><label>PDF file<input type="file" name="file" accept="application/pdf" required></label></div>
  </div><button class="btn btn-dark btn-sm">Upload</button></form>
  <table class="tbl"><tbody>${rows.map((d) => `<tr><td><a href="${esc(d.file)}" target="_blank">${esc(d.title)}</a></td><td>${esc(d.category)}</td><td>${esc(d.year)}</td><td><form method="post" action="/admin/documents/${d.id}/delete" class="inline" onsubmit="return confirm('Remove document?')"><button class="linkbtn">Remove</button></form></td></tr>`).join('')}</tbody></table>`));
});
router.post('/documents', mediaUpload.single('file'), (req, res) => {
  if (!req.file || req.file.mimetype !== 'application/pdf' || !clip(req.body.title)) return back(res, 'documents', 'A title and a PDF file are required.');
  db.prepare('INSERT INTO documents (title,file,category,year) VALUES (?,?,?,?)').run(clip(req.body.title, 150), '/media/' + req.file.filename, clip(req.body.category, 40), clip(req.body.year, 10));
  back(res, 'documents', 'Document published.');
});
router.post('/documents/:id/delete', (req, res) => { db.prepare('DELETE FROM documents WHERE id=?').run(Number(req.params.id)); back(res, 'documents', 'Removed.'); });

// ---------- subscribers ----------
router.get('/subscribers', (req, res) => {
  const rows = db.prepare('SELECT * FROM subscribers ORDER BY created DESC').all();
  res.send(page(req, 'subscribers', `<h1>Newsletter subscribers (${rows.length})</h1><p class="muted">Export the list and import it into Mailchimp or Brevo to send newsletters.</p>
  <nav class="filters"><a href="/admin/subscribers.csv">Export CSV</a></nav><table class="tbl"><tbody>${rows.map((s) => `<tr><td>${esc(s.email)}</td><td>${fmtDate(s.created)}</td></tr>`).join('')}</tbody></table>`));
});
router.get('/subscribers.csv', (req, res) => csv(res, 'subscribers.csv', db.prepare('SELECT email, created FROM subscribers').all()));

// ---------- accounts ----------
router.get('/users', (req, res) => {
  const rows = db.prepare('SELECT id,name,email,phone,created FROM users ORDER BY created DESC').all();
  res.send(page(req, 'users', `<h1>Accounts</h1><p class="muted">Use "Reset password" when someone asks for help signing in. Give them the temporary password privately.</p>
  <table class="tbl"><tbody>${rows.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.phone)}</td><td>${fmtDate(u.created)}</td><td><form method="post" action="/admin/users/${u.id}/reset" class="inline" onsubmit="return confirm('Reset password?')"><button class="linkbtn">Reset password</button></form></td></tr>`).join('') || '<tr><td>No accounts yet.</td></tr>'}</tbody></table>`));
});
router.post('/users/:id/reset', (req, res) => {
  const pw = crypto.randomBytes(6).toString('base64url');
  db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(hashPassword(pw), Number(req.params.id));
  db.prepare("DELETE FROM sessions WHERE user_id=? AND kind='user'").run(Number(req.params.id));
  back(res, 'users', `Temporary password: ${pw}. Ask them to sign in and keep it safe.`);
});

module.exports = router;
