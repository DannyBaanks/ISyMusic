// Agua y Cromo comparten la malla de pendientes. Los vértices permanecen en
// su sitio: solo se desplazan las coordenadas de la textura, nunca el marco.
const vertex = `
attribute vec2 a_uv;
attribute vec2 a_slope;
varying vec2 v_uv;
varying vec2 v_slope;
void main() {
  gl_Position = vec4(a_uv * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  v_uv = a_uv;
  v_slope = a_slope;
}`;
const fragment = `
precision mediump float;
uniform sampler2D u_photo;
uniform bool u_metal;
varying vec2 v_uv;
varying vec2 v_slope;
void main() {
  vec2 uv = v_uv + v_slope * (u_metal ? 0.07 : 0.045);
  vec4 photo = texture2D(u_photo, uv);
  float light = -dot(v_slope, vec2(0.55, 0.83)) * (u_metal ? 6. : 4.);
  float shine = u_metal ? light * light * 2.2 : light;
  float alpha = light > 0. ? min(1., shine * (150./255.)) : min(200./255., -light * (110./255.));
  float tint = light > 0. ? 1. : (u_metal ? 0. : 10./255.);
  gl_FragColor = vec4(mix(photo.rgb, vec3(tint), alpha), photo.a);
}`;

export function reliefMesh(n) {
  const uv = new Float32Array(2 * n * n), indices = new Uint16Array(6 * (n - 1) ** 2);
  let k = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    uv[i * 2] = x / (n - 1); uv[i * 2 + 1] = y / (n - 1);
    if (x === n - 1 || y === n - 1) continue;
    indices[k++] = i; indices[k++] = i + n; indices[k++] = i + 1;
    indices[k++] = i + 1; indices[k++] = i + n; indices[k++] = i + n + 1;
  }
  return { uv, indices };
}

// Lienzo visible independiente: sin copiar la GPU de vuelta a Canvas2D en cada cuadro.
export function createRelief(base, n) {
  const canvas = document.createElement('canvas');
  canvas.className = 'p-cover-relief';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;pointer-events:none';
  const gl = canvas.getContext('webgl', { antialias: false, depth: false, premultipliedAlpha: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code); gl.compileShader(shader);
    gl.attachShader(program, shader); gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[cover-relief]', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const { uv, indices } = reliefMesh(n);
  const slopes = new Float32Array(uv.length);
  const metal = gl.getUniformLocation(program, 'u_metal');
  for (const [name, data] of [['a_uv', uv], ['a_slope', slopes]]) {
    const loc = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, data === uv ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(loc);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let photo, placement;
  canvas.hidden = true;
  base.after(canvas);
  return {
    canvas, slopes,
    draw(src, box, radius, isMetal) {
      if (gl.isContextLost()) return false;
      if (photo !== src) {
        if (canvas.width !== src.width || canvas.height !== src.height) {
          canvas.width = src.width; canvas.height = src.height;
          gl.viewport(0, 0, canvas.width, canvas.height);
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        if (gl.getError() !== gl.NO_ERROR) return false;
        photo = src;
      }
      const key = [box.x, box.y, box.s, radius].join('/');
      if (key !== placement) {
        placement = key;
        Object.assign(canvas.style, { left: box.x+'px', top: box.y+'px', width: box.s+'px', height: box.s+'px', borderRadius: radius+'px' });
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, slopes);
      gl.uniform1i(metal, isMetal ? 1 : 0);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      if (canvas.hidden) canvas.hidden = false;
      return true;
    },
  };
}
