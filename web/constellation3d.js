// ISyMusic — Constelación sonora 3D (Canvas 2D + proyección en perspectiva real, sin dependencias).
//
// Escena: un núcleo (la portada y la pista que suena, o tu biblioteca) y tres capas esféricas:
//   géneros (r≈1) · artistas de tu biblioteca (r≈1.75) · hallazgos de Discovery (r≈2.5).
// Cada nodo tiene posición 3D; la cámara orbita (arrastrar), acerca (pellizco/rueda), gira sola
// cuando nadie la toca y, al tocar un nodo, vuela hasta ponerlo de frente y resalta sus conexiones.
// Solo dibuja relaciones reales (buildDiscoveryConstellation); el núcleo enlaza con la capa interior.

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const TIER_R = { core: 0, genre: 1.0, library_artist: 1.75, recommendation: 2.5 };

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h / 4294967295;
}
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function fib(i, n, squash = 0.72) {
  const y = 1 - (2 * (i + 0.5)) / Math.max(1, n);
  const r = Math.sqrt(Math.max(0, 1 - y * y)), th = i * GOLDEN;
  return norm3([Math.cos(th) * r, y * squash, Math.sin(th) * r]);
}

/**
 * Coloca en 3D los nodos de buildDiscoveryConstellation. Pura y determinista (misma entrada → misma escena).
 * Los artistas se agrupan junto a sus géneros y los hallazgos junto al artista que los originó.
 */
export function layoutConstellation3D(graph, { core = {} } = {}) {
  const src = graph?.nodes || [];
  const nodes = [{ id: 'core', kind: 'core', label: core.label || 'Tu biblioteca', sub: core.sub || '', coverUrl: core.coverUrl || '', pos: [0, 0, 0], size: 1.7 }];
  const byId = new Map();
  const dirOf = new Map();
  const kindList = (k) => src.filter((n) => n.kind === k);
  const genres = kindList('genre'), artists = kindList('library_artist'), recs = kindList('recommendation');
  const edgesIn = (graph?.edges || []).filter((e) => e && e.from && e.to);
  const place = (n, dir, tier) => {
    const jitter = 1 + (hashStr(n.id) - 0.5) * 0.16;
    const r = TIER_R[tier] * jitter;
    const out = { ...n, pos: [dir[0] * r, dir[1] * r, dir[2] * r], size: tier === 'genre' ? 1.15 : tier === 'library_artist' ? Math.max(0.8, Math.min(1.35, (n.radius || 14) / 14)) : 0.85 };
    dirOf.set(n.id, dir); byId.set(n.id, out); nodes.push(out);
  };
  genres.forEach((n, i) => place(n, fib(i, genres.length, 0.6), 'genre'));
  artists.forEach((n, i) => {
    const gs = edgesIn.filter((e) => e.to === n.id && e.relation === 'genre_membership').map((e) => dirOf.get(e.from)).filter(Boolean);
    const own = fib(i, artists.length);
    let dir = own;
    if (gs.length) {
      const s = gs.reduce((a, d) => [a[0] + d[0], a[1] + d[1], a[2] + d[2]], [0, 0, 0]);
      dir = norm3([s[0] / gs.length + own[0] * 0.55, s[1] / gs.length + own[1] * 0.55, s[2] / gs.length + own[2] * 0.55]);
    }
    place(n, dir, 'library_artist');
  });
  recs.forEach((n, i) => {
    const seed = edgesIn.find((e) => e.to === n.id && e.relation === 'recommendation_seed');
    const own = fib(i + 0.5, recs.length, 0.85);
    const sd = seed && dirOf.get(seed.from);
    place(n, sd ? norm3([sd[0] + own[0] * 0.45, sd[1] + own[1] * 0.45, sd[2] + own[2] * 0.45]) : own, 'recommendation');
  });
  const edges = [];
  for (const e of edgesIn) if (byId.has(e.from) && byId.has(e.to)) edges.push({ from: e.from, to: e.to, relation: e.relation, label: e.label || '' });
  // El núcleo sostiene la capa interior: géneros, o artistas si no hay géneros. Los hallazgos sin semilla cuelgan del núcleo.
  const inner = graph?.currentLinks
    ? graph.currentLinks.map((id) => byId.get(id)).filter(Boolean)
    : (genres.length ? genres : artists);
  for (const n of inner) edges.push({ from: 'core', to: n.id, relation: 'core', label: graph.currentLinks ? 'Canción actual' : 'Tu biblioteca' });
  for (const n of recs) if (!edgesIn.some((e) => e.to === n.id)) edges.push({ from: 'core', to: n.id, relation: 'discovery', label: 'Hallazgo Discovery' });
  return { nodes, edges };
}

