"""Contrôle mobile du site assemblé, réseau simulé et solde nul."""
from pathlib import Path
from shutil import which
from subprocess import run
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
run(['node','workers/plus/prepare-migration-preview.mjs','--production'], cwd=root, check=True)
site = root / 'workers/plus/.account-production-assets'

def local(route):
    url = urlparse(route.request.url)
    path = site / url.path.lstrip('/')
    if url.hostname == 'example.test' and path.is_file():
        return route.fulfill(path=path)
    if url.path == '/plus/trip/available':
        def station(name, total, minutes):
            return dict(id=name, address=name, price=total/40, total=total, minutes=minutes, km=1, lat=43, lon=5)
        cheap, direct, middle = station('Loin',65,20), station('Direct',69,0), station('Proche',67,3)
        result = dict(verified=3, choices=[dict(station=s) for s in [cheap,cheap,direct]], otherStations=[middle])
        return route.fulfill(json={'credits':0,'plus':{'active':False},'result':result},
                             headers={'Access-Control-Allow-Origin':'*'})
    if url.path.startswith('/plus/'):
        return route.fulfill(json={'credits':0,'plus':{'active':False},'results':[],'radar':{'expires':None}},
                             headers={'Access-Control-Allow-Origin':'*'})
    route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    for country in ('france','espagne','italie'):
        errors = []
        page = browser.new_page(**pw.devices['Pixel 7'])
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', local)
        page.add_init_script("localStorage.setItem('cr_guest_credits_token','fixture')")
        page.goto(f'https://example.test/{country}/index.html')
        assert page.evaluate('window.CR_FREE_ACCESS')
        assert not page.locator('#crHeaderCredits:visible,#crRadarCost:visible,#crRadarNote:visible,.cr-local-credit-note:visible,#page-credits,[data-plus-billing]').count()
        for saving, wins in [(4,False),(5,False),(6,True)]:
            assert page.evaluate('saving => crCompareTrip({total:70-saving,minutes:20},{total:70,minutes:0}) < 0',saving) == wins
        if country == 'france':
            assert page.evaluate('radarCanSearch()')
            assert page.evaluate("crPlusAccess.askCredit({credits:0,plus:{active:false}},1)")
            page.locator('.cr-menu-shortcuts button').evaluate('el=>el.click()')
            assert page.locator('[data-plus-code-toggle]').is_visible()
            page.evaluate('''async () => {
                showPage('trajet');
                window.radarVehicleConfig=()=>({liters:40,consumption:6});
                await crRunCreditTrip({origin:{lat:43,lon:5},destination:{lat:44,lon:5},fuel:'E10'},crTripRun);
            }''')
            assert page.locator('.cr-trip-compare-card h4').all_text_contents() == ['Proche','Direct','Loin'], page.locator('#trajetResult').text_content()
            assert 'de moins' in page.locator('.cr-trip-compare-card').last.text_content()
        else:
            assert page.evaluate('crInternationalBalance.canSearch()')
        assert not errors, errors
        print(country, 'OK')
        page.close()
    browser.close()
