// ISyMusic — bruma dentro de la bola. Solo pinta: recibe energía por bandas (0..1) y una paleta.
// La esfera no cambia de tamaño; lo que reacciona es el fluido de dentro:
//   graves -> fuerza del remolino (la tinta se pliega), medios -> velocidad del flujo,
//   agudos -> brillo y grano fino. WebGL con respaldo en Canvas 2D. Resolución interna
//   reducida (la bruma es suave) para cuidar batería; sin asignaciones por frame.

import { FALLBACK_PALETTE } from './palette.js';

/** Tiempo del fluido: avanza más rápido con la música, nunca hacia atrás ni a saltos. */
export function advanceFlow(t, dtMs, e) {
  const dt = Math.min(Math.max(dtMs, 0), 100) / 1000; // tras una pausa no hay salto
  return t + dt * (0.18 + 0.9 * e.mid + 0.55 * e.bass);
}

/** Transición suave de paleta (por canal), para que al cambiar de canción no parpadee. */
export function blendPalette(cur, target, k) {
  for (let i = 0; i < cur.length; i++) for (let j = 0; j < 3; j++) cur[i][j] += (target[i][j] - cur[i][j]) * k;
  return cur;
}

const VERT = `attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}`;
const FRAG = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;
uniform float uT,uBass,uMid,uHigh;
uniform vec3 uC0,uC1,uC2,uC3;
// Ruido de valor con hash sin sin(): estable en GPUs móviles de precisión media.
float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.55,s=0.;mat2 r=mat2(.8,-.6,.6,.8);
  for(int i=0;i<3;i++){s+=a*n(p);p=r*p*1.9+3.1;a*=.45;}return s;}
