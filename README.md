# Mr Ororowa Ebiowe Legacy Foundation: Website & Management Platform

A complete website for the Foundation (CAC IT No. 9970709), with online donations, scholarship applications, sponsorship, events, volunteering and a staff dashboard.

Built with Node.js (22.5 or newer) and a single SQLite database file. There are only two dependencies (Express and Multer) and no separate database server, so it runs cheaply on almost any host.

---

## Run it on your computer

```bash
npm install
```

```bash
ADMIN_PASSWORD=choose-a-password npm start
```

Open http://localhost:3000. The staff dashboard is at http://localhost:3000/admin.

Until a Paystack key is added, donations run in **demo mode**: they are recorded and receipted, but no money is taken. Pages show a "Demo mode" notice.

---

## What's included

### Public website
| Page | What it does |
|---|---|
| `/` Home | Hero, impact counters, featured appeal with a progress bar, programmes, transparency flow, latest stories and events |
| `/about` | Story, mission, vision, values, the 9 constitutional objectives, trustees |
| `/legacy` | **Legacy wall**: visitors share memories of Mr Ororowa Ebiowe (moderated before publishing) |
| `/programmes` | The five programmes plus every fund with its progress |
| `/campaigns/:slug` | **Campaign page** with a progress bar, recent supporters and WhatsApp/Facebook/X share buttons |
| `/donate` | **Paystack** card, transfer and USSD payments, one-time or **monthly**, choice of fund, anonymous option, bank transfer details, optional Stripe/PayPal links for donors abroad |
| `/receipt/:ref` | Printable donation receipt (save as PDF) |
| `/scholarships` | **Online application** with document upload (PDF/JPG/PNG, kept private) and a consent checkbox |
| `/scholarships/track` | **Status tracker** (Received → Under review → Shortlisted → Interview → Awarded) using the reference number and phone |
| `/sponsor` | **Sponsor a Student**: anonymised student profiles; sponsors get termly updates |
| `/stories` | **Blog / news** with categories, cover images and photo galleries |
| `/events` | **Events calendar** with RSVP, volunteer sign-up and "Add to calendar" (.ics) |
| `/impact` | **Interactive impact map** (OpenStreetMap) of the communities reached, plus counters |
| `/transparency` | **Transparency hub**: CAC certificate, constitution, annual reports, audited accounts and online giving totals |
| `/get-involved` | Volunteer, **mentor** and partner sign-ups |
| `/contact` | Contact form, map and FAQ |
| `/privacy`, `/safeguarding` | Policy templates (NDPA 2023), to be reviewed by a lawyer |

Also: an **English / Nigerian Pidgin** language switch, a newsletter sign-up, a WhatsApp chat button, an optional WhatsApp channel link, optional Plausible or Google Analytics, a sitemap and robots.txt.

### Phase 3 features
| Feature | Where | Notes |
|---|---|---|
| Transparency hub | `/transparency` | Grouped: audited accounts, annual reports, registration, governance. Upload PDFs in Admin → Documents |
| Donor dashboard | `/account` | Giving history, receipts, **yearly giving statement**, sponsored-student updates, latest stories |
| Impact map | `/impact` | Pins coloured by type of work (education, flood relief, health, youth, culture), filters, LGA count. Add pins in Admin → Impact & map |
| Volunteer portal | `/account`, `/events` | One-click sign-up for outreach days that need volunteers, hour logging, approval, certificate |
| Languages | Language menu | English, Pidgin and **Izon (Ijaw)**. Edit text in Admin → Languages. Izon appears once its headline is filled in by a native speaker |
| Legacy wall | `/legacy` | Tributes with an optional photo, which stays private until approved |
| Mentor matching | Admin → Mentor matching | Mentors give field, LGA, preferred level and capacity. Suggestions are ranked by career field found in the student's story, LGA, level and free places. One-click assign. Students see their mentor on the tracker |
| WhatsApp alerts | `/alerts`, Admin → WhatsApp alerts | Opt-in sign-up by LGA, STOP/unsubscribe, a site-wide banner for 14 days, an alert archive, copy-to-channel, a CSV for WhatsApp Business broadcast lists, one-by-one wa.me links, and optional **automatic sending** through the WhatsApp Cloud API |
| Appeal analytics | Admin → Appeal performance | Views, gifts, amount raised and conversion per appeal and per channel (WhatsApp, Facebook, direct…), with no cookies. Share links are tagged automatically; add `?utm_source=radio` etc. to your own links. With Plausible or GA, donations are also sent as conversion events |

