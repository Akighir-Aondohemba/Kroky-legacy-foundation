// Staff dashboard: /admin  (password = ADMIN_PASSWORD environment variable)
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const multer = require('multer');
const db = require('./db');
const pay = require('./payments');
const { config, esc, naira, paras, fmtDate, slugify, clip, layout, flash, safeEqual, startSession, endSession, hashPassword, LANGS, LANG_KEYS, T, resetTranslations } = require('./lib');
const F = require('./features');
const LGAS = ['Brass', 'Ekeremor', 'Kolokuma/Opokuma', 'Nembe', 'Ogbia', 'Sagbama', 'Southern Ijaw', 'Yenagoa', 'Outside Bayelsa'];
const PLACE_CATS = ['Education', 'Flood relief', 'Health', 'Youth', 'Culture', 'Office'];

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
  ['impact', 'Impact & map'], ['documents', 'Documents'], ['subscribers', 'Subscribers'], ['users', 'Accounts'],
  ['matching', 'Mentor matching'], ['alerts', 'WhatsApp alerts'], ['analytics', 'Appeal performance'], ['languages', 'Languages']];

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
  const suggestions = a.mentor_id ? [] : F.suggestMentors(a);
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
      ${suggestions.length ? `<div class="panel"><h3>Suggested mentors</h3><p class="muted">Ranked by shared career field (from the student's story), LGA, preferred level and free places.</p>
        ${suggestions.map((m) => `<form method="post" action="/admin/applications/${a.id}/mentor" class="match"><input type="hidden" name="mentor_id" value="${m.id}">
          <div><b>${esc(m.name)}</b> <small>${esc(m.skills)}</small><span>${esc(m.why)} · ${m.load}/${m.cap} mentees</span></div><button class="btn btn-dark btn-sm">Assign</button></form>`).join('')}</div>` : ''}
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
router.post('/applications/:id/mentor', (req, res) => {
  const id = Number(req.params.id), m = db.prepare("SELECT id,name FROM people WHERE id=? AND kind='mentor'").get(Number(req.body.mentor_id));
  if (m) db.prepare('UPDATE applications SET mentor_id=?, updated=CURRENT_TIMESTAMP WHERE id=?').run(m.id, id);
  back(res, req.body.back === 'matching' ? 'matching' : 'applications/' + id, m ? `Paired with ${m.name}.` : 'Mentor not found.');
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
  <table class="tbl"><thead><tr><th>Type</th><th>Name</th><th>Contact</th><th>Skills / organisation</th><th>LGA</th><th>Note</th><th>Joined</th></tr></thead><tbody>
  ${rows.map((p) => `<tr><td><span class="chip">${esc(p.kind)}</span></td><td>${esc(p.name)}</td><td>${esc(p.phone)}<br><small>${esc(p.email)}</small></td><td>${esc(p.skills || p.organisation)}${p.kind === 'mentor' ? `<br><small>${F.menteeCount(p.id)}/${p.capacity || 2} mentees${p.pref_level ? ' · prefers ' + esc(p.pref_level) : ''}</small>` : ''}</td><td>${esc(p.lga)}</td><td>${esc(p.message)}</td><td>${fmtDate(p.created)}</td></tr>`).join('') || '<tr><td colspan="7">No sign-ups yet.</td></tr>'}</tbody></table>`));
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
  res.send(page(req, 'tributes', `<h1>Legacy wall tributes</h1>${rows.map((x) => `<div class="panel">${x.photo ? `<img class="tribute-photo" src="${x.photo.startsWith('private:') ? `/admin/tributes/${x.id}/photo` : esc(x.photo)}" alt="">` : ''}<p style="white-space:pre-wrap">${esc(x.message)}</p><p><b>${esc(x.name)}</b> ${esc(x.relation)} · ${fmtDate(x.created)}</p>
    ${x.approved ? '<span class="chip">Live</span>' : `<form method="post" action="/admin/tributes/${x.id}/approve" class="inline"><button class="btn btn-dark btn-sm">Approve</button></form>`}
    <form method="post" action="/admin/tributes/${x.id}/delete" class="inline" onsubmit="return confirm('Delete tribute?')"><button class="btn btn-outline btn-sm">Delete</button></form></div>`).join('') || '<div class="empty">No tributes yet.</div>'}`));
});
const privatePhoto = (t) => { const [, file, mime] = String(t?.photo || '').split(':'); return t?.photo?.startsWith('private:') ? { file: path.join(PRIVATE_UPLOADS, path.basename(file)), mime } : null; };
router.get('/tributes/:id/photo', (req, res, next) => {
  const ph = privatePhoto(db.prepare('SELECT photo FROM tributes WHERE id=?').get(Number(req.params.id)));
  if (!ph || !fs.existsSync(ph.file)) return next();
  res.type(ph.mime || 'image/jpeg').sendFile(ph.file);
});
router.post('/tributes/:id/approve', (req, res) => {
  const t = db.prepare('SELECT * FROM tributes WHERE id=?').get(Number(req.params.id)), ph = privatePhoto(t);
  let photo = t?.photo || null;
  if (ph && fs.existsSync(ph.file)) { // move the photo into the public media folder only now
    const name = crypto.randomBytes(8).toString('hex') + (EXT[ph.mime] || '.jpg');
    fs.renameSync(ph.file, path.join(MEDIA, name)); photo = '/media/' + name;
  } else if (ph) photo = null;
  db.prepare('UPDATE tributes SET approved=1, photo=? WHERE id=?').run(photo, Number(req.params.id));
  back(res, 'tributes', 'Tribute is now live.');
});
router.post('/tributes/:id/delete', (req, res) => {
  const ph = privatePhoto(db.prepare('SELECT photo FROM tributes WHERE id=?').get(Number(req.params.id)));
  if (ph) fs.unlink(ph.file, () => {});
  db.prepare('DELETE FROM tributes WHERE id=?').run(Number(req.params.id));
  back(res, 'tributes', 'Deleted.');
});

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
  <form class="panel" method="post" action="/admin/impact/places"><div class="fields"><div><label>Community name<input name="name" required placeholder="e.g. Amassoma, Southern Ijaw"></label></div><div><label>What we did<input name="note" placeholder="e.g. 120 relief packs, Oct 2027"></label></div>
  <div><label>Type of work<select name="category">${PLACE_CATS.map((c) => `<option>${c}</option>`).join('')}</select></label></div>
  <div><label>LGA<select name="lga"><option value="">Select…</option>${LGAS.map((l) => `<option>${l}</option>`).join('')}</select></label></div>
  <div><label>Latitude<input name="lat" required type="number" step="any" placeholder="4.9267"></label></div><div><label>Longitude<input name="lng" required type="number" step="any" placeholder="6.2676"></label></div></div>
  <p class="muted">Tip: in Google Maps, right-click a place to copy its coordinates.</p><button class="btn btn-dark btn-sm">Add to map</button></form>
  <table class="tbl"><tbody>${places.map((p) => `<tr><td>${esc(p.name)}</td><td><span class="chip">${esc(p.category)}</span> ${esc(p.lga)}</td><td>${esc(p.note)}</td><td>${p.lat}, ${p.lng}</td><td><form method="post" action="/admin/impact/places/${p.id}/delete" class="inline"><button class="linkbtn">Remove</button></form></td></tr>`).join('')}</tbody></table>`));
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
  db.prepare('INSERT INTO places (name,lat,lng,note,category,lga) VALUES (?,?,?,?,?,?)').run(clip(req.body.name, 120), lat, lng, clip(req.body.note, 200),
    PLACE_CATS.includes(req.body.category) ? req.body.category : 'Education', LGAS.includes(req.body.lga) ? req.body.lga : null);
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

