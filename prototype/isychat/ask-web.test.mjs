import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer as createUnixServer } from 'node:net';
import { askWeb, bridgeEndpoint, bridgeRequest, route } from './ask-web.mjs';

test('only an explicit command selects web and its transcript stays out of OAuth', () => {
  assert.deepEqual(route(' /sol Pregunta', []), {message:'Pregunta'});
  assert.throws(() => route('/sol ', []), /INVALID/);
  const pair = content => [{role:'user',content},{role:'assistant',content:'ok'}];
  const history = [...pair('old'), ...pair('/sol test'), ...pair('new')];
  assert.deepEqual(route('/solar',history), {history:pair('new')});
  assert.deepEqual(route('sigue',pair('/sol hola')), {history:[]});
});

const chat = {id:'c_0000000000000001',conversation_url:'https://chatgpt.com/c/test-1',tools_enabled:false};
const success = {ok:true, chat, selection:{model:'GPT-6.2 Sol',effortPosition:1,effort:'6.2 Sol Instantánea'},
  reply:{role:'assistant',text:' respuesta ',meta:{url:'private'}}};
test('sends just one new turn through the bridge route and returns only text and model', async () => {
  for (const track of [undefined,{title:'Canción',artist:'A',album:'B'}]) {
    const result = await askWeb('hola',track,async (path, options) => {
      assert.equal(path,'/isymcp/chat/turn');
      assert.equal(options.redirect,'error');
      assert.equal(options.headers['x-isymcp-token'],'test');
      const body = JSON.parse(options.body);
      assert.deepEqual(Object.keys(body).sort(),['effort','message']);
      assert.equal(body.effort,'instant');
      if (track) assert.ok(body.message.endsWith(JSON.stringify(track)));
      else assert.equal(body.message,'hola');
      return Response.json(success);
    }, async () => 'test', {current:()=>undefined,remember:c=>c.id});
    assert.equal(result.text,'respuesta');
    assert.equal(result.threadId,chat.id);
    assert.equal(result.url,chat.conversation_url);
  }
});
test('bridge failures do not masquerade as answers or expire OAuth', async () => {
  for (const res of [new Response('',{status:401}), Response.json({...success,ok:false}),
    Response.json({...success,selection:null}),Response.json({...success,reply:{role:'error',text:'bad'}})]) {
    await assert.rejects(askWeb('hola',null,async()=>res,async()=>'test'),/BRIDGE/);
  }
});

import {threads} from './threads.mjs';
import {chmodSync,mkdtempSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
test('accepts only an owner-private directory containing an owner socket',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'music-bridge-'));
  const socketPath=join(dir,'isymcp.sock');
  const server=createUnixServer();
  await new Promise((resolve,reject)=>server.listen(socketPath,resolve).once('error',reject));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  assert.equal(await bridgeEndpoint(dir),socketPath);
  chmodSync(dir,0o755);
  await assert.rejects(bridgeEndpoint(dir),/BRIDGE/);
  chmodSync(dir,0o700);
  const link=dir+'-link';
  symlinkSync(dir,link);
  await assert.rejects(bridgeEndpoint(link),/BRIDGE/);
  const regular=mkdtempSync(join(tmpdir(),'music-bridge-file-'));
  writeFileSync(join(regular,'isymcp.sock'),'not a socket');
  await assert.rejects(bridgeEndpoint(regular),/BRIDGE/);
});
test('bridge requests cannot fall back to loopback TCP',async()=>{
  let sent;
  const connect=(options,receive)=>{
    const req=new EventEmitter();
    req.destroy=error=>req.emit('error',error);
    req.end=body=>{
      sent={options,body};
      const res=new EventEmitter();
      res.statusCode=200;
      res.headers={'content-type':'application/json'};
      receive(res);
      res.emit('data',Buffer.from('{"ok":true}'));
      res.emit('end');
    };
    return req;
  };
  const response=await bridgeRequest('/isymcp/chat/turn',{
    method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:'{"message":"hola"}'
  },async()=>'/private/isymcp.sock',connect);
  assert.equal(sent.options.socketPath,'/private/isymcp.sock');
  assert.equal(sent.options.path,'/isymcp/chat/turn');
  assert.equal('hostname' in sent.options,false);
  assert.equal(sent.body,'{"message":"hola"}');
  assert.deepEqual(await response.json(),{ok:true});
  await assert.rejects(bridgeRequest('http://127.0.0.1:8791/isymcp/chat/turn',{
    method:'POST',redirect:'error',body:'{}'
  },async()=>'/private/isymcp.sock',connect),/BRIDGE/);
});
test('Sol by default, resume verified URL after restart, separate new chat and reject foreign destinations',async()=>{
  const dir = mkdtempSync(join(tmpdir(),'music-thread-'));
  const store = (key='pair',sub='me')=>threads(dir,key,sub,dir);
  const write = extra=>writeFileSync(join(dir,chat.id+'.json'),JSON.stringify({...chat,...extra}));
  write({messages:[{role:'user',text:'hola'},{role:'assistant',text:'respuesta'}]});
  assert.deepEqual(route('hola', [], true),{message:'hola'});
  const requests=[];
  const ask = async (thread,id,data=success)=>askWeb('hola',null,async (_,options)=>{
    requests.push(JSON.parse(options.body)); return Response.json(data);
  },async()=>'test',thread,id);
  await ask(store(),null);
  await ask(store(),chat.id);
  assert.equal(requests[0].conversation_url,undefined);
  assert.equal(requests[1].conversation_url,chat.conversation_url);
  assert.equal(store().snapshot().messages.length,2);
  assert.throws(()=>store('other').select(chat.id));
  assert.throws(()=>store('pair','other').select(chat.id));
  await assert.rejects(ask(store(),null),/STALE/);
  assert.equal(requests.length,2);
  await assert.rejects(ask(store(),chat.id,{...success,chat:{...chat,conversation_url:'https://chatgpt.com/c/other'}}));
  assert.equal(store().select(null).messages.length,0);
  assert.equal(store().select(chat.id).url,chat.conversation_url);
  write({tools_enabled:true});
  assert.equal(store().snapshot().unavailable,true);
  assert.throws(()=>store().current(chat.id));
});

