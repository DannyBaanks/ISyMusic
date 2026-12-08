// Servidor QA efímero: antes/después con la misma pista sintética. No es el build publicado.
import http from 'node:http';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {extname,join,resolve} from 'node:path';
const root=resolve('.'),out=resolve('docs/player-surface-20261207');
const audio=join(out,'comparacion.m4a');
if(!existsSync(audio))execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','aevalsrc=0.25*sin(2*PI*110*t)+0.75*exp(-mod(t\\,0.5)*14)*sin(2*PI*55*t):d=120','-i',join(root,'web/icons/icon-512.png'),'-map','0','-map','1','-c:a','aac','-c:v','png','-disposition:v','attached_pic','-metadata','title=Comparación visual','-metadata','artist=ISyMusic',audio]);
const auto=`<script>
navigator.serviceWorker.register=()=>Promise.reject(new Error('QA sin SW'));
(async()=>{while(!window.ISyMusicDebug)await new Promise(r=>setTimeout(r,100));
if(!ISyMusicDebug.tracks()) {const b=await(await fetch('/__qa__/audio')).blob();const dt=new DataTransfer();dt.items.add(new File([b],'comparacion.m4a',{type:'audio/mp4'}));const p=document.querySelector('#picker');p.files=dt.files;p.dispatchEvent(new Event('change',{bubbles:true}));}
while(!ISyMusicDebug.tracks())await new Promise(r=>setTimeout(r,100));
document.querySelector('#tabs [data-tab=library]').click();
while(!document.querySelector('#view .rowhit'))await new Promise(r=>setTimeout(r,100));document.querySelector('#view .rowhit').click();
await new Promise(r=>setTimeout(r,1500));document.querySelector('#audio').loop=true;document.querySelector('#audio').pause();document.querySelector('#audio').currentTime=8;
while(document.querySelector('#mini').hidden)await new Promise(r=>setTimeout(r,100));document.querySelector('#mini .mini-text').click();
const env=new URL(location.href).searchParams.get('env')||'sound_spectrum';document.querySelector('#player .p-env-dock [data-vis-env='+env+']')?.click();
})();</script>`;
const old=new Map();
const server=http.createServer((req,res)=>{try{
 const u=new URL(req.url,'http://x');if(u.pathname==='/__qa__/audio'){res.setHeader('Content-Type','audio/mp4');return res.end(readFileSync(audio));}
 const parts=u.pathname.split('/'),version=parts[1];if(!['before','after'].includes(version)){res.writeHead(302,{Location:'/after/'});return res.end();}
 const path=parts.slice(2).join('/')||'index.html';if(path.includes('..'))throw Error('path');
 let content;if(version==='before'){if(!old.has(path))old.set(path,execFileSync('git',['show','69c4077:web/'+path],{cwd:root,maxBuffer:10*1024*1024}));content=old.get(path);}else content=readFileSync(join(root,'web',path));
 if(path==='index.html')content=content.toString().replace('<script type="module"',auto+'<script type="module"');
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'})[extname(path)]||'application/octet-stream');res.setHeader('Cache-Control','no-store');res.end(content);
}catch{res.writeHead(404);res.end();}});
server.listen(8769,'127.0.0.1',()=>console.log('QA http://127.0.0.1:8769/before/ y /after/'));
