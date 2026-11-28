# AI Battery — verified AI quota & API monitor (v4)

AI Battery is a Supabase-authenticated dashboard for checking AI-provider data only when a provider exposes it through an official, supported interface. It does not ask users to enter their chat usage manually, scrape private account pages, collect provider website passwords, or invent a battery percentage.

## Provider coverage in this build

| Service | Connection in this build | Exact meaning of returned data |
|---|---|---|
| Claude | Not enabled | Personal claude.ai quota is not connected. Claude Console organization/API reports are a different data scope. |
| ChatGPT | Not enabled | Personal ChatGPT plan quota is not connected. OpenAI API organization usage is a separate product. |
| Gemini | Not enabled | Personal Gemini app-plan quota is not connected. Gemini Developer API quotas are separate. |
| DeepSeek | Enabled with a DeepSeek API key | Official developer-API credit balance and `is_available`; not the DeepSeek Chat subscription message quota. |
| Alice | Not enabled | No verified connector for the personal-plan metric is implemented in this build. |
| Perplexity | Not enabled | No verified connector for the personal-plan metric is implemented in this build. |
| Kling | Not enabled | No verified connector for the personal-plan metric is implemented in this build. |
| Kimi | Not enabled | No verified connector for the personal-plan metric is implemented in this build. |

The DeepSeek connector uses the official endpoint documented at:

- https://api-docs.deepseek.com/api/get-user-balance/

The endpoint returns `is_available` and one or more balances in CNY and/or USD. `is_available` means that the balance is sufficient for API calls. It does not provide a maximum quota or a remaining-message count. For that reason, the UI displays the exact currency balance and request-availability state, **not a 0–100% battery**.

## Battery-percentage rule

A provider may show a battery percentage only after an official integration returns all of the following for the same product and reset window:

1. current remaining quota;
2. the matching maximum quota;
3. the relevant reset time or window identity.

No percentage is calculated from an API credit balance, token cost, usage history, subscription price, or generic HTTP error. If a provider does not return a verified quota value, the interface shows `— %` and explains that the data is unavailable.

A provider lockout, account restriction, age-related restriction, exhausted quota, invalid credential, and temporary network failure are different states. This app does not bypass provider restrictions or guess the reason for an error. A `0%` state should be implemented only when a future official adapter explicitly confirms zero remaining quota for that quota window.

## Architecture

- `api/_providers.js` contains the provider catalog and independent provider-adapter registry.
- `api/providers/connect.js` validates a credential with the selected adapter before saving it.
- `api/providers/sync.js` refreshes a single connected adapter. It defaults to DeepSeek in the current build.
- `api/providers/index.js` returns only the authenticated user's provider state and history.
- `api/providers/disconnect.js` removes the credential for a supported adapter.
- New providers should be added as independent adapters only after official documentation confirms the precise metric and authorization scope.

The adapter registry currently contains one adapter: DeepSeek API balance. The other seven providers remain visible in the dashboard but are not represented as connected and do not have working connect buttons. This is intentional, not a failed connection.

## Data collection behavior

- The dashboard fetches provider state when it opens.
- DeepSeek balance is refreshed when the user presses Refresh and every five minutes while the signed-in dashboard tab is visible.
- This version does not poll while the browser tab is closed.
- Timestamped API-balance snapshots feed the balance-history chart. The chart is a balance history, not a personal subscription usage or spending chart.
- There is no manual spending-entry form or user-defined monthly quota field in the provider-monitoring UI.

## Security model

- Supabase Auth handles AI Battery account sign-in, password verification, email confirmation, and password recovery.
- AI Battery does not request or store a user's ChatGPT, Claude, Gemini, or other consumer website password.
- The only provider credential accepted in this build is a DeepSeek developer API key. It is sent to a serverless function, validated against the official balance endpoint, encrypted at rest using AES-256-GCM, and never returned to the browser.
- `PROVIDER_ENCRYPTION_KEY` must decode from Base64 to exactly 32 bytes. Generate it with `openssl rand -base64 32`. Store it only in Vercel Environment Variables and keep a secure backup. If you replace it after users connect provider accounts, existing encrypted keys cannot be decrypted unless you migrate/re-encrypt them first.
- `provider_connections` and `provider_metrics` have Row Level Security enabled and no client-facing policies. They are accessed through authenticated serverless functions using the Supabase service-role key.
- Never put the Supabase service-role key, Dodo API key, Dodo webhook secret, Resend key, or provider encryption key in `config.js` or the public repository.

