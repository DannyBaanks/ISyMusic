// Genera un artefacto independiente para /ISyMusic/ en el dominio exclusivo.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dedicatedOrigin } from '../origin.mjs';

const origin = dedicatedOrigin(process.env.ISYMUSIC_ORIGIN);
const dir = process.argv[2];
mkdirSync(dir); // Nunca sobrescribir un build anterior.
cpSync('web', dir, { recursive: true });
function replace(file, pattern, replacement) {
  const path = dir + '/' + file;
  const source = readFileSync(path, 'utf8');
  if (!source.match(pattern)) throw Error('Revisar plantilla de ' + file);
  writeFileSync(path, source.replace(pattern, () => replacement));
}
const literal = JSON.stringify(origin);
replace('index.html', /<script type="module" src="app.js"><\/script>\s*<script defer src="ipa-link.js"><\/script>/,
  '<script type="module" src="boot.js"></script>');
writeFileSync(dir + '/boot.js', `if (location.origin === ${literal}) {
  await import('./app.js');
  await import('./ipa-link.js');
} else {
  document.body.textContent = 'Esta copia está fuera del dominio autorizado de ISyMusic.';
}
`);
replace('sw.js', /const SHELL = \[/, `if (self.location.origin !== ${literal}) throw Error('Origen no autorizado');
const SHELL = ['boot.js', `);
replace('youtube-ui.js', /export const DEFAULT_YT_PUBLIC_KEY = .*?;/, "export const DEFAULT_YT_PUBLIC_KEY = '';");
for (const file of ['youtube-ui.js', 'discovery.js', 'vendor/isymcp-album.html']) {
  replace(file, /https:\/\/dannybaanks\.github\.io(?!\/\*)/, origin);
}
execFileSync(process.execPath, ['scripts/stamp-build.mjs', '--dir', dir], { stdio: 'inherit' });
