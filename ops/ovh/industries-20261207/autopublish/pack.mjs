import {createHash} from 'node:crypto';
import {readdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {validate} from './renderer-video.mjs';
const [source,out]=process.argv.slice(2);
if(!source||!out)throw Error('Usage: node pack.mjs CONTENT_DIR SNAPSHOT.json');
const read=async(p,max)=>{const s=await lstat(p);if(!s.isFile()||s.size<1||s.size>max)throw Error('invalid content file: '+p);return readFile(p);};
const list=async(p,re,max)=>{
 const s=await lstat(p);if(!s.isDirectory())throw Error('invalid content directory');
 const a=(await readdir(p)).sort();if(a.length>max||a.some(n=>!re.test(n)))throw Error('invalid content filename in '+p);return a;
};
const cases=[],assets=[];
for(const n of await list(join(source,'cases'),/^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/,40)){
 const c=JSON.parse(await read(join(source,'cases',n),32768));
 if(c.slug+'.json'!==n)throw Error('case slug/file mismatch');
 cases.push(c);
}
let assetNames=[];
try{assetNames=await list(join(source,'assets'),/^[a-f0-9]{64}\.(webp|json|csv|sealed|mp4|vtt)$/,120);}catch(e){if(e.code!=='ENOENT')throw e;}
let total=0;
for(const n of assetNames){
 const [id,type]=n.split('.'),bytes=await read(join(source,'assets',n),type==='mp4'?5_000_000:type==='vtt'?16_000:2_000_000);
 total+=bytes.length;if(total>13_000_000)throw Error('snapshot asset budget exceeded');
 if(createHash('sha256').update(bytes).digest('hex')!==id)throw Error('asset filename hash mismatch');
 assets.push({id,type,base64:bytes.toString('base64')});
}
const raw=Buffer.from(JSON.stringify({version:1,cases,assets})+'\n');
const verified=validate(raw);
await writeFile(out,raw);
console.log('INDUSTRIES_SNAPSHOT_VALID '+verified.rev+' '+verified.cases.length+' cases');
