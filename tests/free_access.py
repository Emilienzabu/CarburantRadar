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
        if country == 'france':
            assert page.evaluate('radarCanSearch()')
            assert page.evaluate("crPlusAccess.askCredit({credits:0,plus:{active:false}},1)")
            page.locator('.cr-menu-shortcuts button').evaluate('el=>el.click()')
            assert page.locator('[data-plus-code-toggle]').is_visible()
        else:
            assert page.evaluate('crInternationalBalance.canSearch()')
        assert not errors, errors
        print(country, 'OK')
        page.close()
    browser.close()
