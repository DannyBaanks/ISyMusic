import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatResponse } from '../web/private-sync.js';

function stream(...events) {
  const bytes = new TextEncoder().encode(events.map(data=>JSON.stringify(data)+'\n').join(''));
  return new Response(new ReadableStream({
    start(controller) {
      for(const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }
  }),{headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}});
}

test('preserva UTF-8 fragmentado y reemplaza el parcial con el resultado final',async()=>{
  const events=[];
  const part={type:'progress',text:'🎧 Proaño'};
  const final={text:'🎧 Proaño · Enjambre'};
  assert.deepEqual(await chatResponse(stream({type:'start'},part,{type:'end',code:200,data:final}),e=>events.push(e)),final);
  assert.deepEqual(events,[part]);
  assert.deepEqual(await chatResponse(Response.json(final)),final);
});

test('cortes, límites y cambio de cuenta nunca se presentan como respuestas completas',async()=>{
  await assert.rejects(chatResponse(stream({type:'progress',text:'incompleta'})),/INTERRUPTED/);
  await assert.rejects(chatResponse(stream({type:'end',code:429})),/429/);
  let paired=true;
  await assert.rejects(chatResponse(stream({type:'progress',text:'ok'},{type:'end',code:200,data:{}}),
    ()=>{paired=false},()=>paired),/PAIR/);
});
