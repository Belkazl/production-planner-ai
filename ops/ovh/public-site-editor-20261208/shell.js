/* LIFTORBIT_PUBLIC_SITE_SHELL_V1 */
const loShellCalc = "/tools/production-capacity-calculator/";
const loShellLinks = [
  ["Platform", "/#platform"],
  ["Industries", "/industries/"],
  ["Resources", "/resources/"],
  ["Calculator", loShellCalc],
];
const loShellCSS = `
[data-lo-site]{--lo-shell-ink:#142b36;--lo-shell-muted:#526873;--lo-shell-lime:#d8f99a;--lo-shell-line:#e0e8e4;color:var(--lo-shell-ink);font:500 14px/1.45 system-ui,sans-serif;box-sizing:border-box;margin:0;padding:0;text-align:left;width:100%}
[data-lo-site] *{box-sizing:border-box}
[data-lo-site] a{color:inherit;text-decoration:none}
[data-lo-site] a:hover{text-decoration:underline;text-underline-offset:.2em}
[data-lo-site] :focus-visible{outline:2px solid #275c31;outline-offset:3px}
[data-lo-site="header"]{position:relative;inset:auto;z-index:auto;background:#fff;border-bottom:1px solid var(--lo-shell-line)}
[data-lo-site="footer"]{background:#f5f7f6;border-top:1px solid var(--lo-shell-line)}
[data-lo-site] .los-bound{width:min(1200px,100%);margin:0 auto;padding-inline:clamp(16px,4vw,36px)}
[data-lo-site] .los-head{min-height:72px;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:clamp(12px,3vw,34px);padding-block:10px}
[data-lo-site] .los-logo{display:inline-flex;align-items:center;gap:9px;font-size:21px;font-weight:800;letter-spacing:-.04em;width:max-content;max-width:100%}
[data-lo-site] .los-logo img{display:block;width:32px;height:32px}
[data-lo-site] .los-nav{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;column-gap:clamp(12px,2.4vw,28px);row-gap:0;margin:0;padding:0}
[data-lo-site] .los-nav a{display:flex;align-items:center;min-height:40px}
[data-lo-site] .los-nav a[aria-current]{font-weight:760;text-decoration:underline;text-underline-offset:.25em}
[data-lo-site] .los-cta{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:8px 14px;border:1px solid #b8d778;background:var(--lo-shell-lime);border-radius:8px;color:#162c20;font-size:14px;font-weight:750;white-space:nowrap}
[data-lo-site] .los-foot{display:grid;grid-template-columns:minmax(210px,1.3fr) repeat(3,minmax(110px,1fr));gap:26px;padding-block:42px 32px}
[data-lo-site] .los-foot p{color:var(--lo-shell-muted);font:400 14px/1.55 system-ui,sans-serif;margin:12px 0 0}
[data-lo-site] .los-foot strong{display:block;font-weight:750;margin:0 0 9px}
[data-lo-site] .los-column a{display:block;width:fit-content;padding:4px 0}
[data-lo-site] .los-badges img{max-width:100%}
[data-lo-site] .los-bottom{border-top:1px solid var(--lo-shell-line);padding-block:14px 18px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 20px;color:var(--lo-shell-muted);font-size:13px}
[data-lo-site] #lo-ga4-settings{padding:0 0 0 0!important;text-align:left}
[data-lo-home-links]{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 20px;margin:0;padding:14px 16px;background:#f5f7f6;color:#142b36;border-bottom:1px solid #e0e8e4;font:600 13px/1.5 system-ui,sans-serif}
[data-lo-home-links] a{color:inherit;text-decoration:underline;text-underline-offset:.2em}
@media(max-width:680px){
 [data-lo-site] .los-head{grid-template-columns:1fr auto;gap:2px 10px;padding-block:9px 5px}
 [data-lo-site] .los-cta{grid-column:2;grid-row:1}
 [data-lo-site] .los-nav{grid-column:1/-1;grid-row:2;justify-content:flex-start;column-gap:clamp(9px,4vw,23px)}
 [data-lo-site] .los-nav a{min-height:40px;font-size:13px}
 [data-lo-site] .los-foot{grid-template-columns:1fr 1fr;gap:24px;padding-top:28px}
 [data-lo-site] .los-brand-group{grid-column:1/-1}
}
`;
const loShellLogo = '<a class="los-logo" href="/" aria-label="LiftOrbit home"><img src="/favicon.svg" width="32" height="32" alt="">LiftOrbit</a>';
const loShellAnchor = ([label, href], active=false) => '<a href="'+href+'"'+(active?' aria-current="location"':'')+'>'+label+'</a>';
function loShellHeader(path,links) {
  const section = path.startsWith("/industries/") ? "/industries/" :
    path === loShellCalc ? loShellCalc : (path.startsWith("/guides/") || path === "/resources/" ||
      ["/production-capacity-planning/", "/changeover-planning/"].includes(path)) ? "/resources/" : "";
  return '<header data-lo-site="header" id="top"><div class="los-bound los-head">'+loShellLogo+
    '<nav class="los-nav" aria-label="Main navigation">'+links.map(x=>loShellAnchor([loPublicEscape(x[0]),loPublicEscape(x[1])],x[1]===section)).join("")+
    '</nav><a class="los-cta" href="/go/planner?from='+encodeURIComponent(path)+'">Open planner</a></div></header>';
}
function loShellFooter(badges, settings,links) {
  return '<footer data-lo-site="footer"><div class="los-bound los-foot"><div class="los-brand-group">'+loShellLogo+
    '<p>Production planning, made clear.<br>For teams that make things.</p><div class="los-badges">'+badges+'</div></div>'+
    '<nav class="los-column" aria-label="Explore"><strong>Explore</strong>'+links.map(x=>loShellAnchor([loPublicEscape(x[0]),loPublicEscape(x[1])])).join("")+'</nav>'+
    '<div class="los-column"><strong>LiftOrbit</strong><a href="/demo/">View demo</a><a href="/partners/">For partners</a><a href="mailto:manager@liftorbit.app">Contact</a></div>'+
    '<div class="los-column"><strong>Privacy</strong><a href="/product-status/">Access &amp; data</a>'+settings+'<a href="https://policies.google.com/technologies/partner-sites">How Google uses data</a></div></div>'+
    '<div class="los-bound los-bottom"><span>© '+new Date().getUTCFullYear()+' LiftOrbit</span><a href="#top">Back to top ↑</a></div></footer>';
}
function loShellCSP(csp,css) {
  if(!csp)return null;
  const rules=csp.split(";").map(r=>r.trim().split(/\s+/)).filter(r=>r[0]);
  const allow=(key,values,inherit=true)=>{
    let rule=rules.find(r=>r[0]===key);
    if(!rule){
      if(!inherit)return;
      const fallback=rules.find(r=>r[0]==="default-src");
      if(!fallback)return;
      rules.push(rule=[key,...fallback.slice(1)]);
    }
    if(rule.includes("'none'"))return false;
    for(const v of values)if(!rule.includes(v))rule.push(v);
    return true;
  };
  const hash="'sha256-"+new Bun.CryptoHasher("sha256").update(css).digest("base64")+"'";
  const styleRule=rules.some(r=>r[0]==="style-src-elem")?"style-src-elem":"style-src";
  const effectiveStyle=rules.find(r=>r[0]===styleRule) || rules.find(r=>r[0]==="style-src") || rules.find(r=>r[0]==="default-src");
  const inlineOK=effectiveStyle?.includes("'unsafe-inline'") && !effectiveStyle.some(x=>x.startsWith("'sha")||x.startsWith("'nonce-"));
  if((!inlineOK && !allow(styleRule,[hash])) || !allow("img-src",["https://www.uneed.best","https://apprater.net"]))return null;
  return rules.map(r=>r.join(" ")).join("; ");
}
function loShellHomeLinks(html) {
  const items=[["Benefits","benefits"],["Results","results"],["Features","features"],["Use cases","use-cases"],["Access",/\bid=["']access["']/i.test(html)?"access":"pricing"],["FAQ","faq"]];
  const links=items.filter(([,id])=>new RegExp('\\bid=["\']'+id+'["\']','i').test(html)).map(([label,id])=>loShellAnchor([label,"#"+id]));
  return links.length?'<nav data-lo-home-links aria-label="On this page">'+links.join("")+'</nav>':"";
}
async function loPublicSiteShell(req,response,paths,badges,settings) {
  const path=new URL(req.url).pathname;
  if(req.method!=="GET" || response.status!==200 || !paths.has(path) || path.startsWith("/embed/") ||
    !response.headers.get("content-type")?.toLowerCase().startsWith("text/html"))return response;
  const html=await response.text();
  const headers=new Headers(response.headers);
  const original=()=>new Response(html,{status:response.status,statusText:response.statusText,headers});
  // Only existing public-page responses with a complete page chrome qualify.
  // Never process the access-code page or modify the route / preview decision.
  if(/<title>[^<]*private preview/i.test(html)||/action=["']\/_preview\/unlock/i.test(html)||
     html.includes('data-lo-site="header"'))return original();
  if(!badges.includes('data-liftorbit-uneed="1"') || !badges.includes('data-liftorbit-apprater="1"'))return original();
  const site=loCurrentPublicSite();
  const links=site.nav||loShellLinks;
  const css=loShellCSS+site.css;
  const page=site.pages.get(path);
  const csp=loShellCSP(headers.get("content-security-policy"),css);
  if(!csp)return original();
  const hasSettings=html.includes('id="lo-ga4-settings"')&&html.includes('id="lo-ga4-script"');
  const footer=loShellFooter(badges,hasSettings?settings:'<a href="/#lo-ga4-settings">Cookie settings</a>',links);
  let heads=0,headersSeen=0,footers=0,mains=0;
  const modified=await new HTMLRewriter()
    .on("head",{element(el){heads++;el.append('<style id="liftorbit-public-shell">'+css+'</style><meta name="liftorbit-public-editor-revision" content="'+site.rev+'">',{html:true});}})
    .on("body > .announcement",{element(el){if(path==="/")el.remove();}})
    .on("body > header",{element(el){headersSeen++;el.replace(loShellHeader(path,links)+(path==="/"?loShellHomeLinks(html):""),{html:true});}})
    .on("body > main",{element(el){mains++;if(page)el.setInnerContent(page.main,{html:true});}})
    .on("head > title",{element(el){if(page)el.setInnerContent(page.title);}})
    .on("head > meta",{element(el){
      if(!page)return;
      const name=(el.getAttribute("name")||el.getAttribute("property")||"").toLowerCase();
      if(["og:title","twitter:title"].includes(name))el.setAttribute("content",page.title);
      if(["description","og:description","twitter:description"].includes(name))el.setAttribute("content",page.description);
    }})
    .on("body > footer",{element(el){footers++;el.replace(footer,{html:true});}})
    .transform(new Response(html,{headers:{"content-type":"text/html; charset=utf-8"}})).text();
  if(heads!==1||headersSeen!==1||footers!==1||mains!==1)return original();
  for(const key of ["content-length","content-encoding","etag"])headers.delete(key);
  headers.set("content-security-policy",csp);
  return new Response(modified,{status:response.status,statusText:response.statusText,headers});
}
