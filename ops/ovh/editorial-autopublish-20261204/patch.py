#!/usr/bin/env python3
"""Patch only known, reviewed landing anchors. Refuse on any unexpected source."""
from pathlib import Path
import base64, hashlib, json, re, sys
root=Path(sys.argv[1])
server=root/'server.ts'; growth=root/'growth.mjs'; docker=root/'Dockerfile'
s=server.read_text(encoding='utf-8');g=growth.read_text(encoding='utf-8');d=docker.read_text(encoding='utf-8')
marker='/* LIFTORBIT_EDITORIAL_AUTOPUBLISH_V1 */'
assert all(x in s for x in ('LIFTORBIT_GEO_INDEX_V1','LIFTORBIT_GA4_BASIC_V1','LIFTORBIT_EDITORIAL_20261204_V1'))
assert 'LIFTORBIT_EDITORIAL_20261204_V1' in g
assert marker not in s and marker not in g and 'editorial.mjs' not in d
def one(t,a,b):
    if t.count(a)!=1: raise SystemExit('Expected unique landing anchor: '+a[:120])
    return t.replace(a,b,1)
g=one(g,'function renderPage(p) {','export function renderPage(p) {')
g=one(g,'datePublished:p.published||DATE,dateModified:p.published||DATE,','datePublished:p.published||DATE,dateModified:p.modified||p.published||DATE,')
g+='''
/* LIFTORBIT_EDITORIAL_AUTOPUBLISH_V1 */
export function renderEditorialHub(incoming) {
  const paths=new Set(incoming.map(p=>p.path));
  const articles=[...incoming].sort((a,b)=>b.published.localeCompare(a.published)||a.path.localeCompare(b.path));
  const existing=pages.filter(p=>p.path!==hub.path&&p.path!==calcPath&&!paths.has(p.path));
  return renderPage({...hub,body:'<div class="lo-grid">'+card(calculator,true)+[...articles,...existing].map(p=>card(p)).join('')+'</div>'});
}
'''
# Keep the deployed geographic gate and the existing response wrapper. Refresh
# the maps before the original handler checks its public routes.
s='import { createEditorialRefresh } from "./editorial.mjs";\nimport { renderPage,renderEditorialHub } from "./growth.mjs";\n'+s
s=one(s,'const app=Bun.serve(',marker+'\nconst loEditorial=createEditorialRefresh({memory,policies,contentHashes,publicPaths,csp,renderPage,renderEditorialHub});\nloEditorial.refresh();\nconst app=Bun.serve(')
s=one(s,'async fetch(req){','async fetch(req){\n  loEditorial.refresh();')
# Article calls to the existing first-party /go/planner redirect count as a
# planner click just like a direct app link, only after analytics consent.
m=re.search(r'^const ppGa4Markup = (".*");$',s,re.M)
assert m
markup=json.loads(m[1])
markup=one(markup,'u.protocol==="https:"&&u.hostname==="app.liftorbit.app"','u.protocol==="https:"&&(u.hostname==="app.liftorbit.app"||(u.hostname==="liftorbit.app"&&u.pathname==="/go/planner"))')
script=re.search(r'<script id="lo-ga4-script">([\s\S]+?)</script>',markup)[1]
s=one(s,m[0],'const ppGa4Markup = '+json.dumps(markup,ensure_ascii=True)+';')
digest=base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
s,n=re.subn(r'^const ppGa4Hash = ".*";$',lambda _: 'const ppGa4Hash = '+json.dumps("'sha256-"+digest+"'")+';',s,count=1,flags=re.M)
assert n==1
d=one(d,'COPY assets ./assets','COPY assets ./assets\nCOPY editorial.mjs ./')
for f,v in [(server,s),(growth,g),(docker,d)]:f.write_text(v,encoding='utf-8')
print('LIFTORBIT_EDITORIAL_AUTOPUBLISH_SOURCE_PASS')
