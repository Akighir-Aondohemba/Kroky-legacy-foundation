// Paystack integration (cards, bank transfer, USSD). Docs: https://paystack.com/docs/api/
// Without PAYSTACK_SECRET_KEY the site runs in DEMO mode: donations are recorded and marked "demo".
const crypto = require('node:crypto');
const db = require('./db');
const { config } = require('./lib');

const API = 'https://api.paystack.co';
const live = () => !!config.paystackSecret;

async function paystack(method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${config.paystackSecret}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status === false) throw new Error(j.message || `Paystack error ${r.status}`);
  return j.data;
}

// Returns the URL to send the donor to.
async function startPayment(donation) {
  if (!live()) {
    db.prepare("UPDATE donations SET status='success', mode='demo', paid_at=CURRENT_TIMESTAMP WHERE id=?").run(donation.id);
    return `/donate/thanks?reference=${encodeURIComponent(donation.ref)}`;
  }
  const payload = {
    email: donation.email,
    amount: donation.amount * 100, // kobo
    reference: donation.ref,
    currency: 'NGN',
    callback_url: `${config.baseUrl}/donate/thanks`,
    metadata: { donation_id: donation.id, campaign_id: donation.campaign_id, application_id: donation.application_id, name: donation.name },
  };
  if (donation.frequency === 'monthly') {
    // A plan per amount keeps monthly giving flexible; Paystack then charges the donor every month.
    const plan = await paystack('POST', '/plan', { name: `Monthly gift ₦${donation.amount}`, interval: 'monthly', amount: donation.amount * 100, currency: 'NGN' });
    payload.plan = plan.plan_code;
    db.prepare('UPDATE donations SET plan_code=? WHERE id=?').run(plan.plan_code, donation.id);
  }
  const data = await paystack('POST', '/transaction/initialize', payload);
  return data.authorization_url;
}

function markPaid(ref, amountKobo) {
  const d = db.prepare('SELECT * FROM donations WHERE ref=?').get(ref);
  if (!d || d.status === 'success') return d;
  if (amountKobo != null && Math.round(amountKobo / 100) < d.amount) return d; // underpaid: leave pending for review
  db.prepare("UPDATE donations SET status='success', paid_at=CURRENT_TIMESTAMP WHERE id=?").run(d.id);
  return db.prepare('SELECT * FROM donations WHERE id=?').get(d.id);
}

async function verify(ref) {
  const d = db.prepare('SELECT * FROM donations WHERE ref=?').get(ref);
  if (!d || d.status === 'success' || !live()) return d;
  try {
    const data = await paystack('GET', `/transaction/verify/${encodeURIComponent(ref)}`);
    if (data.status === 'success') return markPaid(ref, data.amount);
    if (['failed', 'abandoned', 'reversed'].includes(data.status)) db.prepare("UPDATE donations SET status='failed' WHERE id=?").run(d.id);
  } catch (e) { console.error('[paystack verify]', e.message); }
  return db.prepare('SELECT * FROM donations WHERE ref=?').get(ref);
}

// Webhook: Paystack signs the raw body with HMAC-SHA512 using your secret key.
function handleWebhook(rawBody, signature) {
  if (!live()) return false;
  const expected = crypto.createHmac('sha512', config.paystackSecret).update(rawBody).digest('hex');
  const sig = String(signature || '');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const evt = JSON.parse(rawBody.toString('utf8'));
  if (evt.event === 'charge.success') {
    const data = evt.data;
    const existing = db.prepare('SELECT id FROM donations WHERE ref=?').get(data.reference);
    if (existing) markPaid(data.reference, data.amount);
    else if (data.plan && data.plan.plan_code) {
      // Monthly renewal: new reference from Paystack, copy details from the original gift.
      const orig = db.prepare('SELECT * FROM donations WHERE plan_code=? ORDER BY id LIMIT 1').get(data.plan.plan_code);
      if (orig) db.prepare(`INSERT INTO donations (ref,name,email,amount,frequency,campaign_id,application_id,plan_code,status,mode,anonymous,paid_at)
        VALUES (?,?,?,?, 'monthly',?,?,?, 'success','live',?, CURRENT_TIMESTAMP)`)
        .run(data.reference, orig.name, orig.email, Math.round(data.amount / 100), orig.campaign_id, orig.application_id, orig.plan_code, orig.anonymous);
    }
  }
  return true;
}

module.exports = { startPayment, verify, handleWebhook, live };