// ---------- mentor matching overview ----------
router.get('/matching', (req, res) => {
  const scholars = db.prepare("SELECT * FROM applications WHERE status IN ('Shortlisted','Interview','Awarded') AND mentor_id IS NULL ORDER BY updated DESC").all();
  const paired = db.prepare("SELECT a.ref, a.name, a.level, p.name mentor, p.skills FROM applications a JOIN people p ON p.id=a.mentor_id ORDER BY a.updated DESC").all();
  const mentors = db.prepare("SELECT * FROM people WHERE kind='mentor' ORDER BY name").all();
  res.send(page(req, 'matching', `<h1>Mentor matching</h1>
  <p class="muted">Students who are shortlisted, at interview or awarded, without a mentor yet. Suggestions use the career field in their story, LGA, preferred level and each mentor's free places.</p>
  ${scholars.length ? scholars.map((a) => { const sug = F.suggestMentors(a, 2); return `<div class="panel"><p><a href="/admin/applications/${a.id}"><b>${esc(a.name)}</b></a> · ${esc(a.level)} · ${esc(a.lga)} · <span class="chip">${esc(a.status)}</span>
    ${F.fieldsIn(a.story + ' ' + a.school).length ? `<br><small>Interests: ${esc(F.fieldsIn(a.story + ' ' + a.school).join(', '))}</small>` : ''}</p>
    ${sug.length ? sug.map((m) => `<form method="post" action="/admin/applications/${a.id}/mentor" class="match"><input type="hidden" name="mentor_id" value="${m.id}"><input type="hidden" name="back" value="matching">
      <div><b>${esc(m.name)}</b> <small>${esc(m.skills)}</small><span>${esc(m.why)} · ${m.load}/${m.cap} mentees</span></div><button class="btn btn-dark btn-sm">Assign</button></form>`).join('') : '<p class="muted">No mentor with free places. <a href="/get-involved#mentor" target="_blank">Recruit mentors</a>.</p>'}</div>`; }).join('')
    : '<div class="empty">Every eligible student has a mentor.</div>'}
  <h2>Mentors (${mentors.length})</h2><table class="tbl"><thead><tr><th>Mentor</th><th>Field</th><th>LGA</th><th>Mentees</th></tr></thead><tbody>
  ${mentors.map((m) => `<tr><td>${esc(m.name)}<br><small>${esc(m.phone)}</small></td><td>${esc(m.skills)}<br><small>${esc(F.fieldsIn(m.skills).join(', '))}</small></td><td>${esc(m.lga)}</td><td>${F.menteeCount(m.id)} / ${m.capacity || 2}</td></tr>`).join('') || '<tr><td colspan="4">No mentors yet.</td></tr>'}</tbody></table>
  ${paired.length ? `<h2>Current pairs</h2><table class="tbl"><tbody>${paired.map((x) => `<tr><td>${esc(x.name)} <small>${esc(x.ref)}</small></td><td>${esc(x.level)}</td><td>🌱 ${esc(x.mentor)} <small>${esc(x.skills)}</small></td></tr>`).join('')}</tbody></table>` : ''}`));
});

