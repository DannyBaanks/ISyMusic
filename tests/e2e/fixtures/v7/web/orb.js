// ISyMusic: a visual-only consumer of the existing DSP graph. No second AudioContext.
export function frequencyBands(data, sampleRate, fftSize) {
  const step = sampleRate / fftSize;
  const rms = (lo, hi) => {
    if (!(step > 0)) return 0;
    const start = Math.max(1, Math.ceil(lo / step));
    const stop = Math.min(data.length, Math.ceil(hi / step));
    let sum = 0;
    for (let i = start; i < stop; i++) sum += (data[i] / 255) ** 2;
    return stop > start ? Math.sqrt(sum / (stop - start)) : 0;
  };
  return { bass: rms(30, 160), mid: rms(160, 2000), high: rms(2000, 8000) };
}

export function orbCanAnimate({ enabled, visible, playing, open, reduced, running }) {
  return enabled && visible && playing && open && !reduced && running;
}

export function createOrbVisualizer({ player, audio }) {
  const button = player.querySelector('.orb-toggle');
  const panel = player.querySelector('.p-orb');
  const ball = panel.querySelector('.orb-ball');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let analyser, context, bins, frame = null, enabled = false;
  let energy = { bass: 0, mid: 0, high: 0 };
  function paint() {
    ball.style.setProperty('--orb-bass', energy.bass.toFixed(3));
    ball.style.setProperty('--orb-mid', energy.mid.toFixed(3));
    ball.style.setProperty('--orb-high', energy.high.toFixed(3));
  }
  function allowed() {
    return orbCanAnimate({ enabled: enabled && !!analyser, visible: !document.hidden,
      playing: !audio.paused && !audio.ended && !audio.seeking,
      open: player.classList.contains('open'), reduced: motion.matches,
      running: context?.state === 'running' });
  }
  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    energy = { bass: 0, mid: 0, high: 0 };
    paint();
  }
  function draw() {
    frame = null;
    if (!allowed()) return stop();
    analyser.getByteFrequencyData(bins);
    const next = frequencyBands(bins, context.sampleRate, analyser.fftSize);
    for (const k of Object.keys(energy)) energy[k] += (next[k] - energy[k]) * .3;
    paint();
    frame = requestAnimationFrame(draw);
  }
  function sync() {
    button.disabled = !analyser;
    button.textContent = enabled ? 'Portada' : (analyser ? 'Bola' : 'Bola (DSP)');
    button.setAttribute('aria-pressed', String(enabled));
    panel.hidden = !enabled;
    if (allowed()) { if (frame === null) frame = requestAnimationFrame(draw); }
    else stop();
  }
  button.addEventListener('click', () => { if (analyser) { enabled = !enabled; sync(); } });
  for (const event of ['play', 'playing', 'pause', 'ended', 'seeking', 'seeked', 'emptied']) audio.addEventListener(event, sync);
  document.addEventListener('visibilitychange', sync);
  if (motion.addEventListener) motion.addEventListener('change', sync);
  else motion.addListener?.(sync);
  sync();
  return { sync, attach(node, ctx) {
    if (analyser) return;
    analyser = node; context = ctx; bins = new Uint8Array(node.frequencyBinCount);
    context.addEventListener('statechange', sync);
    sync();
  } };
}
