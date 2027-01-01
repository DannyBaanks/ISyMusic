import { readCard } from './cards.mjs';
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import OpenAI from 'openai';
import { threads } from './threads.mjs';
import { askWeb, route } from './ask-web.mjs';
import { account } from './account.mjs';
import { answer, failureStatus } from './session.mjs';
import { recall } from './isymem.mjs';
import { discoveryReader } from '../../web/discovery.js';

import { isolatedChat } from './deployment.mjs';

const isolated = process.env.ISYMUSIC_ORIGIN === undefined ? null :
  isolatedChat(process.env.ISYMUSIC_ORIGIN, join(homedir(), '.local/share'));
const origin = isolated?.origin ?? 'https://dannybaanks.github.io';
const home = isolated?.home ?? join(homedir(), '.local/share/isymusic-sync');
const dir = join(home, 'isychat');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(home, 'music.sqlite'), {readOnly:true});
const cardFor = key => readCard(db,key);
function proof() {
  const key = isolated ? isolated.key() : readFileSync(join(home,'Vincular.txt'),'utf8').trim().split(' ')[1];
  const phone = db.prepare("SELECT json_extract(data,'$.device') AS device FROM phone WHERE slot=1").get();
  if (!phone?.device || !/^[a-f0-9]{64}$/.test(key)) throw Error('PAIR');
  return createHmac('sha256', key).update('ISyChat/v1/' + phone.device).digest('hex');
}
let active, auth, model, busy;
const web = process.env.ISYCHAT_ASK === '1';
const conversations = () => threads(dir, active, auth.subject());
async function reply({prompt, song, history, threadId}, emit) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000 ||
      !Array.isArray(history) || history.length > 8) throw Error('INVALID');
  const input = history.map(item => {
    if (!['assistant','user'].includes(item?.role) || typeof item.content !== 'string' || item.content.length > 3000)
      throw Error('INVALID');
    return {role:item.role, content:item.content};
  });
  const tracks = song ? [Object.fromEntries(['title','artist','album'].map(k =>
    [k, typeof song[k] === 'string' ? song[k].slice(0,180) : '']))] : [];
  const turn = route(prompt, input, web);
  const reader = discoveryReader({tracks, consent:{library:!!song, stats:false}});
  if (turn.message) {
    if (!web) throw Error('BRIDGE');
    if (auth.status().state !== 'connected') return {state:'expired'};
    let track;
    if (song) {
      emit?.({type:'tool',tool:'library_query',state:'running'});
      const data = await reader.call('library_query',{group_by:'track',limit:1});
      if (data.total !== 1) throw Error('INVALID');
      track = data.items[0];
      emit?.({type:'tool',tool:'library_query',state:'ok'});
    }
    return askWeb(turn.message, track, undefined, undefined, conversations(), threadId, emit, cardFor);
  }
  reader.tools = reader.tools.filter(t => t.name === 'library_query' && song);
  const token = await auth.access();
  const client = new OpenAI({apiKey:token, organization:null, project:null, logLevel:'off', baseURL:'https://api.openai.com/v1', maxRetries:0, timeout:45000});
  const result = await answer({client, reader, prompt, emit, history:turn.history}, model);
  model = result.model;
  return {text:result.text, model:model.display_name || model.slug};
}

async function body(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > limit) throw Error('SIZE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

createServer(async (req,res) => {
  let streaming = false;
  let previewAt = 0;
  const event = data => {
    // Text updates are cumulative. Slow clients can skip previews, never the final record.
    if (data.type === 'progress') {
      if (res.writableNeedDrain || Date.now() - previewAt < 60) return;
      previewAt = Date.now();
    }
    if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(data)+'\n');
  };
  const send = (code,data={}) => {
    if (streaming) {
      event({type:'end',code,data});
      return res.end();
    }
    res.writeHead(code);
    res.end(JSON.stringify(data));
  };
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','application/json');
  if (req.headers.origin !== origin || !['/status','/login','/logout','/ask','/thread','/isymem'].includes(req.url)) return send(403);
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  if (req.method === 'OPTIONS') return send(204);
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return send(400);
  let key;
  try { key = proof(); } catch { return send(401); }
  const actual = Buffer.from(req.headers.authorization || '');
  const expected = Buffer.from('Bearer ' + key);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return send(401);
  // ISyMem, solo lectura: no toca la cuenta de ChatGPT ni espera a que Sol termine.
  if (req.url === '/isymem') {
    try { return send(200, {text:await recall((await body(req,4096)).query)}); }
    catch (e) { return send(e.message === 'SIZE' ? 413 : e.message === 'INVALID' || e instanceof SyntaxError ? 400 : 502); }
  }
  if (busy && (req.url !== '/status' || key !== active)) return send(409);
  if (key !== active) {
    try {
      auth?.cancel();
      auth = account(dir,createHmac('sha256',key).update('profile').digest('hex'));
      active = key;
      model = null;
    } catch { return send(503); }
  }
  if (req.url === '/status') {
    const status = auth.status();
    try {
      const thread = web && status.state === 'connected' ? conversations().snapshot(cardFor) : undefined;
      return send(200, {...status, web, busy:!!busy || !!thread?.waiting, ...(thread && {thread})});
    } catch { return send(503); }
  }
  busy = true;
  try {
    if (req.url === '/login') { model = null; return send(200,await auth.login()); }
    if (req.url === '/logout') { model = null; return send(200,await auth.logout()); }
    const data = await body(req,65536);
    if (req.url === '/thread') {
      if (!web || auth.status().state !== 'connected') return send(403);
      return send(200, {thread:conversations().select(data.id,cardFor)});
    }
    if (req.headers.accept === 'application/x-ndjson') {
      streaming = true;
      res.writeHead(200, {'Content-Type':'application/x-ndjson', 'X-Accel-Buffering':'no'});
      event({type:'start'});
    }
    return send(200,await reply(data, streaming ? event : undefined));
  } catch (e) {
    if (e.status === 401 || e.message === 'LOGIN') { auth.expired(); return send(200,{state:'expired'}); }
    if (e.message === 'SIZE') return send(413);
    if (['STALE','THREAD'].includes(e.message)) return send(409);
    const status = failureStatus(e);
    if (status) return send(status);
    if (e.status === 403) return send(200,{state:'permission'});
    return send(e.message === 'INVALID' || e instanceof SyntaxError ? 400 : 502);
  } finally { busy = false; }
}).listen(47839,'127.0.0.1', () => console.log('ISyChat listo en la computadora.'));