// ---------- WhatsApp alerts ----------
router.get('/alerts', (req, res) => {
  const subs = db.prepare('SELECT lga, COUNT(*) n FROM alert_subscribers WHERE active=1 GROUP BY lga ORDER BY n DESC').all();
  const total = subs.reduce((a, b) => a + b.n, 0);
  const alerts = db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT 20').all();
  const view = req.query.view ? db.prepare('SELECT * FROM alerts WHERE id=?').get(Number(req.query.view)) : null;
  const recips = view ? F.alertRecipients(view.lga) : [];
  const text = view ? F.alertText(view) : '';
  res.send(page(req, 'alerts', `<h1>WhatsApp alerts</h1>
  <div class="dash-stats"><div><b>${total}</b><span>Active subscribers</span></div>${subs.slice(0, 5).map((x) => `<div><b>${x.n}</b><span>${esc(x.lga || 'All of Bayelsa')}</span></div>`).join('')}</div>
  ${view ? `<div class="panel"><h3>Broadcast: ${esc(view.title)}</h3><p class="muted">${recips.length} subscriber${recips.length === 1 ? '' : 's'}${view.lga ? ' in ' + esc(view.lga) + ' (plus those who chose all of Bayelsa)' : ''}.</p>
    <textarea readonly id="alert-text" rows="6">${esc(text)}</textarea>
    <div class="send-actions">
      <button type="button" class="btn btn-outline btn-sm" data-copy="#alert-text">Copy text</button>
      ${config.whatsappChannel ? `<a class="btn btn-gold btn-sm" href="${esc(config.whatsappChannel)}" target="_blank" rel="noopener">Open our channel to post it</a>` : ''}
      <a class="btn btn-outline btn-sm" href="/admin/alerts/${view.id}/numbers.csv">Numbers (CSV) for a WhatsApp Business broadcast list</a>
      ${F.waApiReady() ? `<form method="post" action="/admin/alerts/${view.id}/send" class="inline" onsubmit="return confirm('Send to ${recips.length} subscribers now?')"><button class="btn btn-dark btn-sm">Send automatically to ${recips.length}</button></form>` : ''}
    </div>
    ${F.waApiReady() ? `<p class="muted">Sent: ${view.sent} · Failed: ${view.failed} (refresh to update)</p>` : '<p class="muted">Automatic sending is off. Add WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and an approved template (WHATSAPP_TEMPLATE) to send from here. Until then, post to your channel, or send one by one below.</p>'}
    <details><summary><b>Send one by one</b> (opens WhatsApp with the message ready)</summary><ul class="past">${recips.slice(0, 300).map((r) => `<li><a href="https://wa.me/${esc(r.phone)}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${esc(r.name || 'Subscriber')} · +${esc(r.phone)}</a></li>`).join('')}</ul></details>
  </div>` : ''}
  <form class="panel" method="post" action="/admin/alerts"><h3>New alert</h3><div class="fields">
    <div class="full"><label>Headline<input name="title" required maxlength="100" placeholder="e.g. Flood warning for Southern Ijaw"></label></div>
    <div class="full"><label>Message<textarea name="body" required maxlength="900" placeholder="What is happening, where to go for help, and when."></textarea></label></div>
    <div><label>Type<select name="level"><option value="urgent">⚠️ Urgent (flood warning)</option><option value="info">📢 Update (relief, outreach)</option></select></label></div>
    <div><label>Area<select name="lga"><option value="">All of Bayelsa</option>${LGAS.map((l) => `<option>${l}</option>`).join('')}</select></label></div>
    <div class="full"><label class="check"><input type="checkbox" name="on_site" value="1" checked> Also show as a banner across the website (for 14 days)</label></div>
  </div><button class="btn btn-dark btn-sm">Create alert</button></form>
  <h2>Past alerts</h2><table class="tbl"><tbody>${alerts.map((x) => `<tr><td>${x.level === 'urgent' ? '⚠️' : '📢'} ${esc(x.title)}</td><td>${esc(x.lga || 'All')}</td><td>${fmtDate(x.created)}</td><td><a href="/admin/alerts?view=${x.id}">Broadcast</a>${x.on_site ? ` · <form method="post" action="/admin/alerts/${x.id}/hide" class="inline"><button class="linkbtn">Remove banner</button></form>` : ''}</td></tr>`).join('') || '<tr><td>No alerts yet.</td></tr>'}</tbody></table>
  <p style="margin-top:1rem"><a href="/admin/alerts/subscribers.csv">Export all subscribers (CSV)</a> · Public sign-up page: <a href="/alerts" target="_blank">/alerts</a></p>`));
});
router.post('/alerts', (req, res) => {
  const b = req.body;
  if (!clip(b.title) || !clip(b.body)) return back(res, 'alerts', 'Headline and message are required.');
  const r = db.prepare('INSERT INTO alerts (title,body,level,lga,on_site) VALUES (?,?,?,?,?)').run(clip(b.title, 100), clip(b.body, 900),
    b.level === 'urgent' ? 'urgent' : 'info', LGAS.includes(b.lga) ? b.lga : null, b.on_site ? 1 : 0);
  flash(res, 'Alert created. Now broadcast it.');
  res.redirect('/admin/alerts?view=' + r.lastInsertRowid);
});
router.post('/alerts/:id/send', (req, res) => {
  const id = Number(req.params.id);
  if (!F.waApiReady()) return back(res, 'alerts?view=' + id, 'Automatic sending is not configured.');
  F.broadcast(id).catch((e) => console.error('[broadcast]', e.message)); // runs in the background
  flash(res, 'Sending has started. Refresh to see progress.');
  res.redirect('/admin/alerts?view=' + id);
});
router.post('/alerts/:id/hide', (req, res) => { db.prepare('UPDATE alerts SET on_site=0 WHERE id=?').run(Number(req.params.id)); back(res, 'alerts', 'Banner removed.'); });
router.get('/alerts/:id/numbers.csv', (req, res) => {
  const a = db.prepare('SELECT lga FROM alerts WHERE id=?').get(Number(req.params.id));
  csv(res, 'alert-numbers.csv', F.alertRecipients(a?.lga).map((r) => ({ name: r.name, phone: r.phone })));
});
router.get('/alerts/subscribers.csv', (req, res) => csv(res, 'alert-subscribers.csv', db.prepare("SELECT name, phone, lga, active, created FROM alert_subscribers").all()));

