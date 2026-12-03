// ISyMusic — Registro de ambientes del reproductor.
//
// Cada ambiente es un lenguaje visual completo, no una variante de color:
//   family  · material / comportamiento (líquido, cristal, campo, humo, órbita, metal, vector, malla)
//   touch   · qué física dispara un toque fuera de la portada
//   audio   · a qué parte de la señal real (pulso precalculado) responde
//   cover   · cómo nace de la portada actual (la portada es el origen del entorno)
//   render  · 'gl' (shader GLSL, índice `shader`), '2d' (motor Canvas 2D propio) o 'none' (sin
//             escenario: la portada misma es el fondo, a pantalla completa)
//   decay   · segundos que vive la huella de un toque en ese material
//   beatTap · fuerza del «toque virtual» que cada golpe del bombo lanza desde la portada (0 = ninguno)
//
// Los ids son estables (se guardan en localStorage y los usan las pruebas e2e).

export const DEFAULT_ENVIRONMENT = 'cover_wall';

export const PLAYER_ENVIRONMENTS = Object.freeze([
  Object.freeze({
    id: 'cover_wall',
    name: 'Portada',
    short: 'Portada',
    family: 'Fondo · pantalla completa',
    description: 'Sin efectos: la portada ocupa toda la pantalla como fondo, con un vaivén lento que late con el bombo.',
    touch: 'Nada que jugar: solo la portada, grande',
    audio: 'El bombo acerca la imagen un poco',
    cover: 'La portada es el fondo de pantalla',
    render: 'none', decay: 1.2, beatTap: 0,
    glyph: 'M4 4h16v16H4zM4 15l5-5 4 4 3-3 4 4',
  }),
  Object.freeze({
    id: 'liquid_crystal',
    name: 'Cristal líquido',
    short: 'Líquido',
    family: 'Líquido · orgánico',
    description: 'Una lámina de agua sobre la portada: cada toque abre ondas reales que refractan la imagen, y el bombo late desde el centro.',
    touch: 'Ondas concéntricas que refractan la portada',
    audio: 'El bombo lanza ondas desde la portada; los graves elevan la marea',
    cover: 'La portada vive bajo una lámina de agua: las ondas la refractan',
    render: 'gl', shader: 0, decay: 2.4, beatTap: 0.32,
    glyph: 'M3 14c2.5-3 4.5-3 7 0s4.5 3 7 0 3-2.2 4-1M3 9c2.5-3 4.5-3 7 0s4.5 3 7 0 3-2.2 4-1',
  }),
  Object.freeze({
    id: 'obsidian',
    name: 'Obsidiana',
    short: 'Cristal',
    family: 'Geométrico · cristalino',
    description: 'Vitral facetado: cada celda es un fragmento de la portada. Un toque la fractura con grietas incandescentes.',
    touch: 'Fractura radial: las facetas se desplazan y brillan las grietas',
    audio: 'Los golpes encienden facetas; los graves calientan las juntas',
    cover: 'La portada es el vitral: se fractura en facetas que vuelven a soldarse',
    render: 'gl', shader: 1, decay: 1.8, beatTap: 0,
    glyph: 'M12 2 21 8.5 17.5 21h-11L3 8.5zM12 2l-2.5 8.5L3 8.5M12 2l2.5 8.5L21 8.5M9.5 10.5h5l3 10.5M9.5 10.5 6.5 21',
  }),
  Object.freeze({
    id: 'plasma',
    name: 'Plasma',
    short: 'Plasma',
    family: 'Energético · campo eléctrico',
    description: 'Campo de cargas: la portada es la carga principal y sus líneas de fuerza se curvan hacia donde tocas.',
    touch: 'Cada toque es una carga opuesta: las líneas de campo saltan a tu dedo',
    audio: 'Los graves cargan el campo; los agudos multiplican las líneas',
    cover: 'La portada está cargada: separa sus colores y lanza rayos desde sus bordes',
    render: 'gl', shader: 2, decay: 3.2, beatTap: 0,
    glyph: 'M13 2 4 14h7l-1 8 9-12h-7z',
  }),
  Object.freeze({
    id: 'procedural_smoke',
    name: 'Humo procedural',
    short: 'Humo',
    family: 'Humo · partículas',
    description: 'Fluido euleriano real teñido con la portada; los toques sueltan tinta y chispas del color que hay bajo tu dedo.',
    touch: 'Tinta + chispas con el color de la portada en ese punto',
    audio: 'El bombo empuja el fluido; la energía aviva la emisión',
    cover: 'La portada se evapora en humo de sus propios colores',
    render: '2d', decay: 1.6, beatTap: 0,
    glyph: 'M7 20c-2-2-2-4 0-6s2-4 0-6M12 21c-2-2.5-2-5 0-7.5s2-5 0-7.5M17 20c-2-2-2-4 0-6s2-4 0-6',
  }),
  Object.freeze({
    id: 'deep_space',
    name: 'Espacio profundo',
    short: 'Órbita',
    family: 'Orbital · espacial',
    description: 'La portada es una estrella con lente gravitacional y disco de acreción; los toques ponen cuerpos en órbita.',
    touch: 'Nuevas órbitas con un cuerpo que gira alrededor de la portada',
    audio: 'Los golpes estiran las estrellas (warp); los graves encienden el disco',
    cover: 'La nebulosa es la portada vista a través de la lente',
    render: 'gl', shader: 4, decay: 3.4, beatTap: 0,
    glyph: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM2.5 12c0-2 4.3-3.8 9.5-3.8s9.5 1.7 9.5 3.8-4.3 3.8-9.5 3.8S2.5 14 2.5 12z',
  }),
  Object.freeze({
    id: 'chrome',
    name: 'Cromo',
    short: 'Mercurio',
    family: 'Metal líquido · reflejo',
    description: 'Mercurio pesado que refleja la portada; un toque deja una abolladura viscosa que tarda en cerrarse.',
    touch: 'Abolladuras viscosas que se rellenan despacio',
    audio: 'Ondas estacionarias con los graves; brillo con los agudos',
    cover: 'La portada reflejada en mercurio: se abolla y se rellena despacio',
    render: 'gl', shader: 5, decay: 3.0, beatTap: 0.18,
    glyph: 'M12 3c4 4.5 6.5 8 6.5 11a6.5 6.5 0 0 1-13 0C5.5 11 8 7.5 12 3zM9 14.5a3 3 0 0 0 3 3',
  }),
  Object.freeze({
    id: 'sound_spectrum',
    name: 'Campo espectral',
    short: 'Vector',
    family: 'Espectral · campo vectorial',
    description: 'Miles de trazos siguen un campo vectorial que nace de la portada; un toque es un pulso de campo que lo reorienta.',
    touch: 'Pulso de campo: los vectores huyen del dedo y se ve la rejilla',
    audio: 'La onda real de la pista dibuja el anillo espectral; la energía acelera el flujo',
    cover: 'La portada cortada en columnas que son un ecualizador',
    render: '2d', decay: 1.4, beatTap: 0,
    glyph: 'M4 18 9 6M9 18l5-12M14 18l5-12M3 12h18',
  }),
  Object.freeze({
    id: 'editorial_minimal',
    name: 'Litografía',
    short: 'Malla',
    family: 'Malla · editorial',
    description: 'Litografía de líneas: el relieve es la luminosidad de la portada y la malla es elástica de verdad.',
    touch: 'Perturbación de malla con física de muelles',
    audio: 'La onda real de la pista hace respirar las líneas',
    cover: 'El relieve de cada línea es la luz de la portada',
    render: '2d', decay: 1.6, beatTap: 0.25,
    glyph: 'M3 7c3 0 4-2 6-2s3 4 6 4 3-2 6-2M3 12c3 0 4-3 6-3s3 5 6 5 3-2 6-2M3 17c3 0 4-1 6-1s3 2 6 2 3-1 6-1',
  }),
]);

export const ENV_BY_ID = Object.freeze(Object.fromEntries(PLAYER_ENVIRONMENTS.map((e) => [e.id, e])));

/** Ambiente siguiente/anterior (gesto de deslizar). Circular. */
export function cycleEnvironment(id, dir = 1) {
  const i = PLAYER_ENVIRONMENTS.findIndex((e) => e.id === id);
  const n = PLAYER_ENVIRONMENTS.length;
  return PLAYER_ENVIRONMENTS[((i < 0 ? 0 : i) + (dir >= 0 ? 1 : -1) + n) % n].id;
}

/** SVG del glifo de un ambiente (trazo, sin relleno). Solo usa datos del registro, nunca entrada externa. */
export function envGlyphSVG(id, cls = '') {
  const e = ENV_BY_ID[id];
  if (!e) return '';
  return `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${e.glyph}"/></svg>`;
}
