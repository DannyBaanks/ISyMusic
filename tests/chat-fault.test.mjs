import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, FAULTS } from '../web/chat-fault.js';

const none = { chat: false, sync: false, open: false, web: true };
test('cada evidencia lleva a una sola causa', () => {
  const cases = [
    ['Failed to fetch', true, { ...none, open: true }, 'TAILSCALE_APAGADO'],
    ['Failed to fetch', true, none, 'PC_NO_RESPONDE'],
    ['Failed to fetch', true, { ...none, web: false }, 'SIN_INTERNET'],
    ['Failed to fetch', false, { ...none, web: false }, 'SIN_INTERNET'],
    ['Failed to fetch', true, { ...none, chat: true, open: true }, 'CHAT_CAIDO'],
    ['Failed to fetch', true, { ...none, sync: true }, 'CHAT_CAIDO'],
    ['503', true, {}, 'CHAT_CAIDO · HTTP 503'],
    ['409', true, {}, 'PC_OCUPADA'],
    ['401', true, {}, 'SIN_VINCULO'],
    ['PAIR', true, {}, 'SIN_VINCULO'],
  ];
  for (const [message, online, reach, code] of cases) assert.equal(diagnose(message, online, reach).code, code, message + JSON.stringify(reach));
  assert.equal(new Set(Object.values(FAULTS).map((f) => f.code)).size, Object.keys(FAULTS).length);
});
test('una PC que contesta gana a un aviso equivocado de sin conexión', () => {
  assert.equal(diagnose('x', false, { ...none, open: true }).code, 'TAILSCALE_APAGADO');
  assert.equal(diagnose('x', false, none).code, 'PC_NO_RESPONDE');
  assert.equal(diagnose('x', false, {}).code, 'SIN_INTERNET');
});
