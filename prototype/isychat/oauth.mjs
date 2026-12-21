// Anonymous connectivity check only. No browser session, returned code or token exchange.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import * as oidc from 'openid-client';

const issuer = new URL('https://auth.openai.com');
const config = await oidc.discovery(issuer, 'dynamic_agent_client', undefined, oidc.None());
const meta = config.serverMetadata();
assert.equal(meta.authorization_endpoint, 'https://auth.openai.com/api/accounts/authorize');
assert(meta.code_challenge_methods_supported.includes('S256'));
const listener = createServer((_, res) => res.writeHead(404).end());
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
try {
  const verifier = oidc.randomPKCECodeVerifier();
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: 'http://127.0.0.1:' + listener.address().port + '/auth/callback',
    response_type: 'code', agent_name_hint: 'ISyMusic',
    // Ephemeral test installation. A real installation must persist its host ID.
    ext_agent_host_id: 'urn:uuid:' + crypto.randomUUID(),
    scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
    resource: 'https://api.openai.com/v1', state: oidc.randomState(), nonce: oidc.randomNonce(),
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256',
  });
  assert.equal(url.searchParams.get('client_id'), 'dynamic_agent_client');
  console.log('OIDC discovery OK, PKCE S256, callback on 127.0.0.1');
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(12000) });
  const to = new URL(res.headers.get('location') || url, issuer);
  console.log('Anonymous authorize:', res.status, 'login path:', to.pathname.startsWith('/log-in'),
    'redirect error:', to.searchParams.has('error'), 'plan eligibility: unverified');
  await res.body?.cancel();
} finally {
  listener.close();
}
