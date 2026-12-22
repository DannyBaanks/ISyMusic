// Optional, URL-bound ISyMCP Ask. Keep the local credential and the destination off the wire to the PWA.
import { coverRequest, attachment, asksForCover } from './cards.mjs';
import { destination } from './threads.mjs';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const command = /^\/sol(?:\s+|$)/iu;
export function route(prompt, history, enabled = false) {
  const text = prompt.trim();
  if (enabled || command.test(text)) {
    const message = text.replace(command, '');
    if (!message) throw Error('INVALID');
    return {message};
  }
  // Older phones include both kinds of turns in the local transcript.
  const last = history.findLastIndex(h => h.role === 'user' && command.test(h.content.trim()));
  return {history:last === -1 ? history : history.slice(last + 2)};
}

async function bridgeToken() {
  const file = await open(join(homedir(), '.codex-web-http', 'token'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.mode & 0o077 || stat.size > 512) throw Error('BRIDGE');
    const token = (await file.readFile('utf8')).trim();
    if (!/^[a-zA-Z0-9_-]{20,256}$/.test(token)) throw Error('BRIDGE');
    return token;
  } finally { await file.close(); }
}

// /status is global on this PC. A new conversation has no verified destination
// yet. Never forward its partials or another tab's tools, prompts or thoughts.
export function observeTurn({thread, id, url, text, started, emit}) {
  let previous, pinned;
  return status => {
    if (!id || !url || status.chat_id !== id || status.conversation_url !== url ||
        !['navigating','thinking'].includes(status.phase) ||
        !(Date.parse(status.since) >= started) || !thread.pending(id,text,started)) return;
    if (pinned && pinned !== status.since) return;
    if (status.phase !== 'thinking') return;
    pinned = status.since;
    const event = {type:'progress',phase:'thinking'};
    if (typeof status.partial === 'string' && status.partial.trim()) event.text = status.partial.slice(0,16000);
    if (Array.isArray(status.tools)) event.tools = status.tools.slice(0,24).filter(t=>
      t?.correlation==='exact' && typeof t.tool==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(t.tool) &&
      ['running','ok','failed'].includes(t.state)).map(({tool,state})=>({tool,state}));
    const key = JSON.stringify(event);
    if (key!==previous) emit(event);
    previous = key;
  };
}

export async function askWeb(message, track, transport = fetch, token = bridgeToken, thread, expected, emit, readCard) {
  const request = readCard && thread.needsCover(message) ? coverRequest() : null;
  const text = (track ? message + attachment + JSON.stringify(track) : message) + (request?.suffix || '');
  const url = thread?.current(expected);
  const headers = {'content-type':'application/json','x-isymcp-token':await token()};
  const started = Date.now();
  // From here on the bridge may finish the turn even if this request does not.
  thread?.begin?.({text, started, title:message, cardKey:request?.key, track:!!track});
  try {
    return await sendTurn({message, track, transport, thread, expected, emit, readCard, request, text, url, headers, started});
  } catch (e) {
    // After a timeout the bridge is still working: leave the turn recoverable.
    if (e.name !== 'TimeoutError') thread?.end?.(started);
    throw e;
  }
}

async function sendTurn({message, track, transport, thread, expected, emit, readCard, request, text, url, headers, started}) {
  let reported = [];
  const stop = new AbortController();
  let timer, res;
  if (emit && url && expected) {
    const observe = observeTurn({thread,id:expected,url,text,started,emit:event=>{
      if (event.tools) reported = event.tools;
      emit(event);
    }});
    const poll = async () => {
      try {
        const status = await transport('http://127.0.0.1:8791/isymcp/chat/status', {
          headers, redirect:'error', signal:AbortSignal.any([stop.signal,AbortSignal.timeout(1500)])
        });
        if (status.ok) {
          const data = await status.json();
          if (!stop.signal.aborted) observe(data);
        }
      } catch { /* A missed preview must never trigger a second submission. */ }
      if (!stop.signal.aborted) timer = setTimeout(poll,400);
    };
    timer = setTimeout(poll,350);
  }
  emit?.({type:'tool',tool:'isymcp_ask',state:'running'});
  try {
    res = await transport('http://127.0.0.1:8791/isymcp/chat/turn', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(100000), headers,
      body:JSON.stringify({message:text, effort:'instant', ...(url && {conversation_url:url})})
    });
  } finally {
    stop.abort();
    clearTimeout(timer);
  }
  if (!res.ok) throw Error('BRIDGE');
  const {ok, selection, reply, chat} = await res.json();
  if (ok !== true || reply?.role !== 'assistant' || typeof reply.text !== 'string' || !reply.text.trim() ||
      selection?.model !== 'GPT-6.2 Sol' || selection.effortPosition !== 1 ||
      !/^(?:(?:GPT-)?6\.2 Sol )?(?:Instant|Instantánea)$/iu.test(selection.effort?.trim() ?? '')) throw Error('BRIDGE');
  const link = destination(chat);
  if (url && link.url !== url) throw Error('THREAD');
  const card = request && readCard(request.key);
  const activity = [
    ...(track ? [{tool:'library_query',state:'ok'}] : []),
    {tool:'isymcp_ask',state:'ok'}, ...reported.filter(t=>t.state!=='running')
  ];
  if (card && !activity.some(t=>t.tool===card.tool && t.state==='ok')) activity.push({tool:card.tool,state:'ok'});
  const retryCover = !card && track && asksForCover(message) ? track : undefined;
  const threadId = thread.remember(chat, message, reply, activity, card ? request.key : undefined);
  emit?.({type:'tool',tool:'isymcp_ask',state:'ok'});
  return {text:reply.text.trim(), activity, retryCover, ...(card && {card}), model:'GPT-6.2 Sol · Instantánea', threadId, url:link.url};
}
