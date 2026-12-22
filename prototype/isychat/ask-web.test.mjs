import test from 'node:test';
import assert from 'node:assert/strict';
import { askWeb, route } from './ask-web.mjs';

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
test('sends just one new turn on loopback and returns only text and model', async () => {
  for (const track of [undefined,{title:'Canción',artist:'A',album:'B'}]) {
    const result = await askWeb('hola',track,async (url, options) => {
      assert.equal(url,'http://127.0.0.1:8791/isymcp/chat/turn');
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
import {mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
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