## 1. Update the Supabase database

Open Supabase Dashboard → SQL Editor and run the full `supabase/schema.sql` file. It creates/updates:

- `user_app_data` for the user's AI Battery dashboard data;
- `user_billing` for trial and paid subscription state;
- `provider_connections` for encrypted credentials;
- `provider_metrics` for timestamped provider measurements.

The provider tables are server-only. Do not add client policies that expose provider credentials.

## 2. Configure Supabase Auth

1. Create a Supabase project.
2. Enable Email authentication in Authentication → Providers.
3. Keep email confirmation enabled for production.
4. Add the Vercel deployment URL to Authentication → URL Configuration.
5. Configure custom SMTP for confirmation and password-reset emails.
6. Put the Supabase Project URL and publishable/anon key in `config.js`:

   ```js
   window.AI_BATTERY_CONFIG = {
     SUPABASE_URL: 'https://YOUR_PROJECT.supabase.co',
     SUPABASE_ANON_KEY: 'YOUR_PUBLISHABLE_OR_ANON_KEY'
   };
   ```

Never put the service-role key in `config.js`.

## 3. Configure Vercel environment variables

Add these in Vercel → Project → Settings → Environment Variables. Do not commit real secrets to GitHub.

```env
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SUPABASE_SERVICE_ROLE_SECRET
APP_URL=https://your-domain.vercel.app

# Generate with: openssl rand -base64 32
PROVIDER_ENCRYPTION_KEY=YOUR_RANDOM_32_BYTE_BASE64_KEY

DODO_PAYMENTS_API_KEY=YOUR_DODO_API_KEY
DODO_PAYMENTS_WEBHOOK_KEY=whsec_YOUR_WEBHOOK_SECRET
DODO_PRODUCT_ID=pdt_YOUR_MONTHLY_PRODUCT_ID
DODO_ENV=test

RESEND_API_KEY=re_YOUR_RESEND_KEY
FEEDBACK_TO=you@example.com
```

Use Dodo test mode until checkout and webhook behavior have been tested. Real payment onboarding should be managed by an eligible adult account holder where required by the payment provider and local rules.

## 4. Connect DeepSeek API

The user must create a developer API key in their DeepSeek API account and enter it in the DeepSeek connection form. This is **not** their DeepSeek website password and does not connect the DeepSeek Chat consumer subscription. The server validates the key by calling `GET https://api.deepseek.com/user/balance` before storing it encrypted.

The API response may contain multiple currency balances. AI Battery stores each currency as a separate snapshot. The interface displays the available balance amount(s) and whether the balance is sufficient for API calls; it does not translate the amount into a percentage.

## 5. Deploy

1. Push the `ai-battery` folder to GitHub.
2. Import the repository into Vercel.
3. Add the environment variables above.
4. Run the full Supabase SQL schema.
5. Deploy and test sign-up, email confirmation, sign-in, password reset, profile switching, DeepSeek API connection, refresh, disconnect, and Dodo test checkout/webhook.
6. Use a non-production DeepSeek API key for initial testing. Never share API keys in public issues, screenshots, chat messages, or source code.

There is no frontend build step. `index.html` and `config.js` are static files; each file in `api/` is a Vercel serverless function.

## Current limitations

- Only DeepSeek developer API balance is connected live.
- DeepSeek API balance is not the DeepSeek Chat consumer subscription quota.
- Claude, ChatGPT, Gemini, Alice, Perplexity, Kling, and Kimi personal-plan quotas are not connected in this build.
- The history chart appears after multiple snapshots have been collected. Snapshot writes are capped to one per 30 minutes per currency unless the balance changes.
- Dodo payments depend on the owner's test/live product, keys, webhook, and account setup; live payments have not been tested here.
- Refresh runs while the user's dashboard tab is open. A server-side scheduled polling system would be a separate future feature.
- A future provider connector must use official authorization and return the exact consumer-plan metric before the battery can show a percentage. Do not scrape login pages or use private session cookies.

## Tests

Run:

```bash
npm test
```