import { observeTurn } from './ask-web.mjs';
test('live preview is bound to the pending message and URL, never includes private trace data',()=>{
  const events=[];
  const dir=mkdtempSync(join(tmpdir(),'music-turn-'));
  const store=threads(dir,'device','account',dir);
  const started=Date.now(), ts=new Date(started).toISOString();
  const write=text=>writeFileSync(join(dir,chat.id+'.json'),JSON.stringify({...chat,messages:[{role:'user',text,ts}]}));
  write('hola');
  store.remember(chat,'hola');
  const receive=observeTurn({thread:store,id:chat.id,url:chat.conversation_url,text:'hola',started,emit:e=>events.push(e)});
  const status={phase:'thinking',since:ts,chat_id:chat.id,conversation_url:chat.conversation_url,
    thought:'PRIVATE',partial:'Hola',tools:[{tool:'music_open_player',summary:'PRIVATE',state:'ok',correlation:'exact'},
      {tool:'other',correlation:'legacy',state:'ok'}]};
  for (const patch of [{chat_id:'other'},{conversation_url:'other'},{since:new Date(0).toISOString()}]) receive({...status,...patch});
  write('wrong message');
  receive(status);
  assert.deepEqual(events,[]);
  write('hola');
  receive(status);
  receive(status);
  receive({...status,since:new Date(started+1).toISOString(),partial:'wrong turn'});
  assert.deepEqual(events,[{type:'progress',phase:'thinking',text:'Hola',tools:[{tool:'music_open_player',state:'ok'}]}]);
});
test('previews arrive before the final answer, with only one submitted request',async()=>{
  const events=[];
  let count=0;
  const result=await askWeb('hola',null,async(url,init)=>{
    if(init.method==='POST'){
      count++;
      await new Promise(resolve=>setTimeout(resolve,650));
      return Response.json(success);
    }
    assert(url.endsWith('/chat/status'));
    return Response.json({phase:'thinking',since:new Date().toISOString(),chat_id:chat.id,
      conversation_url:chat.conversation_url,partial:'En curso'});
  },async()=>'test',{current:()=>chat.conversation_url,remember:()=>chat.id,pending:()=>true},chat.id,e=>events.push(e));
  assert.equal(count,1);
  assert.equal(result.text,'respuesta');
  assert.deepEqual(events.map(e=>e.state||e.text),['running','En curso','ok']);
});

