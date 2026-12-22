// Only the daemon chooses a .com destination. The phone can select an entry
// from its own index but cannot supply an arbitrary URL or a bridge chat ID.
import { marker, attachment, asksForCover } from './cards.mjs';
import { createHash, createHmac } from 'node:crypto';
import { readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function destination(chat) {
  if (!/^c_[a-f0-9]{16}$/.test(chat?.id) || chat.tools_enabled !== false ||
      typeof chat.conversation_url !== 'string' ||
      !/^https:\/\/chatgpt\.com\/c\/[a-zA-Z0-9_-]{1,128}$/.test(chat.conversation_url)) throw Error('THREAD');
  return {id:chat.id, url:chat.conversation_url};
}

// The bridge allows 90 s per turn, plus the wait for another tab to finish.
const giveUp = 240000;
const digest = text => createHash('sha256').update(text).digest('hex');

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
  // A new conversation has no ID until the bridge answers. If that answer never
  // arrived here, find the record by the exact message sent and when it was created.
  function chatOf(turn) {
    if (turn.id) {
      try { return find(turn.id); } catch { return; }
    }
    const found = [];
    for (const name of readdirSync(chats)) {
      if (!/^c_[a-f0-9]{16}\.json$/.test(name)) continue;
      try {
        const file = join(chats,name);
        if (statSync(file).mtimeMs < turn.started - 1000) continue;
        const chat = read(file), created = Date.parse(chat.created_at), first = chat.messages?.[0];
        if (chat.id+'.json' === name && chat.tools_enabled === false &&
            created >= turn.started && created < turn.started + 15000 &&
            first?.role === 'user' && digest(first.text) === turn.text) found.push(chat);
      } catch { /* Another writer may be replacing this record. */ }
    }
    return found.length === 1 ? found[0] : undefined;
  }
  function record(entry, reply, activity, cardKey) {
    entry.records ??= [];
    if (reply?.ts && activity) {
      const id = identity(reply);
      entry.records = [{id, activity, cardKey},...entry.records.filter(r=>r.id!==id)].slice(0,40);
    }
    index.entries = [entry,...index.entries.filter(e=>e.id!==entry.id)].slice(0,40);
  }
  // Link turns that finished without us. Returns the one still being answered, if any.
  function settle() {
    let waiting;
    const left = [];
    for (const turn of index.pending ?? []) {
      const chat = chatOf(turn);
      const at = chat?.messages?.findLastIndex(m=>m.role==='user' &&
        digest(m.text)===turn.text && Date.parse(m.ts)>=turn.started) ?? -1;
      const reply = at < 0 ? undefined : chat.messages[at+1];
      if (reply) {
        // The bridge saves the URL together with the outcome. Without one, there is nothing to resume.
        let entry;
        try { entry = destination(chat); } catch { continue; }
        const old = index.entries.find(e=>e.id===entry.id);
        record({...entry, title:old?.title || turn.title, records:old?.records}, reply,
          reply.role==='assistant' ? [...(turn.track ? [{tool:'library_query',state:'ok'}] : []),{tool:'isymcp_ask',state:'ok'}] : undefined,
          turn.cardKey);
        if (!turn.id && !turn.detached && index.active === null) index.active = entry.id;
      } else if (Date.now() - turn.started < giveUp) {
        left.push(turn);
        if (!turn.detached) waiting = {chat};
      }
    }
    if (left.length !== (index.pending?.length ?? 0)) {
      index.pending = left;
      save();
    }
    return waiting;
  }
  // Index by immutable reply identity, not by position in the sliding window.
  const identity = m => createHash('sha256').update(JSON.stringify([m.ts,m.text])).digest('hex');
  function recent(chat, readCard) {
    const entry = index.entries.find(e=>e.id===index.active);
    let budget = 1800000;
    const messages = [];
    const history = (chat?.messages ?? []).filter(m=>['user','assistant'].includes(m.role) && typeof m.text==='string');
    for (let i=history.length-1; i>=Math.max(0,history.length-40); i--) {
      const m = history[i];
      if (m.role==='user') {
        messages.unshift({role:m.role,text:m.text.split(attachment)[0].split(marker)[0].slice(0,16000)});
        continue;
      }
      const record = entry?.records?.find(r=>r.id===identity(m));
      const item = {role:m.role,text:m.text.slice(0,16000)};
      if (record) {
        item.activity = record.activity;
        if (record.cardKey) {
          const card = readCard?.(record.cardKey);
          if (!card) item.card = {unavailable:true};
          else if (budget>=card.jpeg.length) {
            item.card = card;
            budget -= card.jpeg.length;
          } else item.card = {omitted:true};
        }
      } else if (m.meta?.url===chat.conversation_url && !m.meta.kind) {
        // Legacy bridge replies prove the Ask call only.
        item.activity = [{tool:'isymcp_ask',state:'ok'}];
        const prev = history[i-1];
        if (prev?.role==='user' && prev.text.includes(attachment)) {
          item.activity.unshift({tool:'music_attachment',state:'ok'});
        }
      }
      const question = history[i-1];
      if (!item.card?.jpeg && question?.role==='user' && question.text.includes(attachment)) {
        const [prompt, metadata] = question.text.split(attachment);
        if (asksForCover(prompt)) {
          try {
            const {title,artist} = JSON.parse(metadata.split(marker)[0]);
            if (typeof title==='string' && typeof artist==='string') item.retryCover = {title,artist};
          } catch { /* Legacy questions may have incomplete attachments. */ }
        }
      }
      messages.unshift(item);
    }
    return messages;
  }
  function snapshot(readCard) {
    const waiting = settle();
    let chat;
    try { chat = find(index.active); } catch { /* Never send to a new URL automatically. */ }
    return {id:index.active, unavailable:!!index.active && !chat, waiting:!!waiting,
      messages:recent(chat ?? (index.active===null ? waiting?.chat : undefined),readCard),
      url:chat?.conversation_url, entries:index.entries.map(({id,title})=>({id,title}))};
  }
  return {
    snapshot,
    select(id, readCard) {
      find(id);
      // A late answer is still added to the history, without pulling the user back to it.
      for (const turn of index.pending ?? []) turn.detached = !turn.id || turn.id !== id;
      index.active = id;
      save();
      return snapshot(readCard);
    },
    current(expected) {
      if (expected !== undefined && expected !== index.active) throw Error('STALE');
      return find(index.active)?.conversation_url;
    },
    begin({text, started, title, cardKey, track}) {
      const active = index.active;
      if (settle() || index.active !== active) throw Error('STALE');
      index.pending = [...(index.pending ?? []), {id:active, text:digest(text), started, title:title.slice(0,70), cardKey, track}];
      save();
    },
    end(started) {
      settle();
      index.pending = (index.pending ?? []).filter(t=>t.started!==started);
      save();
    },
    pending(id, text, started) {
      if (!id || id !== index.active) return false;
      const last = find(id).messages?.at(-1);
      return last?.role === 'user' && last.text === text && Date.parse(last.ts) >= started;
    },
    needsCover(message) {
      if (asksForCover(message)) return true;
      return /intenta|prueba|nuevo|otra vez|repite|no sali[oó]|no (?:la )?veo|recupera|reintenta|mu[eé]stra|abre/i.test(message) &&
        find(index.active)?.messages?.slice(-2).some(m=>m.role==='user' && m.text?.includes(marker));
    },
    remember(chat, title, reply, activity, cardKey) {
      const entry = destination(chat);
      const old = index.entries.find(e=>e.id===entry.id);
      if (index.active !== null && (entry.id !== index.active || entry.url !== old?.url)) throw Error('THREAD');
      entry.title = old?.title || title.slice(0,70);
      entry.records = old?.records;
      record(entry, reply, activity, cardKey);
      // Only one turn runs at a time, so this is the one that just finished.
      index.pending = (index.pending ?? []).filter(t=>t.detached);
      index.active = entry.id;
      save();
      return entry.id;
    }
  };
}
