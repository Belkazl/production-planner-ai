/* LiftOrbit planner analytics: no third-party JS, no auth cookies or localStorage writes. */
(function(){
"use strict";
if(location.origin!=="https://app.liftorbit.app")return;
const nativeFetch=window.fetch.bind(window);
const key="liftorbit-analytics-choice-v1",dbName="liftorbit-analytics-preferences-v1";
const expiry=180*86400000;
let preference=null,pendingProject=null,session=null,dialog,settings,ready=false,dbPromise=null;
let channel=null;
try{channel=new BroadcastChannel(dbName)}catch{}
const validId=x=>typeof x==="string"&&/^\d{1,20}\.\d{1,20}$/.test(x);
function randomId(){
 const a=new Uint32Array(2);crypto.getRandomValues(a);
 return String(a[0]+1)+"."+String(Math.floor(Date.now()/1000));
}
function validPref(x){return !!x&&["yes","no"].includes(x.choice)&&Number.isFinite(x.until)&&x.until>Date.now()&&(x.choice==="no"||validId(x.id));}
function openDb(){
 if(dbPromise)return dbPromise;
 dbPromise=new Promise((resolve,reject)=>{
  try{
   const r=indexedDB.open(dbName,1);
   r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains("prefs"))r.result.createObjectStore("prefs")};
   r.onsuccess=()=>resolve(r.result);r.onerror=r.onblocked=()=>reject(Error("analytics_preferences_unavailable"));
  }catch(e){reject(e)}
 });
 return dbPromise;
}
async function readPref(){
 try{
  const db=await openDb();
  const x=await new Promise((resolve,reject)=>{const r=db.transaction("prefs","readonly").objectStore("prefs").get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error("read_failed"))});
  if(validPref(x))return x;
 }catch{}
 try{const x=JSON.parse(sessionStorage.getItem(key)||"null");if(validPref(x))return x}catch{}
 return null;
}
async function writePref(x){
 try{sessionStorage.setItem(key,JSON.stringify(x))}catch{}
 try{
  const db=await openDb();
  await new Promise((resolve,reject)=>{const tx=db.transaction("prefs","readwrite");tx.objectStore("prefs").put(x,key);tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(Error("write_failed"))});
 }catch{}
}
function getSession(){
 const now=Math.floor(Date.now()/1000);
 if(!session){try{session=JSON.parse(sessionStorage.getItem(key+"-session")||"null")}catch{}}
 if(!session||!Number.isSafeInteger(session.id)||!Number.isSafeInteger(session.at)||now-session.at>1800||now<session.at)session={id:now,at:now};
 session.at=now;
 try{sessionStorage.setItem(key+"-session",JSON.stringify(session))}catch{}
 return session.id;
}
function allowed(){return ready&&validPref(preference)&&preference.choice==="yes";}
function choose(choice){
 preference={choice,until:Date.now()+expiry,...(choice==="yes"?{id:validId(preference?.id)?preference.id:randomId()}: {})};
 pendingProject=null;
 if(choice==="no"){session=null;try{sessionStorage.removeItem(key+"-session")}catch{}}
 hide();
 void writePref(preference);
 try{channel?.postMessage({type:"preference",preference})}catch{}
}
if(channel)channel.onmessage=e=>{if(e.data?.type==="preference"&&validPref(e.data.preference)){preference=e.data.preference;pendingProject=null;if(preference.choice==="no")session=null;hide();}};
function projectIds(raw){
 try{const p=typeof raw==="string"?JSON.parse(raw):raw;return Array.isArray(p)?new Set(p.filter(x=>x&&typeof x.id==="string").map(x=>x.id)):null}catch{return null}
}
function onProjectIntent(e){
 if(!allowed()||!e.isTrusted||!e.target?.closest?.("#pmCreate"))return;
 try{
  const before=projectIds(localStorage.getItem("prodplan.projects.v2")||"[]");
  if(before)pendingProject={before,nonce:crypto.randomUUID(),until:Date.now()+120000};
 }catch{}
}
document.addEventListener("click",onProjectIntent,true);
function markerFor(init){
 if(!pendingProject||pendingProject.until<Date.now()||typeof init?.body!=="string")return null;
 try{
  const snapshot=JSON.parse(init.body);
  const ids=projectIds(snapshot?.storage?.["prodplan.projects.v2"]);
  if(ids&&[...ids].some(id=>!pendingProject.before.has(id)))return pendingProject.nonce+":"+(pendingProject.before.size===0?"1":"0");
 }catch{}
 return null;
}
window.fetch=function(input,init){
 let url,method,headers,marker=null;
 try{
  if(!allowed())return nativeFetch(input,init);
  url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input?.url,location.href);
  if(url.origin!==location.origin)return nativeFetch(input,init);
  method=String(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
  const tracked=(method==="POST"&&["/api/auth/register","/api/plan","/api/db-storage"].includes(url.pathname))||
   (method==="GET"&&url.pathname==="/api/plan-progress"&&(url.searchParams.has("ppNoCache")||url.searchParams.has("ppReconnect")||url.search===""));
  if(!tracked)return nativeFetch(input,init);
  if(url.pathname==="/api/db-storage"){marker=markerFor(init);if(!marker)return nativeFetch(input,init)}
  headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));
  headers.set("X-LiftOrbit-GA4-Consent","v1:"+preference.id+":"+getSession());
  if(marker)headers.set("X-LiftOrbit-GA4-Project",marker);
 }catch{return nativeFetch(input,init)}
 const promise=nativeFetch(input,{...init,headers});
 if(marker)promise.then(r=>{if(r.ok&&pendingProject&&marker.startsWith(pendingProject.nonce+":"))pendingProject=null},()=>{});
 return promise;
};
function hide(){if(dialog)dialog.hidden=true;if(settings)settings.setAttribute("aria-expanded","false")}
function show(){if(dialog)dialog.hidden=false;if(settings)settings.setAttribute("aria-expanded","true")}
function mount(){
 if(document.getElementById("lo-ga4-planner-settings"))return;
 const ru=()=>/^ru/i.test(window.__PP_LANGUAGE__?.current||document.documentElement.lang||"");
 settings=document.createElement("button");settings.type="button";settings.id="lo-ga4-planner-settings";
 settings.style.cssText="font:12px system-ui;color:inherit;background:transparent;border:0;text-decoration:underline;cursor:pointer;padding:4px;";
 settings.setAttribute("aria-controls","lo-ga4-planner-consent");settings.setAttribute("aria-expanded","false");
 dialog=document.createElement("div");dialog.id="lo-ga4-planner-consent";dialog.hidden=true;
 dialog.setAttribute("role","region");dialog.setAttribute("aria-label","Analytics preferences");
 dialog.style.cssText="position:fixed;left:16px;bottom:40px;z-index:10001;width:min(420px,calc(100vw - 32px));box-sizing:border-box;padding:20px;border:1px solid #d6dce1;border-radius:16px;background:#fff;color:#172330;box-shadow:0 10px 36px #0002;font:14px/1.5 system-ui,sans-serif;text-align:left";
 const title=document.createElement("strong"),description=document.createElement("p"),buttons=document.createElement("div");
 title.style.cssText="display:block;font-size:16px";description.style.cssText="margin:8px 0 16px";buttons.style.cssText="display:flex;gap:8px;flex-wrap:wrap";
 const no=document.createElement("button"),yes=document.createElement("button");
 for(const b of [no,yes]){b.type="button";b.style.cssText="flex:1;min-width:120px;padding:10px 12px;border:1px solid #172330;border-radius:8px;background:#fff;color:#172330;font:600 14px system-ui;cursor:pointer"}
 function labels(){
  const r=ru();settings.textContent=r?"Настройки аналитики":"Analytics settings";
  title.textContent=r?"Настройки конфиденциальности":"Your privacy choices";
  description.textContent=r?"С вашего согласия мы измеряем, как посещения сайта приводят к регистрации и работе в LiftOrbit. В Google Analytics передаются только псевдонимный идентификатор браузера и события, без имён, адресов электронной почты и содержимого проектов. Для исключения собственных тестов выберите отказ.":"With your permission, we measure how website visits lead to registration and use of LiftOrbit. Google Analytics receives a pseudonymous browser identifier and event names, never names, email addresses or project content. Reject analytics to exclude your own tests.";
  no.textContent=r?"Отказаться":"Reject analytics";yes.textContent=r?"Разрешить":"Accept analytics";
 }
 labels();window.addEventListener("pp:language-changed",labels);
 no.addEventListener("click",()=>choose("no"));yes.addEventListener("click",()=>choose("yes"));
 settings.addEventListener("click",()=>{if(dialog.hidden)show();else hide()});
 buttons.append(no,yes);dialog.append(title,description,buttons);
 const anchor=document.getElementById("loginPanel")||document.querySelector(".side");
 if(anchor)anchor.append(settings);else{settings.style.cssText+="position:fixed;left:12px;bottom:8px;z-index:9999;background:#fff;border-radius:6px;";document.body.append(settings)}
 document.body.append(dialog);
 if(ready&&!validPref(preference))show();
}
void readPref().then(x=>{preference=x;ready=true;if(dialog&&!validPref(preference))show()}).catch(()=>{ready=true;if(dialog)show()});
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();
