const { getUser } = require('./_auth');
const { ensureBilling } = require('./_db');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    if (!process.env.DODO_PAYMENTS_API_KEY || !process.env.DODO_PRODUCT_ID) {
      return res.status(503).json({ error: 'payments_not_configured' });
    }

    const billing = await ensureBilling(user.id);
    if (['active', 'past_due'].includes(billing.status)) {
      return res.status(409).json({ error: 'subscription_already_active' });
    }

    // Trial is calculated on the server and cannot be extended by editing browser storage.
    const trialEndsAt = Date.parse(billing.trial_started_at) + 7 * 86400000;
    const trialDays = Math.max(0, Math.min(7, Math.ceil((trialEndsAt - Date.now()) / 86400000)));
    const baseUrl = (process.env.APP_URL || `https://${req.headers.host}`).replace(/\/$/, '');
    const apiBase = process.env.DODO_ENV === 'live'
      ? 'https://live.dodopayments.com'
      : 'https://test.dodopayments.com';

    const checkoutBody = {
      product_cart: [{ product_id: process.env.DODO_PRODUCT_ID, quantity: 1 }],
      customer: { email: user.email },
      return_url: `${baseUrl}/?checkout=return`,
      metadata: { user_id: user.id }
    };
    if (trialDays > 0) {
      checkoutBody.subscription_data = { trial_period_days: trialDays };
    }

    const response = await fetch(`${apiBase}/checkouts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.DODO_PAYMENTS_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(checkoutBody)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.checkout_url) {
      console.error('Dodo checkout error:', response.status, JSON.stringify(result).slice(0, 500));
      return res.status(502).json({ error: 'checkout_creation_failed' });
    }
    return res.status(200).json({ url: result.checkout_url });
  } catch (error) {
    console.error('checkout endpoint:', error.message);
    return res.status(500).json({ error: 'checkout_unavailable' });
  }
};
