#!/usr/bin/env python3
"""Download only documented Creative Commons photographs and create web-ready crops.
No image synthesis, AI retouching, proprietary stock previews or hotlinks."""
from pathlib import Path
from urllib.parse import quote, urlparse
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from io import BytesIO
import hashlib, json, re, sys, time
from PIL import Image, ImageOps, ImageDraw, ImageFont

root=Path(sys.argv[1])
manifest=json.loads((root/'photos.json').read_text(encoding='utf-8'))
assert len(manifest)==10
output=root/'photos'
output.mkdir(exist_ok=True)
assert not output.is_symlink()
names=set()
Image.MAX_IMAGE_PIXELS=80000000
headers={'User-Agent':'LiftOrbitEditorialAssets/1.0 (https://liftorbit.app; manager@liftorbit.app)','Accept':'image/jpeg,image/*;q=0.9'}
license_urls={'CC0 1.0':'https://creativecommons.org/publicdomain/zero/1.0/','CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/'}
def read_photo(url):
    with urlopen(Request(url,headers=headers),timeout=30) as r:
        assert urlparse(r.geturl()).hostname=='upload.wikimedia.org'
        assert r.headers.get_content_type() in ('image/jpeg','image/png','image/webp')
        payload=r.read(32*1024*1024+1)
        assert len(payload)<=32*1024*1024
    with Image.open(BytesIO(payload)) as im:
        im.load()
        assert im.width>=900 and im.height>=500
        return ImageOps.exif_transpose(im).convert('RGB')

for row in manifest:
    slug=row['slug']
    assert re.fullmatch(r'[a-z0-9-]+',slug) and slug not in names
    names.add(slug)
    assert row['licenseUrl']==license_urls[row['license']]
    assert row['author'] and row['source'].startswith('https://commons.wikimedia.org/wiki/File:')
    name=row['file'].replace(' ','_')
    assert '/' not in name and name.lower().endswith('.jpg')
    h=hashlib.md5(name.encode('utf-8')).hexdigest()
    prefix='https://upload.wikimedia.org/wikipedia/commons/'
    encoded=quote(name,safe='')
    urls=[prefix+f'{h[0]}/{h[:2]}/{encoded}',prefix+f'thumb/{h[0]}/{h[:2]}/{encoded}/1280px-{encoded}']
    error=None
    for url in urls:
        try:
            photo=read_photo(url)
            break
        except (HTTPError,URLError,TimeoutError,OSError,AssertionError) as e:
            error=e
            if isinstance(e,HTTPError) and e.code==429:
                raise RuntimeError('Wikimedia rate limit: stop rather than bypass it') from e
            time.sleep(2)
    else:
        raise RuntimeError(f'Cannot retrieve verified photograph {slug}: {error}')
    dims=(row['width'],row['height'])
    assert dims in ((1440,810),(1120,630))
    crop=ImageOps.fit(photo,dims,method=Image.Resampling.LANCZOS)
    path=output/(slug+'.webp')
    crop.save(path,'WEBP',quality=82,method=6)
    if path.stat().st_size>420000:
        crop.save(path,'WEBP',quality=75,method=6)
    assert path.stat().st_size<=500000
    with Image.open(path) as check:
        check.load()
        assert check.size==dims and check.format=='WEBP'
    print(f'{slug}: {dims[0]}x{dims[1]} | {path.stat().st_size//1024} KiB | {row["license"]}')
    time.sleep(0.7)

# Keep the separate photograph licenses, authors, sources and crop notices with the release.
lines=['# Photograph credits','', 'These are documentary photographs, cropped and resized by LiftOrbit. No AI generation or retouching. Each derivative photograph retains the license specified below; the article text and software are separate works.','']
for row in manifest:
    lines += [f'- **{row["slug"]}.webp** — {row["author"]}. [{row["file"]}]({row["source"]}). [{row["license"]}]({row["licenseUrl"]}). Cropped and resized.', '']
(root/'PHOTO-CREDITS.md').write_text('\n'.join(lines),encoding='utf-8')
assert set(x.stem for x in output.glob('*.webp'))==names
# Contact sheet for editorial review, not a production asset.
sheet=Image.new('RGB',(960,5*300),'#ffffff')
draw=ImageDraw.Draw(sheet)
font=ImageFont.load_default(size=17)
for i,row in enumerate(manifest):
    x=16+(i%2)*480; y=16+(i//2)*300
    im=Image.open(output/(row['slug']+'.webp')).convert('RGB')
    im.thumbnail((448,252))
    sheet.paste(im,(x,y))
    draw.text((x,y+258),row['slug']+' / '+row['role'],font=font,fill='#153042')
sheet.save('/tmp/liftorbit-photo-review.jpg','JPEG',quality=88)
print('LIFTORBIT_PHOTOGRAPHS_PASS')
