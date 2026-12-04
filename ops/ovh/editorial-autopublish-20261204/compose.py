#!/usr/bin/env python3
"""Insert one read-only data mount, and prove no other effective Compose change."""
import json,re,sys
from pathlib import Path
SOURCE='/opt/liftorbit/editorial/publish'
TARGET='/run/liftorbit-editorial'
if sys.argv[1]=='patch':
    src=Path(sys.argv[2]).read_text()
    assert SOURCE not in src and TARGET not in src
    lines=src.splitlines(keepends=True)
    matches=[i for i,l in enumerate(lines) if re.fullmatch(r'  landing:\s*',l)]
    assert len(matches)==1,'unexpected landing service indentation'
    start=matches[0]
    end=next((i for i in range(start+1,len(lines)) if re.match(r'^ {0,2}\S',lines[i]) and not lines[i].lstrip().startswith('#')),len(lines))
    section=lines[start+1:end]
    assert any(re.match(r'^    build:',l) for l in section),'expected landing build configuration'
    assert not any(re.match(r'^    volumes:',l) for l in section),'landing already has volumes; inspect before modifying'
    lines[start+1:start+1]=[
      '    volumes:\n','      - type: bind\n','        source: '+SOURCE+'\n','        target: '+TARGET+'\n','        read_only: true\n','        bind:\n','          create_host_path: false\n']
    Path(sys.argv[3]).write_text(''.join(lines))
else:
    a,b=(json.loads(Path(x).read_text()) for x in sys.argv[2:4])
    service=b['services']['landing']
    volumes=service.pop('volumes')
    assert len(volumes)==1
    v=volumes[0]
    assert v['type']=='bind' and v['source']==SOURCE and v['target']==TARGET and v.get('read_only') is True
    # Compose normalizes the explicit YAML false to an omitted field on some
    # versions. The installer has already created and checked the exact host
    # directory, and the patch explicitly sets create_host_path: false.
    # Reject an explicit true, any non-boolean value, or an unexpected bind.
    bind=v.get('bind',{})
    assert isinstance(bind,dict) and bind.get('create_host_path',False) is False
    assert a==b,'effective Compose configuration changed outside the approved landing mount'
    print('LIFTORBIT_EDITORIAL_COMPOSE_DIFF_PASS')
