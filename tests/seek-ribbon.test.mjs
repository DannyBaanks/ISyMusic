import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resamplePeaks, findSections, snapToSection, nextSectionStart, scrubRate, stringStep, pluck, clockWatchStep, createDisplayClock } from '../web/seek-ribbon.js';

test('cinta: remuestreo suave conserva extremos y rango', () => {
  const r = resamplePeaks([0.2, 0.8, 0.4, 1], 31);
  assert.equal(r.length, 31);
  assert.ok(Math.abs(r[0] - 0.2) < 1e-6 && Math.abs(r[30] - 1) < 1e-6);
  assert.ok(r.every((v) => v >= 0 && v <= 1));
  assert.equal(resamplePeaks([], 8).length, 8);
});

test('secciones: intro suave + estribillo fuerte + outro → 3 secciones, clímax en el medio', () => {
  const p = [...Array(24).fill(0.2), ...Array(24).fill(0.9), ...Array(24).fill(0.3)];
  const { sections, climax } = findSections(p);
  assert.equal(sections.length, 3);
  assert.ok(Math.abs(sections[1].start - 24 / 72) < 0.03, `corte en ${sections[1].start}`);
  assert.ok(Math.abs(sections[2].start - 48 / 72) < 0.03);
  assert.equal(climax, 1);
  assert.equal(sections[0].start, 0); assert.equal(sections.at(-1).end, 1);
});

test('secciones: canción plana no se trocea ni inventa clímax', () => {
  const { sections, climax } = findSections(Array(72).fill(0.5));
  assert.equal(sections.length, 1);
  assert.equal(climax, -1);
  assert.deepEqual(findSections([]), { sections: [], climax: -1 });
});

test('imán y salto a la siguiente sección', () => {
  const secs = [{ start: 0 }, { start: 0.3 }, { start: 0.7 }];
  assert.equal(snapToSection(0.305, secs), 0.3);
  assert.equal(snapToSection(0.35, secs), 0.35, 'lejos no atrae');
  assert.equal(snapToSection(0.005, secs), 0.005, 'el inicio de la canción no es imán');
  assert.equal(nextSectionStart(0.1, secs), 0.3);
  assert.equal(nextSectionStart(0.3, secs), 0.7, 'estando en el inicio salta a la siguiente');
  assert.equal(nextSectionStart(0.8, secs), null);
});

test('arrastre fino: subir el dedo ralentiza por escalones', () => {
  assert.deepEqual([0, 39, 40, 120, 500, -30].map(scrubRate), [1, 1, 0.5, 0.25, 0.125, 1]);
});

test('cuerda: un toque vibra unos px, se propaga y vuelve al eje en ~2 s', () => {
  const y = new Float32Array(160), v = new Float32Array(160);
  pluck(y, v, 0.5, 0.8, 3);
  let max = 0, farMax = 0, e = Infinity, k = 0;
  for (; k < 600 && e > 0.02; k++) { e = stringStep(y, v, 1 / 60); max = Math.max(max, ...y.map(Math.abs)); farMax = Math.max(farMax, Math.abs(y[110])); }
  assert.ok(max > 1.5 && max < 8, `amplitud ${max}`);
  assert.ok(farMax > 0.05, 'la onda viaja por la cuerda');
  assert.ok(k / 60 < 4, `se calma en ${k / 60}s`);
  assert.equal(y[0], 0); assert.equal(y[159], 0);
  // Estable con frames largos (pestaña en segundo plano).
  pluck(y, v, 0.2, 2, 3);
  for (let i = 0; i < 300; i++) stringStep(y, v, 0.5);
  assert.ok(y.every((x) => Number.isFinite(x) && Math.abs(x) < 20));
});

test('la cuerda está en el precache y sustituye la barra en el reproductor', () => {
  const sw = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes("'seek-ribbon.js'"));
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(app, /createSeekRibbon\(\{/);
});

test('reloj: suelta el modo arrastre si nadie arrastra y avisa una vez si suena sin avanzar', () => {
  const s = { lastT: 0, still: 0 };
  const base = { now: 10000, playing: true, open: true, uiSeeking: true, dragging: false, lastScrubAt: 9000, t: 1, readyState: 4 };
  assert.equal(clockWatchStep(s, base).releaseSeeking, false, 'dentro de la gracia');
  assert.equal(clockWatchStep(s, { ...base, now: 12000 }).releaseSeeking, true, 'fuera de la gracia');
  assert.equal(clockWatchStep(s, { ...base, now: 12000, dragging: true }).releaseSeeking, false, 'con el dedo encima, nunca');
  // Posición clavada en 316 s mientras suena: el 1.er tic fija la referencia y a los 3 s quietos avisa, una sola vez.
  const z = { lastT: 0, still: 0 }, st = { ...base, uiSeeking: false, t: 316 };
  const v = [1, 2, 3, 4, 5].map(() => clockWatchStep(z, st).stalled);
  assert.deepEqual(v, [false, false, false, true, false]);
  // Avanzando, en pausa o cargando (readyState < 3) no es atasco.
  const a = { lastT: 0, still: 0 };
  assert.ok(![1, 2, 3, 4].some((t) => clockWatchStep(a, { ...st, t }).stalled));
  const p = { lastT: 0, still: 0 };
  assert.ok(![1, 2, 3, 4].some(() => clockWatchStep(p, { ...st, playing: false }).stalled));
  const l = { lastT: 0, still: 0 };
  assert.ok(![1, 2, 3, 4].some(() => clockWatchStep(l, { ...st, readyState: 2 }).stalled));
});

test('reloj visual: el audio manda tras un atasco, espera, pausa, salto o cambio de pista', () => {
  const media = Object.assign(new EventTarget(), { currentTime: 11, paused: false, readyState: 4, playbackRate: 1, duration: 80 });
  let now = 0;
  const clock = createDisplayClock(media, () => now);
  const fire = type => media.dispatchEvent(new Event(type));
  fire('play'); now += 4000; assert.equal(clock.read(), 11);
  fire('playing'); now += 500; assert.equal(clock.read(), 11);
  now += 2500; assert.equal(clock.read(), 14);
  assert.equal(clock.estimated, true);
  assert.equal(media.currentTime, 11);
  media.currentTime = 13; assert.equal(clock.read(), 13);
  assert.equal(clock.estimated, false);
  media.seeking = true; now += 5000; assert.equal(clock.read(), 13);
  media.seeking = false; fire('seeked'); now += 2000; assert.equal(clock.read(), 15);
  media.readyState = 2; now += 2000; assert.equal(clock.read(), 13);
  media.readyState = 4;
  for (const type of ['waiting', 'pause', 'ended', 'error', 'emptied', 'loadstart']) {
    fire('playing'); fire(type); now += 3000; assert.equal(clock.read(), 13);
  }
  media.currentTime = 0; media.playbackRate = 2; fire('playing');
  now += 2000; assert.equal(clock.read(), 4);
  now += 60000; assert.equal(clock.read(), 80);
});
