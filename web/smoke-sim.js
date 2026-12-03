// Fluido 2D de baja resolución: advección semi-lagrangiana, proyección de presión
// y tintas independientes. El borde circular es sólido. No es una simulación 3D.
export function createSmokeSimulation({ size = 64, amount = 1 } = {}) {
  const n = Math.max(24, Math.min(128, Math.floor(size))), len = n * n;
  const mask = new Uint8Array(len), u = new Float32Array(len), v = new Float32Array(len);
  const u0 = new Float32Array(len), v0 = new Float32Array(len);
  const dyes = [new Float32Array(len), new Float32Array(len), new Float32Array(len)];
  const previous = dyes.map(() => new Float32Array(len));
  const pressure = new Float32Array(len), divergence = new Float32Array(len), curl = new Float32Array(len);
  const cx = (n - 1) / 2, radius = n * .475;
  let time = 0, emission = Math.max(0, Math.min(2, Number(amount) || 0));
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = x + y * n, dx = (x - cx) / radius, dy = (y - cx) / radius;
    if (dx * dx + dy * dy < 1) {
      mask[i] = 1;
      const cloud = Math.exp(-((dx * dx) / .48 + ((dy - .42) ** 2) / .085));
      const variation = .70 + .16 * Math.sin(x * .51 + Math.sin(y * .23)) + .14 * Math.cos(x * .19 + y * .47);
      dyes[0][i] = Math.max(0, cloud * variation * .9);
      dyes[1][i] = Math.max(0, cloud * (.45 + .3 * Math.sin(x * .15 + y * .13)));
      dyes[2][i] = Math.max(0, cloud * (.38 + .24 * Math.cos(x * .23 - y * .17)));
    }
  }
  // Zero normal flow at cells adjacent to the curved wall.
  function wall(uu, vv) {
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n;
      if (!mask[i]) { uu[i] = vv[i] = 0; continue; }
      const nx = (x - cx) / radius, ny = (y - cx) / radius;
      if (nx * nx + ny * ny > .82) {
        const dot = uu[i] * nx + vv[i] * ny;
        if (dot > 0) { const r2 = nx * nx + ny * ny; uu[i] -= dot * nx / r2; vv[i] -= dot * ny / r2; }
      }
    }
  }
  function project(uu, vv) {
    pressure.fill(0); divergence.fill(0);
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n; if (!mask[i]) continue;
      divergence[i] = -.5 * ((mask[i + 1] ? uu[i + 1] : 0) - (mask[i - 1] ? uu[i - 1] : 0) + (mask[i + n] ? vv[i + n] : 0) - (mask[i - n] ? vv[i - n] : 0));
    }
    for (let k = 0; k < 12; k++) for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n; if (!mask[i]) continue;
      let sum = 0, count = 0;
      if (mask[i - 1]) { sum += pressure[i - 1]; count++; }
      if (mask[i + 1]) { sum += pressure[i + 1]; count++; }
      if (mask[i - n]) { sum += pressure[i - n]; count++; }
      if (mask[i + n]) { sum += pressure[i + n]; count++; }
      pressure[i] = count ? (divergence[i] + sum) / count : 0;
    }
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n; if (!mask[i]) continue;
      uu[i] -= .5 * ((mask[i + 1] ? pressure[i + 1] : pressure[i]) - (mask[i - 1] ? pressure[i - 1] : pressure[i]));
      vv[i] -= .5 * ((mask[i + n] ? pressure[i + n] : pressure[i]) - (mask[i - n] ? pressure[i - n] : pressure[i]));
    }
    wall(uu, vv);
  }
  function advect(out, src, uu, vv, dt, fade) {
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n; if (!mask[i]) { out[i] = 0; continue; }
      let px = x - dt * uu[i], py = y - dt * vv[i];
      const dx = px - cx, dy = py - cx, distance = Math.hypot(dx, dy);
      if (distance > radius - 1.5) { px = cx + dx * (radius - 1.5) / distance; py = cx + dy * (radius - 1.5) / distance; }
      px = Math.max(1, Math.min(n - 2.001, px)); py = Math.max(1, Math.min(n - 2.001, py));
      const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0, a = x0 + y0 * n;
      out[i] = fade * ((1 - fy) * ((1 - fx) * src[a] + fx * src[a + 1]) + fy * ((1 - fx) * src[a + n] + fx * src[a + n + 1]));
    }
  }
  function step(dt = 1 / 30) {
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 1 / 20)) : 0;
    if (!dt) return;
    time += dt;
    // Convección débil y torbellinos: mantienen el humo vivo entre golpes.
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n; if (!mask[i]) continue;
      const dx = (x - cx) / radius, dy = (y - cx) / radius;
      const flow = Math.sin(dy * 6 + time * .8) + Math.sin(dx * 8 - time * .55);
      u[i] += dt * (flow * 3.2 + Math.cos(time * .7 + dy * 4) * 1.2);
      v[i] += dt * (Math.cos(dx * 6 + time * .7) * 2.1 - (dyes[0][i] + dyes[1][i]) * 1.5);
      const source = Math.exp(-((dx - .2 * Math.sin(time * .5)) ** 2 / .20 + (dy - .62) ** 2 / .026)) * emission * dt;
      dyes[0][i] = Math.min(1.5, dyes[0][i] + source * .75);
      dyes[1][i] = Math.min(1.5, dyes[1][i] + source * (.28 + .2 * Math.sin(time + dx * 4)));
      dyes[2][i] = Math.min(1.5, dyes[2][i] + source * (.22 + .16 * Math.cos(time * .7 + dx * 5)));
    }
    // Confinamiento de vorticidad: conserva remolinos finos que la advección suaviza.
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n;
      curl[i] = mask[i] ? .5 * ((v[i + 1] - v[i - 1]) - (u[i + n] - u[i - n])) : 0;
    }
    for (let y = 2; y < n - 2; y++) for (let x = 2; x < n - 2; x++) {
      const i = x + y * n; if (!mask[i]) continue;
      const gx = Math.abs(curl[i + 1]) - Math.abs(curl[i - 1]);
      const gy = Math.abs(curl[i + n]) - Math.abs(curl[i - n]);
      const length = Math.hypot(gx, gy) + 1e-5, force = dt * 2.2 * curl[i] / length;
      u[i] += gy * force; v[i] -= gx * force;
    }
    wall(u, v); project(u, v);
    u0.set(u); v0.set(v);
    advect(u, u0, u0, v0, dt, .995); advect(v, v0, u0, v0, dt, .995);
    wall(u, v); project(u, v);
    for (let c = 0; c < 3; c++) { previous[c].set(dyes[c]); advect(dyes[c], previous[c], u, v, dt, .997); }
  }
  function densest() {
    let best = -1, bx = Math.round(cx), by = Math.round(cx);
    for (let y = 2; y < n - 2; y++) for (let x = 2; x < n - 2; x++) {
      const i = x + y * n; if (!mask[i]) continue;
      let value = 0;
      for (let c = 0; c < 3; c++) value += dyes[c][i] * 2 + dyes[c][i - 1] + dyes[c][i + 1] + dyes[c][i - n] + dyes[c][i + n];
      if (value > best) { best = value; bx = x; by = y; }
    }
    return { x: bx, y: by, density: Math.max(0, best / 6) };
  }
  /** Golpe radial. Sin `at` nace en la nube más densa (beat); con `at` {x,y} en celdas, donde se tocó. */
  function kick(strength = 1, at = null) {
    const power = Math.max(0, Math.min(2, Number.isFinite(strength) ? strength : 0));
    const impact = at && Number.isFinite(at.x) && Number.isFinite(at.y)
      ? { x: Math.max(1, Math.min(n - 2, at.x)), y: Math.max(1, Math.min(n - 2, at.y)), density: 1 }
      : densest();
    if (!power || impact.density < .005) return impact;
    const span = n * .27;
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n; if (!mask[i]) continue;
      const dx = x - impact.x, dy = y - impact.y, dist = Math.hypot(dx, dy);
      const force = Math.exp(-dist * dist / (span * span)) * power * 40 / Math.max(3, dist);
      u[i] += (dx - dy * .55) * force; v[i] += (dy + dx * .55) * force;
    }
    wall(u, v);
    return impact;
  }
  /** Inyecta tinta gaussiana en (x,y) celdas; el color se reparte entre las tres tintas. */
  function splat(x, y, amount = .8, radius = n * .08, mix = [1, .5, .35]) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(amount > 0)) return;
    const r2 = Math.max(1, radius * radius), x0 = Math.max(1, Math.floor(x - radius * 3)), x1 = Math.min(n - 2, Math.ceil(x + radius * 3));
    const y0 = Math.max(1, Math.floor(y - radius * 3)), y1 = Math.min(n - 2, Math.ceil(y + radius * 3));
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      const i = xx + yy * n; if (!mask[i]) continue;
      const g = Math.exp(-((xx - x) ** 2 + (yy - y) ** 2) / r2) * Math.min(2, amount);
      for (let c = 0; c < 3; c++) dyes[c][i] = Math.min(1.5, dyes[c][i] + g * mix[c]);
    }
  }
  return { size: n, mask, dyes, u, v, step, kick, splat, densest, setAmount(value) { if (Number.isFinite(value)) emission = Math.max(0, Math.min(2, value)); } };
}
