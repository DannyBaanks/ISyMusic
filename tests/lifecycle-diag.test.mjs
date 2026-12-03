import test from 'node:test';
import assert from 'node:assert/strict';
import { createLifecycleDiag, LIFECYCLE_CAPABILITIES, CAPABILITY_STATUS, LIFECYCLE_SCHEMA } from '../web/lifecycle-diag.js';
import { createYoutubeUI } from '../web/youtube-ui.js';

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('LIF-03: bitácora es opt-in, acotada y sanitizada sin credenciales/URLs', () => {
  const st = fakeStorage();
  const diag = createLifecycleDiag({ buildSha: '7b62aa0', maxEntries: 3, storage: st });
  assert.equal(diag.enabled, false);
  assert.equal(diag.record('lifecycle', { event: 'visibilitychange' }), null);
  assert.equal(diag.count, 0);

  diag.setEnabled(true);
  assert.equal(diag.enabled, true);
  diag.record('yt_cmd', {
    command: 'play',
    errorCode: 'https://private.example/secret?token=abc',
    fallbackReason: 'AIzaSyFakeKey1234567890',
    cookie: 'SID=secret',
    authorization: 'Bearer xyz',
  });
  diag.record('lifecycle', { event: 'pagehide', persisted: true });
  diag.record('lifecycle', { event: 'pageshow', persisted: true });
  diag.record('lifecycle', { event: 'focus' });

  const out = diag.exportSanitized();
  assert.equal(out.schema, LIFECYCLE_SCHEMA);
  assert.equal(out.count, 3); // acotado a maxEntries=3
  const rawJson = JSON.stringify(out);
  assert.equal(rawJson.includes('SID=secret'), false);
  assert.equal(rawJson.includes('Bearer xyz'), false);
  assert.equal(rawJson.includes('private.example'), false);
  assert.equal(rawJson.includes('AIzaSyFakeKey'), false);
  assert.equal(out.capabilities.youtube_background_audio, CAPABILITY_STATUS.BLOCKED_BY_PROVIDER);
  assert.equal(out.capabilities.youtube_system_background_controls, CAPABILITY_STATUS.BLOCKED_BY_PROVIDER);
  assert.equal(out.capabilities.ios_pwa_physical_abc_matrix, CAPABILITY_STATUS.NOT_DEMONSTRATED);
  assert.equal(LIFECYCLE_CAPABILITIES.local_background_audio, CAPABILITY_STATUS.AVAILABLE);
});

test('LIF-04: reconciliación foreground corrige estado stale sin auto-play sorpresivo', async () => {
  const diag = createLifecycleDiag({ buildSha: 'test', initialEnabled: true, storage: fakeStorage() });
  let playCalls = 0;
  let remoteState = 1; // playing
  let remoteTime = 42.5;
  let capturedEvents = null;
  const host = { isConnected: true };

  const loadApiFn = async () => ({
    Player: class {
      constructor(_el, opts) { capturedEvents = opts.events; }
      playVideo() { playCalls++; }
      pauseVideo() { remoteState = 2; }
      seekTo(s) { remoteTime = s; }
      getCurrentTime() { return remoteTime; }
      getPlayerState() { return remoteState; }
      destroy() {}
    },
  });

  const ui = createYoutubeUI({ diag, loadApiFn });
  await ui.runSearch('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await ui.startPlayback(host);
  capturedEvents.onReady();
  capturedEvents.onStateChange({ data: 1 }); // playing
  assert.equal(ui.state.playerState, 'playing');
  assert.equal(playCalls, 1);

  // Simular paso a background (iOS pausa el iframe sin entregar onStateChange)
  remoteState = 2; // paused en el iframe real
  ui.onBackground('visibilitychange');
  assert.equal(ui.state.playerState, 'suspended');
  assert.equal(ui.state.lastPositionSec, 42.5);

  // Al volver a foreground: reconcilia al estado real ('paused') y NO dispara play() automático
  const rec = ui.reconcileForeground('visibilitychange');
  assert.equal(rec.status, 'paused');
  assert.equal(ui.state.playerState, 'paused');
  assert.equal(playCalls, 1); // sin auto-play sorpresivo

  // Si el contenedor quedó desconectado del DOM (p. ej. re-render o suspensión destructiva), pide recarga explícita
  host.isConnected = false;
  const recDetached = ui.reconcileForeground('pageshow');
  assert.equal(recDetached.status, 'needs_reload');
  assert.equal(recDetached.reason, 'iframe_detached');
  assert.equal(ui.state.playerState, 'needs_reload');
});

test('LIF-06: negativos — callback tardío ignorado, timeout de resume y prevención de doble audio', async () => {
  const diag = createLifecycleDiag({ buildSha: 'test', initialEnabled: true, storage: fakeStorage() });
  let beforePlayCount = 0;
  let events1 = null;
  let remoteState = 2; // paused (nunca pasa a playing -> fuerza timeout)
  const host = { isConnected: true };

  const loadApiFn = async () => ({
    Player: class {
      constructor(_el, opts) { events1 = opts.events; }
      playVideo() {}
      pauseVideo() {}
      getCurrentTime() { return 10; }
      getPlayerState() { return remoteState; }
      destroy() {}
    },
  });

  const ui = createYoutubeUI({
    diag,
    loadApiFn,
    onBeforePlay: () => { beforePlayCount++; },
  });
  await ui.runSearch('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await ui.startPlayback(host);
  const firstEvents = events1;
  firstEvents.onReady();
  firstEvents.onStateChange({ data: 2 }); // paused

  // Comando explícito de usuario con timeout corto: si no confirma 'playing', degrada a needs_reload
  const res = await ui.resumePlayback({ timeoutMs: 25 });
  assert.equal(res.ok, true);
  assert.ok(beforePlayCount >= 2); // pausa audio local antes de reanudar YouTube
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(ui.state.playerState, 'needs_reload');
  assert.equal(ui.state.reconcileReason, 'resume_timeout');

  // Destruir player y disparar callback tardío del player viejo: debe ignorarse por completo
  ui.destroyPlayer();
  assert.equal(ui.state.playing, false);
  assert.equal(ui.state.playerState, 'idle');
  firstEvents.onStateChange({ data: 1 });
  assert.equal(ui.state.playerState, 'idle');

  const exported = diag.exportSanitized();
  assert.ok(exported.entries.some((e) => e.timeout === true && e.fallbackReason === 'resume_timeout'));
});
