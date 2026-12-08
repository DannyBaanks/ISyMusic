import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../package.json',import.meta.url));
const {chromium,webkit,devices}=require('playwright');
const out=fileURLToPath(new URL('comparison-final/',import.meta.url));
const reports=[];
for(const [engine,type] of [['chromium',chromium]]){
 let b;try{b=await type.launch();}catch(e){reports.push({engine,status:'UNAVAILABLE',error:String(e)});continue;}
 try{for(const version of ['before','after']){
  const c=await b.newContext({...devices['iPhone 13'],serviceWorkers:'block'});const p=await c.newPage();p.on('pageerror',e=>console.log('ERROR',engine,version,e.message));console.log('START',engine,version);
  await p.goto('http://127.0.0.1:8769/'+version+'/');await p.waitForFunction(()=>document.querySelector('#player.open'));
  await p.waitForTimeout(2600);
  for(const env of ['sound_spectrum','procedural_smoke','liquid_crystal']){
   await p.evaluate(e=>document.querySelector('#player .p-env-dock [data-vis-env='+e+']').click(),env);
   await p.waitForTimeout(700);await p.screenshot({path:out+engine+'-'+version+'-'+env+'.png'});
   reports.push(await p.evaluate(({engine,version,env})=>({engine,version,env,audio:{paused:document.querySelector('#audio').paused,time:document.querySelector('#audio').currentTime},fx:ISyMusicDebug.visual().coverFx}),{engine,version,env}));
  }
  if(version==='after'){await p.click('.p-mode');await p.screenshot({path:out+engine+'-after-menu.png'});}
  await c.close();
 }}finally{await b.close();}
}
writeFileSync(out+'comparison.json',JSON.stringify(reports,null,2));
