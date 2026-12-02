#!/usr/bin/env python3
"""Patch the standalone LiftOrbit landing and its Caddy vhost, not the planner.
Keep the existing preview password, cookie and rate-limit implementation.
Country is trusted only when Caddy receives traffic from a Cloudflare network.
Unknown country and direct-origin access are password protected.
"""
import argparse
import ipaddress
import pathlib
import re

def once(source, old, new):
    if source.count(old) != 1:
        raise ValueError("Unexpected source anchor; refusing to modify: " + old[:100])
    return source.replace(old, new, 1)

def landing(source):
    source = once(source, 'async function previewGate(req,u){', '''// LIFTORBIT_GEO_INDEX_V1: this header is overwritten by the trusted edge.
function publicCountry(req){
 const country=(req.headers.get("x-liftorbit-country")||"").trim().toUpperCase();
 return /^[A-Z]{2}$/.test(country)&&country!=="SI"&&country!=="XX"&&country!=="ZZ";
}
const publicMetadata=path=>["/robots.txt","/sitemap.xml","/llms.txt","/65dead239d02c66083c4a583bb7b69c432fb9582.txt"].includes(path);
async function previewGate(req,u){''')
    source = once(source, ' if(path==="/robots.txt")return new Response("User-agent: *\\nDisallow: /\\n",{headers:{...PREVIEW_NO_STORE,"content-type":"text/plain"}});\n if(path==="/sitemap.xml"||path==="/llms.txt")return new Response(null,{status:404,headers:PREVIEW_NO_STORE});', ' if(publicMetadata(path))return null;')
    source = once(source, ' const allowed=(req.headers.get("cookie")||"").split(";").some(v=>v.trim()===PREVIEW_COOKIE+"="+PREVIEW_TOKEN);', ' if(publicCountry(req))return null;\n const allowed=(req.headers.get("cookie")||"").split(";").some(v=>v.trim()===PREVIEW_COOKIE+"="+PREVIEW_TOKEN);')
    source = once(source, "const base={...HEADERS,'x-robots-tag':'noindex, nofollow, noarchive','cache-control':'private, no-store',", "const base={...HEADERS,...(publicCountry(req)||publicMetadata(path)?{}:{'x-robots-tag':'noindex, nofollow, noarchive'}),'cache-control':'private, no-store',")
    source = once(source, 'const allowedOrigins=new Set(["https://liftorbit.app","https://prodplan-landing-v1-production.up.railway.app"]);', 'const allowedOrigins=new Set(["https://liftorbit.app"]);')
    return source

def edge(source, ranges):
    cidrs = [str(ipaddress.ip_network(line.strip(), strict=True)) for line in ranges.splitlines() if line.strip()]
    if len(cidrs)<10 or not any(":" in x for x in cidrs) or not any("." in x for x in cidrs):
        raise ValueError("Expected complete Cloudflare IPv4 and IPv6 ranges")
    anchor = re.compile(r'^([ \t]*)reverse_proxy 127\.0\.0\.1:18080 \{$', re.M)
    matches = list(anchor.finditer(source))
    if len(matches) != 1 or "LIFTORBIT_GEO_INDEX_V1" in source:
        raise ValueError("Unexpected Caddy landing proxy anchor")
    m = matches[0]
    indent = m.group(1)
    # Apply only inside the existing landing vhost. The remote_ip matcher uses
    # the connection peer, never untrusted forwarded client address headers.
    prefix = [
        '# LIFTORBIT_GEO_INDEX_V1',
        '@liftorbitCloudflare remote_ip ' + ' '.join(cidrs),
        '@liftorbitNotCloudflare not remote_ip ' + ' '.join(cidrs),
        'vars @liftorbitNotCloudflare liftorbit_country XX',
        'vars @liftorbitCloudflare liftorbit_country {http.request.header.CF-IPCountry}',
        'reverse_proxy 127.0.0.1:18080 {',
        '  header_up X-LiftOrbit-Country {vars.liftorbit_country}',
    ]
    return source[:m.start()] + '\n'.join(indent+x for x in prefix) + source[m.end():]

if __name__ == "__main__":
    p=argparse.ArgumentParser()
    p.add_argument("component", choices=["landing","edge"])
    p.add_argument("source",type=pathlib.Path)
    p.add_argument("output",type=pathlib.Path)
    p.add_argument("--cloudflare-ranges",type=pathlib.Path)
    a=p.parse_args()
    src=a.source.read_text()
    out=landing(src) if a.component=="landing" else edge(src,a.cloudflare_ranges.read_text())
    a.output.write_text(out)
