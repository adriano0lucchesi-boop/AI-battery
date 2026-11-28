const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.PROVIDER_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
const {
  encryptSecret,
  decryptSecret,
  PROVIDER_CATALOG,
  PROVIDER_ADAPTERS,
  getProviderAdapter,
  deepSeekBalance
} = require('../api/_providers');

test('provider API key is encrypted and can be decrypted by server code', () => {
  const secret = 'deepseek-test-secret-do-not-use';
  const encrypted = encryptSecret(secret);
  assert.notEqual(encrypted.encrypted_secret, Buffer.from(secret).toString('base64'));
  assert.equal(decryptSecret(encrypted), secret);
});

test('provider catalogue includes the requested eight services', () => {
  assert.deepEqual(PROVIDER_CATALOG.map(x => x.id), [
    'claude', 'chatgpt', 'gemini', 'deepseek', 'alice', 'perplexity', 'kling', 'kimi'
  ]);
});

test('only a verified official adapter is enabled in this build', () => {
  assert.deepEqual(Object.keys(PROVIDER_ADAPTERS), ['deepseek']);
  assert.equal(PROVIDER_CATALOG.find(x => x.id === 'deepseek').available, true);
  assert.equal(PROVIDER_CATALOG.find(x => x.id === 'deepseek').percentageSupported, false);
  for (const provider of PROVIDER_CATALOG.filter(x => x.id !== 'deepseek')) {
    assert.equal(provider.available, false);
    assert.equal(getProviderAdapter(provider.id), null);
  }
});

test('DeepSeek adapter reads official API credit balances without inventing a quota percentage', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.deepseek.com/user/balance');
    assert.match(options.headers.Authorization, /^Bearer /);
    return new Response(JSON.stringify({
      is_available: true,
      balance_infos: [
        { currency: 'CNY', total_balance: '110.00', granted_balance: '10.00', topped_up_balance: '100.00' },
        { currency: 'USD', total_balance: '12.50', granted_balance: '2.50', topped_up_balance: '10.00' }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const metric = await deepSeekBalance('test-deepseek-key');
  assert.equal(metric.isAvailable, true);
  assert.deepEqual(metric.balances.map(x => x.currency), ['CNY', 'USD']);
  assert.equal(metric.balances[1].amount, 12.5);
  assert.equal(Object.hasOwn(metric, 'percentage'), false);
  assert.equal(Object.hasOwn(metric, 'remainingQuota'), false);
});

test('DeepSeek insufficient-balance response is not interpreted as an account ban', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async () => new Response(JSON.stringify({
    is_available: false,
    balance_infos: [{ currency: 'USD', total_balance: '0.25', granted_balance: '0.25', topped_up_balance: '0.00' }]
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  const metric = await deepSeekBalance('test-deepseek-key');
  assert.equal(metric.isAvailable, false);
  assert.equal(metric.balances[0].amount, 0.25);
});
