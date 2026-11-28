const { getUser } = require('../_auth');
const { getProviderAdapter, getConnection, decryptSecret, recordMetric, updateConnection } = require('../_providers');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const provider = typeof req.body?.provider === 'string' ? req.body.provider : 'deepseek';
    const adapter = getProviderAdapter(provider);
    if (!adapter) return res.status(200).json({ synced: false, reason: 'provider_not_supported' });

    const connection = await getConnection(user.id, provider);
    if (!connection || connection.status !== 'connected') {
      return res.status(200).json({ synced: false, reason: 'not_connected' });
    }

    try {
      const metric = await adapter.read(decryptSecret(connection));
      await recordMetric(user.id, provider, metric);
      await updateConnection(user.id, provider, {
        status: 'connected',
        last_checked_at: new Date().toISOString(),
        last_error_code: null
      });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ synced: true, metric });
    } catch (error) {
      if (error.code === 'invalid_provider_key') {
        await updateConnection(user.id, provider, {
          status: 'invalid',
          last_checked_at: new Date().toISOString(),
          last_error_code: 'invalid_provider_key'
        });
        return res.status(200).json({ synced: false, reason: 'invalid_provider_key' });
      }
      throw error;
    }
  } catch (error) {
    console.error('provider sync endpoint:', error.message);
    return res.status(502).json({ error: 'provider_sync_failed' });
  }
};
