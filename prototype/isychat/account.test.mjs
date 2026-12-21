import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { account, callbackId, record } from './account.mjs';

const granted = 'openid resource.invoke chatgpt.tokens.use.direct';
const issuer = 'https://auth.openai.com';
const registration = 'oaiapp_sample';

test('decline incomplete, ambiguous and switched registrations', () => {
  const check = (q, previous) => callbackId(new URL('http://localhost/?' + q), 'a', previous);
  for (const q of ['code=X', 'code=X&state=a', 'code=X&state=a&state=b', 'state=a&error=access_denied',
    'code=X&state=a&client_id=dynamic_agent_client', 'code=X&state=a&client_id=x&client_id=y'])
    assert.throws(() => check(q));
  assert.throws(() => check('code=X&state=a&client_id=b', registration));
  assert.equal(check('code=X&state=a', registration), registration);
  const tokens = { claims:()=>({sub:'one'}), scope:'openid', access_token:'sample', expires_in:300 };
  assert.throws(() => record(tokens, registration), /PERMISSION/);
  assert.throws(() => record({...tokens, scope:granted}, registration, {subject:'two', clientId:registration}), /IDENTITY/);
});

test('loopback, PKCE, signed token, restart, serialized refresh, revoke and denial', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'isychat-test-'));
  const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength:2048});
  const encode = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  let location, params, exchanges = 0, refreshes = 0, revokes = 0, badNonce = false;
  async function transport(url, opts) {
    const path = new URL(url).pathname;
    if (path === '/.well-known/openid-configuration') return Response.json({
      issuer, authorization_endpoint:issuer+'/authorize', token_endpoint:issuer+'/token',
      jwks_uri:issuer+'/jwks', revocation_endpoint:issuer+'/revoke', id_token_signing_alg_values_supported:['RS256']
    });
    if (path === '/jwks') return Response.json({keys:[{...publicKey.export({format:'jwk'}), kid:'1', alg:'RS256'}]});
    const form = new URLSearchParams(opts.body);
    assert.equal(form.get('client_id'),registration);
    if (path === '/revoke') {
      assert.equal(form.get('token'),'rotated');
      revokes++;
      return new Response('');
    }
    assert.equal(path,'/token');
    assert.equal(form.get('resource'),'https://api.openai.com/v1');
    if (form.get('grant_type') === 'refresh_token') {
      refreshes++;
      return Response.json({access_token:'next',refresh_token:'rotated', token_type:'Bearer', expires_in:3600});
    }
    exchanges++;
    assert.equal(form.get('redirect_uri'),params.get('redirect_uri'));
    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), params.get('code_challenge'));
    const now = Math.floor(Date.now()/1000);
    const body = encode({alg:'RS256',kid:'1'}) + '.' + encode({iss:issuer, aud:registration,
      sub:'user', iat:now, exp:now+120, nonce:badNonce ? 'mismatch' : params.get('nonce')});
    const jwt = body + '.' + sign('sha256',Buffer.from(body),privateKey).toString('base64url');
    return Response.json({access_token:'initial', refresh_token:'original', token_type:'Bearer',
      id_token:jwt, expires_in:40, scope:granted});
  }
  const create = binding => account(dir, binding, u=>{ location=u; }, transport);
  let user = create('phone');
  async function begin() {
    assert.equal((await user.login()).state,'pending');
    const redirect = await fetch(location,{redirect:'manual'});
    assert.equal(redirect.status,302);
    params = new URL(redirect.headers.get('location')).searchParams;
    assert.equal(params.get('code_challenge_method'),'S256');
    assert.equal((await fetch(location,{redirect:'manual'})).status,404);
    return params.get('redirect_uri')+'?state='+params.get('state');
  }
  const callback = await begin();
  assert.equal(params.get('client_id'),'dynamic_agent_client');
  assert.equal((await fetch(params.get('redirect_uri')+'?state=x&code=bogus')).status,400);
  assert.equal(user.status().state,'pending');
  assert.equal((await fetch(callback+'&code=test&client_id='+registration)).status,200);
  assert.equal(statSync(join(dir,'profile.json')).mode & 0o777,0o600);
  assert.equal(create('other').status().state,'idle');
  user = create('phone');
  assert.equal(user.status().state,'connected');
  assert.deepEqual(await Promise.all([user.access(),user.access()]),['next','next']);
  assert.equal(refreshes,1);
  assert.equal((await user.logout()).state,'idle');
  assert.equal(revokes,1);
  assert.equal((await fetch(await begin()+'&error=access_denied')).status,400);
  assert.equal(params.get('client_id'),registration);
  assert.equal(params.has('id_token_hint'), false);
  assert.equal(user.status().state,'denied');
  assert.equal(exchanges,1);
  badNonce = true;
  assert.equal((await fetch(await begin()+'&code=test')).status,400);
  await assert.rejects(user.access(),/LOGIN/);
});
