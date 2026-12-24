import test from 'node:test';
import assert from 'node:assert/strict';
import { recall } from './isymem.mjs';

test('ISyMem: solo busca, sin intérprete de comandos', async () => {
  let got;
  const text = await recall('ecualizador; rm -rf ~ --save', async (...a) => { got = a; return {stdout:'nota'}; });
  assert.equal(text,'nota');
  assert.equal(got[0],'isymem');
  assert.deepEqual(got[1],['recall','--limit','4','--show','--','ecualizador; rm -rf ~ --save']);
});
test('ISyMem: oculta claves y recorta', async () => {
  const text = await recall('x', async () => ({stdout:'usa sk-abcdefgh12345678 y nvapi-0123456789abc '+'a'.repeat(9000)}));
  assert.doesNotMatch(text,/abcdefgh|0123456789abc/);
  assert.equal(text.length,8000);
});
test('ISyMem: preguntas vacías o enormes no corren nada', async () => {
  for (const q of ['','   ',null,{},'a'.repeat(201)]) await assert.rejects(recall(q,()=>assert.fail('no debía correr')),/INVALID/);
});
