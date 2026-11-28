const { getUser } = require('./_auth');
const { ensureBilling } = require('./_db');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    const billing = await ensureBilling(user.id);
    const active = ['active', 'past_due'].includes(billing.status);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      active,
      status: billing.status,
      trialStart: Date.parse(billing.trial_started_at),
      trialEndsAt: Date.parse(billing.trial_started_at) + 7 * 86400000
    });
  } catch (error) {
    console.error('status endpoint:', error.message);
    return res.status(500).json({ error: 'billing_status_unavailable' });
  }
};
