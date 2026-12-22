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

const success = {ok:true, selection:{model:'GPT-6.2 Sol',effortPosition:1,effort:'6.2 Sol Instantánea'},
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
    }, async () => 'test');
    assert.equal(result.text,'respuesta');
    assert.deepEqual(Object.keys(result).sort(),['model','text']);
  }
});
test('bridge failures do not masquerade as answers or expire OAuth', async () => {
  for (const res of [new Response('',{status:401}), Response.json({...success,ok:false}),
    Response.json({...success,selection:null}),Response.json({...success,reply:{role:'error',text:'bad'}})]) {
    await assert.rejects(askWeb('hola',null,async()=>res,async()=>'test'),/BRIDGE/);
  }
});
