#!/usr/bin/env python3
from pathlib import Path
import tempfile, subprocess, sys
base=Path(sys.argv[1]); work=Path(sys.argv[2]); data=Path(sys.argv[3])
old="ops/ovh-landing-staging-20261106"
def read(ref,path):
    return subprocess.check_output(['git','show',ref+':'+path],text=True)
work.mkdir(parents=True,exist_ok=True)
(work/'growth.mjs').write_text(read('origin/'+old,'growth.mjs'))
s=read('origin/'+old,'server.ts')
# The exact deployed GA4 installer supplies the middleware source. Fixture-only
# footer/geo marker, no secret or production data is printed.
s+='\n/* LIFTORBIT_GEO_INDEX_V1 */\nasync function testFooterFixture(req,ppUneedResponse){return ppUneedPublicFooter(req,ppUneedResponse);}\n'
(work/'server.before.ts').write_text(s)
(work/'public-before.html').write_text('<html><body data-liftorbit-uneed="1" data-liftorbit-apprater="1"><footer></footer></body></html>')
installer=read('e1ccb25980cc967327e6710e3f70aeae563334a5','ops/ovh/landing-ga4-20261204/install-landing-admin.sh')
oldpy=installer.split("<<'PY'\n",1)[1].split('\nPY\n',1)[0]
(work/'oldpatch.py').write_text(oldpy)
subprocess.run([sys.executable,str(work/'oldpatch.py'),str(work/'server.before.ts'),str(work/'server.ts'),str(work/'public-before.html')],check=True)
subprocess.run([sys.executable,str(base/'patch.py'),str(work),str(data),'2026-12-04'],check=True)
