#!/usr/bin/env python3
"""Run as the existing unprivileged CI account. Publish only one data file."""
import fcntl, hashlib, json, os, re, stat, sys, tempfile, time
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler
from urllib.error import HTTPError

STORE=Path('/opt/liftorbit/editorial/publish')
LIMIT=32*1024*1024
BASE='http://127.0.0.1:18080'
STATIC={'/guides/production-scheduling-small-manufacturers/','/guides/how-to-create-production-schedule/','/guides/free-production-planning-excel-template/','/guides/ai-production-scheduling/','/guides/reduce-machine-idle-time/'}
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
def get(path,country='US'):
    req=Request(BASE+path,headers={'X-LiftOrbit-Country':country,'Accept-Encoding':'identity'})
    try:
        with opener.open(req,timeout=10) as r:
            return r.status,r.headers,r.read(1048577)
    except HTTPError as e:return e.code,e.headers,e.read(1048577)
def hub(rev):
    code,headers,body=get('/resources/')
    assert code==200 and 'noindex' not in headers.get('X-Robots-Tag','')
    assert ('name="liftorbit-editorial-revision" content="'+rev+'"').encode() in body,'expected editorial revision not active'
    assert b'id="lo-ga4-script"' in body and b'this is a private preview' not in body.lower()
    return body
def wait_hub(rev):
    last=None
    for _ in range(8):
        try:return hub(rev)
        except Exception as e:last=e;time.sleep(1)
    raise RuntimeError('landing did not activate expected editorial revision') from last
def check(raw,old=None):
    rev=sha(raw); h=wait_hub(rev)
    obj=json.loads(raw);old_obj=json.loads(old) if old else {'articles':[]}
    code,headers,xml=get('/sitemap.xml')
    assert code==200 and not headers.get('X-Robots-Tag'),'sitemap unavailable'
    for a in obj['articles']:
        path=a['path'];p=path.encode()
        assert ('href="'+path+'"').encode() in h,'hub link missing'
        assert xml.count(('<loc>https://liftorbit.app'+path+'</loc>').encode())==1,'sitemap missing or duplicate article'
        code,headers,page=get(path)
        assert code==200 and not headers.get('X-Robots-Tag'),'article unavailable'
        assert ('name="liftorbit-editorial-revision" content="'+rev+'"').encode() in page,'article revision mismatch'
        assert ('rel="canonical" href="https://liftorbit.app'+path+'"').encode() in page,'canonical missing'
        assert b'id="lo-ga4-script"' in page and b'Wikimedia Commons' in page,'consent or attribution missing'
        assert not re.search(rb'<script\b[^>]*\bsrc=["\x27]https://www\.googletagmanager\.com',page,re.I),'unconditional tracking'
        code,headers,locked=get(path,'SI')
        assert code==200 and 'noindex' in headers.get('X-Robots-Tag','') and b'this is a private preview' in locked.lower() and b'G-4907YG5CNY' not in locked,'geographic gate changed'
    for a in obj['assets']:
        path='/assets/resources/editorial/'+a['id']+'.webp'
        code,headers,data=get(path)
        assert code==200 and 'image/webp' in headers.get('Content-Type','') and sha(data)==a['id'],'photo verification failed'
    active={a['path'] for a in obj['articles']}
    for a in old_obj['articles']:
        p=a['path']
        if p not in active and p not in STATIC:
            assert ('<loc>https://liftorbit.app'+p+'</loc>').encode() not in xml
            assert get(p)[0]==404,'removed article remains published'
    for p in STATIC:
        assert ('href="'+p+'"').encode() in h and get(p)[0]==200,'original guide missing'
    for p in ('/','/resources/'):
        code,headers,locked=get(p,'SI')
        assert code==200 and 'noindex' in headers.get('X-Robots-Tag','') and b'this is a private preview' in locked.lower(),'existing gate changed'
    code,_,home=get('/')
    assert code==200 and b'data-liftorbit-uneed="1"' in home and b'data-liftorbit-apprater="1"' in home,'homepage regression'
    print('LIFTORBIT_EDITORIAL_LIVE_VERIFIED '+rev,flush=True)
def main():
    if len(sys.argv)!=3:raise SystemExit('expected run identifier and snapshot SHA256')
    run,want=sys.argv[1:]
    assert re.fullmatch(r'[0-9]+-[0-9]+',run) and re.fullmatch(r'[a-f0-9]{64}',want)
    assert os.geteuid()!=0,'must not be root'
    assert STORE.is_dir() and not STORE.is_symlink() and STORE.resolve()==STORE and STORE.stat().st_uid==os.geteuid(),'content-only directory not installed or wrong owner'
    parent=STORE.parent
    assert parent.stat().st_uid==0 and not os.access(parent,os.W_OK),'unsafe parent permissions'
    incoming=STORE/('incoming-'+run+'.json')
    current=STORE/'current.json';previous=STORE/'previous.json'
    lock=os.open(STORE/'.publish.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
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
            check(raw,old)
        except BaseException:
            atomic(current,old)
            wait_hub(sha(old))
            print('LIFTORBIT_EDITORIAL_ROLLBACK_VERIFIED',flush=True)
            raise
        print('LIFTORBIT_EDITORIAL_PUBLISHED_WITHOUT_ROOT_OR_RESTART',flush=True)
    finally:
        try:incoming.unlink(missing_ok=True)
        finally:os.close(lock)
if __name__=='__main__':main()
