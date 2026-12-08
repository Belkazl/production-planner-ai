#!/usr/bin/env python3
"""Add the website-only data reader after existing editors, and render after the access gate."""
import re
import sys
from pathlib import Path

before, after, d_before, d_after = map(Path, sys.argv[1:5])
source = before.read_text()
docker = d_before.read_text()
required = ('LIFTORBIT_GEO_INDEX_V1', 'LIFTORBIT_GA4_BASIC_V1', 'LIFTORBIT_UNEED_FOOTER_V2',
            'LIFTORBIT_EDITORIAL_AUTOPUBLISH_V1', 'ppUneedBadge', 'ppGa4Settings')
if not all(x in source for x in required) or 'LIFTORBIT_PUBLIC_SITE_SHELL_V1' in source:
    raise SystemExit('Landing contract changed or shell already present; no patch applied.')
pattern = r'return\s+(?:await\s+)?ppGa4Landing\(req,\s*await\s+ppUneedPublicFooter\(req,\s*ppUneedResponse\)\);'
match = list(re.finditer(pattern, source))
if len(match) != 1:
    raise SystemExit('Cannot uniquely identify existing landing response wrapper.')
start,end=match[0].span()
replacement=('return loPublicSiteShell(req, await ppGa4Landing(req,await ppUneedPublicFooter(req,ppUneedResponse)),'
             'publicPaths,ppUneedBadge,ppGa4Settings);')
source = source[:start]+replacement+source[end:]
fetch = 'async fetch(req){\n  loEditorial.refresh();\n  loIndustryAuto.refresh();'
if source.count(fetch)!=1 or 'COPY editor.mjs ./' in docker:
    raise SystemExit('Website request preflight hooks changed; nothing modified.')
source=source.replace(fetch,fetch+'\n  await loRefreshPublicSite();\n  loApplyPublicRoutes({memory,publicPaths,policies,contentHashes,csp});',1)
if docker.count('COPY assets ./assets')!=1:
    raise SystemExit('Expected existing landing build pattern.')
docker=docker.replace('COPY assets ./assets','COPY assets ./assets\nCOPY editor.mjs ./',1)
helper=Path(__file__).with_name('shell.js').read_text()
imports='import { refreshPublicSite as loRefreshPublicSite,applyPublicRoutes as loApplyPublicRoutes,publicSite as loCurrentPublicSite,escape as loPublicEscape } from "./editor.mjs";\n'
after.write_text(imports+helper+'\n'+source)
d_after.write_text(docker)