function glowSprite(rgb, size = 64) {
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.95)`);
  grad.addColorStop(0.18, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.45)`);
  grad.addColorStop(0.5, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.1)`);
  grad.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  return c;
}
const parseColor = (s, fb) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(s || '').trim());
  if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  const r = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(String(s || ''));
  return r ? [+r[1], +r[2], +r[3]] : fb;
};
const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t].map((v) => Math.round(v));
const shortestAngle = (from, to) => { let d = (to - from) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return from + d; };

/**
 * Monta la escena en un <canvas>. Devuelve { destroy, select(id), reset(), resize(), stats() }.
 * camera: objeto que conserva yaw/pitch/zoom/selected entre re-renders de la vista.
 */
export function createConstellation3D(canvas, {
  layout, colors = {}, camera = {}, onSelect = () => {}, reducedMotion = false, lowPower = false,
} = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !layout) return null;
  const C = {
    core: parseColor(colors.c1, [255, 122, 69]),
    genre: parseColor(colors.genre, [245, 184, 65]),
    library_artist: parseColor(colors.artist, [255, 94, 58]),
    recommendation: parseColor(colors.rec, [95, 216, 255]),
    c2: parseColor(colors.c2, [123, 63, 228]),
  };
  const sprites = {};
  for (const k of ['core', 'genre', 'library_artist', 'recommendation']) sprites[k] = glowSprite(mixRgb(C[k], [255, 255, 255], 0.15));
  const white = glowSprite([255, 250, 240]);
  const nodes = layout.nodes, edges = layout.edges;
  // Encuadre: la capa más externa presente ocupa ~44 % del lado corto (pocas capas → escena más cerca).
  const extent = Math.max(1, ...nodes.map((n) => Math.hypot(n.pos[0], n.pos[1], n.pos[2])));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map(nodes.map((n) => [n.id, new Set()]));
  for (const e of edges) { adj.get(e.from)?.add(e.to); adj.get(e.to)?.add(e.from); }
  const cam = Object.assign(camera, { yaw: camera.yaw ?? 0.6, pitch: camera.pitch ?? -0.32, zoom: camera.zoom ?? 1, selected: camera.selected ?? null });
  let vYaw = 0, vPitch = 0, tYaw = null, tPitch = null;
  let lastInput = -1e9, time = 0, last = 0, raf = 0, inView = true, destroyed = false;
  let w = 1, h = 1, dpr = 1;
  const proj = new Map(); // id → {x, y, z, s}
  const stats = { frames: 0, picks: 0 };

  // Polvo estelar lejano (paralaje real con la misma cámara).
  const DUST = lowPower ? 140 : 280;
  const dust = new Float32Array(DUST * 4);
  for (let i = 0; i < DUST; i++) {
    const d = fib(i, DUST, 1), r = 4.2 + hashStr('d' + i) * 4.5;
    dust[i * 4] = d[0] * r; dust[i * 4 + 1] = d[1] * r; dust[i * 4 + 2] = d[2] * r; dust[i * 4 + 3] = hashStr('s' + i);
  }
  // Anillos orbitales de cada capa (en el plano «ecuatorial» de la escena).
  const RING_SEG = 96;
  const rings = [TIER_R.genre, TIER_R.library_artist, TIER_R.recommendation];

  let coverImg = null;
  const core = byId.get('core');
  if (core?.coverUrl && typeof Image === 'function') {
    const img = new Image();
    img.onload = () => { coverImg = img; wake(); };
    img.src = core.coverUrl;
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(lowPower ? 1.5 : 2, globalThis.devicePixelRatio || 1);
    w = Math.max(1, r.width); h = Math.max(1, r.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    wake();
  }

  function project(x, y, z, out) {
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    const dist = 6.4 / cam.zoom;
    const zz = z2 + dist;
    const f = Math.min(w, h) * 0.46 * 6.4 / (extent * 1.08);
    const s = f / Math.max(0.3, zz);
    out.x = w / 2 + x1 * s; out.y = h / 2 - y2 * s; out.z = z2; out.s = s / f * 6.4;
    return out;
  }
  const depthFade = (z) => Math.max(0.18, Math.min(1, 0.62 - z * 0.16));

  function focusOn(n) {
    const [x, y, z] = n.pos;
    if (n.id === 'core') { tYaw = cam.yaw; tPitch = -0.3; return; }
    const phi = Math.atan2(x, z);
    // Vista 3/4: el nodo queda delante y a un lado del núcleo (de frente lo taparía) con sus aristas a la vista.
    tYaw = shortestAngle(cam.yaw, Math.PI - phi + 0.62);
    tPitch = Math.max(-1.1, Math.min(1.1, Math.atan2(-y, Math.hypot(x, z)) * 0.6 - 0.28));
  }
  function select(id, { notify = true } = {}) {
    const n = id ? byId.get(id) : null;
    cam.selected = n ? n.id : null;
    if (n) focusOn(n);
    if (notify) onSelect(n || null);
    wake();
  }

  function draw(dt) {
    time += dt;
    const idle = time - lastInput > 3.2;
    if (tYaw !== null) {
      const k = 1 - Math.exp(-dt * 4.2);
      cam.yaw += (tYaw - cam.yaw) * k; cam.pitch += (tPitch - cam.pitch) * k;
      if (Math.abs(tYaw - cam.yaw) < 0.002 && Math.abs(tPitch - cam.pitch) < 0.002) { tYaw = tPitch = null; }
    } else {
      cam.yaw += vYaw * dt; cam.pitch = Math.max(-1.25, Math.min(1.25, cam.pitch + vPitch * dt));
      vYaw *= Math.exp(-dt * 2.4); vPitch *= Math.exp(-dt * 2.4);
      if (idle && !reducedMotion) cam.yaw += dt * (cam.selected ? 0.035 : 0.11);
    }
    stats.frames++;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const p = { x: 0, y: 0, z: 0, s: 0 };
    const sel = cam.selected ? byId.get(cam.selected) : null;
    const hot = sel ? adj.get(sel.id) : null;
    const isHot = (id) => !sel || id === sel.id || hot?.has(id);

    // Nebulosa del núcleo: la paleta de la portada respira con la escena.
    const cp = project(0, 0, 0, { x: 0, y: 0, z: 0, s: 0 });
    const neb = ctx.createRadialGradient(cp.x, cp.y, 0, cp.x, cp.y, Math.max(w, h) * 0.55);
    neb.addColorStop(0, `rgba(${C.core[0]},${C.core[1]},${C.core[2]},${0.2 + Math.sin(time * 1.3) * 0.03})`);
    neb.addColorStop(0.45, `rgba(${C.c2[0]},${C.c2[1]},${C.c2[2]},0.08)`);
    neb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb; ctx.fillRect(0, 0, w, h);

    // Polvo.
    ctx.fillStyle = '#fff';
    for (let i = 0; i < DUST; i++) {
      project(dust[i * 4], dust[i * 4 + 1], dust[i * 4 + 2], p);
      if (p.x < -4 || p.x > w + 4 || p.y < -4 || p.y > h + 4) continue;
      const tw = 0.55 + 0.45 * Math.sin(time * 1.7 + dust[i * 4 + 3] * 40);
      ctx.globalAlpha = depthFade(p.z) * 0.55 * tw;
      const r = 0.5 + dust[i * 4 + 3] * 1.1 * p.s;
      ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
    }
    ctx.globalAlpha = 1;

    // Anillos orbitales (en perspectiva; la mitad trasera más tenue).
    ctx.lineWidth = 1;
    rings.forEach((R, ri) => {
      const tilt = 0.18 + ri * 0.07;
      let prev = null;
      for (let s = 0; s <= RING_SEG; s++) {
        const a = (s / RING_SEG) * TAU + time * 0.02 * (ri % 2 ? -1 : 1);
        const x = Math.cos(a) * R, z = Math.sin(a) * R, y = Math.sin(a) * R * tilt;
        project(x, y, z, p);
        if (prev) {
          ctx.strokeStyle = `rgba(255,255,255,${(depthFade((prev.z + p.z) / 2) * (ri === 2 ? 0.1 : 0.14) * (sel ? 0.6 : 1)).toFixed(3)})`;
          ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        }
        prev = { x: p.x, y: p.y, z: p.z };
      }
    });

    // Proyección de nodos.
    for (const n of nodes) {
      let q = proj.get(n.id);
      if (!q) { q = { x: 0, y: 0, z: 0, s: 0 }; proj.set(n.id, q); }
      const bob = n.id === 'core' ? 0 : Math.sin(time * 0.6 + hashStr(n.id) * 10) * 0.035;
      project(n.pos[0], n.pos[1] + bob, n.pos[2], q);
    }

    // Aristas: curvas que se arquean hacia el núcleo, con energía que viaja por ellas.
    ctx.globalCompositeOperation = 'lighter';
    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei];
      const A = byId.get(e.from), B = byId.get(e.to);
      const a = proj.get(e.from), b = proj.get(e.to);
      if (!a || !b) continue;
      const lit = sel && (e.from === sel.id || e.to === sel.id);
      const dim = sel && !lit;
      const m = [(A.pos[0] + B.pos[0]) * 0.36, (A.pos[1] + B.pos[1]) * 0.36, (A.pos[2] + B.pos[2]) * 0.36];
      const c = project(m[0], m[1], m[2], { x: 0, y: 0, z: 0, s: 0 });
      const fade = depthFade((a.z + b.z) / 2);
      const ca = C[A.kind] || C.core, cb = C[B.kind] || C.core;
      const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      const al = (lit ? 0.95 : dim ? 0.05 : (e.relation === 'discovery' ? 0.16 : 0.32)) * fade;
      grad.addColorStop(0, `rgba(${ca[0]},${ca[1]},${ca[2]},${al.toFixed(3)})`);
      grad.addColorStop(1, `rgba(${cb[0]},${cb[1]},${cb[2]},${al.toFixed(3)})`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = lit ? 2.2 : 1.1;
      if (e.relation === 'recommendation_seed' || e.relation === 'discovery') ctx.setLineDash([3, 5]); else ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(c.x, c.y, b.x, b.y); ctx.stroke();
      if (dim) continue;
      // Pulsos de energía (de fuera hacia dentro cuando la arista es del núcleo).
      const n2 = lit ? 3 : 1;
      for (let k = 0; k < n2; k++) {
        const u = (time * (lit ? 0.45 : 0.22) + hashStr(e.from + e.to) + k / n2) % 1;
        const t = e.from === 'core' ? 1 - u : u, it = 1 - t;
        const x = it * it * a.x + 2 * it * t * c.x + t * t * b.x, y = it * it * a.y + 2 * it * t * c.y + t * t * b.y;
        const sz = (lit ? 16 : 10) * Math.max(0.6, (a.s + b.s) / 2);
        ctx.globalAlpha = fade * (lit ? 1 : 0.7);
        ctx.drawImage(lit ? white : sprites[B.kind] || white, x - sz / 2, y - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 1;
    }
    ctx.setLineDash([]);

    // Nodos de atrás hacia delante.
    const order = nodes.slice().sort((m1, m2) => proj.get(m2.id).z - proj.get(m1.id).z);
    for (const n of order) {
      const q = proj.get(n.id);
      const fade = depthFade(q.z) * (isHot(n.id) ? 1 : 0.22);
      const col = C[n.kind] || C.core;
      const base = (n.kind === 'core' ? 26 : 12 * n.size) * q.s;
      const isSel = sel && n.id === sel.id;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade * (isSel ? 1 : 0.85);
      const g = base * (n.kind === 'core' ? 4.2 : 4.6) * (1 + (isSel ? 0.25 + Math.sin(time * 4) * 0.08 : 0));
      ctx.drawImage(sprites[n.kind] || white, q.x - g / 2, q.y - g / 2, g, g);
      ctx.globalCompositeOperation = 'source-over';
      if (n.kind === 'core') {
        // Núcleo: la portada que suena, como una esfera luminosa.
        ctx.save();
        ctx.beginPath(); ctx.arc(q.x, q.y, base, 0, TAU); ctx.closePath();
        if (coverImg) { ctx.clip(); ctx.drawImage(coverImg, q.x - base, q.y - base, base * 2, base * 2); }
        else { const cg = ctx.createRadialGradient(q.x - base * 0.35, q.y - base * 0.4, base * 0.1, q.x, q.y, base); cg.addColorStop(0, `rgb(${mixRgb(col, [255, 255, 255], 0.55).join(',')})`); cg.addColorStop(1, `rgb(${mixRgb(C.c2, [0, 0, 0], 0.4).join(',')})`); ctx.fillStyle = cg; ctx.fill(); }
        const shade = ctx.createRadialGradient(q.x - base * 0.4, q.y - base * 0.45, base * 0.05, q.x, q.y, base * 1.05);
        shade.addColorStop(0, 'rgba(255,255,255,0.32)'); shade.addColorStop(0.5, 'rgba(255,255,255,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.5)');
        ctx.fillStyle = shade; ctx.fillRect(q.x - base, q.y - base, base * 2, base * 2);
        ctx.restore();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},0.9)`; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(q.x, q.y, base + 3 + Math.sin(time * 2.2) * 1.5, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.35;
        ctx.beginPath(); ctx.arc(q.x, q.y, base + 9 + ((time * 14) % 18), 0, TAU); ctx.stroke();
      } else {
        // Esfera sombreada: luz arriba a la izquierda, color del tipo de nodo.
        ctx.globalAlpha = fade;
        const sg = ctx.createRadialGradient(q.x - base * 0.35, q.y - base * 0.4, base * 0.08, q.x, q.y, base);
        sg.addColorStop(0, `rgb(${mixRgb(col, [255, 255, 255], 0.65).join(',')})`);
        sg.addColorStop(0.55, `rgb(${col.join(',')})`);
        sg.addColorStop(1, `rgb(${mixRgb(col, [0, 0, 0], 0.55).join(',')})`);
        ctx.fillStyle = sg;
        ctx.beginPath(); ctx.arc(q.x, q.y, base, 0, TAU); ctx.fill();
        if (isSel) {
          ctx.globalAlpha = 1; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(q.x, q.y, base + 5 + Math.sin(time * 4) * 1.5, 0, TAU); ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

    // Etiquetas: prioridad a la selección, sus vecinos, el núcleo y lo que está delante; sin solaparse.
    const placed = [];
    const maxLabels = w < 480 ? 9 : 16;
    const cand = nodes.map((n) => {
      const q = proj.get(n.id);
      let pr = -q.z;
      if (sel && n.id === sel.id) pr += 100; else if (hot?.has(n.id)) pr += 50;
      if (n.kind === 'core') pr += 40; else if (n.kind === 'genre') pr += 2;
      if (sel && !isHot(n.id)) pr -= 100;
      return { n, q, pr };
    }).sort((a, b) => b.pr - a.pr);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    let count = 0;
    for (const { n, q, pr } of cand) {
      if (count >= maxLabels || pr < -60) break;
      if (q.z > 1.6 && !(sel && isHot(n.id))) continue;
      const fs = Math.round(Math.max(10, Math.min(14, 11.5 * q.s)) * (n.kind === 'core' ? 1.1 : 1));
      ctx.font = `${n.kind === 'core' || (sel && n.id === sel.id) ? 700 : 560} ${fs}px ui-monospace, "SF Mono", Menlo, monospace`;
      const text = n.label.length > 20 ? n.label.slice(0, 19) + '…' : n.label;
      const tw = ctx.measureText(text).width;
      const off = (n.kind === 'core' ? 26 : 12 * n.size) * q.s + 7;
      const rect = [q.x - tw / 2 - 4, q.y + off - 2, tw + 8, fs + 5];
      if (rect[0] < 2 || rect[0] + rect[2] > w - 2 || rect[1] + rect[3] > h - 2) continue;
      if (placed.some((r) => r[0] < rect[0] + rect[2] && rect[0] < r[0] + r[2] && r[1] < rect[1] + rect[3] && rect[1] < r[1] + r[3])) continue;
      placed.push(rect); count++;
      ctx.globalAlpha = depthFade(q.z) * (isHot(n.id) ? 1 : 0.4);
      ctx.fillStyle = 'rgba(8,7,12,0.62)';
      roundRect(ctx, rect[0], rect[1], rect[2], rect[3], 6); ctx.fill();
      ctx.fillStyle = sel && n.id === sel.id ? '#fff' : 'rgba(245,240,232,0.92)';
      ctx.fillText(text, q.x, q.y + off);
    }
    ctx.globalAlpha = 1;
  }
  function roundRect(c, x, y, ww, hh, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + ww, y, x + ww, y + hh, r); c.arcTo(x + ww, y + hh, x, y + hh, r);
    c.arcTo(x, y + hh, x, y, r); c.arcTo(x, y, x + ww, y, r); c.closePath();
  }

  // ---------- Bucle: solo con la escena visible; con movimiento reducido, solo mientras hay interacción ----------
  function frame(ts) {
    raf = 0;
    if (destroyed || !inView || document.hidden) return;
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0.016;
    last = ts;
    draw(dt);
    const settling = tYaw !== null || Math.abs(vYaw) > 0.01 || Math.abs(vPitch) > 0.01 || time - lastInput < 0.6;
    if (!reducedMotion || settling) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && !destroyed) { last = 0; raf = requestAnimationFrame(frame); } }

  // ---------- Entrada: orbitar, pellizcar, tocar ----------
  const pts = new Map();
  let down = null, pinch0 = 0, zoom0 = 1, lastTap = 0;
  const onDown = (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastInput = time; tYaw = tPitch = null;
    if (pts.size === 1) down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); zoom0 = cam.zoom; down = null; }
    wake();
  };
  const onMove = (e) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pts.set(e.pointerId, cur);
    lastInput = time;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      cam.zoom = Math.max(0.6, Math.min(2.4, zoom0 * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch0)));
    } else {
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      if (down) down.moved += Math.abs(dx) + Math.abs(dy);
      cam.yaw += dx * 0.0085; cam.pitch = Math.max(-1.25, Math.min(1.25, cam.pitch + dy * 0.0065));
      vYaw = dx * 0.0085 * 60; vPitch = dy * 0.0065 * 60;
    }
    wake();
  };
  const onUp = (e) => {
    pts.delete(e.pointerId);
    lastInput = time;
    if (down && down.moved < 9 && performance.now() - down.t < 450) {
      vYaw = vPitch = 0;
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const now = performance.now();
      let best = null, bestD = Infinity;
      for (const n of nodes) {
        const q = proj.get(n.id); if (!q) continue;
        const rad = Math.max(20, (n.kind === 'core' ? 26 : 12 * n.size) * q.s * 1.7);
        const d = Math.hypot(q.x - x, q.y - y);
        if (d < rad && d - q.z * 4 < bestD) { best = n; bestD = d - q.z * 4; }
      }
      stats.picks++;
      if (!best && now - lastTap < 320) { reset(); } else select(best ? best.id : null);
      lastTap = now;
    }
    down = null;
    wake();
  };
  const onWheel = (e) => { e.preventDefault(); cam.zoom = Math.max(0.6, Math.min(2.4, cam.zoom * Math.exp(-e.deltaY * 0.0012))); lastInput = time; wake(); };
  const onKey = (e) => {
    const step = 0.18;
    if (e.key === 'ArrowLeft') cam.yaw -= step; else if (e.key === 'ArrowRight') cam.yaw += step;
    else if (e.key === 'ArrowUp') cam.pitch = Math.max(-1.25, cam.pitch - step); else if (e.key === 'ArrowDown') cam.pitch = Math.min(1.25, cam.pitch + step);
    else if (e.key === '+' || e.key === '=') cam.zoom = Math.min(2.4, cam.zoom * 1.15); else if (e.key === '-') cam.zoom = Math.max(0.6, cam.zoom / 1.15);
    else if (e.key === 'Escape') select(null); else return;
    e.preventDefault(); lastInput = time; wake();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKey);
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { inView = es.some((x) => x.isIntersecting); if (inView) wake(); }) : null;
  io?.observe(canvas);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;
  ro?.observe(canvas);
  const onVis = () => { if (!document.hidden) wake(); };
  document.addEventListener('visibilitychange', onVis);

  function reset() { cam.selected = null; tYaw = 0.6; tPitch = -0.32; cam.zoom = 1; onSelect(null); wake(); }

  resize();
  if (cam.selected && byId.has(cam.selected)) onSelect(byId.get(cam.selected));
  return {
    select: (id) => select(id),
    reset,
    resize,
    get selected() { return cam.selected; },
    /** Posición en pantalla (px CSS dentro del lienzo) del nodo, si se ha proyectado. */
    screenOf(id) { const q = proj.get(id); return q ? { x: q.x, y: q.y } : null; },
    /** Nodo más cercano a la cámara de un tipo (pruebas y accesos directos). */
    frontmost(kind) {
      let best = null;
      for (const n of nodes) { const q = proj.get(n.id); if (q && (!kind || n.kind === kind) && q.x > 20 && q.x < w - 20 && q.y > 50 && q.y < h - 90 && (!best || q.z < best.z)) best = { id: n.id, x: q.x, y: q.y, z: q.z }; }
      return best;
    },
    stats: () => ({ ...stats, nodes: nodes.length, edges: edges.length, running: !!raf }),
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      io?.disconnect(); ro?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel); canvas.removeEventListener('keydown', onKey);
    },
  };
}
