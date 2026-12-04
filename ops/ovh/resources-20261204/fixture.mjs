import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {readFileSync} from "node:fs";
const fixture=process.argv[2];
const data=JSON.parse(readFileSync(process.argv[3],"utf8"));
const photos=JSON.parse(readFileSync(new URL("./photos.json",pathToFileURL(process.argv[3]).href),"utf8"));
const {pages,growthRoutes,enhanceSitemap,enhanceLlms}=await import(pathToFileURL(fixture+"/growth.mjs").href);
for(const a of data){
 const found=pages.filter(x=>x.path===a.path);assert.equal(found.length,1);
 const cover=photos.find(x=>x.article===a.path&&x.role==="cover");
 const inline=photos.find(x=>x.article===a.path&&x.role==="inline");
 const r=growthRoutes.get(a.path);assert(r.body.includes('<h1>'+a.title+'</h1>')||r.body.includes(a.title.replaceAll('&','&amp;')));
 assert(r.body.includes('rel="canonical" href="https://liftorbit.app'+a.path+'"'));
 assert(r.body.includes('property="og:image"'));
 assert(r.body.includes('/assets/tour/'+a.image+'.png'));
 for(const photo of [cover,inline]){
  assert(r.body.includes('src="/assets/resources/'+photo.slug+'.webp"'));
  assert(r.body.includes(photo.licenseUrl));
  assert(r.body.includes(photo.source));
  assert(r.body.includes(photo.author));
 }
 assert.equal((r.body.match(/<figure\b/g)||[]).length,3);
 const json=JSON.parse(r.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
 const entity=json["@graph"].find(x=>x["@type"]==="Article");assert.equal(entity.datePublished,"2026-12-04");
 assert.equal(entity.image,"https://liftorbit.app/assets/resources/"+cover.slug+".webp");
 assert(growthRoutes.get("/resources/").body.includes('src="/assets/resources/'+cover.slug+'.webp"'));
 assert(growthRoutes.get("/resources/").body.includes('href="'+a.path+'"'));
 const sitemap=enhanceSitemap('<urlset></urlset>');
 assert(sitemap.includes('<loc>https://liftorbit.app'+a.path+'</loc><lastmod>2026-12-04</lastmod>'));
 assert(enhanceLlms("").includes(a.path));
}
for(const p of ["/production-capacity-planning/","/changeover-planning/","/guides/production-scheduling-in-excel/","/guides/ceramics-production-planning/","/tools/production-capacity-calculator/"])assert(growthRoutes.has(p));
const s=readFileSync(fixture+"/server.ts","utf8");
assert(s.includes("LIFTORBIT_GEO_INDEX_V1")&&s.includes("LIFTORBIT_GA4_BASIC_V1")&&s.includes("LIFTORBIT_EDITORIAL_20261204_V1"));
assert(s.includes("!publicPaths.has(new URL(req.url).pathname)"));
assert(s.includes("page_title:document.title"));
assert(s.includes(".lo-footer .lo-wrap"));
for(const photo of photos)assert(s.includes('ROUTES.set("/assets/resources/'+photo.slug+'.webp"'));
console.log("LIFTORBIT_EDITORIAL_FIXTURE_PASS");
