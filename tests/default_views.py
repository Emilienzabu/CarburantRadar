"""Vérifie les choix initiaux sur mobile, toutes requêtes interceptées."""
from pathlib import Path
from shutil import which
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
import sys
sys.path.insert(0,str(root / 'generator'))
from app_patches import patch_text

def local(route):
    url = urlparse(route.request.url)
    path = root / url.path.lstrip('/')
    if url.hostname == 'example.test' and path.is_file() and path.suffix in ('.js','.css','.html','.mjs'):
        if path.name == 'index.html' and path.parent.name in ('italie','espagne'):
            html, status = patch_text(path.parent.name,path.read_text())
            assert html, status
            return route.fulfill(body=html,content_type='text/html')
        return route.fulfill(path=path)
    return route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    page = browser.new_page(**pw.devices['Pixel 7'])
    page.route('**/*',local)
    page.goto('https://example.test/admin/index.html')
    assert page.evaluate('range') == '7'
    page.evaluate("document.querySelector('[data-range=\"30\"]').click()")
    assert page.evaluate('range') == '30'
    page.reload()
    assert page.evaluate('range') == '7'
    for country in ('france', 'espagne', 'italie'):
        page.goto(f'https://example.test/{country}/index.html')
        buttons = page.locator('.cr-radar-modes button')
        assert buttons.count() == 2
        assert buttons.first.get_attribute('data-mode') == 'cheap'
        assert buttons.first.get_attribute('aria-pressed') == 'true'
        page.evaluate("""() => {
          const rows = [1,2].map(i=>({id:String(i),adresse:'Station '+i,prix:2-i*.2,
            duree:180+30*i,distRoute:1000*i,distRetour:1000*i,lat:43,lon:5}));
          window.render = () => window.crRadarRender(rows,'test','Gazole');
          window.st = rows;
          window.render();
        }""")
        assert page.locator('#content h3').first.text_content() == 'Station 2'
        assert page.evaluate('crRadarRecommended(st[1]) && !crRadarRecommended(st[0])')
        buttons.last.evaluate('b=>b.click()')
        assert page.locator('#content h3').first.text_content() == 'Station 1'
        assert page.evaluate('crRadarRecommended(st[0]) && !crRadarRecommended(st[1])')
        page.evaluate('() => { window.st[1].duree = window.st[0].duree; window.render(); }')
        assert page.locator('#content h3').first.text_content() == 'Station 2'
        buttons.first.evaluate('b=>b.click()')
        page.evaluate('() => { window.st[1].distRetour = 200000; window.render(); }')
        assert page.locator('#content h3').first.text_content() == 'Station 1'
        buttons.last.evaluate('b=>b.click()')
        page.evaluate('() => { window.st[1].duree = -1; window.render(); }')
        assert page.locator('#content h3').first.text_content() == 'Station 1'
        assert '1/2' in page.locator('.cr-radar-partial').text_content()
        buttons.first.evaluate('b=>b.click()')
        page.evaluate('() => { window.st[1].distRetour = null; window.render(); }')
        assert '1/2' in page.locator('.cr-radar-partial').text_content()
        page.evaluate('() => { window.st[0].distRetour = null; window.render(); }')
        assert page.locator('#content h3').first.text_content() == 'Station 2'
        assert page.locator('#content h3').count() == 2
        assert page.evaluate('!st.some(crRadarRecommended)')
        assert not page.locator('#crRadarCompare').count()
        assert 'litr' in page.locator('.cr-radar-partial').text_content()
        buttons.first.evaluate('b=>b.click()')
        page.evaluate('''() => {
          Object.assign(window.st[1], {duree:240,distRoute:15000,distRetour:15000});
          window.st[0].distRetour=1000;
          document.querySelector('.cr-radar-filter').showModal();
        }''')
        slider = page.locator('#crRadarFillInput')
        for pct, expected in [(5,'Station 1'), (90,'Station 2'), (5,'Station 1')]:
            slider.evaluate("(s,v)=>{s.value=v;s.dispatchEvent(new Event('input',{bubbles:true}))}",pct)
            assert page.locator('.cr-radar-preview strong').text_content() == expected, country
            assert ' L ' in slider.get_attribute('aria-valuetext')
            assert page.locator('#content h3').first.text_content() == expected
        page.evaluate("document.querySelector('.cr-radar-filter').close()")
        buttons.last.evaluate('b=>b.click()')
        page.reload()
        assert buttons.last.get_attribute('aria-pressed') == 'true'
    browser.close()

