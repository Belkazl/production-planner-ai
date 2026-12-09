import http from 'node:http';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {registerIndustries} from '../../install-industries.mjs';
import {attachIndustries} from '../renderer-video.mjs';
const arg=process.argv[2];if(!arg)throw Error('Provide the packed Industries snapshot');
const snap=JSON.parse(await readFile(arg,'utf8'));
const c=snap.cases.find(x=>x.slug==='coffee-roasting');
const target='/industries/coffee-roasting/';
const selected={...c,credit:{author:'Fixture',source:'https://commons.wikimedia.org/wiki/File:Demo_only.jpg',license:'CC0',nonAI:true},files:{...c.files,cover:'builtin'}};
const f={version:1,cases:[selected],assets:snap.assets.filter(a=>Object.values(c.walkthrough).includes(a.id))};
const dir=await mkdtemp(join(tmpdir(),'walkthrough-browser-'));
const file=join(dir,'industries-current.json');
await writeFile(file,JSON.stringify(f));
const api={memory:new Map([['/',{body:'<a href="/resources/">Resources</a>',type:'text/html'}],['/sitemap.xml',{body:'<urlset></urlset>',type:'text/xml'}]]),publicPaths:new Set(['/']),policies:new Map(),contentHashes:new Map(),csp:()=>"default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'"};
await registerIndustries(api);attachIndustries(api,file).refresh();
const test='(async()=>{try{const v=document.querySelector("video");if(!v.paused||v.autoplay||v.preload!=="none")throw Error("unexpected autoplay"); const w=v.getBoundingClientRect().width, max=document.querySelector("main").getBoundingClientRect().width;if(w>max||document.documentElement.scrollWidth>innerWidth)throw Error("page overflows"); const t=v.textTracks[0];t.mode="hidden";const cue=new Promise((res,rej)=>{const a=v.querySelector("track");if(a.readyState===2)res();else{a.onloadeddata=res;a.onload=res;a.onerror=()=>rej(Error("captions not loaded"));}});await v.play();await cue; if(t.cues.length!==9||v.videoWidth!==1920||v.videoHeight!==888||Math.abs(v.duration-28.5)>.02)throw Error("bad media metadata");await new Promise(r=>setTimeout(r,220));if(v.currentTime<=0)throw Error("not playing");v.currentTime=20;await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error("seek timed out")),5000);v.onseeked=()=>{clearTimeout(t);ok();};});if(Math.abs(v.currentTime-20)>.6)throw Error("seek failed");const p=await fetch("/qa-result",{method:"POST",body:"PASS "+innerWidth+"px: media played, seeked, captions loaded"});if(!p.ok)throw Error("report failed");}catch(e){await fetch("/qa-result",{method:"POST",body:"FAIL "+e.message});}})();';
let resolve;
const s=http.createServer((req,res)=>{
 if(req.url==='/qa-result'){
  let data='';req.on('data',b=>data+=b);req.on('end',()=>{resolve?.(data);res.writeHead(204).end();});return;
 }
 const a=api.memory.get(req.url);
 if(!a){res.writeHead(404).end();return;}
 const body=req.url===target?String(a.body).replace('</body>','<script nonce="local-qa">'+test+'</script></body>'):a.body;
 let header=api.policies.get(req.url);
 if(req.url===target)header=header.replace("script-src 'none'","script-src 'nonce-local-qa'")+"; connect-src 'self'";
 res.writeHead(200,{'Content-Type':a.type,'Content-Length':Buffer.byteLength(body),...(header?{'Content-Security-Policy':header}:{})}).end(body);
});
await new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r);});
try{
 for(const [w,h] of [[1360,1000],[390,844]]){
  const done=new Promise(r=>resolve=r);
  const chr=spawn(process.env.CHROMIUM || 'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--mute-audio','--no-first-run','--disable-background-networking','--autoplay-policy=no-user-gesture-required','--force-device-scale-factor=1','--window-size='+w+','+h,'--user-data-dir='+join(dir,'chrome'+w),'http://127.0.0.1:'+s.address().port+target],{stdio:'ignore'});
  const exited=new Promise(r=>chr.once('exit',code=>r('FAIL Chromium exited: '+code)));
  let timer;
  try {
   const result=await Promise.race([done,exited,new Promise(r=>timer=setTimeout(()=>r('FAIL browser did not complete media playback'),16000))]);
   assert.match(result,/^PASS /);console.log(result);
  } finally {clearTimeout(timer);if(chr.exitCode===null&&chr.signalCode===null)chr.kill();await exited;}
 }
}finally{s.close();await rm(dir,{recursive:true,force:true});}
