// Estampa la identidad del build en web/ (build-info.js, build.json, sw.js).
// Uso: node scripts/stamp-build.mjs [--sha <sha>] [--date <iso>] [--dir web]
// En GitHub Actions toma GITHUB_SHA. Falla si falta algÃºn archivo del precache.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : undefined; };
const dir = arg('--dir') || 'web';
const sha = (arg('--sha') || process.env.GITHUB_SHA || '').trim();
if (!/^[0-9a-f]{7,40}$/i.test(sha)) { console.error('stamp-build: SHA invÃ¡lido o ausente:', JSON.stringify(sha)); process.exit(1); }
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const builtAt = arg('--date') || new Date().toISOString();
const short = sha.slice(0, 7).toLowerCase();
const build = { version, sha: sha.toLowerCase(), short, builtAt, cache: `isymusic-shell-${version}-${short}` };

export function replaceBlock(src, json) {
  const re = /\/\/ @@BUILD_START@@\r?\n[\s\S]*?\/\/ @@BUILD_END@@/;
  if (!re.test(src)) throw new Error('marcador @@BUILD_START@@ no encontrado');
  return src.replace(re, `// @@BUILD_START@@\n${json}\n// @@BUILD_END@@`);
}
const lit = JSON.stringify(build);
const bi = join(dir, 'build-info.js'), sw = join(dir, 'sw.js');
writeFileSync(bi, replaceBlock(readFileSync(bi, 'utf8'), `export const BUILD = ${lit};`));
writeFileSync(sw, replaceBlock(readFileSync(sw, 'utf8'), `const BUILD = ${lit};`));
writeFileSync(join(dir, 'build.json'), JSON.stringify(build, null, 1) + '\n');

// Verificar que todo lo precacheado existe en el artefacto.
const shell = JSON.parse(readFileSync(sw, 'utf8').match(/const SHELL = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
const missing = shell.filter((p) => p !== './' && !existsSync(join(dir, p)));
if (missing.length) { console.error('stamp-build: faltan archivos del precache:', missing); process.exit(1); }
// Hashes live in the worker, not build.json, avoiding a circular dependency.
const hashes = Object.fromEntries(shell.map((p) => [p, createHash('sha256').update(readFileSync(join(dir, p))).digest('hex')]));
const source = readFileSync(sw, 'utf8');
const marker = /\/\/ @@INTEGRITY_START@@\r?\n[\s\S]*?\/\/ @@INTEGRITY_END@@/;
if (!marker.test(source)) throw new Error('marcador @@INTEGRITY_START@@ no encontrado');
writeFileSync(sw, source.replace(marker, `// @@INTEGRITY_START@@\nconst INTEGRITY = ${JSON.stringify(hashes)};\n// @@INTEGRITY_END@@`));
console.log('stamp-build:', lit);

