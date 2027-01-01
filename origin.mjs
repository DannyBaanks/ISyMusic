// El operador debe verificar que ningún otro proyecto publica en este host.
export function dedicatedOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value ||
      !url.hostname.includes('.') || url.hostname.endsWith('.') ||
      /(^|\.)github\.io$/.test(url.hostname)) {
    throw Error('ISYMUSIC_ORIGIN requiere un origen HTTPS exclusivo fuera de GitHub Pages');
  }
  return value;
}
