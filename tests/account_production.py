import sys
import traceback
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
def report_test_failure(exc_type, error, trace):
    traceback.print_exception(exc_type, error, trace)
    frame = traceback.extract_tb(trace)[-1]
    # Keep the failing assertion visible in GitHub's check annotations.
    detail = str(error).splitlines()[0] if str(error) else frame.line
    print(f"::error file=tests/account_production.py,line={frame.lineno}::{detail}", file=sys.stderr)


sys.excepthook = report_test_failure
root = Path("workers/plus/.account-production-assets")
host = "https://carburantradar.fr"
proxy = "https://carburant-proxy.emilienzabukovec09.workers.dev"
token = "a" * 48
email = "account@example.invalid"
requests = []
startup_requests = []
login_errors = []
response_keys = {"/verify-email": "verified", "/account/reset": "reset", "/account/confirm-delete": "deleted"}
def mock(route):
    url = urlparse(route.request.url)
    origin = f"{url.scheme}://{url.netloc}"
    if origin == host:
        file = root / url.path.lstrip("/")
        if url.path.endswith("/"):
            file /= "index.html"
        if file.is_file():
            route.fulfill(path=file)
        else:
            route.abort()
        return
    if origin != proxy:
        route.abort()
        return
    cors = {"Access-Control-Allow-Origin": host, "Access-Control-Allow-Headers": "content-type, authorization", "Access-Control-Allow-Methods": "GET, POST, OPTIONS"}
    if route.request.method == 'OPTIONS':
        route.fulfill(status=204, headers=cors)
        return
    if url.path == "/plus/guest":
        assert route.request.method == "POST"
        requests.append(("guest-issued", None))
        route.fulfill(json={"token": "guest.fixture"}, headers=cors)
        return
    if url.path in ("/plus/status", "/plus/radar") and route.request.headers.get("authorization") == "Bearer guest.fixture":
        radar = url.path == "/plus/radar"
        requests.append((url.path, route.request.post_data_json))
        result = {"credits": 9 if radar else 10, "guest": True, "plus": {"active": False}}
        if radar:
            result["results"] = [{"id":"75001001","adresse":"12 rue de Rivoli","ville":"Paris",
                "geom":{"lat":48.858,"lon":2.35},"horaires_automate_24_24":"Oui","e10_prix":1.72}]
        route.fulfill(json=result, headers=cors)
        return
    if url.path == "/account" and route.request.headers.get("authorization") == "Bearer " + "c" * 64:
        startup_requests.append(route)
        return
    if url.path == "/login":
        assert route.request.method == "POST"
        requests.append((url.path, route.request.post_data_json))
        if login_errors:
            route.fulfill(status=503,json={"error":login_errors.pop(0)},headers=cors)
            return
        route.fulfill(json={"ok": True, "token": "b" * 64, "data": {"favs": {}, "names": {}, "reps": [], "prefs": {}}}, headers=cors)
        return
    if url.path not in response_keys:
        route.fulfill(status=503, json={"error": "fixture_unavailable"}, headers=cors)
        return
    assert route.request.method == 'POST'
    assert not route.request.headers.get("referer")
    requests.append((url.path, route.request.post_data_json))
    route.fulfill(json={response_keys[url.path]: True, "email": email}, headers=cors)
