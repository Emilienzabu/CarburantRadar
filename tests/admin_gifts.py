"""Test local avec codes fictifs et API simulée."""
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'admin'
from hashlib import sha256
gift='1234-AAAA-BBBB-CCCC-DDDD-AB01'
deleted=[]
codes=[dict(id=str(n)*64, label='AB0'+str(n), months=1,created=1700000000000,
            deadline=None,maxUses=3,usesLeft=2,contest=n) for n in (0,1)]
codes.extend([dict(codes[0],label='DEAD',deadline=1,id='a'*64),
              dict(codes[0],label='BEEF',usesLeft=0,id='b'*64)])
def route(r):
    path=r.request.url.split('?')[0].split('/')[-1]
    if path in ('index.html','dashboard.css','dashboard.js'):
        return r.fulfill(path=root/path)
    if path=='issue':
        codes.insert(0,dict(codes[0],contest=0,id=sha256(gift.replace('-','').encode()).hexdigest()))
        return r.fulfill(json={'code':gift})
    if path=='gifts':
        offset = r.request.post_data_json['offset']
        assert set(r.request.post_data_json)=={'offset'}
        return r.fulfill(json={'codes':codes[offset:offset+1],'next':offset+1 if offset+1<len(codes) else None})
    if path=='uses':
        return r.fulfill(json={'uses':[],'next':None})
    if path=='delete':
        assert r.request.post_data_json==dict(id='0'*64,usesLeft=2,confirm=True)
        deleted.append(codes.pop(0))
        return r.fulfill(json={'removed':True})
    r.abort()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=which('chromium'))
    page=browser.new_page(**pw.devices['Pixel 7'])
    page.set_default_timeout(4000)
    page.route('**/*',route)
    page.goto('https://example.test/admin/index.html')
    page.evaluate("document.getElementById('dashboard').hidden=false")
    page.click('[data-panel=gifts]')
    page.fill('#giftSearch','ab01')
    page.locator('.gift-row:visible strong').filter(has_text='AB01').wait_for()
    assert page.locator('.gift-row:visible').count()==1
    page.click('[data-state="Épuisé"]')
    assert page.locator('.gift-row:visible').count()==0
    page.fill('#giftSearch','')
    page.get_by_text('••••-BEEF',exact=False).wait_for()
    page.click('[data-state="Expiré"]')
    page.get_by_text('••••-DEAD',exact=False).wait_for()
    assert page.locator('.gift-row:visible').count()==1
    page.click('[data-state="Actif"]')
    assert page.locator('.gift-row:visible').count()==2
    page.click('[data-state=""]')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    def menu():
        page.locator('.gift-more').first.click()
        assert page.locator('dialog').evaluate('d=>d.scrollWidth<=d.clientWidth')
    menu()
    page.get_by_text('Renommer').click()
    page.get_by_label('Nom du code').fill('Équipe Marseille')
    page.get_by_text('Enregistrer',exact=True).click()
    menu()
    page.get_by_text('Ajouter aux favoris').click()
    page.reload()
    page.evaluate("document.getElementById('dashboard').hidden=false")
    page.click('[data-panel=gifts]')
    page.click('[data-state="Favoris"]')
    page.get_by_text('★ Équipe Marseille · ••••-AB00',exact=False).wait_for()
    page.get_by_text('1 code',exact=True).wait_for()
    page.fill('#giftSearch','equipe')
    assert page.locator('.gift-row:visible').count()==1
    menu()
    page.get_by_text('Retirer des favoris').click()
    page.get_by_text('Aucun code correspondant.').wait_for()
    page.fill('#giftSearch','')
    page.click('[data-state=""]')
    menu()
    page.get_by_text('Voir les activations').click()
    page.get_by_text('Aucune activation enregistrée.').wait_for()
    menu()
    page.get_by_text('Supprimer le code').click()
    page.get_by_text('Annuler').click()
    assert not deleted
    page.keyboard.press('Escape')
    menu()
    page.get_by_text('Supprimer le code').click()
    page.get_by_text('Confirmer la suppression').click()
    page.get_by_text('Code ••••-AB00 supprimé.').wait_for()
    assert len(deleted)==1
    assert not page.evaluate("localStorage.getItem('cr.admin.gift.' + '0'.repeat(64))")
    menu()
    assert not page.locator('.gift-danger').count()
    page.keyboard.press('Escape')
    page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{window.copied=v}}})")
    page.click('#showGiftForm')
    page.click('#issue')
    page.click('#giftResult button')
    assert page.evaluate('window.copied')==gift
    menu()
    page.evaluate("() => { navigator.clipboard.writeText=async()=>{throw Error()} }")
    page.locator('dialog').get_by_text('Copier le code',exact=True).click()
    assert page.locator('dialog input').input_value()==gift
    assert page.evaluate("!JSON.stringify(localStorage).includes(window.copied)")
    page.reload()
    page.evaluate("document.getElementById('dashboard').hidden=false")
    page.click('[data-panel=gifts]')
    menu()
    assert not page.get_by_text('Copier le code',exact=True).count()
    browser.close()
