const { getUser } = require('../_auth');
const { getProviderAdapter, deleteConnection } = require('../_providers');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    const { provider } = req.body || {};
    if (!getProviderAdapter(provider)) return res.status(409).json({ error: 'provider_not_supported' });
    await deleteConnection(user.id, provider);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ disconnected: true });
  } catch (error) {
    console.error('provider disconnect endpoint:', error.message);
    return res.status(500).json({ error: 'provider_disconnect_failed' });
  }
};
