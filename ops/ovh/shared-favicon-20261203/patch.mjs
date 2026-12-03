import assert from "node:assert/strict";
import {deflateSync} from "node:zlib";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

// The original LiftOrbit logo mark used by the public landing.
export const svg='<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#14283a"/><rect x="15" y="31" width="7" height="19" rx="3.5" fill="#c2ec83"/><rect x="24" y="19" width="7" height="31" rx="3.5" fill="#c2ec83"/><rect x="33" y="24" width="7" height="24" rx="3.5" fill="#c2ec83"/><rect x="42" y="15" width="7" height="20" rx="3.5" fill="#c2ec83"/></svg>';
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc(b){let c=0xffffffff;for(const x of b)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function chunk(type,data){const b=Buffer.concat([Buffer.from(type),data]),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(data.length);c.writeUInt32BE(crc(b));return Buffer.concat([l,b,c])}
function rounded(x,y,left,top,w,h,r){
 if(x<left||y<top||x>=left+w||y>=top+h)return false;
 const a=Math.max(left+r-x,0,x-(left+w-r)),b=Math.max(top+r-y,0,y-(top+h-r));return a*a+b*b<=r*r;
}
function png(size){
 const raw=Buffer.alloc(size*(size*4+1)),header=Buffer.alloc(13);header.writeUInt32BE(size,0);header.writeUInt32BE(size,4);header[8]=8;header[9]=6;
 const bars=[[15,31,7,19],[24,19,7,31],[33,24,7,24],[42,15,7,20]],ss=4;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  let n=0,r=0,g=0,b=0;
  for(let dy=0;dy<ss;dy++)for(let dx=0;dx<ss;dx++){
   const px=(x+(dx+.5)/ss)*64/size,py=(y+(dy+.5)/ss)*64/size;
   if(!rounded(px,py,0,0,64,64,16))continue;
   n++;
   if(bars.some(a=>rounded(px,py,...a,3.5))){r+=194;g+=236;b+=131}
   else{r+=20;g+=40;b+=58}
  }
  const i=y*(size*4+1)+1+x*4;
  if(n){raw[i]=Math.round(r/n);raw[i+1]=Math.round(g/n);raw[i+2]=Math.round(b/n);raw[i+3]=Math.round(n*255/(ss*ss))}
 }
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",deflateSync(raw,{level:9})),chunk("IEND",Buffer.alloc(0))])
}
function ico(){
 const sizes=[16,32,48,64],frames=sizes.map(png),h=Buffer.alloc(6+16*sizes.length);
 h.writeUInt16LE(1,2);h.writeUInt16LE(sizes.length,4);let off=h.length;
 for(let i=0;i<sizes.length;i++){const p=6+i*16,s=sizes[i],b=frames[i];h[p]=h[p+1]=s;h.writeUInt16LE(1,p+4);h.writeUInt16LE(32,p+6);h.writeUInt32LE(b.length,p+8);h.writeUInt32LE(off,p+12);off+=b.length}
 return Buffer.concat([h,...frames])
}
export const files=Object.fromEntries([
 ["/favicon.svg","image/svg+xml",Buffer.from(svg)],
 ["/favicon.ico","image/x-icon",ico()],
 ["/favicon.png","image/png",png(64)],
 ["/apple-touch-icon.png","image/png",png(180)]
].map(([path,type,body])=>[path,{type,base64:body.toString("base64")}]));
export const links='<link rel="icon" type="image/x-icon" sizes="16x16 32x32 48x48 64x64" href="/favicon.ico?v=20261203"><link rel="icon" type="image/png" sizes="64x64" href="/favicon.png?v=20261203"><link rel="icon" type="image/svg+xml" sizes="any" href="/favicon.svg?v=20261203"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=20261203">';
export function patchHead(html,links){
 const end=html.search(/<\/head\s*>/i);if(end<0)return html;
 const old=html.slice(0,end),head=old.replace(/<link\b[^>]*>/gi,tag=>{
  const m=tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  return m&&/(?:^|\s)(?:icon|apple-touch-icon(?:-precomposed)?)(?:\s|$)/i.test(m[1]||m[2]||m[3])?"":tag
 });
 return head+links+html.slice(end)
}
function serveIcon(req,files){
 const path=new URL(req.url).pathname;
 if(!Object.prototype.hasOwnProperty.call(files,path))return null;
 if(!["GET","HEAD"].includes(req.method))return new Response(null,{status:405,headers:{allow:"GET, HEAD","cache-control":"no-store"}});
 const asset=files[path],body=Buffer.from(asset.base64,"base64");
 return new Response(req.method==="HEAD"?null:body,{status:200,headers:{"content-type":asset.type,"content-length":String(body.length),"cache-control":"public, max-age=86400","x-content-type-options":"nosniff","cross-origin-resource-policy":"same-origin"}});
}
async function decorate(req,response,links,patchHead){
 if(req.method!=="GET"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;
 const html=await response.text(),out=patchHead(html,links),headers=new Headers(response.headers);
 headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");
 // The login and private landing use default-src 'none'. Permit the icon
 // images from this site only; retain every other security directive.
 const csp=headers.get("content-security-policy");
 if(csp){
  const parts=csp.split(";").map(x=>x.trim()).filter(Boolean),i=parts.findIndex(x=>/^img-src(?:\s|$)/i.test(x));
  if(i<0){if(!parts.some(x=>/^default-src\s+'self'(?:\s|$)/i.test(x)))parts.push("img-src 'self'")}
  else if(!/(?:^|\s)'self'(?:\s|$)/.test(parts[i]))parts[i]=parts[i].replace(/\s+'none'(?=\s|$)/g,"")+" 'self'";
  headers.set("content-security-policy",parts.join("; "));
 }
 return new Response(out,{status:response.status,statusText:response.statusText,headers})
}
const helpers=()=>"\n/* LIFTORBIT_SHARED_FAVICON_V1 */\n"+
 "const ppSharedIconFiles="+JSON.stringify(files)+";\n"+
 "const ppSharedIconLinks="+JSON.stringify(links)+";\n"+
 "const ppSharedIconHead="+patchHead.toString()+";\n"+
 "const ppSharedIconResponse="+serveIcon.toString()+";\n"+
 "const ppSharedIconDecorate="+decorate.toString()+";\n";
export function patchApp(source){
 if(source.includes("LIFTORBIT_SHARED_FAVICON_V1"))return source;
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 // Run only the four public icon routes ahead of the existing auth layer.
 // Preserve the original authentication and account API logic verbatim.
 return source.replace(anchor,"async function ppSharedIconOriginalHandler(req){")+helpers()+"\n"+'async function ppAuthenticatedHandler(req){\n const icon=ppSharedIconResponse(req,ppSharedIconFiles);if(icon)return icon;\n const response=await ppSharedIconOriginalHandler(req);\n return new URL(req.url).pathname==="/"?ppSharedIconDecorate(req,response,ppSharedIconLinks,ppSharedIconHead):response;\n}\n';
}
export function patchLanding(source){
 if(source.includes("LIFTORBIT_SHARED_FAVICON_V1"))return source;
 const start=" async fetch(req){",end=" },error(error){";
 assert.equal(source.split(start).length,2,"Landing fetch anchor drift");
 assert.equal(source.split(end).length,2,"Landing fetch end anchor drift");
 // Leave the geo/password guard, content and metrics untouched. Only
 // static public branding files precede the guard.
 return helpers()+source.replace(start,start+"\n  const icon=ppSharedIconResponse(req,ppSharedIconFiles);if(icon)return icon;\n  const response=await (async()=>{").replace(end,"\n  })();\n  return ppSharedIconDecorate(req,response,ppSharedIconLinks,ppSharedIconHead);\n"+end);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [component,input,output]=process.argv.slice(2);assert(["app","landing"].includes(component)&&input&&output);
 writeFileSync(output,(component==="app"?patchApp:patchLanding)(readFileSync(input,"utf8")),{mode:0o600});
 console.log("SHARED_FAVICON_PATCH_PASS",component);
}
