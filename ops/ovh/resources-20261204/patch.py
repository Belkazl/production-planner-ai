#!/usr/bin/env python3
"""Add editorial content to the existing public landing; never overwrite existing guides."""
from pathlib import Path
from datetime import date
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse
import base64, hashlib, json, re, sys

directory=Path(sys.argv[1]); data=Path(sys.argv[2]); published=sys.argv[3]
date.fromisoformat(published)
growth=directory/'growth.mjs'; server=directory/'server.ts'
g=growth.read_text(encoding='utf-8'); s=server.read_text(encoding='utf-8')
marker='/* LIFTORBIT_EDITORIAL_20261204_V1 */'
if marker in g or marker in s:
    raise SystemExit('Editorial release already installed or incomplete; no duplicate changes.')
def one(text,old,new):
    if text.count(old)!=1:
        raise SystemExit('Expected unique landing anchor: '+old[:90])
    return text.replace(old,new,1)
a=json.loads(data.read_text())
assert len(a)==5
photos=json.loads(data.with_name('photos.json').read_text(encoding='utf-8'))
assert len(photos)==10
photo_names=set()
by_article={}
for photo in photos:
    slug=photo['slug']
    assert re.fullmatch(r'[a-z0-9-]+',slug) and slug not in photo_names
    photo_names.add(slug)
    assert photo['role'] in ('cover','inline')
    assert photo['licenseUrl']=={'CC0 1.0':'https://creativecommons.org/publicdomain/zero/1.0/','CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/'}[photo['license']]
    assert urlparse(photo['source']).scheme=='https' and urlparse(photo['source']).netloc=='commons.wikimedia.org' and urlparse(photo['source']).path.startswith('/wiki/File:')
    assert (photo['width'],photo['height'])==((1440,810) if photo['role']=='cover' else (1120,630))
    assert photo['author'] and photo['alt'] and photo['caption']
    group=by_article.setdefault(photo['article'],{})
    assert photo['role'] not in group
    group[photo['role']]=photo
assert set(by_article)=={article['path'] for article in a}
assert all(set(group)=={'cover','inline'} for group in by_article.values())
def photo_path(photo):
    return '/assets/resources/'+photo['slug']+'.webp'
def photo_figure(photo):
    path=photo_path(photo)
    loading='fetchpriority="high"' if photo['role']=='cover' else 'loading="lazy" decoding="async"'
    credit='<a href="'+escape(photo['source'],quote=True)+'" rel="noopener">'+escape(photo['author'])+' / Wikimedia Commons</a> · <a href="'+escape(photo['licenseUrl'],quote=True)+'" rel="noopener">'+escape(photo['license'])+'</a> · Cropped and resized.'
    return '<figure class="lo-editorial-figure" style="margin:32px 0"><img src="'+path+'" alt="'+escape(photo['alt'],quote=True)+'" width="'+str(photo['width'])+'" height="'+str(photo['height'])+'" '+loading+' style="width:100%;height:auto;display:block;border-radius:12px"><figcaption class="lo-small">'+escape(photo['caption'])+'<br>'+credit+'</figcaption></figure>'
screens_before={
    '/guides/production-scheduling-small-manufacturers/':'Build the sequence and validate it',
    '/guides/how-to-create-production-schedule/':'Try a different sequence',
    '/guides/free-production-planning-excel-template/':'Enter one row per operation or batch',
    '/guides/ai-production-scheduling/':'Evaluate proposed improvements against a fixed baseline',
    '/guides/reduce-machine-idle-time/':'Use scheduling metrics together',
}
names=set(); titles=set()
images={'starter-overview','starter-schedule','starter-orders','starter-equipment'}
class SafeBody(HTMLParser):
    allowed={'h2','p','a','div','table','thead','tbody','tr','th','td','strong','ol','ul','li','aside'}
    classes={'lo-note','lo-small','lo-table-wrap','lo-button'}
    def handle_starttag(self,tag,attrs):
        assert tag in self.allowed, f'Unexpected tag {tag}'
        for k,v in attrs:
            if k=='class': assert v in self.classes
            elif k=='href':
                assert tag=='a' and (re.fullmatch(r'/[a-zA-Z0-9._/-]+',v) or v in ('https://developers.google.com/optimization/scheduling/job_shop','https://learn.microsoft.com/en-us/dynamics365/supply-chain/master-planning/planning-optimization/finite-capacity'))
                assert not v.startswith('//') and '..' not in v
            elif k=='rel': assert tag=='a' and v=='noopener'
            elif k=='download': assert tag=='a' and v is None
            else: raise ValueError(f'Unexpected attribute {k}')
    def handle_endtag(self,tag): assert tag in self.allowed
    def handle_comment(self,data): raise ValueError('Comments not allowed')
    def handle_decl(self,decl): raise ValueError('Declaration not allowed')
