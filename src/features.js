// Shared logic for appeal analytics, WhatsApp alerts and mentor matching.
const db = require('./db');

// ======================= Appeal analytics (privacy-friendly) =======================
// Counts page views per day, page and traffic source. No cookies, IP addresses or personal data are stored.
const BOT = /bot|crawl|spider|slurp|preview|monitor|curl|wget|python|headless/i;
const SOURCES = [
  [/whatsapp|wa\.me/i, 'WhatsApp'], [/facebook|fb\.|fbclid/i, 'Facebook'], [/instagram/i, 'Instagram'],
  [/twitter|t\.co|x\.com/i, 'X'], [/google/i, 'Google'], [/bing|yahoo|duckduckgo/i, 'Other search'],
  [/mail|newsletter/i, 'Email / newsletter'], [/sms|text/i, 'SMS'],
];
function sourceOf(req) {
  const tag = String(req.query.utm_source || req.query.src || '').slice(0, 40);
  if (tag) return (SOURCES.find(([re]) => re.test(tag)) || [null, tag.toLowerCase()])[1];
  if (req.query.fbclid) return 'Facebook';
  const ref = req.get('referer');
  if (!ref) return 'Direct';
  try {
    const host = new URL(ref).host;
    if (host === req.get('host')) return 'This website';
    return (SOURCES.find(([re]) => re.test(host)) || [null, 'Other websites'])[1];
  } catch { return 'Direct'; }
}
const TRACKED = /^\/(|donate|sponsor|campaigns\/[\w-]+|scholarships|alerts)$/;
function trackView(req) {
  if (req.method !== 'GET' || req.isAdmin || BOT.test(req.get('user-agent') || '')) return;
  const p = req.path.replace(/\/$/, '') || '/';
  if (!TRACKED.test(p === '/' ? '/' : p)) return;
  const day = new Date().toISOString().slice(0, 10);
  db.prepare(`INSERT INTO page_views (day,path,source,views) VALUES (?,?,?,1)
    ON CONFLICT(day,path,source) DO UPDATE SET views=views+1`).run(day, p, sourceOf(req));
}
// Adds ?utm_source=... to share links so we can see which channel brings donors.
const tagged = (url, source) => url + (url.includes('?') ? '&' : '?') + 'utm_source=' + encodeURIComponent(source);

// ======================= WhatsApp alerts =======================
// Nigerian numbers to international format without "+": 0803... -> 234803...
function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = '234' + d.slice(1);
  else if (d.length === 10 && /^[789]/.test(d)) d = '234' + d;
  return d.length >= 11 && d.length <= 15 ? d : '';
}
const wa = {
  token: process.env.WHATSAPP_TOKEN || '',
  phoneId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  template: process.env.WHATSAPP_TEMPLATE || 'flood_alert',
  lang: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
};
const waApiReady = () => !!(wa.token && wa.phoneId);

// WhatsApp Cloud API: messages a business starts must use a template approved by Meta.
// The template needs one body variable ({{1}}), which receives the alert text.
async function sendTemplate(to, text) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${wa.phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${wa.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to, type: 'template',
      template: { name: wa.template, language: { code: wa.lang }, components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\s*\n\s*/g, ' ').slice(0, 1000) }] }] },
    }),
  });
  if (!r.ok) throw new Error(`WhatsApp API ${r.status}: ${(await r.text()).slice(0, 200)}`);
}
const alertRecipients = (lga) => (lga
  ? db.prepare('SELECT phone,name FROM alert_subscribers WHERE active=1 AND (lga=? OR lga IS NULL OR lga=\'\')').all(lga)
  : db.prepare('SELECT phone,name FROM alert_subscribers WHERE active=1').all());
const alertText = (a) => `${a.level === 'urgent' ? '⚠️ ' : ''}${a.title}\n\n${a.body}\n\n— Mr Ororowa Ebiowe Legacy Foundation`;

// Sends in the background, about one message a second, and records the counts on the alert.
async function broadcast(alertId) {
  const a = db.prepare('SELECT * FROM alerts WHERE id=?').get(alertId);
  if (!a || !waApiReady()) return;
  for (const s of alertRecipients(a.lga)) {
    try { await sendTemplate(s.phone, `${a.title}: ${a.body}`); db.prepare('UPDATE alerts SET sent=sent+1 WHERE id=?').run(a.id); }
    catch (e) { console.error('[whatsapp]', s.phone.slice(0, 6) + '…', e.message); db.prepare('UPDATE alerts SET failed=failed+1 WHERE id=?').run(a.id); }
    await new Promise((r) => setTimeout(r, 1000));
  }
}
const activeAlert = () => db.prepare("SELECT * FROM alerts WHERE on_site=1 AND created >= datetime('now','-14 days') ORDER BY id DESC LIMIT 1").get();

// ======================= Mentor matching =======================
// Career fields and the words that point to them in a mentor's profession or a student's story.
const FIELDS = {
  'Medicine & health': ['doctor', 'medicine', 'medical', 'nurse', 'nursing', 'health', 'pharmac', 'surgeon', 'dentist', 'hospital', 'biology'],
  'Engineering': ['engineer', 'petroleum', 'mechanical', 'electrical', 'civil', 'chemical', 'oil', 'gas', 'physics'],
  'Law': ['law', 'lawyer', 'legal', 'barrister', 'judge', 'justice'],
  'Technology': ['computer', 'software', 'coding', 'programming', 'ict', 'tech', 'developer', 'data', 'it '],
  'Business & finance': ['business', 'account', 'bank', 'finance', 'economics', 'entrepreneur', 'trade', 'marketing'],
  'Education': ['teacher', 'teaching', 'education', 'lecturer', 'school'],
  'Agriculture & fisheries': ['farm', 'agric', 'fish', 'crop', 'livestock'],
  'Arts, media & culture': ['art', 'music', 'media', 'journalis', 'writer', 'design', 'film', 'culture', 'fashion'],
  'Public service': ['government', 'civil service', 'politic', 'administration', 'military', 'police', 'air force', 'navy'],
};
const fieldsIn = (text) => {
  const t = ' ' + String(text || '').toLowerCase() + ' ';
  return Object.keys(FIELDS).filter((f) => FIELDS[f].some((w) => t.includes(w)));
};
const menteeCount = (mentorId) => db.prepare("SELECT COUNT(*) n FROM applications WHERE mentor_id=? AND status<>'Not selected'").get(mentorId).n;

// Ranks mentors for one student: shared career field, same LGA, preferred level, and free capacity.
function suggestMentors(app, limit = 3) {
  const want = fieldsIn(`${app.story} ${app.school}`);
  return db.prepare("SELECT * FROM people WHERE kind='mentor'").all().map((m) => {
    const load = menteeCount(m.id), cap = m.capacity || 2;
    if (load >= cap && m.id !== app.mentor_id) return null;
    const theirs = fieldsIn(m.skills), shared = want.filter((f) => theirs.includes(f));
    let score = 0; const why = [];
    if (shared.length) { score += 3; why.push(shared.join(', ')); }
    if (m.lga && m.lga === app.lga) { score += 2; why.push('same LGA'); }
    if (m.pref_level && m.pref_level === app.level) { score += 2; why.push(app.level); }
    score += (cap - load) / cap; // prefer mentors with more room
    if (!why.length) why.push('has capacity');
    return { ...m, score, why: why.join(' · '), load, cap };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, limit);
}

module.exports = {
  trackView, sourceOf, tagged, normPhone, waApiReady, alertRecipients, alertText, broadcast, activeAlert,
  FIELDS, fieldsIn, suggestMentors, menteeCount,
};
