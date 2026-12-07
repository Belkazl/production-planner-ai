"""Prepare the already-installed landing build context in an offline directory."""
from pathlib import Path
import sys
p=Path(sys.argv[1]); server=p/'server.ts'; docker=p/'Dockerfile'
s=server.read_text(); d=docker.read_text()
assert all(x in s for x in ('LIFTORBIT_GEO_INDEX_V1','LIFTORBIT_GA4_BASIC_V1','registerIndustries','const loEditorial=createEditorialRefresh('))
assert 'attachIndustries' not in s and s.count('loEditorial.refresh();')==2
assert d.count('COPY editorial.mjs install-industries.mjs ./')==1
start='loEditorial.refresh();\nconst app=Bun.serve('
assert s.count(start)==1
s='import { attachIndustries } from "./industries-autopublish.mjs";\n'+s.replace(start,'loEditorial.refresh();\nconst loIndustryAuto=attachIndustries({memory,publicPaths,policies,contentHashes,csp});\nloIndustryAuto.refresh();\nconst app=Bun.serve(')
fetch='async fetch(req){\n  loEditorial.refresh();'
assert s.count(fetch)==1
s=s.replace(fetch,fetch+'\n  loIndustryAuto.refresh();')
d=d.replace('COPY editorial.mjs install-industries.mjs ./','COPY editorial.mjs install-industries.mjs industries-autopublish.mjs ./')
server.write_text(s);docker.write_text(d)
