"""Formulaire mobile avec serveur simulé, aucune inscription réelle."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'concours'
sent = []
first = [True]

def route(r):
    url = r.request.url.split('?')[0]
    if url.endswith('/concours/'):
        return r.fulfill(path=root/'index.html')
    if url.endswith('/inscription.js'):
        return r.fulfill(path=root/'inscription.js')
    if url.endswith('/status'):
        if first:
            first.pop()
            return r.fulfill(status=503,json={})
        return r.fulfill(json={'open':True,'closesAt':1900000000000})
    if url.endswith('/enter'):
        sent.append(r.request.post_data_json)
        return r.fulfill(json={'registered':True})
    r.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(**pw.devices['Pixel 7'])
    page.route('**/*',route)
    page.goto('https://carburantradar.fr/concours/')
    page.wait_for_selector('#retry-status')
    assert page.locator('#participation').is_hidden()
    assert page.inner_text('#inscriptions')=='Vérification impossible'
    page.click('#retry-status')
    ig = page.locator('#contest-instagram')
    ig.wait_for()
    def paste(value):
        ig.evaluate("""(el,v)=>{const d=new DataTransfer();d.setData('text/plain',v);
        el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,cancelable:true}))}""",value)
    paste('https://instagram.com/reel/123/')
    assert not ig.input_value()
    paste('https://www.instagram.com/test.profil_1/?igsh=abc')
    assert ig.input_value()=='@test.profil_1'
    assert not page.locator('#contest-name').input_value()
    box=page.locator('#remember-ig')
    assert not box.is_checked()
    box.check()
    page.fill('#contest-name','Exemple')
    page.fill('#contest-email','test@example.org')
    page.check('[name=follows]')
    page.eval_on_selector('#participation','f=>{f.requestSubmit();f.requestSubmit()}')
    page.wait_for_selector('#retour')
    assert len(sent)==1
    assert sent[0]['instagram']=='@test.profil_1' and sent[0]['name']=='Exemple'
    page.reload()
    ig.wait_for()
    assert ig.input_value()=='@test.profil_1' and box.is_checked()
    assert not page.locator('[name=follows]').is_checked()
    box.uncheck()
    page.reload()
    ig.wait_for()
    assert not ig.input_value()
    browser.close()
