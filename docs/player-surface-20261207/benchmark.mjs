import {createRequire} from 'node:module';import {writeFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../package.json',import.meta.url));const {chromium,devices}=require('playwright');
const b=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});const rows=[];
try{for(const version of ['before','after']){
 const c=await b.newContext({...devices['iPhone 13'],serviceWorkers:'block'}),p=await c.newPage();
 await p.goto('http://127.0.0.1:8769/'+version+'/');await p.waitForFunction(()=>document.querySelector('#player.open'));
 for(const env of ['sound_spectrum','procedural_smoke']){
  await p.evaluate(async e=>{document.querySelector('#player .p-env-dock [data-vis-env='+e+']').click();await document.querySelector('#audio').play();},env);
  await p.waitForTimeout(1000);
  rows.push(await p.evaluate(async({version,env})=>{
   const v0=ISyMusicDebug.visual(),gaps=[],tasks=[];let last=0,id=0;
   const observer=new PerformanceObserver(l=>tasks.push(...l.getEntries().map(e=>e.duration)));observer.observe({type:'longtask',buffered:false});
   function tick(t){if(last)gaps.push(t-last);last=t;id=requestAnimationFrame(tick);}id=requestAnimationFrame(tick);
   const start=performance.now();await new Promise(r=>setTimeout(r,6000));cancelAnimationFrame(id);observer.disconnect();
   const v=ISyMusicDebug.visual();return{version,env,elapsed:performance.now()-start,rafFrames:gaps.length,meanFrameMs:gaps.reduce((a,b)=>a+b,0)/gaps.length,maxFrameMs:Math.max(...gaps),longTasks:tasks,fxFrames:v.coverFx.frames-v0.coverFx.frames,stage:v.stage,surface:v.coverFx.surface||null,audio:{paused:document.querySelector('#audio').paused,time:document.querySelector('#audio').currentTime}};
  },{version,env}));
 }
 await c.close();
}}finally{await b.close();}
writeFileSync(fileURLToPath(new URL('performance.json',import.meta.url)),JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