test('activity and an exact cover survive restart and thread changes without replay or exposing the reference',async()=>{
  const dir = mkdtempSync(join(tmpdir(),'music-card-'));
  const open = ()=>threads(dir,'device','account',dir);
  const track = {title:'Special',artist:'Airbird & Napolian'};
  const reply = {role:'assistant',text:'Lista.',ts:'2026-12-21T00:01:00Z'};
  let expected;
  const send = async (_,opts)=>{
    const {message} = JSON.parse(opts.body);
    const ref = message.match(/chatRef=(isychat-[0-9a-f]{32})/)[1];
    expected = (await import('node:crypto')).createHash('sha256').update(ref).digest('hex');
    const messages = [{...reply,ts:'2026-12-21T00:00:00Z'},{role:'user',text:message},reply];
    writeFileSync(join(dir,chat.id+'.json'),JSON.stringify({...chat,messages}));
    return Response.json({...success,reply});
  };
  const card = {tool:'music_suggest_cover',jpeg:'preview'};
  const resolve = key=>key===expected ? card : undefined;
  const result = await askWeb('¿Le ponemos portada?',track,send,async()=>'test',open(),null,undefined,resolve);
  assert.deepEqual(result.card,card);
  open().select(null);
  assert.equal(open().snapshot(resolve).messages.length,0);
  const restored = open().select(chat.id,resolve).messages;
  assert.deepEqual(restored[0],{role:'assistant',text:'Lista.'});
  assert.deepEqual(restored[1],{role:'user',text:'¿Le ponemos portada?'});
  assert.deepEqual(restored[2].activity.map(t=>t.tool),['library_query','isymcp_ask','music_suggest_cover']);
  assert.deepEqual(restored[2].card,card);
  const expired = open().snapshot(()=>undefined).messages.at(-1);
  assert.deepEqual(expired.card,{unavailable:true});
  assert.deepEqual(expired.retryCover,track);
  assert.deepEqual(expired.activity,result.activity);
  assert(!JSON.stringify(restored).includes('isychat-'));
});

test('a new chat whose first answer arrives late or fails is recovered without sending it again',async()=>{
  const setup = ()=>{
    const dir = mkdtempSync(join(tmpdir(),'music-late-'));
    return {
      open:()=>threads(dir,'device','account',dir),
      write:(id,url,messages,created=new Date().toISOString())=>writeFileSync(join(dir,id+'.json'),
        JSON.stringify({id,conversation_url:url,tools_enabled:false,created_at:created,messages}))
    };
  };
  const at = ()=>new Date().toISOString();
  const timeout = async()=>{ throw new DOMException('late','TimeoutError'); };
  const send = (store,transport,text='hola')=>askWeb(text,null,transport,async()=>'test',store,null);
  const url = 'https://chatgpt.com/c/late';
  {
    const {open,write} = setup();
    let asked;
    await assert.rejects(send(open(),async()=>{
      asked = {role:'user',text:'hola',ts:at()};
      write(chat.id,null,[asked]);
      write('c_00000000000000ff','https://chatgpt.com/c/other',[{role:'user',text:'otra',ts:at()},{role:'assistant',text:'x',ts:at()}]);
      return timeout();
    }),{name:'TimeoutError'});
    const early = open().snapshot();
    assert.equal(early.waiting,true);
    assert.deepEqual(early.messages,[{role:'user',text:'hola'}]);
    let sent = 0;
    await assert.rejects(send(open(),async()=>{sent++;}),/STALE/);
    assert.equal(sent,0);
    write(chat.id,url,[asked,{role:'assistant',text:'tarde',ts:at()}],asked.ts);
    const late = open().snapshot();
    assert.equal(late.waiting,false);
    assert.equal(late.id,chat.id);
    assert.equal(late.url,url);
    assert.deepEqual(late.entries,[{id:chat.id,title:'hola'}]);
    assert.deepEqual(late.messages.map(m=>m.text),['hola','tarde']);
  }
  {
    // "New chat" while waiting: the answer joins the history without taking over.
    const {open,write} = setup();
    await assert.rejects(send(open(),timeout));
    open().select(null);
    assert.equal(open().snapshot().waiting,false);
    write(chat.id,url,[{role:'user',text:'hola',ts:at()},{role:'assistant',text:'tarde',ts:at()}]);
    const state = open().snapshot();
    assert.equal(state.id,null);
    assert.equal(state.entries.length,1);
  }
  {
    // ChatGPT kept the conversation but the bridge could not read the answer.
    const {open,write} = setup();
    await assert.rejects(send(open(),async()=>{
      write(chat.id,url,[{role:'user',text:'hola',ts:at()},{role:'error',text:'no',ts:at()}]);
      return Response.json({ok:false});
    }),/BRIDGE/);
    assert.equal(open().snapshot().id,chat.id);
    assert.equal(open().snapshot().waiting,false);
  }
  {
    // Nothing was ever created: do not leave the chat waiting.
    const {open} = setup();
    await assert.rejects(send(open(),async()=>{ throw new TypeError('fetch failed'); }));
    assert.deepEqual([open().snapshot().waiting,open().snapshot().entries.length],[false,0]);
  }
});

