import json, os, pathlib, urllib.request
from playwright.sync_api import sync_playwright, expect

origin = "http://localhost:8794"
fixture_token = "fixture-only-never-deployed"
email = "mobile@example.invalid"
password = "new-mobile-fixture-password"
screens = pathlib.Path(os.environ.get("PLUS_SCREENSHOTS_DIR", "migration-screens"))
screens.mkdir(parents=True, exist_ok=True)

def fixture(path, data=None):
    request = urllib.request.Request(origin + "/__fixture/" + path, method="POST",
        data=json.dumps(data or {}).encode(), headers={"Authorization": "Bearer " + fixture_token, "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)

def wait_balance(page, value):
    expect(page.locator("#crHeaderCreditCount")).to_have_text(str(value), timeout=20000)

def open_alerts(page):
    page.locator("header .menu-btn").click()
    page.locator("#crIntlAlerts").click()
    expect(page.locator("#page-alertes-plus")).to_have_class("page cr-money-page active", timeout=15000)

def check_width(page, tag):
    for width,height in [(390,844),(844,390),(768,1024),(1280,850)]:
        page.set_viewport_size({"width":width, "height":height})
        page.wait_for_timeout(100)
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth+2"), f"overflow {tag} {width}"
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(screens / f"migration-{tag}.png"))

assert fixture("prepare")["ready"]
with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True,
                                  geolocation={"latitude":41.9,"longitude":12.5}, permissions=["geolocation"])
    context.add_init_script("localStorage.setItem('cr_onboarding_vu','true');localStorage.setItem('cr_tuto_vu','true');")
    page = context.new_page()
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/") else route.abort())
    page.goto(origin+"/espagne/compte?mode=review", wait_until="domcontentloaded")
    expect(page.locator("#title")).to_have_text("Solicitar verificación")
    expect(page.locator("#password-field")).to_be_hidden()
    page.locator("#email").fill(email)
    page.locator("#submit").click()
    expect(page.locator("#case-id")).not_to_have_text("")
    reference=page.locator("#case-id").inner_text()
    assert len(reference)==36
    claim=fixture("approve",{"reference":reference})["claim"]
    page.goto(origin+"/espagne/compte?mode=historique",wait_until="domcontentloaded")
    expect(page.locator("#claim-field")).to_be_visible()
    page.locator("#email").fill(email);page.locator("#claim").fill(claim)
    page.locator("#submit").click()
    expect(page.locator("#status")).to_contain_text("consulta el correo")
    assert page.evaluate("localStorage.getItem('cr_account_token')") is None
    assert claim not in page.url
    code=fixture("mail")["code"]
    page.goto(origin+"/italie/compte#reset="+code,wait_until="domcontentloaded")
    expect(page.locator("#title")).to_have_text("Nuova password")
    assert code not in page.url
    page.locator("#password").fill(password);page.locator("#submit").click()
    expect(page.locator("#login-link")).to_be_visible()
    page.locator("#login-link").click()
    expect(page.locator("#compteEmail")).to_be_visible(timeout=15000)
    page.locator("#compteEmail").fill(email);page.locator("#compteMdp").fill(password)
    page.locator("#btnActionCompte").click()
    wait_balance(page,5)
    # close account panel and claim once, on the same account across countries
    page.evaluate("closeMenu()")
    page.locator("#crHeaderCredits").click()
    expect(page.locator("#page-credits")).to_contain_text("Crediti disponibili")
    page.locator("#page-credits [data-plus-claim]").click();wait_balance(page,6)
    expect(page.locator("#page-credits [data-plus-claim]")).to_be_hidden()
    check_width(page,"italie-credits")
    open_alerts(page)
    expect(page.locator("#crIntlFuel")).to_have_value("benzina")
    page.locator("#page-alertes-plus [type=submit]").click()
    expect(page.locator("#crIntlConfirm")).to_be_visible()
    page.locator("dialog.cr-credit-confirm [value=use]").click()
    wait_balance(page,5)
    expect(page.locator("[data-migration-alert-list] [data-alert-id]")).to_have_count(1)
    check_width(page,"italie-alertes")
    context.set_geolocation({"latitude":40.4168,"longitude":-3.7038})
    page.goto(origin+"/espagne/",wait_until="domcontentloaded")
    wait_balance(page,5)
    open_alerts(page)
    expect(page.locator("[data-migration-alert-list] [data-alert-id]")).to_have_count(0)
    expect(page.locator("#crIntlFuel")).to_have_value("GasoleoA")
    page.locator("#page-alertes-plus [type=submit]").click()
    expect(page.locator("#crIntlConfirm")).to_be_visible()
    page.locator("dialog.cr-credit-confirm [value=use]").click()
    wait_balance(page,4)
    expect(page.locator("[data-migration-alert-list] [data-alert-id]")).to_have_count(1)
    check_width(page,"espagne-alertes")
    page.goto(origin+"/france/",wait_until="domcontentloaded")
    wait_balance(page,4)
    page.wait_for_function("getNames()['42'] === 'Fixture France'",timeout=10000)
    page.evaluate("crOpenAlertSettings()")
    expect(page.locator("#page-alertes-plus")).to_be_visible()
    expect(page.locator("[data-plus-alert-list] [data-alert-id]")).to_have_count(0)
    check_width(page,"france-alertes")
    # Account stays shared and verified; France retains old profile.
    token=page.evaluate("localStorage.getItem('cr_account_token')")
    for country in ("france","espagne","italie"):
        response=context.request.get(origin+"/account?country="+country,headers={"Authorization":"Bearer "+token})
        assert response.status==200
        profile=response.json()["data"]
        assert profile["names"].get("42")==("Fixture France" if country=="france" else None)
    page.goto(origin+"/france/compte?mode=historique",wait_until="domcontentloaded")
    page.locator("#email").fill(email);page.locator("#claim").fill(claim)
    page.locator("#submit").click();expect(page.locator("#status")).to_contain_text("Code invalide")
    assert page.evaluate("localStorage.getItem('cr_account_token')") == token
    browser.close()
print("Migration UI FR/ES/IT: review, claim, reset, shared balance and country-scoped alerts verified.")
