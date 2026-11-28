const { getUser } = require('../_auth');
const { getProviderAdapter, encryptSecret, upsertConnection, recordMetric } = require('../_providers');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const { provider } = req.body || {};
    const adapter = getProviderAdapter(provider);
    if (!adapter) return res.status(409).json({ error: 'provider_not_supported' });

    const credential = req.body?.[adapter.credentialField];
    if (typeof credential !== 'string' || credential.trim().length < 12 || credential.trim().length > 300) {
      return res.status(400).json({ error: 'invalid_credential_format' });
    }

    const secret = credential.trim();
    const metric = await adapter.read(secret);
    const encrypted = encryptSecret(secret);
    await upsertConnection(user.id, provider, encrypted);
    await recordMetric(user.id, provider, metric);

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ connected: true, metric, checkedAt: new Date().toISOString() });
  } catch (error) {
    if (error.code === 'invalid_provider_key') return res.status(400).json({ error: 'invalid_provider_key' });
    if (error.code === 'provider_secret_storage_not_configured') return res.status(503).json({ error: 'provider_secret_storage_not_configured' });
    if (error.code === 'provider_response_invalid') return res.status(502).json({ error: 'provider_response_invalid' });
    console.error('provider connect endpoint:', error.message);
    return res.status(502).json({ error: 'provider_connection_failed' });
  }
};
