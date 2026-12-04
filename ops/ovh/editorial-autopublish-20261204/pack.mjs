// Assemble individual, reviewable article JSON files and attributed WebP files.
import { readFileSync, readdirSync, lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIMIT, digest, validateSnapshot } from './editorial.mjs';
const dir=process.argv[2],out=process.argv[3];
if(!dir||!out)throw Error('usage: node pack.mjs CONTENT_DIR SNAPSHOT_JSON');
function files(folder,pattern,limit){
 const root=join(dir,folder),entries=readdirSync(root).sort();
 if(entries.length>limit+1)throw Error('too many files in '+folder);
 return entries.filter(n=>n!=='.gitkeep').map(n=>{
  if(!pattern.test(n))throw Error('unexpected content filename');
  const path=join(root,n),s=lstatSync(path);
  if(!s.isFile()||s.size<=0||s.size>(folder==='articles'?150000:500000))throw Error('invalid content file');
  return {name:n,bytes:readFileSync(path)};
 });
}
const articles=files('articles',/^[a-z0-9]+(?:-[a-z0-9]+){0,25}\.json$/,150).map(f=>{
 const a=JSON.parse(f.bytes.toString('utf8'));
 if(a.path!=='/guides/'+f.name.slice(0,-5)+'/')throw Error('filename/path mismatch');
 return a;
});
const assets=files('photos',/^[a-f0-9]{64}\.webp$/,500).map(f=>{
 const id=f.name.slice(0,-5);
 if(digest(f.bytes)!==id)throw Error('photo filename/hash mismatch');
 return {id,data:f.bytes.toString('base64')};
});
const raw=Buffer.from(JSON.stringify({version:1,articles,assets})+'\n');
if(raw.length>LIMIT)throw Error('content snapshot limit reached; request capacity review');
const parsed=validateSnapshot(raw);
writeFileSync(out,raw,{mode:0o600});
console.log('LIFTORBIT_EDITORIAL_PACKAGE_PASS '+parsed.revision+' '+articles.length+' articles '+assets.length+' photos');