# Fermer entièrement Chromium puis reprendre le même profil sur disque.
from tempfile import TemporaryDirectory
with sync_playwright() as pw, TemporaryDirectory() as profile:
    for first in (True, False):
        context = pw.chromium.launch_persistent_context(profile, executable_path=which('chromium'),
            **{k:v for k,v in pw.devices['Pixel 7'].items() if k != 'default_browser_type'})
        context.route('**/*',local)
        page = context.pages[0]
        page.add_init_script("window.CR_PLUS_PREVIEW=true")
        for country in ('france','espagne','italie'):
            page.goto(f'https://example.test/{country}/index.html')
            if first:
                page.evaluate("""() => {
                  const vehicles=['one','two'].map((id,i)=>({id,nom:id,reservoir:50+i*10,conso:6,type:i?'sp95':'diesel'}));
                  crApplyServer(vehicles,'one');
                  crSetActive('two');
                  document.querySelector('[data-mode=fast]').click();
                  document.querySelector('[data-radar-source=address]').click();
                  const slider=document.querySelector('#crRadarFillInput');
                  slider.value=40;
                  slider.dispatchEvent(new Event('input',{bubbles:true}));
                  document.querySelector('#rg [data-k="20"]').click();
                }""")
            else:
                assert page.locator('#crVehSel').input_value() == 'two', country
                assert page.evaluate('crGetDefaultId()') == 'one'
                assert page.evaluate('ra') == 20
                assert page.evaluate('fu') == {'france':'SP95','espagne':'Gasolina95','italie':'benzina'}[country]
                assert page.locator('#crRadarFillInput').input_value() == '40'
                assert '24 L' in page.locator('.cr-radar-litres').text_content()
                assert page.locator('[data-mode=fast]').first.get_attribute('aria-pressed') == 'true'
                assert page.locator('[data-radar-source=address]').get_attribute('aria-pressed') == 'true', country
                page.evaluate('''() => {
                    window.getReps = () => [{name:'Test',lat:43,lon:5}];
                    document.getElementById('locBtn').click();
                }''')
                assert page.locator('.cr-radar-filter').evaluate('d=>d.open'), country
                assert page.evaluate('document.activeElement.id') == 'crRadarAddressInput'
                assert page.locator('.cr-radar-saved button').text_content() == 'Test'
                if country == 'france':
                    page.evaluate('''() => {
                      window.radarCanSearch=()=>true;
                      window.locate=()=>{window.gpsCalls++};
                      window.gpsCalls=0;
                      document.querySelector('[data-radar-source=address]').click();
                    }''')
                    assert page.evaluate('gpsCalls') == 0
                    page.locator('[data-radar-source=gps]').evaluate('b=>b.click()')
                    assert page.evaluate('gpsCalls') == 1
                    page.evaluate('''async () => {
                      window.crCreditIdentity={current:()=> 'test'};
                      window.crPlusAccess={request:async()=>({results:[]})};
                      radarGpsPosition={lat:43,lon:5};
                      radarQuery={fuel:fu};
                      st=[{id:1,prix:1.75}];
                      await load(true);
                    }''')
                    assert page.evaluate('st.length===0 && radarQuery===null')
                page.keyboard.press('Escape')
                assert not page.locator('.cr-radar-filter').evaluate('d=>d.open')
                page.evaluate('''() => {
                  window.st=[{id:1,prix:1.75}];
                  document.getElementById('content').textContent='Old price';
                  crSetActive('one');
                }''')
                assert page.evaluate('st.length') == 0, country
                assert 'Old price' not in page.locator('#content').text_content()
                page.evaluate("crSetActive('two')")
                result = page.evaluate("""async () => {
                  const pending=[];
                  const request=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}));
                  window.crInternationalBalance={radar:request,showError:()=>false};
                  window.crPlusAccess={request};
                  window.crCreditIdentity={current:()=> 'test'};
                  window.radarSource='gps';
                  window.radarGpsPosition={lat:43,lon:5};
                  window.la=43; window.lo=5;
                  window.fetchOSRM=async()=>{};
                  const station=id=>({id,adresse:id,geom:{lat:43,lon:5},horaires_automate_24_24:'Oui',[PK[fu]]:1.75});
                  let pins=['old'];
                  window.updateMapMarkers=()=>{pins=st.map(s=>s.id)};
                  const slow=load(true);
                  const fast=load(true);
                  pending[1].resolve({results:[station('new')]});
                  await fast;
                  pending[0].resolve({results:[station('old')]});
                  await slow;
                  const latest=[...pins];
                  const empty=load(true);
                  const loading=[...pins];
                  pending[2].resolve({results:[]});
                  await empty;
                  const cleared=st.length===0&&pins.length===0;
                  const failed=load(true);
                  pending[3].reject(Error('offline'));
                  await failed;
                  return [latest,loading,cleared,st.length,pins.length,!!document.querySelector('#content .spinner')];
                }""")
                assert result == [['new'],[],True,0,0,False], (country,result)
        if not first:
            page.evaluate("crApplyServer(crGetVehicles().slice(0,1),'one')")
            page.reload()
            assert page.evaluate("crActiveVehicle().reservoir") == 50
        context.close()
