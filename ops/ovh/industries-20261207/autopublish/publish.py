#!/usr/bin/env python3
"""Run as the existing unprivileged CI account. Publish only one Industries data file."""
import base64, fcntl, hashlib, json, os, re, stat, sys, tempfile, time
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler
from urllib.error import HTTPError

STORE=Path('/opt/liftorbit/editorial/publish')
LIMIT=18*1024*1024
BASE='http://127.0.0.1:18080'
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*a,**kw): return None
opener=build_opener(ProxyHandler({}),NoRedirect())
def sha(b):return hashlib.sha256(b).hexdigest()
def read_regular(p):
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        assert stat.S_ISREG(s.st_mode) and 0<s.st_size<=LIMIT,'invalid snapshot file'
        with os.fdopen(fd,'rb',closefd=False) as f:raw=f.read(s.st_size+1)
        assert len(raw)==s.st_size,'snapshot changed during read'
        end=os.fstat(fd)
        assert (s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)==(end.st_ino,end.st_size,end.st_mtime_ns,end.st_ctime_ns)
        return raw
    finally:os.close(fd)
def atomic(path,data):
    fd,p=tempfile.mkstemp(prefix='.next-',dir=STORE)
    try:
        with os.fdopen(fd,'wb') as f:
            os.fchmod(f.fileno(),0o644);f.write(data);f.flush();os.fsync(f.fileno())
        os.replace(p,path)
        d=os.open(STORE,os.O_DIRECTORY|os.O_RDONLY);os.fsync(d);os.close(d)
    finally:
        if os.path.exists(p):os.unlink(p)
def get(path,country='US',read_limit=2097153):
    req=Request(BASE+path,headers={'X-LiftOrbit-Country':country,'Accept-Encoding':'identity'})
    try:
        with opener.open(req,timeout=10) as r:
            return r.status,r.headers,r.read(read_limit)
    except HTTPError as e:return e.code,e.headers,e.read(read_limit)
HUB='/industries/'
ORIGIN='https://liftorbit.app'
TOKEN='name="liftorbit-industries-revision" content="'
def hub(rev):
    c,h,b=get(HUB)
    assert c==200 and 'noindex' not in h.get('X-Robots-Tag','')
    assert (TOKEN+rev+'"').encode() in b, 'Industries reader did not activate revision'
    assert b'id="lo-ga4-script"' in b
    return b
def wait_hub(rev):
    failure=None
    for _ in range(10):
        try:return hub(rev)
        except Exception as e:failure=e;time.sleep(1)
    raise RuntimeError('Industries revision could not be verified') from failure
def check(raw):
    rev=sha(raw);body=wait_hub(rev);x=json.loads(raw)
    c,h,xml=get('/sitemap.xml')
    assert c==200
    for p in (HUB,HUB+'coffee-roasting/'):
        assert xml.count(('<loc>'+ORIGIN+p+'</loc>').encode())==1
    for o in x['cases']:
        slug=o['slug'];assert re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*',slug)
        p=HUB+slug+'/'
        assert ('href="'+p+'"').encode() in body
        assert xml.count(('<loc>'+ORIGIN+p+'</loc>').encode())==1
        c,h,b=get(p)
        assert c==200 and 'noindex' not in h.get('X-Robots-Tag','') and (TOKEN+rev+'"').encode() in b
        assert b'data-liftorbit-proof="order-gantt"' in b and b'id="lo-ga4-settings"' in b
        if 'walkthrough' in o:
            assert b'<video controls playsinline preload="none"' in b and b'<track kind="captions"' in b
            for role,ext in [('movie','mp4'),('captions','vtt'),('poster','webp')]:
                assert ('/assets/industries/data/'+o['walkthrough'][role]+'.'+ext).encode() in b
            assert "media-src 'self'" in h.get('Content-Security-Policy','')
        c,h,b=get(p,'SI')
        assert c==200 and 'noindex' in h.get('X-Robots-Tag','') and b'this is a private preview' in b.lower()
    for a in x['assets']:
        ref,ext=a['id'],a['type']
        assert re.fullmatch(r'[a-f0-9]{64}',ref) and ext in ('webp','json','csv','sealed','mp4','vtt')
        c,h,b=get('/assets/industries/data/'+ref+'.'+('webp' if ext=='sealed' else ext),read_limit=5000001 if ext=='mp4' else 2097153)
        if ext in ('mp4','vtt'):
            assert h.get('Content-Type','').startswith('video/mp4' if ext=='mp4' else 'text/vtt')
        needed=base64.b64decode(a['base64'],validate=True)[420:452].hex() if ext=='sealed' else ref
        assert c==200 and sha(b)==needed
    for n,media in [('liftorbit-screenshot.webp','image/webp'),('liftorbit-finish.webp','image/webp'),('manual-plan.csv','text/csv'),('coffee-roastery.prodplan.json','application/json')]:
        c,h,b=get('/assets/industries/coffee-roasting/'+n)
        assert c==200 and h.get('Content-Type','').startswith(media)
    for p in ('/','/resources/'):
        c,h,b=get(p)
        assert c==200 and 'noindex' not in h.get('X-Robots-Tag','') and b'id="lo-ga4-script"' in b
        c,h,b=get(p,'SI')
        assert c==200 and 'noindex' in h.get('X-Robots-Tag','') and b'this is a private preview' in b.lower()
    print('LIFTORBIT_INDUSTRIES_LIVE_SNAPSHOT_VERIFIED '+rev,flush=True)
def main():
    if len(sys.argv)!=3:raise SystemExit('expected run identifier and snapshot SHA256')
    run,want=sys.argv[1:]
    assert re.fullmatch(r'[0-9]+-[0-9]+',run) and re.fullmatch(r'[a-f0-9]{64}',want)
    assert os.geteuid()!=0,'must not be root'
    assert STORE.is_dir() and not STORE.is_symlink() and STORE.resolve()==STORE and STORE.stat().st_uid==os.geteuid(),'content-only directory not installed or wrong owner'
    parent=STORE.parent
    assert parent.stat().st_uid==0 and not os.access(parent,os.W_OK),'unsafe parent permissions'
    incoming=STORE/('incoming-industries-'+run+'.json')
    current=STORE/'industries-current.json';previous=STORE/'industries-previous.json'
    lock=os.open(STORE/'.industries-publish.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(lock,fcntl.LOCK_EX)
        raw=read_regular(incoming)
        assert sha(raw)==want,'incoming checksum mismatch'
        old=read_regular(current)
        wait_hub(sha(old))
        if raw==old:
            check(raw)
            return
        atomic(previous,old)
        atomic(current,raw)
        try:
            check(raw)
        except BaseException:
            atomic(current,old)
            wait_hub(sha(old))
            print('LIFTORBIT_INDUSTRIES_ROLLBACK_VERIFIED',flush=True)
            raise
        print('LIFTORBIT_INDUSTRIES_PUBLISHED_WITHOUT_ROOT_OR_RESTART',flush=True)
    finally:
        try:incoming.unlink(missing_ok=True)
        finally:os.close(lock)
if __name__=='__main__':main()
