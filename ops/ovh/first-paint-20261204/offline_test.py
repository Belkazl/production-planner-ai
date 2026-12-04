from pathlib import Path
from playwright.sync_api import sync_playwright
import json
import os
root = Path(__file__).parent
fixture = (root/'fixture.html').read_text()
with_create = (root/'fixture-with-create.html').read_text()
failure = (root/'failure.html').read_text()
assert failure != fixture
monitor = '''window.__qa={hidden:0,first:null};function sample(){const body=document.body,top=document.querySelector('.top'),side=document.querySelector('.side');if(body&&top&&side){if(getComputedStyle(body).opacity==='0'){window.__qa.hidden++}else{window.__qa.first={phase:window.__PP_FIRST_PAINT_V1__?.phase,lang:document.documentElement.lang,label:document.getElementById('nav')?.textContent,style:getComputedStyle(side).backgroundColor,kpis:document.querySelectorAll('.kpi').length,topVisibility:getComputedStyle(top).visibility};return}}requestAnimationFrame(sample)}requestAnimationFrame(sample);'''
# No network or navigation: render only the synthetic HTML on a blank page.
# Storage values are supplied by fixture doubles, not real account data.
def render_html(raw, local, session, mode):
    stub = 'Object.defineProperty(window,"localStorage",{value:{getItem:()=>'+json.dumps(local)+'}});Object.defineProperty(window,"sessionStorage",{value:{getItem:()=>'+json.dumps(session)+'}});'
    return raw.replace('<head>', '<head><script>'+stub+monitor+'</script>',1).replace('new URLSearchParams(location.search)', 'new URLSearchParams('+json.dumps(mode)+')')
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('PP_CHROMIUM_EXECUTABLE') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for local,session,lang,mode,has_create in [(None,None,'en','projects=1',False),('ru',None,'ru','',False),('en',None,'en','',False),('ru','en','en','',False),(None,None,'en','projects=1',True),('en',None,'en','',True)]:
        page=browser.new_page(viewport={'width':1440,'height':900})
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_content(render_html(with_create if has_create else fixture,local,session,mode),wait_until='load')
        assert page.locator('#pmCreate').count() == int(has_create)
        assert page.locator('#projectManagerJsV2').count() == 1
        page.wait_for_function("window.__PP_FIRST_PAINT_V1__?.phase === 'ready'",timeout=5000)
        page.wait_for_function('window.__qa.first!==null',timeout=2000)
        q=page.evaluate('window.__qa');f=q['first']
        assert q['hidden']>0,q
        assert f['phase']=='ready' and f['lang']==lang and f['style']=='rgb(249, 249, 249)',q
        assert f['label']==('Planning' if lang=='en' else '\u041f\u043b\u0430\u043d\u0438\u0440\u043e\u0432\u0430\u043d\u0438\u0435'),q
        if not mode: assert f['kpis']==5,q
        assert page.locator('html').get_attribute('data-pp-first-paint') is None
        assert page.evaluate('window.__PP_FIRST_PAINT_V1__.checks.projects') is True
        assert not errors,errors
        print('OFFLINE_FIRST_VISIBLE_FRAME_PASS',json.dumps({'lang':lang,'mode':mode,'has_create':has_create,'frames':q},ensure_ascii=False))
        page.close()
    page=browser.new_page()
    page.set_content(render_html(failure,None,None,'broken=1'),wait_until='load')
    page.wait_for_function("window.__PP_FIRST_PAINT_V1__?.phase==='failed'",timeout=5000)
    assert page.locator('#ppFirstPaintRecovery').is_visible()
    assert page.locator('#ppFirstPaintRecovery button').inner_text()=='Reload'
    assert page.locator('.top').evaluate('(e)=>getComputedStyle(e).visibility')=='hidden'
    print('OFFLINE_RECOVERY_WITHOUT_LEGACY_FLASH_PASS')
    browser.close()
