const crypto = require('crypto');
const { adminRequest } = require('./_db');

// Keep the catalog separate from the adapters. A provider is not marked as
// connectable until an official, supported interface for the exact metric
// we want has been implemented and tested.
const PROVIDER_CATALOG = [
  {
    id: 'claude', name: 'Claude', productScope: 'consumer_subscription',
    connectionMode: 'unavailable', metricType: null, percentageSupported: false,
    available: false
  },
  {
    id: 'chatgpt', name: 'ChatGPT', productScope: 'consumer_subscription',
    connectionMode: 'unavailable', metricType: null, percentageSupported: false,
    available: false
  },
  {
    id: 'gemini', name: 'Gemini', productScope: 'consumer_subscription',
    connectionMode: 'unavailable', metricType: null, percentageSupported: false,
    available: false
  },
  {
    id: 'deepseek', name: 'DeepSeek', productScope: 'developer_api',
    connectionMode: 'api_key', metricType: 'api_balance', percentageSupported: false,
    available: true
  },
  {
    id: 'alice', name: 'Alice', productScope: 'consumer_subscription',
    connectionMode: 'unavailable', metricType: null, percentageSupported: false,
    available: false
  },
  {
    id: 'perplexity', name: 'Perplexity', productScope: 'consumer_subscription',
    connectionMode: 'unavailable', metricType: null, percentageSupported: false,
    available: false
  },
  {
    id: 'kling', name: 'Kling', productScope: 'consumer_subscription',
    connectionMode: 'unavailable', metricType: null, percentageSupported: false,
    available: false
  },
  {
    id: 'kimi', name: 'Kimi', productScope: 'consumer_subscription',
    connectionMode: 'unavailable', metricType: null, percentageSupported: false,
    available: false
  }
];

function encryptionKey() {
  const raw = (process.env.PROVIDER_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  let key;
  try { key = Buffer.from(raw, 'base64'); } catch (_) { key = null; }
  if (!key || key.length !== 32) {
    try { key = Buffer.from(raw, 'hex'); } catch (_) { key = null; }
  }
  return key && key.length === 32 ? key : null;
}

function encryptSecret(secret) {
  const key = encryptionKey();
  if (!key) {
    const error = new Error('provider_secret_storage_not_configured');
    error.code = 'provider_secret_storage_not_configured';
    throw error;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {
    encrypted_secret: encrypted.toString('base64'),
    secret_iv: iv.toString('base64'),
    secret_tag: cipher.getAuthTag().toString('base64')
  };
}

function decryptSecret(row) {
  const key = encryptionKey();
  if (!key) throw new Error('provider_secret_storage_not_configured');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(row.secret_iv, 'base64'));
  decipher.setAuthTag(Buffer.from(row.secret_tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(row.encrypted_secret, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

async function deepSeekBalance(apiKey) {
  const response = await fetch('https://api.deepseek.com/user/balance', {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  });
  if (response.status === 401 || response.status === 403) {
    const error = new Error('invalid_provider_key');
    error.code = 'invalid_provider_key';
    throw error;
  }
  if (!response.ok) {
    const error = new Error('provider_upstream_error');
    error.code = 'provider_upstream_error';
    throw error;
  }

  const payload = await response.json();
  const info = Array.isArray(payload.balance_infos) ? payload.balance_infos : [];
  const balances = info.map(item => ({
    currency: typeof item.currency === 'string' ? item.currency : null,
    amount: Number(item.total_balance),
    grantedBalance: Number(item.granted_balance || 0),
    toppedUpBalance: Number(item.topped_up_balance || 0)
  })).filter(item => item.currency && Number.isFinite(item.amount));

  if (!balances.length || typeof payload.is_available !== 'boolean') {
    const error = new Error('provider_response_invalid');
    error.code = 'provider_response_invalid';
    throw error;
  }

  // This is an API credit balance, not a quota percentage. DeepSeek's
  // is_available field says whether the balance is sufficient for API calls.
  return { isAvailable: payload.is_available, balances };
}

const PROVIDER_ADAPTERS = Object.freeze({
  deepseek: Object.freeze({
    id: 'deepseek',
    credentialField: 'apiKey',
    metricType: 'api_balance',
    read: deepSeekBalance
  })
});

function getProvider(providerId) {
  return PROVIDER_CATALOG.find(item => item.id === providerId) || null;
}

function getProviderAdapter(providerId) {
  return PROVIDER_ADAPTERS[providerId] || null;
}

async function getConnection(userId, provider) {
  const rows = await adminRequest(
    `provider_connections?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(provider)}&select=*`,
    { method: 'GET', headers: { Accept: 'application/json' } }
  );
  return rows[0] || null;
}

async function listConnections(userId) {
  return adminRequest(
    `provider_connections?user_id=eq.${encodeURIComponent(userId)}&select=provider,status,updated_at,last_checked_at,last_error_code`,
    { method: 'GET', headers: { Accept: 'application/json' } }
  );
}

async function upsertConnection(userId, provider, secretFields, status = 'connected') {
  const now = new Date().toISOString();
  await adminRequest('provider_connections?on_conflict=user_id,provider', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      user_id: userId,
      provider,
      ...secretFields,
      status,
      last_error_code: null,
      updated_at: now,
      last_checked_at: now
    })
  });
}

async function updateConnection(userId, provider, patch) {
  return adminRequest(
    `provider_connections?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(provider)}`,
    { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }) }
  );
}

async function deleteConnection(userId, provider) {
  return adminRequest(
    `provider_connections?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(provider)}`,
    { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
  );
}

async function recordMetric(userId, provider, metric) {
  const adapter = getProviderAdapter(provider);
  if (!adapter || !metric || !Array.isArray(metric.balances)) return;

  const now = new Date();
  for (const balance of metric.balances) {
    const latest = await adminRequest(
      `provider_metrics?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(provider)}&currency=eq.${encodeURIComponent(balance.currency)}&select=amount,currency,is_available,checked_at&order=checked_at.desc&limit=1`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    const previous = latest[0];
    const same = previous && Number(previous.amount) === balance.amount && Boolean(previous.is_available) === metric.isAvailable;
    const recent = previous && now.getTime() - Date.parse(previous.checked_at) < 30 * 60 * 1000;
    if (same && recent) continue;

    await adminRequest('provider_metrics', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: userId,
        provider,
        metric_type: adapter.metricType,
        amount: balance.amount,
        currency: balance.currency,
        is_available: metric.isAvailable,
        checked_at: now.toISOString()
      })
    });
  }
}

async function getMetricHistory(userId, provider, limit = 60) {
  return adminRequest(
    `provider_metrics?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(provider)}&select=amount,currency,is_available,checked_at&order=checked_at.desc&limit=${limit}`,
    { method: 'GET', headers: { Accept: 'application/json' } }
  );
}

module.exports = {
  PROVIDER_CATALOG,
  PROVIDER_ADAPTERS,
  getProvider,
  getProviderAdapter,
  encryptSecret,
  decryptSecret,
  deepSeekBalance,
  getConnection,
  listConnections,
  upsertConnection,
  updateConnection,
  deleteConnection,
  recordMetric,
  getMetricHistory
};
