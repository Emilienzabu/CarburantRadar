from datetime import datetime, timezone
from os import environ
from pathlib import Path
from re import compile as pattern
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


ORIGIN = 'http://localhost:8765'
ASSETS = Path('workers/plus/.preprod-assets')
SCREENSHOTS = environ.get('PLUS_SCREENSHOTS_DIR')
FILES = {'/france/': 'text/html', '/france/ui.css': 'text/css', '/france/plus.css': 'text/css',
         '/france/ui.js': 'text/javascript', '/france/plus.js': 'text/javascript',
         '/france/swipe.js': 'text/javascript', '/france/swipe.css': 'text/css',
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
        elif url.netloc == 'unpkg.com' and url.path.startswith('/leaflet@1.9.4/dist/'):
            route.continue_()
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


def expect_tab(page, name):
    expect(page.locator('#page-' + name)).to_have_class(pattern(r'\bactive\b'))
    expect(page.locator('#nav-' + name)).to_have_attribute('aria-current', 'page')
    assert page.locator('.nav-btn.active').count() == 1


def touch_drag(cdp, x, y, dx, dy=0, while_dragging=None):
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for step in range(1, 7):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove',
            'touchPoints': [{'x': x + dx * step / 6, 'y': y + dy * step / 6}]})
    if while_dragging:
        while_dragging()
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


def touch_pinch(cdp, x, y):
    for step in range(7):
        spread = 24 + step * 7
        cdp.send('Input.dispatchTouchEvent', {
            'type': 'touchMove' if step else 'touchStart',
            'touchPoints': [{'id': 1, 'x': x - spread, 'y': y}, {'id': 2, 'x': x + spread, 'y': y}],
        })
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


