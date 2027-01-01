import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';

test('daemon aislado rechaza Pages y la credencial anterior', async t => {
  const origin = 'https://music.example';
  const legacy = 'https://dannybaanks.github.io';
  const base = mkdtempSync(tmpdir() + '/chat-profile-');
  const home = base + '/.local/share/isymusic-sync-v2';
  mkdirSync(home, {recursive:true});
  const db = new DatabaseSync(home + '/music.sqlite');
  db.exec(`CREATE TABLE phone(slot INTEGER, data TEXT);
    INSERT INTO phone VALUES(1,'{"device":"fixture"}')`);
  db.close();
  const key = 'b'.repeat(64);
  writeFileSync(home + '/Vincular.txt', 'url ' + key);
  for (const [name,value] of Object.entries({HOME:base, ISYMUSIC_ORIGIN:origin, ISYCHAT_ASK:'0'})) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  assert.equal(homedir(),base);
  let server;
  const listen = Server.prototype.listen;
  t.mock.method(Server.prototype, 'listen', function() {
    server = this;
    return listen.call(this,0,'127.0.0.1');
  });
  await import('./daemon.mjs');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/status';
  const request = (Origin, secret) => fetch(url, {
    method:secret ? 'POST' : 'OPTIONS',
    headers:{ Origin, 'Content-Type':'application/json',
      Authorization:'Bearer ' + createHmac('sha256',secret || '').update('ISyChat/v1/fixture').digest('hex') }
  });
  const denied = await request(legacy);
  assert.equal(denied.status,403);
  assert.equal(denied.headers.get('access-control-allow-origin'),null);
  assert.equal((await request(legacy,key)).status,403);
  assert.equal((await request(origin)).headers.get('access-control-allow-origin'),origin);
  assert.equal((await request(origin,'a'.repeat(64))).status,401);
  assert.equal((await request(origin,key)).status,200);
});