import { DatabaseSync } from 'node:sqlite';
import { cardRequest, readCard } from './cards.mjs';
test('a download card reaches the phone even when the message never mentions a cover',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'music-album-'));
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE music_chat_cards(ref,scope,track,revision,digest,uri,tool,created);
    CREATE TABLE music_albums(id,scope,data,jpeg,expires);CREATE TABLE music_suggestions(scope,track,revision,jpeg,expires);
    CREATE TABLE music_tags(id,revision,body);CREATE TABLE tracks(id,title,artist);`);
  const now = Date.now(), uri = 'ui://isymcp/music-player-v3-1.html';
  db.prepare('INSERT INTO music_albums VALUES(?,?,?,?,?)').run('album','mine',JSON.stringify({album:'Single',artist:'Irma Thomas',
    albumProof:'PRIVATE',tracks:[{title:'Anyone Who Knows'}]}),null,now+86400000);
  const reply = {role:'assistant',text:'Ahí tienes la tarjeta.',ts:'2026-12-22T00:01:00Z'};
  let key;
  const send = async (_,opts)=>{
    const {message} = JSON.parse(opts.body);
    const [ref] = message.match(/isychat-[0-9a-f]{32}/);
    key = (await import('node:crypto')).createHash('sha256').update(ref).digest('hex');
    db.prepare('INSERT INTO music_chat_cards VALUES(?,?,?,?,?,?,?,?)').run(key,'mine','album','','',uri,'music_match_tracks',Date.now());
    writeFileSync(join(dir,chat.id+'.json'),JSON.stringify({...chat,messages:[{role:'user',text:message},reply]}));
    return Response.json({...success,reply});
  };
  const read = k=>readCard(db,k), store = ()=>threads(dir,'device','account',dir);
  const {card,activity} = await askWeb('ponmela aqui osea su tarjeta para descargar :p',null,send,async()=>'test',store(),null,undefined,read);
  assert.deepEqual({...card},{kind:'album',id:key,tool:'music_match_tracks',album:'Single',artist:'Irma Thomas',year:undefined,
    jpeg:undefined,expires:now+86400000,tracks:[{title:'Anyone Who Knows',artist:'Irma Thomas',duration:undefined}]});
  assert.deepEqual(activity.map(t=>t.tool),['isymcp_ask','music_match_tracks']);
  const [question,answer] = store().snapshot(read).messages;
  assert.equal(question.text,'ponmela aqui osea su tarjeta para descargar :p');
  assert.deepEqual(answer.card,card);
  assert(!JSON.stringify([question,answer]).includes('PRIVATE'));
  const warn = console.warn;
  console.warn = m=>{ throw Error(m); };
  t.after(()=>{ console.warn = warn; });
  assert.equal(readCard(db,key,now+86400001*2),undefined);
  assert.equal(readCard(db,cardRequest().key),undefined);
});
test('other player views and reviews reach the phone with only what the card showed',()=>{
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE music_chat_cards(ref,scope,track,revision,digest,uri,tool,created);
    CREATE TABLE music_albums(id,scope,data,jpeg,expires);CREATE TABLE music_suggestions(scope,track,revision,jpeg,expires);
    CREATE TABLE music_tags(id,revision,body);CREATE TABLE tracks(id,title,artist);CREATE TABLE music_edits(id,status);`);
  const now = Date.now(), uri = 'ui://isymcp/music-player-v3-1.html', items = [{trackId:'one',title:'Special',artist:'Airbird'}];
  const save = (key,view,tool='music_open_player',from=uri)=>db.prepare('INSERT INTO music_chat_cards VALUES(?,?,?,?,?,?,?,?)')
    .run(key,'PRIVATE',JSON.stringify(view),'','',from,tool,now);
  const [queue,review,gone,foreign] = ['a','b','c','d'].map(c=>c.repeat(64));
  save(queue,{tab:'queue',total:7,items});
  assert.deepEqual(readCard(db,queue,now),{kind:'view',id:queue,tool:'music_open_player',tab:'queue',query:undefined,total:7,items});
  assert.equal(readCard(db,queue,now+86400001),undefined);
  db.exec("INSERT INTO music_edits VALUES('r','applied')");
  save(review,{tab:'review',total:1,receipt:'r',items},'music_preview_metadata');
  assert.equal(readCard(db,review,now).status,'applied');
  assert(!('receipt' in readCard(db,review,now)));
  save(gone,{tab:'review',total:1,receipt:'x',items},'music_preview_metadata');
  assert.equal(readCard(db,gone,now).status,'expired');
  save(foreign,{tab:'queue',total:1,items},'music_open_player','ui://otra');
  assert.equal(readCard(db,foreign,now),undefined);
});
