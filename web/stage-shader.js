// ISyMusic — Shaders del escenario (WebGL1 / GLSL ES 1.0).
//
// Un único programa con un material por ambiente (u_mode). Todos comparten:
//   · u_cover   textura 128×128 de la portada (mipmaps + MIRRORED_REPEAT): el fondo NACE de ella
//   · u_origin  centro de la portada en el escenario: las ondas, cargas, órbitas y facetas parten de ahí
//   · u_taps[4] toques recientes (x, y en 0..1 con y hacia abajo, edad s, fuerza); cada material les da
//               una física distinta (ondas, fractura, carga opuesta, órbita, abolladura)
//   · u_audio   graves, medios, agudos, golpe — del pulso real precalculado (pulse.js), nunca inventado
//   · u_cstats  luz, contraste, saturación y energía de bordes de la portada; u_light = su composición

export const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const FRAGMENT_SHADER_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform float u_time;
uniform vec2 u_res;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec4 u_audio;
uniform int u_mode;
uniform vec4 u_taps[4];
uniform vec2 u_origin;
uniform vec4 u_cstats;
uniform vec2 u_light;
uniform float u_decay;
uniform sampler2D u_cover;

float ASPECT;
vec2 O;

vec2 toP(vec2 q) {
  vec2 p = (vec2(q.x, 1.0 - q.y) - 0.5) * 2.0;
  p.x *= ASPECT;
  return p;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
// La portada ampliada alrededor de su propio centro: el entorno es su continuación.
vec3 cover(vec2 p, float bias) {
  vec2 q = (p - O) * 0.36 + 0.5;
  return texture2D(u_cover, q, bias).rgb;
}
// Vida de un toque: entra rápido y se apaga según el material (u_decay).
float life(vec4 tp) { return tp.w * smoothstep(0.0, 0.06, tp.z) * clamp(1.0 - tp.z / u_decay, 0.0, 1.0); }

// ---------- 0 · Cristal líquido: altura del agua ----------
float liquidH(vec2 p, float t, float bass) {
  float h = (fbm(p * 1.4 + vec2(t * 0.07, -t * 0.05)) - 0.5) * (0.25 + bass * 0.45 + u_cstats.w * 0.25);
  for (int i = 0; i < 4; i++) {
    vec4 tp = u_taps[i];
    if (tp.w > 0.0) {
      vec2 c = toP(tp.xy);
      float d = length(p - c), age = tp.z;
      float front = age * 0.95;
      float env = tp.w * exp(-age * 1.15) * smoothstep(front + 0.22, front - 0.05, d) * exp(-d * 0.7);
      h += sin(d * 20.0 - age * 15.0) * env * 0.55;
    }
  }
  return h;
}
// ---------- 5 · Cromo: altura del mercurio ----------
float chromeH(vec2 p, float t, float bass) {
  vec2 d0 = p - O;
  float h = 0.0;
  h += 0.35 * exp(-dot(p - vec2(sin(t * 0.21) * 0.8, cos(t * 0.17) * 0.6), p - vec2(sin(t * 0.21) * 0.8, cos(t * 0.17) * 0.6)) * 1.6);
  h += 0.28 * exp(-dot(p - vec2(cos(t * 0.13 + 2.0) * 0.9, sin(t * 0.19 + 1.0) * 0.9), p - vec2(cos(t * 0.13 + 2.0) * 0.9, sin(t * 0.19 + 1.0) * 0.9)) * 2.2);
  h += sin(length(d0) * 11.0 - t * 1.6) * 0.06 * (0.3 + bass * 1.4) * exp(-length(d0) * 0.9);
  for (int i = 0; i < 4; i++) {
    vec4 tp = u_taps[i];
    if (tp.w > 0.0) {
      vec2 c = toP(tp.xy);
      float d = length(p - c), age = tp.z, k = 1.0 / (1.0 + age * 0.9);
      float fade = tp.w * clamp(1.0 - age / u_decay, 0.0, 1.0);
      h -= exp(-d * d * 16.0 * k) * fade * 0.75;
      h += exp(-pow((d - 0.22 - age * 0.16) * 9.0, 2.0)) * fade * 0.22;
    }
  }
  return h;
}

void main() {
  ASPECT = u_res.x / max(1.0, u_res.y);
  O = toP(u_origin);
  vec2 uv = v_uv;
  vec2 p = (uv - 0.5) * 2.0;
  p.x *= ASPECT;
  float bass = u_audio.x, mid = u_audio.y, high = u_audio.z, pulse = u_audio.w;
  float t = u_time;
  vec2 d0 = p - O;
  float r0 = length(d0);
  vec3 L = normalize(vec3(u_light * 0.8, 0.75));
  vec3 col = vec3(0.0);

  if (u_mode == 0) {
    // Cristal líquido: refracción real de la portada a través de la superficie del agua.
    float e = 0.012;
    float h = liquidH(p, t, bass);
    float hx = liquidH(p + vec2(e, 0.0), t, bass);
    float hy = liquidH(p + vec2(0.0, e), t, bass);
    vec2 g = vec2(hx - h, hy - h) / e;
    vec3 N = normalize(vec3(-g * 0.55, 1.0));
    vec3 base = cover(p + g * 0.05, 2.2);
    base = mix(base, base * (0.5 + u_c1 * 0.55 + u_c2 * 0.55), 0.4);
    float spec = pow(max(dot(reflect(-L, N), vec3(0.0, 0.0, 1.0)), 0.0), 34.0);
    float caustic = pow(clamp(1.0 - abs(h) * 5.0, 0.0, 1.0), 10.0) * clamp(length(g) * 0.6, 0.0, 1.0);
    col = base * (0.62 + bass * 0.25) + spec * (0.45 + high * 0.7) * mix(vec3(1.0), u_c1, 0.35);
    col += caustic * mix(u_c1, vec3(1.0), 0.4) * (0.35 + pulse * 0.6);
  } else if (u_mode == 1) {
    // Obsidiana: vitral de Voronoi; cada faceta es un fragmento de la portada. Los toques la fracturan.
    vec2 disp = vec2(0.0);
    float crack = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 tp = u_taps[i];
      if (tp.w > 0.0) {
        vec2 c = toP(tp.xy);
        vec2 dv = p - c;
        float d = max(length(dv), 0.001), lf = life(tp);
        float front = tp.z * 1.7;
        float shock = smoothstep(0.4, 0.0, abs(d - front)) * lf;
        disp += dv / d * shock * 0.09;
        float ang = atan(dv.y, dv.x) + hash(c) * 6.2831;
        float rays = abs(sin(ang * 4.5 + sin(d * 9.0) * 0.35));
        crack += smoothstep(0.035 / (d + 0.25), 0.0, rays * d) * smoothstep(front + 0.05, front - 0.25, d) * lf;
      }
    }
    vec2 g = (p - O + disp) * 3.4 / (0.55 + 0.45 * length(p - O));
    vec2 ip = floor(g), fp = fract(g);
    float d1 = 8.0, d2 = 8.0;
    vec2 cid = vec2(0.0), mr = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 b = vec2(float(i), float(j));
      vec2 o = hash2(ip + b);
      o = 0.5 + 0.38 * sin(t * 0.25 + 6.2831 * o);
      vec2 rr = b + o - fp;
      float d = dot(rr, rr);
      if (d < d1) { d2 = d1; d1 = d; cid = ip + b; mr = rr; } else if (d < d2) { d2 = d; }
    }
    float edge = sqrt(d2) - sqrt(d1);
    vec3 cellCol = cover(p + mr * 0.22, 1.2);
    cellCol = mix(cellCol, cellCol * cellCol * 1.6, 0.35 + u_cstats.y * 0.3);
    vec2 ld = rot(u_light, t * 0.15 + mid * 1.2);
    float shade = 0.5 + 0.5 * dot(normalize(mr + 0.0001), normalize(ld + 0.0001));
    col = cellCol * (0.35 + shade * 0.75) * (0.75 + 0.35 * hash(cid));
    float flash = step(1.0 - pulse * 0.32, hash(cid + floor(t * 2.7)));
    col += cellCol * flash * 0.9;
    col *= smoothstep(0.0, 0.07, edge);
    // Las grietas brillan con los colores de la portada, no con un naranja fijo.
    vec3 molten = mix(u_c1, u_c2, 0.3) * 1.3;
    col += molten * smoothstep(0.1, 0.0, edge) * (0.12 + bass * 0.95);
    col += mix(vec3(1.0), u_c1, 0.25) * crack * 1.6;
    col *= 0.85;
  } else if (u_mode == 2) {
    // Plasma: líneas de fuerza (función de corriente de cargas puntuales) y equipotenciales.
    float psi = 0.0, V = 0.0;
    psi += 2.0 * atan(d0.y, d0.x); V += 2.0 / (r0 + 0.04);
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      vec2 c = O + rot(vec2(0.62 + 0.18 * sin(t * 0.3 + fk), 0.0), t * (0.22 + fk * 0.07) + fk * 2.094) * vec2(1.0, 0.8);
      vec2 dc = p - c;
      psi += atan(dc.y, dc.x); V += (0.7 + bass * 0.9) / (length(dc) + 0.05);
    }
    float absorb = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 tp = u_taps[i];
      if (tp.w > 0.0) {
        // La carga vive donde tocaste y la portada la reabsorbe al final de su vida.
        float back = smoothstep(0.55, 1.0, tp.z / u_decay);
        vec2 c = mix(toP(tp.xy), O, back);
        vec2 dc = p - c;
        psi -= atan(dc.y, dc.x); V += 1.4 * tp.w / (length(dc) + 0.04);
        absorb += exp(-dot(dc, dc) * 60.0) * tp.w * (0.6 + back);
      }
    }
    float N = 5.0 + floor(high * 5.0);
    float lines = pow(1.0 - abs(fract(psi * N / 6.2831853) - 0.5) * 2.0, 9.0);
    float equi = pow(0.5 + 0.5 * sin(V * 2.2 - t * 3.5), 18.0);
    float field = clamp(V * 0.12, 0.0, 1.0);
    col = u_c3 * 0.1 + u_c2 * field * 0.35;
    col += mix(u_c2, u_c1, field) * lines * field * (0.75 + pulse * 1.4);
    col += u_c1 * equi * field * 0.35 * (0.4 + mid);
    col += cover(p, 3.5) * exp(-r0 * 2.6) * (0.9 + bass * 0.6);
    col += vec3(1.0) * absorb;
  } else if (u_mode == 4) {
    // Espacio profundo: lente gravitacional centrada en la portada, disco de acreción y órbitas.
    float rs = 0.17 + bass * 0.035;
    vec2 lensed = d0 * (1.0 - rs * rs / (r0 * r0 + 0.003));
    vec2 rdir = normalize(lensed + 0.0001);
    vec3 neb = cover(O + lensed * 1.15, 4.5) * fbm(lensed * 2.2 + t * 0.025);
    neb = mix(neb, neb * (u_c1 + u_c2) * 1.15, 0.4);
    col = neb * (0.55 + mid * 0.35) + u_c3 * 0.05;
    for (int l = 0; l < 3; l++) {
      float fl = float(l);
      vec2 sp = rot(lensed, t * (0.012 + fl * 0.009)) * (12.0 + fl * 11.0);
      vec2 ip = floor(sp), fp = fract(sp);
      vec2 o = hash2(ip) * 0.8 + 0.1;
      float hs = hash(ip + 3.1);
      vec2 dd = fp - o;
      float along = dot(dd, rdir), perp = dot(dd, vec2(-rdir.y, rdir.x));
      float stretch = 1.0 + pulse * (2.0 + fl * 3.0);
      float star = smoothstep(0.075, 0.0, length(vec2(along / stretch, perp))) * step(0.82, hs);
      col += star * (0.55 + 0.45 * sin(t * 2.0 + hs * 40.0)) * mix(vec3(1.0), cover(O + lensed, 3.0) * 1.6, 0.35) * (0.6 + high * 0.6);
    }
    vec2 e = vec2(d0.x, d0.y * 3.4);
    float er = length(e);
    float disk = smoothstep(0.24, 0.42, er) * smoothstep(0.95, 0.5, er);
    float swirl = 0.55 + 0.45 * sin(atan(e.y, e.x) * 9.0 - t * 2.2 - er * 7.0);
    float doppler = 0.65 + 0.55 * clamp(-d0.x * 1.6, -1.0, 1.0);
    col += mix(u_c1, u_c2, smoothstep(0.3, 0.9, er)) * disk * swirl * doppler * (0.35 + bass * 1.1);
    col += u_c1 * 0.012 / (abs(r0 - rs * 1.55) + 0.01) * (0.35 + bass * 0.8);
    for (int i = 0; i < 4; i++) {
      vec4 tp = u_taps[i];
      if (tp.w > 0.0) {
        vec2 rel = toP(tp.xy) - O;
        float k = 1.0 + hash(tp.xy) * 2.6;
        float R = max(0.12, length(vec2(rel.x, rel.y * k)));
        float lf = life(tp);
        float ringD = abs(length(vec2(d0.x, d0.y * k)) - R * (0.8 + 0.2 * smoothstep(0.0, 0.4, tp.z)));
        vec3 rc = mix(u_c1, vec3(1.0), 0.3);
        col += rc * (smoothstep(0.012, 0.0, ringD) * 0.7 + 0.005 / (ringD + 0.006) * 0.25) * lf;
        float ang = atan(rel.y * k, rel.x) + tp.z * 1.3 / R;
        vec2 bp = O + vec2(cos(ang) * R, sin(ang) * R / k);
        vec2 db = p - bp;
        col += mix(u_c2, vec3(1.0), 0.5) * (exp(-dot(db, db) * 1400.0) * 2.0 + exp(-length(db) * 28.0) * 0.5) * lf;
      }
    }
    col *= smoothstep(rs * 0.85, rs * 1.15, r0);
  } else {
    // Cromo: mercurio que refleja la portada como mapa de entorno; los toques lo abollan.
    float e = 0.012;
    float h = chromeH(p, t, bass);
    float hx = chromeH(p + vec2(e, 0.0), t, bass);
    float hy = chromeH(p + vec2(0.0, e), t, bass);
    vec2 g = vec2(hx - h, hy - h) / e;
    vec3 N = normalize(vec3(-g * 0.9, 1.0));
    vec3 R = reflect(vec3(0.0, 0.0, -1.0), N);
    vec2 q = vec2(R.x * 0.5 + 0.5, R.y * 0.22 + 0.5 + h * 0.08);
    vec3 env = texture2D(u_cover, q, 0.8 + (1.0 - high) * 1.6).rgb;
    float gray = dot(env, vec3(0.299, 0.587, 0.114));
    vec3 metal = mix(vec3(gray), env, 0.38);
    metal = pow(metal, vec3(1.5)) * 1.55;
    float fres = pow(1.0 - N.z, 2.2);
    float spec = pow(max(dot(reflect(-L, N), vec3(0.0, 0.0, 1.0)), 0.0), 70.0);
    col = metal * 0.78 + spec * (0.7 + high * 0.9) + fres * mix(u_c1, vec3(1.0), 0.4) * 0.65;
    col = mix(col, col * (0.35 + u_c1 * 0.9 + u_c2 * 0.4), 0.32);
  }

  // Halo con la paleta de la portada en todos los ambientes: el fondo toma sus colores.
  col += mix(u_c1, u_c2, smoothstep(0.0, 1.6, r0)) * exp(-r0 * 1.4) * (0.06 + bass * 0.06);
  // Viñeta centrada a medio camino entre la portada y el centro: protege los controles de abajo.
  col *= smoothstep(1.95, 0.25, length(p - O * 0.55));
  gl_FragColor = vec4(col, 1.0);
}
`;
