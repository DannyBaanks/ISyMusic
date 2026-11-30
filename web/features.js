// Capacidades que se pueden retirar de la PWA sin borrar código ni ajustes guardados.
// dsp: ecualizador + visualizador (Web Audio). Retirado el 2026-11-30: en iPhone, al salir y volver
// a la app el audio se trababa/repetía. Queda para la integración nativa (isymusic.ipa).
// Con dsp=false no se crea ningún AudioContext y la reproducción es siempre el <audio> directo;
// la preferencia 'eq' guardada en IndexedDB se conserva intacta para cuando vuelva.
export const FEATURES = Object.freeze({ dsp: false });