void main(){
  float d=length(v);
  if(d>1.)discard;
  float z=sqrt(1.-d*d);
  // Lente: el fluido se ve a través de un vidrio esférico (más comprimido hacia el borde).
  vec2 p=v/(.6+.4*z)*.95;
  float t=uT;
  // Dos niveles de deformación de dominio: la tinta se pliega sobre sí misma (graves = más pliegue).
  vec2 q=vec2(fbm(p*1.1+vec2(0.,t*.30)),fbm(p*1.1+vec2(5.2,1.3)-t*.24));
  float warp=1.1+2.6*uBass;
  vec2 r=vec2(fbm(p+warp*q+vec2(1.7,9.2)+t*.16),fbm(p+warp*q+vec2(8.3,2.8)-t*.13));
  float f=fbm(p*.9+(1.6+1.4*uMid)*r);
  // Fondo de dos tintas de la portada.
  vec3 col=mix(uC2,uC0,smoothstep(.25,.85,f));
  col=mix(col,uC3,smoothstep(.45,.95,q.y)*.45);
  // Bruma clara: velo suave que se abre y se cierra con la música.
  float veil=smoothstep(.42,.92,r.x*.7+f*.55);
  vec3 mist=mix(uC1,vec3(1.),.45);
  col=mix(col,mist,veil*(.55+.35*uHigh));
  // Volumen discreto: borde algo más oscuro, rim de luz y un reflejo suave.
  col*=.78+.22*z;
  col+=mist*pow(1.-z,4.)*.35;
  col+=vec3(1.)*smoothstep(.5,0.,length(v-vec2(-.35,.42)))*.12;
  float a=smoothstep(1.,.985,d);
  gl_FragColor=vec4(col*a,a);
}`;

function initGL(canvas) {
  let gl = null;
  try { gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'low-power' }); } catch {}
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
  try {
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = {}; for (const k of ['uT', 'uBass', 'uMid', 'uHigh', 'uC0', 'uC1', 'uC2', 'uC3']) u[k] = gl.getUniformLocation(prog, k);
    gl.clearColor(0, 0, 0, 0);
    return { gl, u };
  } catch (error) { console.warn('Orb WebGL unavailable', error); return null; }
}

export function createMist(host, { maxPx = 300 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'orb-mist';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  let glx = initGL(canvas), g2 = glx ? null : canvas.getContext('2d');
  const pal = FALLBACK_PALETTE.map((c) => c.slice()), target = FALLBACK_PALETTE.map((c) => c.slice());
  const e = { bass: 0, mid: 0, high: 0 };
  let flow = Math.random() * 40, lastNow = 0, size = 0;

  function fit() {
    const css = host.clientWidth || 160;
    const px = Math.max(64, Math.min(maxPx, Math.round(css * Math.min(2, window.devicePixelRatio || 1) * 0.6)));
    if (px === size) return;
    size = px; canvas.width = canvas.height = px;
    if (glx) glx.gl.viewport(0, 0, px, px);
  }
  canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); glx = null; g2 = canvas.getContext('2d'); });

  function render() {
    fit();
    if (glx) {
      const { gl, u } = glx;
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(u.uT, flow); gl.uniform1f(u.uBass, e.bass); gl.uniform1f(u.uMid, e.mid); gl.uniform1f(u.uHigh, e.high);
      gl.uniform3f(u.uC0, pal[0][0] / 255, pal[0][1] / 255, pal[0][2] / 255);
      gl.uniform3f(u.uC1, pal[1][0] / 255, pal[1][1] / 255, pal[1][2] / 255);
      gl.uniform3f(u.uC2, pal[2][0] / 255, pal[2][1] / 255, pal[2][2] / 255);
      gl.uniform3f(u.uC3, pal[3][0] / 255, pal[3][1] / 255, pal[3][2] / 255);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (g2) render2D();
  }

  // Respaldo: manchas de color que derivan y se funden ('screen') dentro de un círculo.
  function render2D() {
    const S = size, R = S / 2, t = flow;
    g2.clearRect(0, 0, S, S);
    g2.save(); g2.beginPath(); g2.arc(R, R, R, 0, Math.PI * 2); g2.clip();
    g2.fillStyle = `rgb(${pal[0][0] | 0},${pal[0][1] | 0},${pal[0][2] | 0})`; g2.fillRect(0, 0, S, S);
    g2.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 4; i++) {
      const c = pal[i === 0 ? 2 : i], k = i * 1.7;
      const swirl = 0.35 + 0.25 * e.bass;
      const x = R + Math.cos(t * (0.7 + i * 0.13) + k) * R * swirl, y = R + Math.sin(t * (0.9 - i * 0.11) + k * 1.3) * R * swirl;
      const rad = R * (0.55 + 0.25 * (i % 2 ? e.mid : e.bass));
      const gr = g2.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${0.42 + 0.3 * e.high})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g2.fillStyle = gr; g2.fillRect(0, 0, S, S);
    }
    g2.globalCompositeOperation = 'source-over';
    const sh = g2.createRadialGradient(R * 0.7, R * 0.6, R * 0.1, R, R, R);
    sh.addColorStop(0, 'rgba(255,255,255,.18)'); sh.addColorStop(0.6, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.45)');
    g2.fillStyle = sh; g2.fillRect(0, 0, S, S);
    g2.restore();
  }

  return {
    get kind() { return glx ? 'webgl' : g2 ? '2d' : 'none'; },
    get palette() { return pal; },
    setPalette(p) { if (!Array.isArray(p) || p.length < 4) return; for (let i = 0; i < 4; i++) target[i] = p[i].slice(0, 3); },
    /** Un frame con audio: avanza el fluido y repinta. */
    frame(energy, now) {
      e.bass = energy.bass; e.mid = energy.mid; e.high = energy.high;
      flow = advanceFlow(flow, lastNow ? now - lastNow : 0, e); lastNow = now;
      blendPalette(pal, target, 0.08);
      render();
    },
    /** Imagen quieta (pausa / sin animación): paleta ya aplicada, sin energía. */
    still() { lastNow = 0; e.bass = e.mid = e.high = 0; blendPalette(pal, target, 1); render(); },
    destroy() { glx?.gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove(); },
  };
}
