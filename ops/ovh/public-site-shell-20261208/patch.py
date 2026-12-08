#!/usr/bin/env python3
"""Add the presentation wrapper after the existing access and analytics hooks."""
import re
import sys
from pathlib import Path

before, after = map(Path, sys.argv[1:3])
source = before.read_text()
required = ('LIFTORBIT_GEO_INDEX_V1', 'LIFTORBIT_GA4_BASIC_V1', 'LIFTORBIT_UNEED_FOOTER_V2',
            'LIFTORBIT_EDITORIAL_AUTOPUBLISH_V1', 'ppUneedBadge', 'ppGa4Settings')
if not all(x in source for x in required) or 'LIFTORBIT_PUBLIC_SITE_SHELL_V1' in source:
    raise SystemExit('Landing contract changed or shell already present; no patch applied.')
pattern = r'return\s+(?:await\s+)?ppGa4Landing\(req,\s*await\s+ppUneedPublicFooter\(req,\s*ppUneedResponse\)\);'
match = list(re.finditer(pattern, source))
if len(match) != 1:
    raise SystemExit('Cannot uniquely identify existing landing response wrapper.')
start, end = match[0].span()
replacement = ('return loPublicSiteShell(req, await ppGa4Landing(req,await ppUneedPublicFooter(req,ppUneedResponse)),'
               'publicPaths,ppUneedBadge,ppGa4Settings);')
helper = Path(__file__).with_name('shell.js').read_text()
after.write_text(helper + '\n' + source[:start] + replacement + source[end:])
