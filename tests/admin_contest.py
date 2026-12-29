"""Contrôle mobile hors ligne des états de clôture."""
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1] / 'admin'
data = dict(entries=[], next=None, winner=None, canDraw=True, mailEnabled=False)

def route(r):
    path = r.request.url.split('?')[0].split('/')[-1]
    if path in ('index.html', 'dashboard.css', 'dashboard.js'):
        return r.fulfill(path=root/path)
    if path == 'admin':
        return r.fulfill(json=data)
    r.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    page = browser.new_page(**pw.devices['Pixel 7'])
    page.route('**/*', route)
    page.goto('https://example.test/admin/index.html')
    page.evaluate("document.getElementById('dashboard').hidden=false")
    page.click('[data-panel=contest]')
    status = page.locator('#contestStatus')
    expect(status).to_contain_text('indisponible')
    for state, label in [('disabled','Mode manuel'), ('waiting','relevé Instagram'), ('unavailable','Échec')]:
        data.update(automation=state, lastCheck=1800000000000)
        page.click('#contestRefresh')
        expect(status).to_contain_text(label)
        expect(status).to_contain_text('(Paris)')
    data.update(winner=dict(name='Camille',delivery='pending'))
    page.click('#contestRefresh')
    expect(status).to_contain_text('désactivé')
    expect(page.locator('#contestDraw')).to_be_hidden()
    expect(page.locator('#contestSend')).to_be_hidden()
    browser.close()