// ---------- appeal performance ----------
router.get('/analytics', (req, res) => {
  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const views = (p) => db.prepare('SELECT COALESCE(SUM(views),0) n FROM page_views WHERE path=? AND day>=?').get(p, since).n;
  const camps = db.prepare('SELECT * FROM campaigns ORDER BY featured DESC, id').all().map((c) => {
    const g = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM donations WHERE campaign_id=? AND status='success' AND substr(paid_at,1,10)>=?").get(c.id, since);
    const v = views('/campaigns/' + c.slug);
    return { ...c, v, n: g.n, s: g.s };
  });
  const bySource = db.prepare(`SELECT source, SUM(views) v FROM page_views WHERE day>=? AND source<>'This website' GROUP BY source ORDER BY v DESC`).all(since);
  const giftsBySource = Object.fromEntries(db.prepare("SELECT COALESCE(source,'Direct') source, COUNT(*) n, SUM(amount) s FROM donations WHERE status='success' AND substr(paid_at,1,10)>=? GROUP BY 1").all(since).map((r) => [r.source, r]));
  const allSources = [...new Set([...bySource.map((x) => x.source), ...Object.keys(giftsBySource)])];
  const pages = db.prepare('SELECT path, SUM(views) v FROM page_views WHERE day>=? GROUP BY path ORDER BY v DESC').all(since);
  const daily = db.prepare('SELECT day, SUM(views) v FROM page_views WHERE day>=? GROUP BY day ORDER BY day').all(since);
  const maxV = Math.max(1, ...daily.map((d) => d.v));
  const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : '-');
  res.send(page(req, 'analytics', `<h1>Appeal performance</h1>
  <p class="muted">Which appeals and channels bring donors. Counted on this server without cookies or personal data. Share links from campaign pages are tagged automatically; add <code>?utm_source=sms</code> (or radio, church, flyer…) to links you share elsewhere.</p>
  <nav class="filters">${[7, 30, 90, 365].map((d) => `<a href="?days=${d}"${d === days ? ' class="on"' : ''}>Last ${d} days</a>`).join('')}</nav>
  ${daily.length ? `<div class="panel"><h3>Visits to key pages per day</h3><div class="spark" role="img" aria-label="Daily visits">${daily.map((d) => `<span style="height:${Math.max(4, (d.v / maxV) * 100)}%" title="${esc(d.day)}: ${d.v}"></span>`).join('')}</div></div>` : ''}
  <div class="panel"><h3>By appeal</h3><table class="tbl"><thead><tr><th>Appeal</th><th>Page views</th><th>Gifts</th><th>Raised</th><th>Conversion (gifts ÷ views)</th></tr></thead><tbody>
  ${camps.map((c) => `<tr><td>${esc(c.title)}${c.featured ? ' <span class="chip chip-gold">Featured</span>' : ''}</td><td>${c.v}</td><td>${c.n}</td><td>${naira(c.s)}</td><td>${pct(c.n, c.v)}</td></tr>`).join('')}</tbody></table>
  <p class="muted" style="margin-top:.6rem">Views count the appeal's own page. Gifts include those made from the general donate page.</p></div>
  <div class="panel"><h3>By channel</h3><table class="tbl"><thead><tr><th>Where visitors came from</th><th>Visits</th><th>Gifts</th><th>Raised</th></tr></thead><tbody>
  ${allSources.map((src) => { const v = bySource.find((x) => x.source === src)?.v || 0, g = giftsBySource[src] || { n: 0, s: 0 }; return `<tr><td>${esc(src)}</td><td>${v}</td><td>${g.n}</td><td>${naira(g.s)}</td></tr>`; }).join('') || '<tr><td colspan="4">No visits recorded yet.</td></tr>'}</tbody></table></div>
  <div class="panel"><h3>Pages</h3><table class="tbl"><tbody>${pages.map((x) => `<tr><td>${esc(x.path)}</td><td>${x.v}</td></tr>`).join('') || '<tr><td>No data yet.</td></tr>'}</tbody></table>
  <p class="muted" style="margin-top:.6rem">For more detail, add PLAUSIBLE_DOMAIN or GA_MEASUREMENT_ID: donations are reported to them as conversion events with the appeal name.</p></div>`));
});

