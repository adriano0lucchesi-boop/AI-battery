// Dodo Payments webhook. Access is granted only after a verified server-to-server event.
const crypto = require('crypto');
const { getBilling, updateBilling } = require('./_db');

async function rawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function verify(body, headers) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signature = headers['webhook-signature'];
  const secret = process.env.DODO_PAYMENTS_WEBHOOK_KEY || '';
  if (!id || !timestamp || !signature || !secret) return false;
  if (!/^\d+$/.test(String(timestamp)) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  let key;
  try { key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64'); } catch { return false; }
  if (!key.length) return false;
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
  return String(signature).split(' ').some(part => {
    const [version, encoded] = part.split(',');
    if (version !== 'v1' || !encoded) return false;
    let supplied;
    try { supplied = Buffer.from(encoded, 'base64'); } catch { return false; }
    return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  });
}

const STATUS = {
  'subscription.active': 'active',
  'subscription.renewed': 'active',
  'subscription.past_due': 'past_due',
  'subscription.on_hold': 'on_hold',
  'subscription.cancelled': 'cancelled',
  'subscription.expired': 'expired',
  'subscription.failed': 'failed'
};

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const body = await rawBody(req);
    if (!verify(body, req.headers)) return res.status(400).send('Invalid webhook signature');
    const event = JSON.parse(body);
    const data = event.data || {};
    const status = STATUS[event.type];
    const userId = data.metadata?.user_id || data.subscription_data?.metadata?.user_id;
    if (status && userId && /^[0-9a-f-]{36}$/i.test(userId)) {
      const eventAt = Date.parse(event.timestamp) || Number(req.headers['webhook-timestamp']) * 1000 || Date.now();
      const current = await getBilling(userId);
      if (current && (!current.last_event_at || eventAt >= Date.parse(current.last_event_at))) {
        await updateBilling(userId, {
          status,
          subscription_id: data.subscription_id || current.subscription_id || null,
          customer_id: data.customer?.customer_id || current.customer_id || null,
          last_event_at: new Date(eventAt).toISOString()
        });
      }
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('webhook endpoint:', error.message);
    return res.status(500).json({ error: 'webhook_processing_failed' });
  }
};
module.exports.config = { api: { bodyParser: false } };
