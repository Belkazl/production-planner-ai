import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { patchHtml, patchShim, patchSource } from "./patch.mjs";
const key="prodplan.projects.v2", large="[" + " ".repeat(6*1024*1024) + "]";
const before=`(function(){
 var S=window.localStorage,P=Storage.prototype;
 var nset=P.setItem,nrem=P.removeItem,nclear=P.clear,nget=P.getItem;
 var initializing=true;
 function snap(){var o={};for(var i=0;i<S.length;i++){var k=S.key(i);o[k]=nget.call(S,k);}return o;}
 var ppPendingSave=false,ppSaving=false;
 function sync(){if(!initializing)ppPendingSave=true;}
 function ppFlushSave(){if(!ppPendingSave)return; post(JSON.stringify({storage:snap()}));ppPendingSave=false;}
 function ppWaitForSaves(){ppFlushSave();return Promise.resolve();}
 window.__PP_ASYNC_DB_SYNC__=true;
 try{
    var x=new XMLHttpRequest();x.open('GET','/api/db-storage',false);x.send(null);
    if(x.status>=200&&x.status<300){
      var d=JSON.parse(x.responseText||'{}'),r=(d&&d.storage)||{},ks=Object.keys(r);
      if(ks.length){nclear.call(S);ks.forEach(function(k){nset.call(S,k,String(r[k]));});}
    }
 }catch(e){console.error('DB persistence load failed',e);}
 initializing=false;
 P.setItem=function(k,v){var r=nset.call(this,k,v);if(this===S)sync();return r;};
 P.removeItem=function(k){var r=nrem.call(this,k);if(this===S)sync();return r;};
 P.clear=function(){var r=nclear.call(this);if(this===S)sync();return r;};
 window.addEventListener('beforeunload',function(){if(!ppPendingSave&&!ppSaving)return;try{navigator.sendBeacon('/api/db-storage',new Blob([JSON.stringify({storage:snap()})]));}catch(e){}});
 window.testFlush=ppWaitForSaves;
})();`;
function run(script,hydrate){
  class Storage {
    rows=new Map();
    get length(){return this.rows.size;}
    key(i){return [...this.rows.keys()][i];}
    setItem(k,v){
      if(this.breakWrites)throw Object.assign(Error("disabled"),{name:"SecurityError"});
      if(String(v).length>5*1024*1024)throw Object.assign(Error("quota"),{name:"QuotaExceededError"});
      this.rows.set(String(k),String(v));
    }
    getItem(k){return this.rows.get(String(k))??null;}
    removeItem(k){this.rows.delete(String(k));}
    clear(){this.rows.clear();}
  }
  const posts=[],events={},warnings=[],S=new Storage(),T=new Storage();
  const window={localStorage:S,addEventListener:(k,cb)=>events[k]=cb};
  class XMLHttpRequest {open(){}send(){this.status=200;this.responseText=JSON.stringify({storage:hydrate});}}
  runInNewContext(script,{Storage,window,XMLHttpRequest,post:s=>posts.push(JSON.parse(s).storage),console:{error:(...a)=>warnings.push(a)},navigator:{sendBeacon:()=>{throw Error("unexpected large beacon");}}});
  return {S,T,posts,warnings,events,flush:window.testFlush};
}
const fixed=patchShim(before);
assert.throws(()=>run(before,{[key]:"[]"}).S.setItem(key,large),e=>e.name==="QuotaExceededError");
assert.equal(patchShim(fixed),fixed);
const a=run(fixed,{[key]:large,afterProjects:"loaded"});
assert.equal(a.warnings.length,0);
assert.equal(a.S.getItem("afterProjects"),"loaded");
assert.equal(a.S.getItem(key),large);
assert.equal(a.posts.length,0);
a.S.setItem(key,large+" ");
let warned=false;a.events.beforeunload({preventDefault(){warned=true},returnValue:false});assert(warned);
await a.flush();assert.equal(a.posts.at(-1)[key],large+" ");
a.S.setItem("other","ok");await a.flush();assert.equal(a.posts.at(-1)[key],large+" ");
a.S.removeItem(key);await a.flush();assert(!(key in a.posts.at(-1)));
a.S.setItem(key,large);a.S.clear();await a.flush();assert(!(key in a.posts.at(-1)));
a.S.setItem(key,large);a.S.setItem(key,"[]");await a.flush();assert.equal(a.S.getItem(key),"[]");assert.equal(a.posts.at(-1)[key],"[]");
assert.throws(()=>a.T.setItem(key,large),e=>e.name==="QuotaExceededError");
assert.throws(()=>a.S.setItem("other",large),e=>e.name==="QuotaExceededError");
a.S.breakWrites=true;assert.throws(()=>a.S.setItem(key,large),e=>e.name==="SecurityError");
assert.throws(()=>patchShim(before.replace("function snap()", "function broken()")),/ANCHOR_DRIFT/);
const html='<script id="db-persistence-shim">'+before+'</script><script>doNotTouch()</script>';
assert.equal(patchHtml(html),html.replace(before,fixed));assert.equal(patchHtml("<html>login</html>"),"<html>login</html>");
assert.throws(()=>patchHtml(html+html),/HTML_ANCHOR_DRIFT/);
const src='// PP_PRIVATE_CHAT_SERVER_V1: X-PP-Chat-Session\nfunction f(){const html="";const req={};const out=ppPrivateChatHtml(html,ppChatSession(req));return out;}';
assert.equal(patchSource(patchSource(src)),patchSource(src));assert.throws(()=>patchSource(src.replace("const out","let out")),/AUTH_ANCHOR_DRIFT/);
console.log("PROJECT_QUOTA_UNIT_PASS: hydration, save payload, reload data shape, ordering, isolation and real errors");