**Automatic WhatsApp sending (optional):** create a Meta Business account and a WhatsApp Business number in the WhatsApp Cloud API, and get a message template approved (for example `flood_alert`, with the body "{{1}}"). Then set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_TEMPLATE` on Render. Without them, staff broadcast through the channel, a broadcast list or the one-by-one links.

### Accounts (`/account`)
One account for donors, sponsors, volunteers and mentors:
- **Donor dashboard**: total given, giving history, receipts, latest impact stories
- **Sponsor updates**: termly progress posts for the students you sponsor
- **Volunteer portal**: upcoming RSVPs, log hours, download a **volunteer certificate** once hours are approved
- **Mentor view**: scholars assigned to you (first name, level and school only)

### Staff dashboard (`/admin`)
Overview counts, plus:
- **Scholarships**: review, download documents, set status, write a message for the tracker, **assign a mentor**, list the student for sponsorship (alias only), post termly updates, export CSV
- **Donations** (CSV export) and **Campaigns** (goals, featured appeal, active or inactive)
- **Stories** (write, edit, upload images), **Events** (RSVP lists as CSV)
- **Volunteers & partners**, **Hours** approval, **Tributes** moderation, **Messages**
- **Impact counters and map pins**, **Documents** (upload annual reports and audited accounts)
- **Subscribers** (CSV for Mailchimp or Brevo), **Accounts** (password resets)

---

## Before going live (checklist)

1. **Paystack**: create an account at paystack.com and complete business verification with the CAC documents. Set `PAYSTACK_SECRET_KEY`, and set the webhook URL to `https://YOUR-DOMAIN/webhooks/paystack`. The webhook confirms payments and records monthly renewals automatically.
2. **Domain and email**: buy a domain (for example, from a `.org.ng` or `.org` registrar), set `BASE_URL`, and create `info@` and `scholarships@` addresses, then update `CONTACT_EMAIL`.
3. **Content**: add the portrait as `public/img/patriarch.jpg`, write the biography in `src/public.js` (search for "Content to add"), set the bank details, the scholarship criteria and the social media links.
4. **Admin password**: set a long, unique `ADMIN_PASSWORD`. If it is missing, a temporary one is printed in the server log at every start.
5. **Legal review** of the privacy and safeguarding policies, and **native-speaker review** of the Pidgin text (in `src/lib.js`).
6. **Backups**: back up the `DATA_DIR` folder (database and uploads) regularly.

All settings are listed in `.env.example`.

---

## GitHub Pages (free static version)

GitHub Pages can only host fixed files, so it runs a **static copy** of the public website:
- All public pages, stories, campaigns and events are included, with English text.
- Forms (contact, scholarship, volunteer, tributes, RSVPs, donations) open **WhatsApp or email** with the details already filled in. Donations are completed by bank transfer.
- Not available without a server: card payments, accounts, the application tracker, document uploads, the Pidgin switch and the staff dashboard.

To publish changes:

```bash
npm run export
```

This writes the site to `dist/`. Copy the contents of `dist/` to the `gh-pages` branch and push; Pages serves that branch.
To include content edited in a running copy of the full app, set `DATA_DIR` to that app's data folder before exporting.
For a custom domain, set `BASE_PATH=` (empty) and `SITE_URL=https://your-domain.org`, then add the domain in the repository's Settings → Pages.

---

## Deploying

The app needs a host that runs Node.js and has a **persistent disk** for `DATA_DIR`.

- **Render.com**: New Web Service from your GitHub repo. Build command `npm install`, start command `npm start`. Add a Disk mounted at `/data`, set `DATA_DIR=/data`, and add the environment variables.
- **Railway / Fly.io / any VPS**: use the included `Dockerfile` and mount a volume at `/data`.
- **A Nigerian VPS** (e.g. Whogohost, Qservers): install Node 22, run `npm install && npm start` behind Nginx with HTTPS (Let's Encrypt), and keep it running with `pm2`.

---

## Project structure

```
src/server.js     app setup, security headers, cross-site protection, webhook
src/db.js         database schema and first-run data (facts from the CAC documents only)
src/lib.js        settings, layout, language strings, sessions, helpers
src/public.js     public pages
src/account.js    donor / volunteer / mentor accounts
src/admin.js      staff dashboard
src/payments.js   Paystack (one-time, monthly, verification, webhook)
public/           styles, scripts, logo, CAC documents
data/             database, uploaded images and private applicant documents (created automatically)
```

## Security notes
- Passwords are hashed with scrypt, and sessions use HttpOnly SameSite cookies.
- Form posts from other websites are rejected. Paystack webhooks are verified with HMAC-SHA512.
- All user content is escaped, so no HTML or script injection is possible.
- Applicants' documents are stored outside the public folder and only staff can download them.
- Tributes are moderated, and sponsorship profiles use aliases. CSV exports guard against spreadsheet formula injection.
- Tribute photos are kept outside the public folder until staff approve them. Visit counting stores no cookies, IP addresses or personal data, and ignores bots.
- Not yet included: sending emails automatically (e.g. password-reset links and receipt emails). Staff can reset passwords from the dashboard. Add an email provider (Brevo, Resend or Mailgun) if you want automatic emails.
