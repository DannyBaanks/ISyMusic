// Cuadros enviados por cada motor, después de sus límites de calidad.
// Medir los callbacks de requestAnimationFrame daría 60 incluso si solo pintamos 15.
export function frameRates(before, after) {
  const elapsed = after.time - before.time;
  if (elapsed <= 0 || before.scene !== after.scene) return null;
  const rate = (key) => after[key] == null || before[key] == null || after[key] < before[key]
    ? null : Math.round((after[key] - before[key]) * 1000 / elapsed);
  return { cover: rate('cover'), stage: rate('stage') };
}

export function playerFps(player, coverFx, stageVis) {
  const badge = player.querySelector('.p-fps');
  const button = player.querySelector('[data-act="fps"]');
  let enabled = false, timer = 0, previous, current = null;
  try { enabled = localStorage.getItem('isy.vis.fps') === '1'; } catch {}
  function sample() {
    const fx = coverFx.stats(), stage = stageVis.stats();
    return {
      time: performance.now(),
      scene: [stageVis.environment, stageVis.quality, fx.mode, stage.renderer].join('/'),
      cover: fx.mode ? fx.frames : null,
      stage: stage.renderer !== 'none' ? stage.frames : null,
    };
  }
  function update() {
    const next = sample();
    current = frameRates(previous, next);
    previous = next;
    badge.textContent = current
      ? `FPS  Portada ${current.cover ?? '–'}  ·  Fondo ${current.stage ?? '–'}`
      : 'FPS  Midiendo…';
  }
  function sync() {
    clearInterval(timer);
    current = null;
    button.setAttribute('aria-checked', String(enabled));
    button.querySelector('span').textContent = enabled ? 'Ocultar FPS' : 'Mostrar FPS';
    badge.hidden = !enabled || document.hidden || !player.classList.contains('open');
    if (badge.hidden) return;
    badge.textContent = 'FPS  Midiendo…';
    previous = sample();
    timer = setInterval(update, 1000);
  }
  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem('isy.vis.fps', enabled ? '1' : '0'); } catch {}
    sync();
  }
  sync();
  return { sync, toggle, read: () => current };
}