// ---------- languages ----------
router.get('/languages', (req, res) => {
  const saved = {}; for (const r of db.prepare('SELECT * FROM translations').all()) (saved[r.lang] ||= {})[r.key] = r.value;
  const hint = { greeting: { ijo: 'e.g. Doo! (please confirm with a native speaker)' } };
  res.send(page(req, 'languages', `<h1>Languages</h1>
  <p class="muted">Edit the Pidgin and Ijaw (Izon) text for the main headings. Leave a box empty to use the default. The Ijaw option appears on the site once the <b>hero_title</b> row has Ijaw text, so please have a native Izon speaker write and check these.</p>
  <form method="post" action="/admin/languages"><table class="tbl lang-tbl"><thead><tr><th>Text</th><th>English</th><th>Pidgin</th><th>Izon (Ijaw)</th></tr></thead><tbody>
  ${LANG_KEYS.map((k) => `<tr><td><code>${k}</code></td><td>${T.en[k]}</td>
    <td><textarea name="pcm__${k}" rows="2" placeholder="${esc(T.pcm[k] || '')}">${esc(saved.pcm?.[k])}</textarea></td>
    <td><textarea name="ijo__${k}" rows="2" placeholder="${esc(hint[k]?.ijo || '')}">${esc(saved.ijo?.[k])}</textarea></td></tr>`).join('')}
  </tbody></table><p style="margin-top:1rem"><button class="btn btn-dark">Save translations</button></p></form>
  <p class="muted">Tip: in <code>hero_title</code>, wrap the highlighted word in &lt;em&gt;…&lt;/em&gt;.</p>`));
});
router.post('/languages', (req, res) => {
  const put = db.prepare('INSERT INTO translations (lang,key,value) VALUES (?,?,?) ON CONFLICT(lang,key) DO UPDATE SET value=excluded.value');
  const del = db.prepare('DELETE FROM translations WHERE lang=? AND key=?');
  for (const lang of ['pcm', 'ijo']) for (const k of LANG_KEYS) {
    const v = clip(req.body[`${lang}__${k}`], 600);
    // only <em> is allowed (for the highlighted headline word); everything else is escaped
    if (v) put.run(lang, k, esc(v).replace(/&lt;(\/?)em&gt;/g, '<$1em>')); else del.run(lang, k);
  }
  resetTranslations();
  back(res, 'languages', 'Translations saved.');
});

module.exports = router;
