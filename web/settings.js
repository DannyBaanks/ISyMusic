// Navigation only. Permissions, playback and storage stay with their respective owners.
const groups = [
  ['Tu música', [
    ['sync','Mis dispositivos','Conectar mi computadora','mi servidor isymcp sincronizar qr codigo vincular iphone conectar pc','green','M10 17H5q-2 0-2-2V6q0-2 2-2h12q2 0 2 2v1M7 20h3m-1-3v3m6-10h5q1 0 1 1v9q0 1-1 1h-5q-1 0-1-1v-9q0-1 1-1Zm2 8h1'],
    ['playback','Reproducción','Orden aleatorio y repetición','cola reproducir repetir cancion','orange','M9 5v11a3 3 0 1 1-3-3h3M9 5l11-2v11a3 3 0 1 1-3-3h3M9 9l11-2'],
    ['library','Mi biblioteca','Canciones, portadas y espacio','datos caratulas etiquetas metadatos pendientes artistas album itunes copia seguridad respaldo restaurar exportar canciones borrar almacenamiento archivos persistencia local offline memoria eliminar','grey','M4 4v16m5-16v16m4-15 6 15m-4-10 5-2'],
    ['downloads','Descargas','Recibir canciones nuevas','recibir de isytube importar descargas guardar','grey','M6 18a4 4 0 0 1 0-8 6 6 0 0 1 12 0 4 4 0 0 1 0 8M12 11v10m-4-4 4 4 4-4'],
  ]],
  ['Personalización', [
    ['assistant','Asistente de IA','ChatGPT y recomendaciones','control remoto chat gpt ia editar metadatos portadas ficha musical discovery inteligencia artificial permisos','grey','M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6'],
    ['look','Apariencia','Colores y fondo del reproductor','ambiente efectos consumo bateria calidad animaciones tema estilo pantalla portada pulso visual','grey','M3 12h2m3-5v10m4-14v18m4-15v12m4-9v6'],
    ['youtube','YouTube','Cuenta y búsqueda de videos','google premium api clave oauth sesion client id','grey','M3 7q0-3 4-3h10q4 0 4 3v10q0 3-4 3H7q-4 0-4-3ZM10 9l5 3-5 3Z'],
  ]],
  ['Sistema', [
    ['privacy','Privacidad y permisos','Historial y datos compartidos','estadisticas escuchas permisos acceso datos privacidad','grey','M12 2l8 3v6q0 6-8 11-8-5-8-11V5ZM8 11l3 3 5-5'],
    ['updates','Actualizaciones','Versión e instalación','instalar actualizar safari inicio app nueva','grey','M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5'],
    ['advanced','Opciones avanzadas','Diagnóstico y AppLoader','errores soporte ayuda bitacora tecnica motor companion tunel iloader m0b build cache service worker opfs indexeddb','grey','M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z'],
  ]],
];
const svg = path => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
const entries = groups.flatMap(([,items]) => items);
export function prefHeader(key, previous) {
  const [,title] = entries.find(([id]) => key === id);
  return `<div class="prefs"><button class="pref-back" data-pref-back>${svg('M15 5l-7 7 7 7')}${entries.find(([id]) => previous === id)?.[1] || 'Ajustes'}</button><h1 tabindex="-1">${title}</h1></div>`;
}
export function prefIndex({linked, update, pending}) {
  const notes = {
    sync: linked ? 'Computadora vinculada' : 'Conectar mi computadora',
    updates: update ? 'Nueva versión disponible' : '',
    library: pending ? `Por revisar · ${pending}` : '',
  };
  return `<h1>Ajustes</h1>
    <label class="pref-search">${svg('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6')}
      <input type="search" aria-label="Buscar en ajustes" placeholder="Buscar en ajustes" autocomplete="off" autocapitalize="off" spellcheck="false" data-pref-search>
    </label>
    ${groups.map(([heading,items])=>`<section class="pref-group"><h2>${heading}</h2><div class="group">
      ${items.map(([id,title,note,keywords,color,path])=>`<button class="pref-link" data-pref="${id}" data-keywords="${keywords} ${note}">
        <i class="pref-icon ${id === 'sync' && !linked ? 'grey' : color}">${svg(path)}</i>
        <span><b>${title}</b><small>${notes[id] || note}</small></span>
        ${id==='updates' && update ? '<i class="pref-dot"></i>' : ''}${svg('M9 5l7 7-7 7')}</button>`).join('')}
    </div></section>`).join('')}
    <p role="status" class="pref-empty" hidden>Sin resultados. Prueba con «portadas», «espacio» o «descargas».</p>`;
}
export function filterPrefs(view, normalize) {
  const input = view.querySelector('[data-pref-search]');
  const terms = normalize(input.value).split(' ');
  let found = false;
  for (const section of view.querySelectorAll('.pref-group')) {
    const category = section.querySelector('h2').textContent;
    for (const row of section.querySelectorAll('[data-pref]')) {
      const text = normalize(category+' '+row.textContent+' '+row.dataset.keywords);
      row.hidden = !terms.every(term => text.includes(term));
    }
    section.hidden = !section.querySelector('[data-pref]:not([hidden])');
    if (!section.hidden) found = true;
  }
  view.querySelector('.pref-empty').hidden = found;
}
