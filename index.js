const { getUser } = require('../_auth');
const { PROVIDER_CATALOG, listConnections, getMetricHistory } = require('../_providers');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const connections = await listConnections(user.id);
    const byProvider = new Map(connections.map(item => [item.provider, item]));
    const providers = [];

    for (const item of PROVIDER_CATALOG) {
      const connection = byProvider.get(item.id);
      const connected = Boolean(connection && connection.status === 'connected');
      let metric = null;
      let history = [];

      if (item.id === 'deepseek' && connection) {
        history = await getMetricHistory(user.id, item.id);
        const latestByCurrency = new Map();
        for (const row of history) {
          if (!latestByCurrency.has(row.currency)) latestByCurrency.set(row.currency, row);
        }
        const latestRows = [...latestByCurrency.values()];
        if (latestRows.length) {
          const first = latestRows[0];
          metric = {
            isAvailable: Boolean(first.is_available),
            balances: latestRows.map(row => ({
              amount: Number(row.amount),
              currency: row.currency
            })),
            checkedAt: latestRows.reduce((latest, row) =>
              Date.parse(row.checked_at) > Date.parse(latest) ? row.checked_at : latest,
              latestRows[0].checked_at
            )
          };
        }
      }

      providers.push({
        ...item,
        connected,
        status: connection?.status || 'not_connected',
        lastErrorCode: connection?.last_error_code || null,
        lastCheckedAt: connection?.last_checked_at || null,
        metric,
        history: history.slice().reverse().map(row => ({
          amount: Number(row.amount),
          currency: row.currency,
          isAvailable: Boolean(row.is_available),
          checkedAt: row.checked_at
        }))
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ providers });
  } catch (error) {
    console.error('provider list endpoint:', error.message);
    return res.status(500).json({ error: 'provider_data_unavailable' });
  }
};
