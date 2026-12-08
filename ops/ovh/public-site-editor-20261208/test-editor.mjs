import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
import {decodePublicSite} from './editor.mjs';
const good=JSON.parse(await readFile(new URL('smoke.json',import.meta.url),'utf8'));
const decode=x=>decodePublicSite(Buffer.from(JSON.stringify(x)));
const p='/pages/site-editor-smoke/';
assert((await decode(good)).pages.has(p));
for(const bad of [
 '<script>alert(1)</script>', '<img src="https://invalid.example/file.png">', '<img src="/a.png" onerror="x">',
 '<a href="javascript:foo()">a</a>', '<a href="jav&#97;script:foo()">a</a>', '<div id="lo-ga4-settings">x</div>',
 '<form action="/_preview/unlock"></form>', '<iframe src="/"></iframe>', '<a href="//other.example/">x</a>',
])await assert.rejects(decode({...good,pages:{[p]:{...good.pages[p],main:bad}}}));
for(const badPath of ['/api/','/embed/test/','/go/planner/','/assets/something/','/../'])await assert.rejects(decode({...good,pages:{[badPath]:good.pages[p]}}));
await assert.rejects(decode({...good,css:'body{color:red}</style><script>1</script>'}));
await assert.rejects(decode({...good,nav:[['bad','//other.example/']]}));
console.log('LIFTORBIT_PUBLIC_SITE_EDITOR_UNIT_PASS');
