const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

async function adminRequest(path, options = {}) {
  if (!SUPABASE_URL || !SERVICE_KEY) throw new Error('Supabase server configuration is missing');
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Supabase database request failed (${response.status}): ${body.slice(0, 300)}`);
  return body ? JSON.parse(body) : null;
}

async function getBilling(userId) {
  const rows = await adminRequest(`user_billing?user_id=eq.${encodeURIComponent(userId)}&select=*`, {
    method: 'GET', headers: { Accept: 'application/json' }
  });
  return rows[0] || null;
}

async function ensureBilling(userId) {
  let row = await getBilling(userId);
  if (row) return row;
  await adminRequest('user_billing?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: userId, trial_started_at: new Date().toISOString(), status: 'trialing' })
  });
  row = await getBilling(userId);
  if (!row) throw new Error('Could not initialize billing record');
  return row;
}

async function updateBilling(userId, patch) {
  return adminRequest(`user_billing?user_id=eq.${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() })
  });
}

module.exports = { adminRequest, getBilling, ensureBilling, updateBilling };
