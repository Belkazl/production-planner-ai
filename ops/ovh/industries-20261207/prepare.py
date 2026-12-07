"""Install into an offline copy of the active landing build context, never the running service."""
from pathlib import Path
import shutil, sys
root=Path(sys.argv[1])
bundle=Path(__file__).resolve().parent
server=root/'server.ts'
docker=root/'Dockerfile'
s=server.read_text(); d=docker.read_text()
assert all(x in s for x in ('LIFTORBIT_GEO_INDEX_V1','LIFTORBIT_GA4_BASIC_V1'))
anchor='const loEditorial=createEditorialRefresh('
assert s.count(anchor)==1,'Expected the active editorial renderer hook'
assert d.count('COPY editorial.mjs ./')==1,'Expected the active landing Dockerfile'
assert 'registerIndustries' not in s and not (root/'industry-bundle').exists()
s='import { registerIndustries } from "./install-industries.mjs";\n'+s.replace(anchor,'await registerIndustries({memory,publicPaths,policies,contentHashes,csp});\n'+anchor)
d=d.replace('COPY editorial.mjs ./','COPY editorial.mjs install-industries.mjs ./\nCOPY industry-bundle ./industry-bundle')
# Always bind the supplied files to the explicit paths used by the build.
shutil.copytree(bundle/'industry-bundle',root/'industry-bundle')
shutil.copy2(bundle/'install-industries.mjs',root/'install-industries.mjs')
server.write_text(s);docker.write_text(d)
