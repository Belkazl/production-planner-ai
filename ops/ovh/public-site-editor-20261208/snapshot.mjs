import {readFile,writeFile} from 'node:fs/promises';
import {decodePublicSite} from './editor.mjs';
const [src,dest]=process.argv.slice(2);
const b=await readFile(src);
if(b.length>12*1024*1024)throw Error('Website snapshot exceeds 12 MB');
await decodePublicSite(b);
if(dest)await writeFile(dest,b);
console.log('LIFTORBIT_PUBLIC_SITE_SNAPSHOT_VALID');