with sync_playwright() as pw:
    with pw.chromium.launch() as browser:
        for device in [pw.devices["Pixel 7"], {"viewport": {"width": 1440, "height": 900}}]:
            page = browser.new_page(**device, service_workers="block")
            page.route("**/*", mock)
            page.add_init_script("""
                localStorage.setItem('cr_onboarding_vu', 'true');
                localStorage.setItem('cr_tuto_vu', 'true');
                localStorage.setItem('cr_preferred_fuel', 'SP98');
            """)
            for mode, path in [("verify", "/verify-email"), ("reset", "/account/reset"), ("delete", "/account/confirm-delete")]:
                page.goto("about:blank")
                before = len(requests)
                page.goto(f"{host}/france/compte.html#{mode}={token}")
                expect(page.locator("#form")).to_be_visible()
                expect(page).to_have_url(f"{host}/france/compte.html")
                assert len(requests) == before
                if mode == "verify":
                    page.locator("#email").fill(email)
                if mode != "delete":
                    page.locator("#password").fill("synthetic-browser-password")
                with page.expect_response(lambda response: response.url == proxy + path and response.request.method == "POST") as submitted:
                    page.locator("#submit").click()
                expect(page.locator("#form")).to_be_hidden()
                assert submitted.value.request.post_data_json["country"] == "france"
                assert submitted.value.request.post_data_json["code"] == token
                if mode == "delete":
                    expect(page.locator("#status")).to_have_text("Compte supprimé.")
            before = len(requests)
            page.goto("about:blank")
            page.goto(f"{host}/france/compte.html#verify=invalid")
            expect(page.locator("#form")).to_be_hidden()
            assert len(requests) == before
            for country, words in [("espagne", "correo de prueba"), ("italie", "e-mail di prova")]:
                page.goto(f"{host}/{country}/compte.html?mode=inscription")
                expect(page.locator("#form")).to_be_visible()
                assert words not in page.locator("#intro").inner_text()
            for country in ("france", "espagne", "italie"):
                page.goto(f"{host}/{country}/?compte=connexion", wait_until="domcontentloaded")
                expect(page.locator("#compteEmail")).to_be_visible(timeout=15000)
                assert page.evaluate(f"localStorage.getItem('cr_migration_profile_{country}_cr_preferred_fuel')") == "SP98"
                page.locator("#compteEmail").fill(email)
                page.locator("#compteMdp").fill("synthetic-browser-password")
                with page.expect_response(lambda response: response.url == proxy + "/login" and response.request.method == "POST") as signed_in:
                    page.locator("#btnActionCompte").click()
                expect(page.locator("#compteEmailAffiche")).to_have_text(email)
                assert signed_in.value.request.post_data_json == {
                    "email": email, "password": "synthetic-browser-password", "country": country,
                }
                page.evaluate("localStorage.removeItem('cr_account_token'); localStorage.removeItem('cr_account_email')")
            page.goto(f"{host}/france/")
            page.evaluate("window.crPlusAccess.openCredits()")
            expect(page.locator("[data-credit-number]")).to_have_text("10")
            assert page.evaluate("getToken()") is None
            expect(page.locator("[data-guest-credit-note]")).to_be_visible()
            page.evaluate("showPage('radar'); radarSetLocation({lat:48.8566,lon:2.3522},'Paris')")
            expect(page.locator("#crRadarCost")).to_be_visible()
            with page.expect_response(lambda response: response.url == proxy + "/plus/radar" and response.status == 200) as radar:
                page.evaluate("locate(true)")
            assert radar.value.request.post_data_json["activate"] is True
            expect(page.locator("[data-credit-number]")).to_have_text("9")
            page.reload()
            assert page.evaluate("window.crPlusAccess.creditToken()") == "guest.fixture"
            page.evaluate("doFav('75001001')")
            expect(page.locator("#compteEmail")).to_be_visible()
            assert page.evaluate("Object.keys(getFavs()).length") == 0
            page.evaluate("localStorage.setItem('cr_account_token', 'c'.repeat(64))")
            page.goto(f"{host}/france/?compte=connexion",wait_until="domcontentloaded")
            page.wait_for_load_state("load")
            login_errors.append("service_unavailable")
            page.evaluate("email => seConnecter(email,'synthetic-browser-password')",email)
            assert page.get_by_text("Service momentanément indisponible. Réessaie plus tard.",exact=True).count() == 1
            page.evaluate("email => seConnecter(email,'synthetic-browser-password')",email)
            expect(page.locator("#compteEmailAffiche")).to_have_text(email)
            assert startup_requests
            with page.expect_response(lambda response: "/account?country=france" in response.url and response.status == 401):
                startup_requests.pop().fulfill(status=401,json={"error":"authentication_required"},
                    headers={"Access-Control-Allow-Origin":host})
            page.wait_for_function("getToken() === 'b'.repeat(64)")
            expect(page.locator("#compteEmailAffiche")).to_have_text(email)
            assert page.evaluate("localStorage.getItem('cr_account_token')") == "b"*64
            page.close()
print("Trois confirmations explicites et lien invalide vérifiés sur mobile et ordinateur. Inscriptions ES et IT vérifiées.")
