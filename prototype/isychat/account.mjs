import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import * as oidc from 'openid-client';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const dynamic = 'dynamic_agent_client';
const permission = 'chatgpt.tokens.use.direct';
const scope = 'openid profile email offline_access resource.invoke ' + permission;

function read(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
}
function save(path, data) {
  const tmp = path + '.' + crypto.randomUUID();
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
  renameSync(tmp, path);
}

export function callbackId(url, state, registered) {
  const get = key => url.searchParams.getAll(key).length === 1 && url.searchParams.get(key);
  if (get('state') !== state || url.searchParams.has('error') || !get('code')) throw Error('DENIED');
  const id = url.searchParams.has('client_id') ? get('client_id') : registered;
  if (!id || id === dynamic || id.length > 256 || (registered && id !== registered)) throw Error('CLIENT');
  return id;
}

export function record(tokens, clientId, previous) {
  const claims = tokens.claims();
  const subject = claims?.sub ?? previous?.subject;
  const granted = tokens.scope ?? previous?.scope;
  if (!subject || (previous && (previous.subject !== subject || previous.clientId !== clientId)))
    throw Error('IDENTITY');
  if (!granted?.split(' ').includes(permission)) throw Error('PERMISSION');
  if (!tokens.access_token || !Number.isFinite(tokens.expires_in)) throw Error('TOKEN');
  return { clientId, subject, scope: granted, access: tokens.access_token,
    email: claims?.email ?? previous?.email, hint: tokens.id_token || previous?.hint,
    refresh: tokens.refresh_token || previous?.refresh, expires: Date.now() + tokens.expires_in * 1000 };
}

// One protected profile per paired phone. No browser cookie or OpenAI token leaves this process for the PWA.
function launch(url, failed) {
  execFile('xdg-open', [url], error => { if (error) failed(); });
}
export function account(dir, binding, open = launch, transport = fetch) {
  const file = dir + '/profile.json';
  const saved = read(file);
  const host = saved?.host || 'urn:uuid:' + crypto.randomUUID();
  let profile = saved?.binding === binding ? saved.profile : null;
  let registration = saved?.binding === binding ? saved.registration : null;
  if (profile) registration = {clientId:profile.clientId, subject:profile.subject};
  if (!saved) save(file, { host, binding });
  let pending, problem, refreshing, meta;
  const status = () => pending ? {state:'pending'} : problem ? {state:problem} :
    profile ? {state:'connected', email:profile.email} : {state:'idle'};
  const store = value => {
    const identity = value || registration;
    const next = identity && { clientId:identity.clientId, subject:identity.subject };
    save(file, { host, binding, registration:next, profile:value });
    registration = next;
    profile = value;
  };
  async function config(id) {
    if (!meta) {
      const discovery = await oidc.discovery(new URL(issuer), dynamic, undefined, oidc.None(), { [oidc.customFetch]:transport });
      const m = discovery.serverMetadata();
      if ([m.authorization_endpoint, m.token_endpoint, m.jwks_uri, m.revocation_endpoint]
        .some(url => new URL(url).origin !== issuer)) throw Error('ISSUER');
      meta = m;
    }
    const client = new oidc.Configuration(meta, id, undefined, oidc.None());
    client[oidc.customFetch] = transport;
    oidc.enableNonRepudiationChecks(client);
    return client;
  }
  async function login() {
    if (pending || (profile && !problem)) return status();
    const attempt = pending = {};
    problem = null;
    const state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier();
    const registered = registration?.clientId;
    const start = '/start/' + crypto.randomUUID();
    let destination;
    const finish = error => {
      clearTimeout(attempt.timer);
      attempt.server?.close();
      if (pending === attempt) { pending = null; problem = error; }
    };
    attempt.cancel = () => finish('denied');
    try {
      const client = await config(registered || dynamic);
      const listener = attempt.server = createServer(async (req, res) => {
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('Content-Type','text/plain; charset=utf-8');
        res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
        if (req.method !== 'GET' || req.headers.host !== base.host) return res.writeHead(404).end();
        if (req.url === start && destination) {
          const location = destination;
          destination = null;
          return res.writeHead(302, { location }).end();
        }
        if (!req.url.startsWith('/auth/callback?'))
          return res.writeHead(404).end();
        const url = new URL(req.url, base);
        if (pending !== attempt || attempt.used || url.searchParams.get('state') !== state)
          return res.writeHead(400).end('Solicitud inválida.');
        attempt.used = true;
        try {
          const id = callbackId(url, state, registered);
          const bound = await config(id);
          const tokens = await oidc.authorizationCodeGrant(bound, url, {
            expectedState: state, expectedNonce: nonce, pkceCodeVerifier: verifier, idTokenExpected: true
          }, { resource });
          if (pending !== attempt || !tokens.scope) throw Error('PERMISSION');
          store(record(tokens, id, registration));
          finish(null);
          res.end('ISyMusic conectado. Regresa a Discovery en tu teléfono. Ya puedes cerrar esta pestaña.');
        } catch (e) {
          finish(e.message === 'PERMISSION' ? 'permission' : 'denied');
          res.writeHead(400).end('No se completó la conexión. Revisa los permisos del plan en ChatGPT y vuelve a intentarlo.');
        }
      });
      listener.listen(0, '127.0.0.1');
      await once(listener, 'listening');
      const base = new URL('http://127.0.0.1:' + listener.address().port + '/auth/callback');
      const url = oidc.buildAuthorizationUrl(client, {
        redirect_uri: base.href, response_type: 'code', scope, resource, state, nonce,
        ext_agent_host_id: host, ...(!registered && { agent_name_hint: 'ISyMusic' }),
        ...(profile?.hint && { id_token_hint:profile.hint }),
        code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier)
      });
      attempt.timer = setTimeout(() => finish('expired'), 300000);
      // Keep authorization parameters and the optional ID hint out of process arguments.
      destination = url.href;
      if (pending === attempt) open(new URL(start,base).href, () => {
        if (pending === attempt && !attempt.used) finish('failed');
      });
      else finish('expired');
      return status();
    } catch {
      finish('failed');
      return status();
    }
  }

  async function access() {
    if (!profile || problem || pending) throw Error('LOGIN');
    if (profile.expires > Date.now() + 60000) return profile.access;
    if (!refreshing) {
      const old = profile;
      refreshing = (async () => {
        try {
          if (!old.refresh) throw Error();
          const client = await config(old.clientId);
          const tokens = await oidc.refreshTokenGrant(client, old.refresh, { resource });
          if (old !== profile) throw Error();
          store(record(tokens, old.clientId, old));
          return profile.access;
        } catch {
          if (profile === old) problem = 'expired';
          throw Error('LOGIN');
        }
      })().finally(() => { refreshing = null; });
    }
    return refreshing;
  }
  async function logout() {
    if (pending || refreshing) throw Error('BUSY');
    const old = profile;
    let revoked = !old?.refresh;
    for (let i = 0; !revoked && i < 2; i++) {
      try {
        await oidc.tokenRevocation(await config(old.clientId), old.refresh, { token_type_hint:'refresh_token' });
        revoked = true;
      } catch (error) {
        if (error.status < 500) break;
        if (!i) await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    store(null);
    problem = null;
    if (!revoked) return { state:'revoke' };
    return status();
  }
  return { status, login, logout, access, subject: () => profile?.subject, cancel: () => pending?.cancel(), expired: () => { if (profile) problem = 'expired'; } };
}
