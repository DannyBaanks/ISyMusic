// Turns a failed chat request into one cause. Each verdict needs evidence:
// `reach` says which addresses answered at all, whatever the HTTP status.
const SERVICE = {code:'CHAT_CAIDO', title:'El Chat de tu computadora está fallando',
  text:'Tu teléfono y Tailscale están bien. El problema está en el servicio de Chat de la computadora.'};
export const FAULTS = {
  offline:{code:'SIN_INTERNET', title:'Este teléfono no tiene internet',
    text:'Revisa el Wi‑Fi o los datos móviles.'},
  tailscale:{code:'TAILSCALE_APAGADO', title:'Tailscale está desconectado en este teléfono',
    text:'Tu computadora sí está encendida. Abre Tailscale, actívalo y vuelve aquí.'},
  computer:{code:'PC_NO_RESPONDE', title:'Tu computadora no responde',
    text:'Enciéndela o despiértala y revisa que tenga internet. Si ya está despierta, activa Tailscale en este teléfono.'},
  service:SERVICE,
  busy:{code:'PC_OCUPADA', title:'Tu computadora está atendiendo otra petición',
    text:'Espera un momento. Lo intentaré de nuevo.'},
  link:{code:'SIN_VINCULO', title:'Este teléfono ya no está vinculado',
    text:'Vincúlalo otra vez con tu computadora para usar el Chat.', setup:true},
};

export function diagnose(message, online, reach = {}) {
  if (message==='401' || message==='PAIR') return FAULTS.link;
  if (message==='409') return FAULTS.busy;
  if (/^\d{3}$/.test(message)) return {...SERVICE, code:SERVICE.code+' · HTTP '+message};
  if (reach.chat || reach.sync) return SERVICE;
  if (reach.open) return FAULTS.tailscale;
  // A page that just loaded outweighs the browser's own connection hint.
  if (!(reach.web ?? online)) return FAULTS.offline;
  return FAULTS.computer;
}
