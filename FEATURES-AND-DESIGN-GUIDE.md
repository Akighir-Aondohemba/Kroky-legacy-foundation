# Mr Ororowa Ebiowe Legacy Foundation: Website Features & Design Guide

The facts on the site come from the CAC Certificate of Incorporation, the Constitution and the CAC Status Report (IT No. 9970709, registered 28 Oct 2026, Active).

---

## Implementation status (v2)

All suggested features are now built into the platform (see README.md), except for these items, which need action from the Foundation:
- **Live payments**: built. Add your Paystack key after business verification.
- **Custom domain and email**: buy the domain and set `BASE_URL` and `CONTACT_EMAIL`.
- **Izon (Ijaw) text**: the language option is built. A native speaker enters the text in Admin → Languages, and it appears on the site once the main headline is filled in.
- **Automatic WhatsApp sending**: built. It needs a Meta WhatsApp Business account and an approved template (see README).
- **Policies**: templates are included and need legal review.
- **Automatic emails** (receipts, password resets): not included yet. Staff reset passwords from the dashboard.

---

## 1. Design direction: "Delta Heritage"

The site's look comes from Bayelsa's creeks and rivers. That makes it feel local and different from the usual stock-photo NGO template.

| Element | Choice | Why |
|---|---|---|
| **Primary colour** | Deep creek green `#0E3B36` | Mangroves and rivers. Calm and trustworthy, and it echoes the CAC certificate green |
| **Accent** | Palm-oil gold `#D9A441` | Warmth, hope and the "rising sun" of opportunity. Used for every call to action |
| **Secondary accent** | Terracotta `#B5542D` | Earth and culture. Used for small labels and the urgent appeal bar |
| **Background** | Warm cream `#FBF6EC` | Softer and more human than pure white |
| **Headings** | *Fraunces* (serif) | Dignified, like a memorial or legacy, but still modern |
| **Body text** | *Manrope* (sans) | Very readable on low-end phones |
| **Signature motif** | Flowing wave lines and a rising sun (in the logo, hero and dividers) | Ties together the river, the flood relief work and "a new dawn" |
| **Portrait arch** | The patriarch's photo sits in an arched frame | Feels like a memorial window. It is the emotional centre of a *legacy* site |

**Design principles:**
1. **Mobile first.** Most Nigerian visitors browse on phones, often on slow data. Keep images compressed (WebP, under 200KB each).
2. **Trust is visible.** The CAC number, "Active" status and the constitution's money rules appear in the hero, in a dedicated section and in the footer.
3. **Real faces over icons.** Once you have programme photos, use them. Authentic photos of beneficiaries (with consent) raise more support than anything else.
4. **One clear action per screen.** Gold buttons are always "Donate", "Apply" or "Support".

---

## 2. What was in the first static version

- Urgent **appeal bar** (Flood Relief), easy to change for each campaign
- Sticky **navigation** with Donate and Apply buttons, plus a mobile menu
- **Hero** with the mission, two calls to action, a CAC verification badge and a portrait frame
- **Our Story**: legacy, mission, vision and values (includes a placeholder for the biography)
- **Five programmes**, mapped directly to the 9 objectives in Article 3 of the Constitution
- **"How your gift travels"** transparency flow, based on Articles 8–11 and 13, with the registration facts
- **Scholarship** steps and an expression-of-interest form (with Bayelsa's 8 LGAs)
- **Donation widget**: amounts in ₦, one-time or monthly, a choice of fund, and a bank transfer fallback
- **Get Involved**: volunteer, sponsor a student, partner, mentor
- **Board of Trustees** (Chairman and Secretary)
- **FAQ**, **Contact** with a map, **newsletter** sign-up and a **WhatsApp** button
- Accessibility basics: keyboard focus, reduced-motion support, form labels, ARIA

---

## 3. Features to add, by priority

### Phase 1: before launch (essential)
1. **Online payments**: **Paystack** or **Flutterwave** (cards, bank transfer, USSD; monthly giving works through their subscription plans). Add **PayPal or Stripe** later for diaspora donors.
2. **Working forms**: connect them to Formspree, Google Forms or a small backend so applications and messages reach the team's inbox.
3. **Real content**: the patriarch's biography and portrait, programme photos, bank details and social media links.
4. **Custom domain and email**, e.g. `ebiowefoundation.org` with `info@`/`scholarships@` addresses instead of personal Gmail.
5. **Privacy and safeguarding policies**: required when you collect children's data (NDPA 2023 compliance).

### Phase 2: first 3–6 months (growth)
6. **Scholarship portal**: applicant accounts, document upload, status tracking ("Received → Shortlisted → Interview → Awarded"), and an admin review dashboard.
7. **Live impact counters**: students supported, relief packs given, communities reached. Only show real numbers, updated from your records.
8. **Stories / News blog**: beneficiary stories, outreach reports and photo galleries (a CMS like WordPress, Sanity or Decap lets non-technical staff post).
9. **Campaign pages with progress bars**, e.g. "Flood Relief 2027: ₦1.2m of ₦5m raised".
10. **Events calendar**: AGM, cultural shows, health outreach days, with RSVP.
11. **Sponsor-a-Student programme**: donors are matched to a student (anonymised) and get termly progress updates.

### Phase 3: standing out
12. **Transparency hub**: downloadable audited accounts, annual reports and the CAC certificate (to back the claims in Articles 10–11).
13. **Donor dashboard**: receipts, giving history, impact updates.
14. **Interactive impact map** of the Bayelsa communities you have reached.
15. **Volunteer portal**: sign up for specific outreach days, log hours, get certificates.
16. **Language support**: English plus Nigerian Pidgin and Ijaw greetings and headings, for warmth and local reach.
17. **Legacy wall / tribute page**: family and community members share memories of Mr Ororowa Ebiowe. Very fitting for a *legacy* foundation.
18. **Mentor matching**: professionals sign up and are paired with scholars.
19. **WhatsApp channel and broadcast** integration for flood alerts and relief updates.
20. **Analytics** (Google Analytics or Plausible) to learn which appeals work.

---

## 4. Content checklist for the family / team

- [ ] Biography of Mr Ororowa Ebiowe (300–600 words), plus 2–3 photos
- [ ] A favourite saying or quote of his (to replace the placeholder quote)
- [ ] Logo (or approve the wave-and-sun mark in the site)
- [ ] Bank name and account number for the Foundation's account
- [ ] Confirm which phone and email should be public (currently the Secretary's details from the CAC record)
- [ ] Scholarship eligibility, levels covered, application window
- [ ] Photos from any outreach (with consent forms for minors)
- [ ] Social media handles
- [ ] Trustee photos and short bios

---

## 5. Recommended tech stack

| Need | Simple option | Scalable option |
|---|---|---|
| Hosting | Netlify / Vercel / GitHub Pages (free) | Same, plus a custom domain |
| Pages and blog | This HTML site plus Decap CMS | Next.js + Sanity, or WordPress |
| Payments | Paystack payment links | Paystack inline checkout + webhooks |
| Forms | Formspree / Google Forms | Supabase or Firebase backend |
| Email list | Mailchimp / Brevo (free tier) | Same |
