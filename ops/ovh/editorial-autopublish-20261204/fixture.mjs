// A deliberately unpublished QA record using the two licensed photos already in the landing.
import { readFileSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { digest,validateSnapshot } from './editorial.mjs';
export const TEST_PATH='/guides/editorial-publisher-qa-only/';
export function fixture(photoDir){
 const assets=[];
 function photo(name,alt,source,author){
  const b=readFileSync(join(photoDir,name+'.webp')),id=digest(b);assets.push({id,data:b.toString('base64')});
  return {asset:id,alt,caption:'Isolated publisher acceptance fixture, never published.',source,author,license:'CC0 1.0',nonAI:true};
 }
 const cover=photo('factory-workshop','Industrial workshop','https://commons.wikimedia.org/wiki/File:Assembly_Line_(Unsplash).jpg','Samuel Zeller');
 const inline=photo('textile-workshop','Textile production workshop','https://commons.wikimedia.org/wiki/File:Factory_Worker_Making_Clothes_(Unsplash).jpg','Igor Ovsyannykov');
 return {version:1,assets,articles:[{path:TEST_PATH,title:'Editorial publisher isolated acceptance test',description:'An isolated acceptance fixture used only to verify safe content updates.',lead:'This fixture exists only inside the isolated candidate container and is never published.',tag:'QUALITY CHECK',published:'2026-12-04',modified:'2026-12-04',cover,blocks:[{type:'heading',text:'Resource availability'},{type:'paragraph',text:'An example <script>alert(1)</script> & text must be escaped.'},{type:'photo',photo:inline},{type:'heading',text:'Validate the example'},{type:'paragraph',text:'This is an isolated technical fixture, not public content.'},{type:'links',items:[{text:'Existing resources',href:'/resources/'}]}]}]};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url&&process.argv[2]&&process.argv[3]){const raw=Buffer.from(JSON.stringify(fixture(process.argv[2]))+'\n');validateSnapshot(raw);writeFileSync(process.argv[3],raw,{mode:0o644});console.log('LIFTORBIT_EDITORIAL_QA_FIXTURE_PASS '+digest(raw))}
