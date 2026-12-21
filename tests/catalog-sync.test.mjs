import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db } from '../web/db.js';
import { describeTrack, applyEdit } from '../web/catalog-sync.js';
import { randomUUID } from 'node:crypto';

test('batch checks every version, rolls back atomically and preserves unrelated fields', async () => {
  const tracks = ['a','b'].map(id=>({id,title:id,artist:'Demo',plays:8,fav:true,album:'Original'}));
  for (const t of tracks) await db.put('tracks',t);
  const edit = {id:randomUUID(),items:tracks.map(t=>({id:t.id,stamp:'',cover:'',before:describeTrack(t).tags,patch:{album:'Nuevo'}}))};
  await assert.rejects(applyEdit(db,edit,()=>false));
  await assert.rejects(applyEdit(db,{...edit,items:[{...edit.items[0],patch:{plays:0}}]},()=>true));
  await db.put('tracks',{...tracks[1],album:'Local'});
  await assert.rejects(applyEdit(db,edit,()=>true));
  assert.deepEqual(await db.get('tracks','a'),tracks[0]);
  await db.put('tracks',tracks[1]);
  const rows=await applyEdit(db,edit,()=>true);
  assert.equal(rows.length,2);
  assert.equal(rows[0].album,'Nuevo');
  assert.deepEqual(await applyEdit(db,edit,()=>true),[]);
  await db.put('tracks',{...rows[1],plays:9});
  const undo={id:randomUUID(),undo:edit.id,items:rows.map(t=>({id:t.id,stamp:edit.id,cover:'',before:describeTrack(t).tags,patch:{album:'Original'}}))};
  const restored=await applyEdit(db,undo,()=>true);
  assert.equal(restored[1].album,'Original');
  assert.equal(restored[1].plays,9);
  assert.equal(restored[1].fav,true);
  assert.equal(restored[1].id,'b');
});
test('rejects a mismatched or non-image cover before touching the catalogue',async()=>{
  const t={id:'z',title:'Z'}, source={id:'s',title:'S',hasCover:true,coverSource:'user'};
  await db.put('tracks',t);
  await db.put('tracks',source);
  const edit={id:randomUUID(),items:[{id:t.id,before:describeTrack(t).tags,cover:'',stamp:'',patch:{},coverFrom:'s',digest:'0'.repeat(64)}]};
  for(const type of ['text/plain','image/jpeg']){
    await db.put('covers',new Blob(['bad'],{type}),'s');
    await assert.rejects(applyEdit(db,edit,()=>true));
    assert.deepEqual(await db.get('tracks','z'),t);
  }
});

test('an incoming cover cannot replace an existing picture or use a mismatched digest', async()=>{
  const t={id:'cover-target',title:'Test',plays:9};
  await db.put('tracks',t);
  const digest='a'.repeat(64);
  const change={id:t.id,before:describeTrack(t).tags,stamp:'',cover:'',patch:{},coverFrom:'proposal:'+digest,digest,jpeg:'YWJj'};
  const edit={id:randomUUID(),items:[change]};
  await assert.rejects(applyEdit(db,edit,()=>true),/cover changed/);
  await db.put('covers',new Blob(['old'],{type:'image/jpeg'}),t.id);
  await assert.rejects(applyEdit(db,edit,()=>true),/cover changed/);
  assert.equal(await (await db.get('covers',t.id)).text(),'old');
  assert.deepEqual(await db.get('tracks',t.id),t);
});

test('solo protocolo 4 incluye pistas de conciliación y preserva las etiquetas originales', () => {
  const t = { title:'Track 04', artist:'Unknown Artist', albumArtist:'Example',
    fileName:'04 - Example - Special.mp3', folder:'private' };
  assert.equal(describeTrack(t).matchHint,undefined);
  const d = describeTrack(t, null, [], 4);
  assert.deepEqual(d.matchHint,{title:'Special',artist:'Example',albumArtist:'Example',filenameFallback:true});
  assert.equal(d.tags.title,t.title);
  assert.ok(!JSON.stringify(d).includes(t.fileName));
  const hint = changes => describeTrack({...t,...changes},null,[],4).matchHint;
  assert.equal(hint({title:'Example - Special',artist:'04'}).title,'Special');
  for (const changes of [{artist:'Other'},{userEdited:true},{fileName:'private/' + t.fileName},{fileName:'01.m4a'}])
    assert.deepEqual(hint(changes),{albumArtist:'Example'});
});
