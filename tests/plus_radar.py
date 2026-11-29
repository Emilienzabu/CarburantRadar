from datetime import datetime, timezone
from os import environ
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


ORIGIN = 'http://localhost:8765'
ASSETS = Path('workers/plus/.preprod-assets')
SCREENSHOTS = environ.get('PLUS_SCREENSHOTS_DIR')
FILES = {'/france/': 'text/html', '/france/ui.css': 'text/css', '/france/plus.css': 'text/css',
         '/france/ui.js': 'text/javascript', '/france/plus.js': 'text/javascript',
         '/france/plus-rewarded.mjs': 'text/javascript', '/manifest.json': 'application/json',
         '/icons/icon-96.png': 'image/png', '/icons/icon-192.png': 'image/png'}


class Radar:
    def __init__(self):
        self.credits = 5
        self.expires = None
        self.now = 1800000000000
        self.plus = False
        self.fail = False
        self.searches = []

    def respond(self, route):
        request = route.request
        url = urlparse(request.url)
        if url.netloc == 'localhost:8765' and url.path in FILES:
            name = url.path.strip('/') + '/index.html' if url.path.endswith('/') else url.path.strip('/')
            route.fulfill(body=(ASSETS / name).read_bytes(), content_type=FILES[url.path])
        elif url.netloc == 'localhost:8765' and url.path in ('/plus/status', '/plus/radar'):
            assert request.headers.get('authorization') == 'Bearer session-fixture'
            if self.expires and self.expires <= self.now:
                self.expires = None
            result = {}
            if url.path == '/plus/radar':
                query = request.post_data_json
                self.searches.append(query)
                if self.fail:
                    route.fulfill(status=503, json={'error': 'radar_unavailable'})
                    return
                if not self.plus and not self.expires:
                    if not query['activate'] or self.credits == 0:
                        route.fulfill(status=409, json={'error': 'credits_insufficient' if query['activate'] else 'radar_activation_required'})
                        return
                    self.credits -= 1
                    self.expires = self.now + 600000
                field = query['params']['fuel'].lower() + '_prix'
                result['results'] = [
                    {'id': '94160001', 'adresse': '12 rue de Rivoli', 'ville': 'Paris', 'cp': '75001',
                     'geom': {'lat': 48.858, 'lon': 2.35}, field: 1.72, 'horaires_automate_24_24': 'Oui'},
                    {'id': '94160002', 'adresse': '63 boulevard Voltaire', 'ville': 'Paris', 'cp': '75011',
                     'geom': {'lat': 48.859, 'lon': 2.37}, field: 1.69, 'horaires_automate_24_24': 'Oui'},
                ]
            route.fulfill(json={'credits': self.credits, 'serverTime': self.now, 'canClaimToday': True,
                                'plus': {'active': self.plus, 'until': None},
                                'radar': {'expires': self.expires}, **result})
        elif url.netloc == 'localhost:8765' and url.path == '/account':
            route.fulfill(json={'ok': True, 'data': {}})
        elif url.netloc == 'data.geopf.fr' and url.path == '/geocodage/search':
            route.fulfill(headers={'Access-Control-Allow-Origin': '*'}, json={'features': [
                {'geometry': {'coordinates': [2.3522, 48.8566]}, 'properties': {'label': '10 rue de Rivoli, Paris'}},
            ]})
        elif '/table/v1/driving/' in url.path:
            route.fulfill(headers={'Access-Control-Allow-Origin': '*'}, json={'code': 'Ok',
                'distances': [[0, 1300, 800], [1400, 0, 0], [800, 0, 0]],
                'durations': [[0, 80, 60], [80, 0, 0], [60, 0, 0]],
            })
        else:
            route.abort()


def open_radar(browser, device, backend):
    context = browser.new_context(**device, locale='fr-FR', service_workers='block',
                                  geolocation={'latitude': 48.86, 'longitude': 2.36}, permissions=['geolocation'])
    page = context.new_page()
    page.route('**/*', backend.respond)
    page.add_init_script('''
        localStorage.setItem('cr_account_token', 'session-fixture');
        localStorage.setItem('cr_onboarding_vu', 'true');
        localStorage.setItem('cr_tuto_vu', 'true');
        localStorage.setItem('cr_vehicles', JSON.stringify([
            {id: 'main', nom: 'Citadine Diesel', reservoir: 42, conso: 5.3, type: 'diesel'},
            {id: 'secondary', nom: 'Carburant libre', reservoir: 55, conso: 6.5, type: null}
        ]));
        localStorage.setItem('cr_vehicle_default', 'main');
    ''')
    page.clock.install(time=datetime.fromtimestamp(backend.now / 1000, timezone.utc))
    page.goto(ORIGIN + '/france/')
    expect(page.locator('#splash')).to_be_hidden()
    expect(page.locator('#crHeaderCreditCount')).to_have_text(str(backend.credits))
    return context, page


def screenshot(page, name):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    if SCREENSHOTS:
        Path(SCREENSHOTS).mkdir(exist_ok=True, parents=True)
        page.screenshot(path=Path(SCREENSHOTS) / (name + '.png'), animations='disabled')


