import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { dedicatedOrigin } from '../../origin.mjs';

function pairingKey(home) {
  const [, key] = readFileSync(join(home, 'Vincular.txt'), 'utf8').trim().split(' ');
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('PAIR');
  return key;
}

// El servicio dedicado requiere un perfil de sincronización nuevo.
export function isolatedChat(value, base) {
  const origin = dedicatedOrigin(value);
  const home = join(base, 'isymusic-sync-v2');
  const legacy = join(base, 'isymusic-sync');
  return { origin, home, key() {
    const key = pairingKey(home);
    try {
      if (key === pairingKey(legacy)) throw Error('PAIR_REUSED');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return key;
  }};
}