for article in a:
    path=article['path']; title=article['title']
    assert re.fullmatch(r'/guides/[a-z0-9-]+/',path) and path not in names and path not in g
    assert title not in titles and 15<=len(title)<=100 and 40<=len(article['description'])<=190
    assert article['image'] in images
    for field in ('tag','title','description','lead','imageAlt','imageCaption'):
        assert isinstance(article[field],str) and '<' not in article[field]
    SafeBody().feed(article['body'])
    names.add(path);titles.add(title)
    img='/assets/tour/'+article['image']+'.png'
    screenshot='<figure style="margin:32px 0"><a href="'+img+'"><img src="'+img+'" alt="'+escape(article['imageAlt'],quote=True)+'" width="1440" height="1000" loading="lazy" decoding="async" style="width:100%;height:auto;display:block;border:1px solid #dfe7e4;border-radius:12px"></a><figcaption class="lo-small">'+escape(article['imageCaption'])+'</figcaption></figure>'
    cover=by_article[path]['cover']; inline=by_article[path]['inline']
    article['type']='Article';article['published']=published;article['imagePath']=photo_path(cover)
    article['imageAlt']=cover['alt']
    article['body']=one(article['body'],'<h2>'+screens_before[path]+'</h2>',screenshot+'<h2>'+screens_before[path]+'</h2>')
    article['body']=one(article['body'],'<h2>'+inline['before']+'</h2>',photo_figure(inline)+'<h2>'+inline['before']+'</h2>')
    article['body']=photo_figure(cover)+article['body']
    article['body']+='<p class="lo-small">Editorial note: AI-assisted drafting; examples are synthetic and calculations have been checked. Photographs and product screenshots are not AI-generated.</p>'
    assert '/assets/tour/' in article['body'] and article['body'].count('.webp"')==2
# The published resource list remains the single source of navigation, sitemap and llms entries.
serialized=json.dumps(a,ensure_ascii=True).replace('</script','<\\/script')
g=one(g,"const hub={path:'/resources/',",marker+'\nconst loEditorialPages='+serialized+';\npages.unshift(...loEditorialPages);\nconst hub={path:\'/resources/\',')
g=one(g,'Free manufacturing planning resources: machine capacity calculator, changeover examples, spreadsheet planning checklist and a ceramic workshop scheduling guide.','Free production scheduling guides, Excel template, worked examples, machine capacity calculator, changeover and idle-time planning resources.')
g=one(g,'<span class="lo-kicker">${p.tag}</span><h2>${esc(p.title)}</h2>', '''${p.imagePath?'<img src="'+p.imagePath+'" alt="'+esc(p.imageAlt)+'" width="1440" height="810" loading="lazy" decoding="async" style="width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;display:block;border-radius:10px;margin-bottom:16px">':''}<span class="lo-kicker">${p.tag}</span><h2>${esc(p.title)}</h2>'''.replace('\\$','$'))
g=one(g,'datePublished:DATE,dateModified:DATE,author:', 'datePublished:p.published||DATE,dateModified:p.published||DATE,...(p.imagePath?{image:ORIGIN+p.imagePath}:{}),author:')
g=one(g,'<meta name="twitter:card" content="summary">','${p.imagePath?\'<meta property="og:image" content="\'+ORIGIN+p.imagePath+\'"><meta property="og:image:alt" content="\'+esc(p.imageAlt)+\'"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="\'+ORIGIN+p.imagePath+\'">\':\'<meta name="twitter:card" content="summary">\'}'.replace('\\$','$'))
g=one(g,'By LiftOrbit &middot; Updated 16 October 2026','By LiftOrbit &middot; ${p.published?\'Published <time datetime="\'+p.published+\'">\'+new Date(p.published+\'T12:00:00Z\').toLocaleDateString(\'en-GB\',{day:\'numeric\',month:\'long\',year:\'numeric\',timeZone:\'UTC\'})+\'</time>\':\'Updated 16 October 2026\'}'.replace('\\$','$'))
g=one(g,'<lastmod>${DATE}</lastmod></url>','<lastmod>${p.published||DATE}</lastmod></url>'.replace('\\$','$'))
# Extend already-authorized same-origin resource routes. The existing geo gate remains authoritative.
assert 'LIFTORBIT_GEO_INDEX_V1' in s and 'LIFTORBIT_GA4_BASIC_V1' in s
photo_routes='\n'.join('ROUTES.set('+json.dumps(photo_path(photo))+',{file:'+json.dumps(photo_path(photo)[1:])+',type:"image/webp"});' for photo in photos)
s=one(s,'const loadText=path=>',marker+"\nROUTES.set('/assets/resources/production-planning-template.xlsx',{file:'assets/resources/production-planning-template.xlsx',type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});\n"+photo_routes+"\nconst loadText=path=>")
# Analytics on resources, without loading Google before consent or loosening the locked-page gate.
s=one(s,'new URL(req.url).pathname!=="/"||!response.ok','!publicPaths.has(new URL(req.url).pathname)||!response.ok')
anchor='}).on(".site-footer .footer-bottom",{element(el){footer++;if(footer===1)el.append(ppGa4Settings,{html:true});}}).transform('
s=one(s,anchor,'}).on(".site-footer .footer-bottom",{element(el){footer++;if(footer===1)el.append(ppGa4Settings,{html:true});}}).on(".lo-footer .lo-wrap",{element(el){footer++;if(footer===1)el.append(ppGa4Settings,{html:true});}}).transform(')
match=re.search(r'^const ppGa4Markup = (".*");$',s,re.M)
assert match
markup=json.loads(match[1])
markup=one(markup,'page_title:"LiftOrbit"','page_title:document.title||"LiftOrbit"')
script=re.search(r'<script id="lo-ga4-script">([\s\S]+?)</script>',markup)[1]
s=one(s,match[0],'const ppGa4Markup = '+json.dumps(markup,ensure_ascii=True)+';')
digest=base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
s,n=re.subn(r'^const ppGa4Hash = ".*";$',lambda _: 'const ppGa4Hash = '+json.dumps("'sha256-"+digest+"'")+';',s,count=1,flags=re.M)
assert n==1
assert all(x in s for x in ('LIFTORBIT_GEO_INDEX_V1','LIFTORBIT_GA4_BASIC_V1','G-4907YG5CNY','publicPaths.has(new URL(req.url).pathname)'))
growth.write_text(g,encoding='utf-8');server.write_text(s,encoding='utf-8')
print('LIFTORBIT_EDITORIAL_PATCH_PASS')