def locate(page):
    with page.expect_response(lambda res: res.url.endswith('/plus/radar')) as response:
        page.locator('#locBtn').click()
    return response.value


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    backend = Radar()
    android = pw.devices['Pixel 7']
    context, page = open_radar(browser, android, backend)
    expect(page.locator('#crRadarCost')).to_be_visible()
    expect(page.locator('#crRadarSessionOffer')).to_be_visible()
    expect(page.locator('#fg')).to_be_hidden()
    assert page.locator('#crFillRange').evaluate("(el) => getComputedStyle(el).appearance") == 'auto'
    page.locator('#crFillRange').press('ArrowLeft')
    expect(page.locator('#crFillPct')).to_have_text('75 %')
    expect(page.locator('#crFillRange2')).to_have_value('75')
    assert not backend.searches
    screenshot(page, 'radar-avant-activation-android')
    backend.fail = True
    assert locate(page).status == 503
    expect(page.locator('#status')).to_contain_text('indisponible')
    assert backend.credits == 5
    backend.fail = False

    page.locator('#crVehicleBar').get_by_role('combobox', name='Choisir un véhicule').click()
    page.get_by_role('option', name='Carburant libre').click()
    expect(page.locator('#fg')).to_be_visible()
    page.locator('[data-radar-source="address"]').click()
    page.locator('#crRadarAddressInput').fill('10 rue de Rivoli')
    suggestion = page.get_by_role('button', name='10 rue de Rivoli, Paris')
    expect(suggestion).to_be_visible()
    page.locator('#crRadarAddressInput').press('ArrowDown')
    expect(suggestion).to_be_focused()
    suggestion.press('Enter')
    page.locator('#fg [data-f="E10"]').click()
    page.locator('#rg [data-k="10"]').click()
    assert len(backend.searches) == 1
    assert locate(page).ok
    expect(page.locator('#crHeaderCreditCount')).to_have_text('4')
    expect(page.locator('#crRadarCost')).to_be_hidden()
    expect(page.locator('#crRadarSessionTimer')).to_be_visible()
    expect(page.locator('#content .card')).to_have_count(2)
    assert backend.searches[-1] == {'params': {'lat': 48.8566, 'lon': 2.3522, 'radius': 10, 'fuel': 'E10'}, 'activate': True}
    screenshot(page, 'radar-actif-android')

    for selector in ['#fg [data-f="Gazole"]', '#rg [data-k="20"]', '[data-radar-source="gps"]']:
        with page.expect_response(lambda res: res.url.endswith('/plus/radar')) as response:
            page.locator(selector).click()
        assert response.value.ok
    assert backend.searches[-1] == {'params': {'lat': 48.86, 'lon': 2.36, 'radius': 20, 'fuel': 'Gazole'}, 'activate': False}
    assert backend.credits == 4
    page.locator('#nav-trajet').click()
    page.locator('#nav-radar').click()
    expect(page.locator('#crRadarSessionTimer')).to_be_visible()
    expect(page.locator('#content .card')).to_have_count(2)

    second_context, second_page = open_radar(browser, pw.devices['iPhone 13'], backend)
    expect(second_page.locator('#crRadarSessionTimer')).to_be_visible()
    second_page.reload()
    expect(second_page.locator('#crRadarSessionTimer')).to_be_visible()
    assert locate(second_page).ok and backend.credits == 4
    second_context.close()

    backend.now += 600000
    page.clock.fast_forward(600000)
    expect(page.locator('#crRadarCost')).to_be_visible()
    expect(page.locator('#crRadarSessionTimer')).to_be_hidden()
    search_count = len(backend.searches)
    page.locator('#fg [data-f="E85"]').click()
    page.locator('#rg [data-k="50"]').click()
    expect(page.locator('[data-radar-sort]')).to_have_count(0)
    expect(page.locator('#content .card')).to_have_count(2)
    expect(page.locator('#content .card').first.get_by_role('link', name='Y aller')).to_be_visible()
    assert len(backend.searches) == search_count and backend.credits == 4
    screenshot(page, 'radar-expire-resultats-conserves')
    assert locate(page).ok
    expect(page.locator('#crHeaderCreditCount')).to_have_text('3')

    backend.expires = None
    backend.credits = 0
    backend.now += 600000
    page.reload()
    expect(page.locator('#crRadarCost')).to_be_visible()
    assert locate(page).status == 409
    expect(page.get_by_role('button', name='Obtenir des crédits gratuits')).to_be_visible()
    screenshot(page, 'radar-solde-insuffisant')
    page.get_by_role('button', name='Obtenir des crédits gratuits').click()
    expect(page.locator('#page-credits')).to_be_visible()
    context.close()

    viewports = {
        'iphone': pw.devices['iPhone 13'],
        'tablette-portrait': pw.devices['iPad Mini'],
        'tablette-paysage': pw.devices['iPad Mini landscape'],
        'pc': {'viewport': {'width': 1440, 'height': 900}},
    }
    for name, size in viewports.items():
        fixture = Radar()
        ctx, current = open_radar(browser, size, fixture)
        expect(current.locator('#fg')).to_be_hidden()
        assert locate(current).ok
        expect(current.locator('#crRadarSessionTimer')).to_be_visible()
        expect(current.locator('#content .card')).to_have_count(2)
        screenshot(current, 'radar-actif-' + name)
        ctx.close()

    backend.plus = True
    context, page = open_radar(browser, android, backend)
    expect(page.locator('#crRadarCost')).to_be_hidden()
    expect(page.locator('#crRadarSessionTimer')).to_be_hidden()
    assert locate(page).ok
    expect(page.locator('#content .card')).to_have_count(2)
    assert backend.credits == 0
    assert backend.searches[-1]['activate'] is False
    screenshot(page, 'radar-plus-sans-compteur')
    context.close()
    browser.close()
    print('Radar : carburant du véhicule, curseur, GPS, adresse, minuterie, expiration et Plus vérifiés sur cinq formats.')
