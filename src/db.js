// SQLite database (Node's built-in node:sqlite). One file, no separate DB server needed.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'foundation.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT, pass_hash TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER, kind TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY, ref TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT,
  level TEXT, lga TEXT, school TEXT, story TEXT, doc_path TEXT, doc_name TEXT,
  status TEXT NOT NULL DEFAULT 'Received', admin_note TEXT, mentor_id INTEGER,
  sponsor_wanted INTEGER DEFAULT 0, sponsored INTEGER DEFAULT 0, public_alias TEXT, public_blurb TEXT,
  created TEXT DEFAULT CURRENT_TIMESTAMP, updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS student_updates (
  id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL, body TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, summary TEXT, body TEXT,
  goal INTEGER DEFAULT 0, active INTEGER DEFAULT 1, featured INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS donations (
  id INTEGER PRIMARY KEY, ref TEXT UNIQUE NOT NULL, name TEXT, email TEXT NOT NULL, amount INTEGER NOT NULL,
  frequency TEXT DEFAULT 'once', campaign_id INTEGER, application_id INTEGER, plan_code TEXT,
  status TEXT DEFAULT 'pending', mode TEXT DEFAULT 'live', anonymous INTEGER DEFAULT 0,
  created TEXT DEFAULT CURRENT_TIMESTAMP, paid_at TEXT);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, excerpt TEXT, body TEXT,
  image TEXT, category TEXT DEFAULT 'News', published INTEGER DEFAULT 1, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, starts TEXT NOT NULL, location TEXT, description TEXT,
  needs_volunteers INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS rsvps (
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, name TEXT NOT NULL, email TEXT, phone TEXT,
  volunteer INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS volunteer_hours (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE, event_id INTEGER, activity TEXT, hours REAL NOT NULL,
  approved INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tributes (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, relation TEXT, message TEXT NOT NULL,
  approved INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, email TEXT COLLATE NOCASE, phone TEXT,
  organisation TEXT, skills TEXT, message TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, name TEXT, email TEXT, subject TEXT, message TEXT, handled INTEGER DEFAULT 0,
  created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS subscribers (email TEXT PRIMARY KEY COLLATE NOCASE, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS stats (key TEXT PRIMARY KEY, label TEXT NOT NULL, value INTEGER DEFAULT 0, suffix TEXT DEFAULT '', sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS places (id INTEGER PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, note TEXT);
CREATE TABLE IF NOT EXISTS documents (id INTEGER PRIMARY KEY, title TEXT NOT NULL, file TEXT NOT NULL, category TEXT, year TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);


// ---- Migrations: safe on an existing database (only adds what is missing) ----
const hasCol = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((r) => r.name === c);
const addCol = (t, c, def) => { if (!hasCol(t, c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
addCol('places', 'category', "TEXT DEFAULT 'Education'");
addCol('places', 'lga', 'TEXT');
addCol('people', 'lga', 'TEXT');
addCol('people', 'capacity', 'INTEGER DEFAULT 2');
addCol('people', 'pref_level', 'TEXT');
addCol('tributes', 'photo', 'TEXT');
addCol('donations', 'source', 'TEXT');
db.exec(`
CREATE TABLE IF NOT EXISTS translations (lang TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (lang, key));
CREATE TABLE IF NOT EXISTS alert_subscribers (
  phone TEXT PRIMARY KEY, name TEXT, lga TEXT, active INTEGER DEFAULT 1, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, level TEXT DEFAULT 'info', lga TEXT,
  on_site INTEGER DEFAULT 1, sent INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS page_views (
  day TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL, views INTEGER DEFAULT 0, PRIMARY KEY (day, path, source));
`);

// One-time change: the flood banner used to be on by default. Turn it off once;
// staff switch a featured appeal on in Admin -> Campaigns when there is a real need.
if (db.prepare('PRAGMA user_version').get().user_version < 1) {
  db.exec("UPDATE campaigns SET featured=0 WHERE slug='flood-relief'");
  db.exec('PRAGMA user_version = 1');
}

// ---- First-run data: only facts from the CAC documents; everything else is added by staff in /admin ----
if (!db.prepare('SELECT 1 FROM campaigns LIMIT 1').get()) {
  const c = db.prepare('INSERT INTO campaigns (slug,title,summary,body,goal,featured) VALUES (?,?,?,?,?,?)');
  c.run('general', 'Where it is needed most', 'Flexible support across all our programmes.', 'Your gift goes wherever the need is greatest: scholarships, relief, health and youth programmes.', 0, 0);
  c.run('scholarships', 'Scholarships & Education', 'Keep indigent and deserving students in school.', 'Funds scholarships, educational grants, textbooks, uniforms and other learning materials.', 0, 0);
  c.run('flood-relief', 'Flood Relief Fund', 'Relief for families affected by flooding in riverine communities.', 'Bayelsa\'s riverine communities face flooding most years. This fund provides food, clean water, essentials and recovery support to affected families.', 0, 0);
  c.run('health', 'Health Enlightenment', 'Campaigns on good health practices.', 'Funds community and school health talks and hygiene outreach.', 0, 0);
  c.run('youth', 'Youth Leadership & Mentorship', 'Platforms for leadership and disciplined young people.', 'Funds mentorship circles and youth leadership workshops.', 0, 0);

  const s = db.prepare('INSERT INTO stats (key,label,value,suffix,sort) VALUES (?,?,?,?,?)');
  s.run('students', 'Students supported', 0, '', 1);
  s.run('materials', 'Learning kits given', 0, '', 2);
  s.run('families', 'Families given relief', 0, '', 3);
  s.run('communities', 'Communities reached', 0, '', 4);

  db.prepare('INSERT INTO places (name,lat,lng,note,category,lga) VALUES (?,?,?,?,?,?)')
    .run('Foundation office, Yenagoa', 4.9267, 6.2676, 'Registered office, off Opolo–Elebele Road', 'Office', 'Yenagoa');

  const d = db.prepare('INSERT INTO documents (title,file,category,year) VALUES (?,?,?,?)');
  d.run('CAC Certificate of Incorporation', '/docs/cac-certificate-of-incorporation.pdf', 'Registration', '2026');
  d.run('Constitution of the Foundation', '/docs/constitution.pdf', 'Governance', '2026');

  db.prepare('INSERT INTO posts (slug,title,excerpt,body,category,created) VALUES (?,?,?,?,?,?)').run(
    'foundation-registered-with-cac',
    'Mr Ororowa Ebiowe Legacy Foundation is officially registered',
    'The Corporate Affairs Commission has registered the Foundation as an Incorporated Trustee (IT No. 9970709).',
    'On 28 October 2026 the Corporate Affairs Commission of Nigeria registered the Mr Ororowa Ebiowe Legacy Foundation as an Incorporated Trustee, with registration number 9970709.\n\nThe Foundation is a not-for-profit, non-political organisation. Its purpose is to provide educational support and general humanitarian support for the less privileged in society.\n\nOur constitution commits us to scholarships and learning materials for indigent and deserving students, health and education enlightenment campaigns, relief for victims of flooding and other disasters, leadership and mentorship platforms for young people, and support for cultural activities.\n\nThank you to everyone who has encouraged us so far. This is only the beginning.',
    'News', '2026-10-28 12:00:00');
}

module.exports = db;
