import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { dedicatedOrigin } from '../origin.mjs';

const legacy = 'https://dannybaanks.github.io';
const origin = 'https://music.example';
test('el dominio debe ser un origen HTTPS fuera de Pages', () => {
  for (const bad of [legacy, legacy + '.', legacy + ':8443', legacy + '/ISyMusic/',
    'https://other.github.io', 'http://music.example', '*', 'null', undefined,
    'https://user@music.example', origin + '?x', origin + '/']) {
    assert.throws(() => dedicatedOrigin(bad));
  }
  assert.equal(dedicatedOrigin(origin), origin);
});

test('la copia dedicada bloquea el arranque y el worker en el origen antiguo', () => {
  const dir = mkdtempSync(tmpdir() + '/music-build-') + '/ISyMusic';
  execFileSync(process.execPath, ['scripts/build-dedicated.mjs', dir], {
    env: { ...process.env, GITHUB_SHA: 'cafe123', ISYMUSIC_ORIGIN: origin }
  });
  const read = name => readFileSync(dir + '/' + name, 'utf8');
  assert.match(read('index.html'), /src="boot.js"/);
  assert.doesNotMatch(read('index.html'), /src="(?:app|ipa-link).js"/);
  assert.match(read('boot.js'), /location.origin === "https:\/\/music\.example"/);
  assert.match(read('sw.js'), /"boot.js":"[a-f0-9]{64}"/);
  assert.throws(() => vm.runInNewContext(read('sw.js'), {self:{location:{origin:legacy}}}), /Origen no autorizado/);
  assert.match(read('youtube-ui.js'), /DEFAULT_YT_PUBLIC_KEY = ''/);
});

import { isolatedChat } from '../prototype/isychat/deployment.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
test('Chat aislado exige otro vínculo y rechaza claves copiadas de Pages', () => {
  const base = mkdtempSync(tmpdir() + '/music-chat-');
  assert.throws(() => isolatedChat(legacy, base));
  const chat = isolatedChat(origin, base);
  assert.equal(chat.origin, origin);
  mkdirSync(base + '/isymusic-sync');
  mkdirSync(chat.home);
  const old = 'a'.repeat(64);
  writeFileSync(base + '/isymusic-sync/Vincular.txt', 'url ' + old);
  assert.throws(chat.key, /ENOENT/);
  writeFileSync(chat.home + '/Vincular.txt', 'url ' + old);
  assert.throws(chat.key, /PAIR_REUSED/);
  writeFileSync(chat.home + '/Vincular.txt', 'url ' + 'b'.repeat(64));
  assert.equal(chat.key(), 'b'.repeat(64));
});
