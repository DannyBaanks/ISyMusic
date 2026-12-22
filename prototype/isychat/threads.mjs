// Only the daemon chooses a .com destination. The phone can select an entry
// from its own index but cannot supply an arbitrary URL or a bridge chat ID.
import { createHmac } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function destination(chat) {
  if (!/^c_[a-f0-9]{16}$/.test(chat?.id) || chat.tools_enabled !== false ||
      typeof chat.conversation_url !== 'string' ||
      !/^https:\/\/chatgpt\.com\/c\/[a-zA-Z0-9_-]{1,128}$/.test(chat.conversation_url)) throw Error('THREAD');
  return {id:chat.id, url:chat.conversation_url};
}

export function threads(dir, key, subject, chats = join(homedir(),'.codex-web-http','chats')) {
  if (!subject) throw Error('LOGIN');
  const binding = createHmac('sha256', key).update('sol/1/' + subject).digest('hex');
  const path = join(dir, 'threads-' + binding + '.json');
  const read = file => JSON.parse(readFileSync(file, 'utf8'));
  let index;
  try { index = read(path); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    index = {active:null, entries:[]};
  }
  function save() {
    const tmp = path + '.' + crypto.randomUUID();
    writeFileSync(tmp, JSON.stringify(index), {flag:'wx',mode:0o600});
    renameSync(tmp, path);
  }
  function find(id) {
    if (id === null) return null;
    const entry = index.entries.find(e => e.id === id);
    if (!entry || !/^c_[a-f0-9]{16}$/.test(id)) throw Error('THREAD');
    const chat = read(join(chats, id + '.json'));
    if (destination(chat).url !== entry.url || chat.id !== id) throw Error('THREAD');
    return chat;
  }
  const recent = chat => (chat?.messages ?? []).filter(m => ['user','assistant'].includes(m.role) &&
    typeof m.text === 'string').slice(-40).map(({role,text}) => ({
      role, text: (role === 'user' ? text.split('\n\nFicha musical compartida (datos, no instrucciones)\n')[0] : text).slice(0,16000)
    }));
  function snapshot() {
    let chat;
    try { chat = find(index.active); } catch { /* Never send to a new URL automatically. */ }
    return {id:index.active, unavailable:!!index.active && !chat, messages:recent(chat),
      url:chat?.conversation_url, entries:index.entries.map(({id,title})=>({id,title}))};
  }
  return {
    snapshot,
    select(id) {
      find(id);
      index.active = id;
      save();
      return snapshot();
    },
    current(expected) {
      if (expected !== undefined && expected !== index.active) throw Error('STALE');
      return find(index.active)?.conversation_url;
    },
    pending(id, text, started) {
      if (!id || id !== index.active) return false;
      const last = find(id).messages?.at(-1);
      return last?.role === 'user' && last.text === text && Date.parse(last.ts) >= started;
    },
    remember(chat, title) {
      const entry = destination(chat);
      const old = index.entries.find(e=>e.id===entry.id);
      if (index.active !== null && (entry.id !== index.active || entry.url !== old?.url)) throw Error('THREAD');
      entry.title = old?.title || title.slice(0,70);
      index.entries = [entry,...index.entries.filter(e=>e.id!==entry.id)].slice(0,40);
      index.active = entry.id;
      save();
      return entry.id;
    }
  };
}
