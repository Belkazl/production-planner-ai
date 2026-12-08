#!/usr/bin/env python3
"""Website-only snapshot promotion as the existing unprivileged OVH CI identity."""
import fcntl, hashlib, json, os, re, stat, sys, tempfile, time
from pathlib import Path
from urllib.request import urlopen, Request
STORE=Path('/opt/liftorbit/editorial/publish')
LIMIT=12*1024*1024
BASE='http://127.0.0.1:18080'
FILE=STORE/'public-site-current.json'
def sha(b):return hashlib.sha256(b).hexdigest()
def read_regular(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,'rb') as f:
        s=os.fstat(f.fileno())
        assert stat.S_ISREG(s.st_mode) and 0<s.st_size<=LIMIT
        raw=f.read(LIMIT+1)
        end=os.fstat(f.fileno())
        assert len(raw)==s.st_size and s.st_ctime_ns==end.st_ctime_ns and s.st_mtime_ns==end.st_mtime_ns
        return raw
def atomic(path,data):
    if data is None:
        path.unlink(missing_ok=True)
        return
    fd,p=tempfile.mkstemp(prefix='.next-public-site-',dir=STORE)
    try:
        with os.fdopen(fd,'wb') as f:
            os.fchmod(f.fileno(),0o644);f.write(data);f.flush();os.fsync(f.fileno())
        os.replace(p,path)
        d=os.open(STORE,os.O_DIRECTORY|os.O_RDONLY);os.fsync(d);os.close(d)
    finally:
        if os.path.exists(p):os.unlink(p)
def get(path,geo='US'):
    q=Request(BASE+path,headers={'X-LiftOrbit-Country':geo})
    with urlopen(q,timeout=10) as r:
        return r.headers,r.read(LIMIT)
def wait(rev):
    for _ in range(10):
        try:
            h,html=get('/')
            token=('name="liftorbit-public-editor-revision" content="'+rev+'"').encode()
            if token in html and all(x in html for x in (b'<header data-lo-site="header"',b'<footer data-lo-site="footer"',b'data-liftorbit-uneed="1"',b'data-liftorbit-apprater="1"')):
                return
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError('The running landing did not activate this revision')
def check(raw):
    rev=sha(raw);wait(rev);x=json.loads(raw)
    for path in {'/resources/','/industries/',*x['pages']}:
        assert re.fullmatch(r'/(?:[a-z0-9]+(?:-[a-z0-9]+)*/){0,4}',path)
        h,html=get(path)
        assert b'<header data-lo-site="header"' in html and (('content="'+rev+'"').encode()) in html
        assert 'noindex' not in h.get('X-Robots-Tag','')
        h,html=get(path,'SI')
        assert b'this is a private preview' in html.lower() and 'noindex' in h.get('X-Robots-Tag','')
    for f in x['assets']:
        assert re.fullmatch(r'[a-f0-9]{64}\.(webp|png|jpg|woff2)',f)
        assert sha(get('/assets/site/'+f)[1])==f.split('.')[0]
    print('LIFTORBIT_PUBLIC_SITE_LIVE_VERIFIED '+rev,flush=True)
def main():
    run,want=sys.argv[1:]
    assert re.fullmatch(r'[0-9]+-[0-9]+',run) and re.fullmatch(r'[a-f0-9]{64}',want)
    assert os.geteuid()!=0 and STORE.resolve()==STORE and STORE.stat().st_uid==os.geteuid() and not os.access(STORE.parent,os.W_OK)
    incoming=STORE/f'incoming-public-site-{run}.json'
    lock=os.open(STORE/'.public-site-publish.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(lock,fcntl.LOCK_EX)
        raw=read_regular(incoming);assert sha(raw)==want
        old=read_regular(FILE) if FILE.exists() else None
        # A first rollback uses a byte-identical neutral snapshot instead of removing the file;
        # running readers deliberately retain their last valid data if a snapshot disappears.
        neutral=b'{"schema":1,"nav":null,"css":"","pages":{},"assets":{}}\n'
        wait(sha(old) if old else 'base')
        if raw==old:
            check(raw);return
        atomic(STORE/'public-site-previous.json',old or neutral)
        atomic(FILE,raw)
        try:
            check(raw)
        except BaseException:
            prev=old or neutral
            atomic(FILE,prev);wait(sha(prev))
            print('LIFTORBIT_PUBLIC_SITE_ROLLBACK_VERIFIED',flush=True)
            raise
        print('LIFTORBIT_PUBLIC_SITE_PUBLISHED_WITHOUT_ROOT_OR_RESTART',flush=True)
    finally:
        incoming.unlink(missing_ok=True)
        os.close(lock)
if __name__=='__main__':main()
