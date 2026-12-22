import test from 'node:test';
import assert from 'node:assert/strict';
import OpenAI from 'openai';
import { answer, failureStatus } from './session.mjs';

const sol = 'gpt-6.2-sol';
const luna = 'gpt-6-luna';
const models = ['gpt-6.3-astra', luna, sol].map(slug => ({
  slug, visibility:'list', supported_reasoning_levels:[{effort:'low'}]
}));
const complete = output => ({type:'response.completed', response:{output}});
const ok = complete([{type:'message',content:[{type:'output_text', text:'OK'}]}]);
const limit = 'subscription_sharing_usage_limit_exceeded';

function mock(responses) {
  const requests = [];
  let catalogs = 0;
  const client = new OpenAI({apiKey:'fixture', maxRetries:0, fetch:async (url, opts) => {
    if (url.endsWith('/models')) {
      catalogs++;
      return Response.json({models});
    }
    requests.push(JSON.parse(opts.body));
    const event = responses.shift();
    assert(event, 'unexpected inference');
    const body = 'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n';
    return new Response(body, {headers:{'Content-Type':'text/event-stream'}});
  }});
  return {args:{client,reader:{tools:[]},prompt:'test'}, requests, catalogs:()=>catalogs};
}

test('selects Sol low, switches on model rejection, remembers only a completed answer', async () => {
  const m = mock([{type:'error',code:'model_not_found',message:'Unavailable'},ok,ok]);
  const reply = await answer(m.args);
  assert.equal(reply.text,'OK');
  assert.equal(reply.model.slug,luna);
  await answer(m.args,reply.model);
  assert.equal(m.catalogs(),1);
  assert.deepEqual(m.requests.map(r=>r.model),[sol,luna,luna]);
  assert(m.requests.every(r=>r.reasoning.effort === 'low' && !r.tools));
});

test('both SDK stream errors and failed events preserve shared quota and stop immediately', async () => {
  for (const event of [
    {type:'error',code:limit,message:'Limit'},
    {type:'response.failed',response:{error:{code:limit}}},
  ]) {
    const m = mock([event]);
    await assert.rejects(answer(m.args), error => failureStatus(error) === 429);
    assert.equal(m.requests.length,1);
  }
  assert.equal(failureStatus({status:429}),429);
  assert.equal(failureStatus({code:'subscription_sharing_usage_unavailable'}),503);
});

test('no retry on incomplete or empty reply', async () => {
  for (const event of [{type:'response.incomplete'},complete([])]) {
    const m = mock([event]);
    await assert.rejects(answer(m.args),/INCOMPLETE/);
    assert.equal(m.requests.length,1);
  }
});

test('reserves the sixth call for the answer after three local reads and two inferences', async () => {
  const read = id => ({type:'function_call',namespace:'music',name:'library_query',arguments:'{}',call_id:String(id)});
  const m = mock([complete([read(1),read(2)]),complete([read(3)]),ok]);
  let reads = 0;
  m.args.reader = {tools:[{name:'library_query'}], call:async()=>++reads};
  await answer(m.args);
  assert.equal(reads,3);
  assert.equal(m.requests.length,3);
  assert.equal(m.requests[2].tools,undefined);
});

test('reports only public text deltas and actual library calls',async()=>{
  const events=[];
  const stream=[
    [complete([{type:'function_call',namespace:'music',name:'library_query',arguments:'{}',call_id:'1'}])],
    [{type:'response.reasoning_text.delta',delta:'PRIVATE'},
      {type:'response.output_text.delta',delta:'O'},{type:'response.output_text.delta',delta:'K'},ok]
  ];
  const client={responses:{create:async()=>stream.shift()}};
  const reader={tools:[{name:'library_query'}],call:async()=>({title:'PRIVATE'})};
  assert.equal((await answer({client,reader,prompt:'test',emit:e=>events.push(e)},models[2])).text,'OK');
  assert.deepEqual(events,[
    {type:'tool',tool:'library_query',state:'running'},{type:'tool',tool:'library_query',state:'ok'},
    {type:'progress',text:'O'},{type:'progress',text:'OK'}
  ]);
});
