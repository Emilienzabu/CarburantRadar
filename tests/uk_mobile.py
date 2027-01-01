"""Smoke test on the real UK CSV. Mock location and routing, never send GPS."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect

server = ThreadingHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as runner:
    browser = runner.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 360, "height": 780}, is_mobile=True,
                            has_touch=True, permissions=['geolocation'],
                            geolocation={'latitude': 51.5072, 'longitude': -0.1276})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('https://tile.openstreetmap.org/**', lambda r: r.abort())
    page.route('https://nominatim.openstreetmap.org/**', lambda r: r.fulfill(
        json=[dict(lat=51.53, lon=-0.08, display_name='London')]))
    page.route('https://router.project-osrm.org/**', lambda r: r.fulfill(
        json={'routes': [dict(distance=5300, geometry={'coordinates': [[-0.1276, 51.5072], [-0.08, 51.53]]})]}))
    page.goto(f'http://127.0.0.1:{server.server_port}/uk/')
    def check_width():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    def click(name):
        page.get_by_role('button', name=name, exact=True).first.click(timeout=5000)
    expect(page.locator('#ready')).to_be_visible()
    expect(page.locator('#results')).to_be_hidden()
    assert page.locator('html').get_attribute('translate') == 'no'
    check_width()
    click('Near me')
    expect(page.locator('article').first).to_be_visible(timeout=55000)
    print('Stations', page.locator('#count').inner_text())
    check_width()
    click('Filters')
    expect(page.locator('#radius')).to_be_visible()
    page.select_option('#radius', '10')
    page.select_option('#sort', 'total')
    click('Show results')
    expect(page.locator('article').first).to_contain_text('including return drive')
    click('☆ Save')
    click('Filters')
    page.check('#saved')
    expect(page.locator('article')).to_have_count(1)
    page.uncheck('#saved')
    page.fill('#litres', '40')
    page.locator('#litres').blur()
    expect(page.locator('article').first).to_contain_text('/ 40 L')
    check_width()
    click('Show results')
    click('Map')
    expect(page.locator('.pin').first).to_be_visible()
    check_width()
    click('Analysis')
    expect(page.locator('.bar').first).to_be_visible()
    click('Journey')
    page.fill('#end', 'London')
    click('Filters')
    page.select_option('#width','3')
    click('Show results')
    click('Find stations on route')
    expect(page.locator('#status')).to_contain_text('mi drive')
    expect(page.locator('article').first).to_contain_text('Route via station')
    check_width()
    for code in ('B7S','B7P','E5','E10'):
        click('Filters')
        page.select_option('#fuel', code)
        click('Show results')
        expect(page.locator('article').first).to_contain_text('p/L')
    assert not errors, errors
    browser.close()
server.shutdown()
