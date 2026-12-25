import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
// Lo que parezca una clave no sale de la computadora, aunque esté escrito en una nota.
const secret = /\b(?:sk-|nvapi-|gh[pousr]_|github_pat_|xox[abprs]-|AIza|xai-|hf_|glpat-|AKIA)[\w-]{8,}|\beyJ[\w-]{10,}\.[\w-]+\.[\w-]+|-----BEGIN[^-]+PRIVATE KEY-----[\s\S]*?-----END[^-]+-----/g;

/** Busca en ISyMem sin poder escribir: solo `recall`, sin intérprete de comandos y con tope de texto. */
export async function recall(query, exec = run) {
  if (typeof query !== 'string' || !query.trim() || query.length > 200) throw Error('INVALID');
  const words = query.replace(/[\u0000-\u001f]/g,' ').trim();
  const { stdout } = await exec('isymem',['recall','--limit','4','--show','--',words],{timeout:9000,maxBuffer:512*1024});
  return stdout.replace(secret,'•••').slice(0,8000);
}