def check_swipes(context, page, backend, detailed=False):
    cdp = context.new_cdp_session(page)
    width = page.viewport_size['width']
    distance = min(190, width // 2)
    brand = page.locator('.cr-header-brand').bounding_box()
    x = brand['x'] + brand['width'] / 2
    y = brand['y'] + brand['height'] / 2
    searches = len(backend.searches)
    requests = []

    def monitor(request):
        url = urlparse(request.url)
        if url.path.startswith(('/plus/analysis', '/plus/trip', '/plus/radar')) or 'opendatasoft.com' in url.netloc:
            requests.append(request.url)

    page.on('request', monitor)
    def swipe(delta, **kwargs):
        touch_drag(cdp, x, y, max(18 - x, min(delta, width - x - 18)), **kwargs)

    expect_tab(page, 'radar')
    if detailed:
        # Un flick court démarré sur Rechercher ne doit pas activer le bouton.
        search = page.locator('#locBtn')
        search.scroll_into_view_if_needed()
        box = search.bounding_box()
        touch_drag(cdp, box['x'] + box['width'] / 2, box['y'] + box['height'] / 2, -66)
        expect_tab(page, 'trajet')
        expect(page.locator('#page-trajet')).to_have_class(pattern('cr-swipe-arrived'))
        assert page.locator('#page-trajet').evaluate('(el) => getComputedStyle(el).animationName') == 'none'
        page.locator('#nav-radar').tap()
        expect_tab(page, 'radar')
        assert len(backend.searches) == searches
        page.evaluate("document.querySelector('#content').style.minHeight='1050px'; scrollTo(0,160);")
        assert page.evaluate('scrollY') == 160
        station = page.locator('#content .card .name').first
        box = station.bounding_box()
        touch_drag(cdp, box['x'] + box['width'] / 2, box['y'] + box['height'] / 2, -105,
                   while_dragging=lambda: expect(page.locator('#page-trajet')).to_have_class(pattern('cr-swipe-preview')))
    else:
        swipe(-distance, while_dragging=lambda: expect(page.locator('#page-trajet')).to_have_class(pattern('cr-swipe-preview')))
    expect_tab(page, 'trajet')
    page.locator('#trajetDest').fill('Lyon')
    if detailed:
        box = page.locator('#trajetDest').bounding_box()
        touch_drag(cdp, 75, box['y'] + box['height'] / 2, distance)
        expect_tab(page, 'trajet')
        slider = page.locator('#crFillRange2')
        slider.scroll_into_view_if_needed()
        assert slider.evaluate('(el) => getComputedStyle(el).touchAction') == 'auto'
        previous = slider.input_value()
        box = slider.bounding_box()
        page.touchscreen.tap(box['x'] + box['width'] * 0.25, box['y'] + box['height'] / 2)
        expect(slider).not_to_have_value(previous)
        expect_tab(page, 'trajet')
        dropdown = page.locator('#crVehicleBar2').get_by_role('combobox')
        dropdown.tap()
        swipe(-distance)
        expect_tab(page, 'trajet')
        expect(dropdown).to_have_attribute('aria-expanded', 'false')
        page.get_by_role('button', name='Menu', exact=True).click()
        swipe(-distance)
        expect_tab(page, 'trajet')
        page.locator('#crV07Close').click()
        page.get_by_role('button', name='Comprendre le pourcentage à acheter').click()
        swipe(-distance)
        expect_tab(page, 'trajet')
        page.get_by_role('button', name='Compris').click()

    swipe(-distance)
    expect_tab(page, 'analyse')
    page.evaluate("""() => {
        analyseOpenId = 'ZONE';
        renderAnalyseListe();
        afficherResultatZone(['2026-11-20','2026-11-21','2026-11-22','2026-11-23','2026-11-24'], [1.61,1.68,1.65,1.7,1.63], 7);
        window.testGraph = document.getElementById('analyseGraph');
    }""")
    if detailed:
        graph = page.locator('#analyseGraph')
        graph.scroll_into_view_if_needed()
        box = graph.bounding_box()
        assert graph.evaluate('(el) => getComputedStyle(el).touchAction') == 'auto'
        touch_pinch(cdp, box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        expect(page.locator('#analyseGraphContainer').get_by_role('button', name='Zoom')).to_be_visible()
        touch_drag(cdp, 70, box['y'] + box['height'] / 2, distance)
        expect_tab(page, 'analyse')
    swipe(-distance)
    expect_tab(page, 'analyse')
    expect(page.locator('html')).not_to_have_class(pattern('cr-swipe-active'))
    swipe(distance)
    expect_tab(page, 'trajet')
    expect(page.locator('#trajetDest')).to_have_value('Lyon')
    swipe(-distance)
    expect_tab(page, 'analyse')
    assert page.evaluate("window.testGraph === document.getElementById('analyseGraph')")
    swipe(distance)
    expect_tab(page, 'trajet')
    swipe(distance)
    expect_tab(page, 'radar')
    if detailed:
        assert page.evaluate('scrollY') == 160
    swipe(distance)
    expect_tab(page, 'map')
    if detailed:
        page.wait_for_function("() => typeof window.map?.getCenter === 'function'", timeout=12000)
        center = page.evaluate('map.getCenter()')
        touch_drag(cdp, width * 0.64, 170, -distance)
        page.wait_for_function('(lon) => Math.abs(map.getCenter().lng - lon) > 0.01', arg=center['lng'])
        expect_tab(page, 'map')
        zoom = page.evaluate('map.getZoom()')
        touch_pinch(cdp, width / 2, 260)
        page.wait_for_function('(zoom) => map.getZoom() > zoom', arg=zoom)
        expect_tab(page, 'map')
    swipe(-distance)
    expect_tab(page, 'radar')
    expect(page.locator('#crRadarSessionTimer')).to_be_visible()
    expect(page.locator('#content .card')).to_have_count(2)
    expect(page.locator('#crHeaderCreditCount')).to_have_text(str(backend.credits))
    if detailed:
        page.evaluate("""() => {
            const bar = document.querySelector('#rg');
            bar.style.width = '150px';
            for (const item of bar.children) item.style.flex = '0 0 74px';
        }""")
        radii = page.locator('#rg')
        radii.scroll_into_view_if_needed()
        box = radii.bounding_box()
        touch_drag(cdp, box['x'] + 118, box['y'] + box['height'] / 2, -76)
        page.wait_for_function("document.getElementById('rg').scrollLeft > 0")
        expect_tab(page, 'radar')
        page.evaluate("scrollTo(0,160)")
        touch_drag(cdp, 80, 450, 15, -130)
        page.wait_for_function('scrollY > 160')
        expect_tab(page, 'radar')
    assert not requests and len(backend.searches) == searches
    page.remove_listener('request', monitor)
    cdp.detach()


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
    check_swipes(context, page, backend, detailed=True)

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
        'smartphone-paysage': pw.devices['Pixel 7 landscape'],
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
        if name == 'pc':
            current.mouse.move(600, 30)
            current.mouse.down()
            current.mouse.move(300, 30, steps=8)
            current.mouse.up()
            expect_tab(current, 'radar')
            current.locator('#nav-trajet').click()
            expect_tab(current, 'trajet')
        else:
            check_swipes(ctx, current, fixture)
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
    print('Radar et navigation : sessions, crédits, gestes en portrait/paysage et clics sur PC vérifiés.')
