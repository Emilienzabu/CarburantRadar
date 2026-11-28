from os import environ
from pathlib import Path
from time import time

from playwright.sync_api import expect, sync_playwright


ORIGIN = "http://localhost:8765"
files = {"/france/": ("index.html", "text/html"),
         "/france/plus.js": ("plus.js", "application/javascript"),
         "/france/plus-rewarded.mjs": ("plus-rewarded.mjs", "application/javascript"),
         "/france/plus.css": ("plus.css", "text/css")}
calls = []
analysis_unlocked = False
extra_alerts = []
trip_charges = []
claimed_today = False
credits = 5
simulations = 0
plus_active = False


def respond(route):
    global analysis_unlocked, claimed_today, credits, simulations, plus_active
    request = route.request
    cors = {"access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type",
            "access-control-allow-methods": "GET,POST,OPTIONS"}
    local_path = request.url[len(ORIGIN):].split("?", 1)[0]
    if request.url.startswith(ORIGIN) and local_path in files:
        filename, mime = files[local_path]
        route.fulfill(body=Path("france", filename).read_bytes(), content_type=mime + "; charset=utf-8")
    elif "carburant-proxy." in request.url and request.method == "OPTIONS":
        route.fulfill(status=204, headers=cors)
    elif "carburant-proxy." in request.url and "/plus/" in request.url:
        action = request.url.split("/plus/", 1)[1]
        assert request.headers.get("authorization") == "Bearer session-fixture"
        calls.append(action)
        if action == "preview":
            route.fulfill(json={"months": 6, "lifetime": False, "until": 1800000000000}, headers=cors)
        elif action == "checkout":
            assert request.post_data_json == {"plan": "year"}
            route.fulfill(json={"url": "https://checkout.stripe.com.example.test/invalid"}, headers=cors)
        elif action == "simulation/start":
            route.fulfill(json={"id": "preview-fixture"}, headers=cors)
        else:
            result = None
            if action == "redeem":
                plus_active = True
            if action == "simulation/finish":
                assert request.post_data_json["id"] == "preview-fixture"
                simulations += 1
                credits += 2
            if action == "claim" and not claimed_today:
                claimed_today = True
                credits += 1
            if action == "analysis":
                assert request.post_data_json["confirm"] is (not analysis_unlocked and not plus_active)
                assert request.post_data_json["params"]["period"] == 30
                if not analysis_unlocked:
                    credits -= 1
                analysis_unlocked = True
                result = {"dates": ["2026-11-25", "2026-11-26"], "average": [1.8, 1.7], "prices": [None, None]}
            if action == "alerts/add":
                assert request.post_data_json["confirm"] is (not plus_active)
                credits -= 2
                settings = request.post_data_json["settings"]
                assert settings["name"] == "Travail"
                assert settings["carburant"] == "E10"
                assert settings["sub"]["endpoint"].startswith("https://fcm.googleapis.com/")
                extra_alerts.append({"name": settings["name"], "carburant": settings["carburant"],
                                     "rayon": settings["rayon"], "id": request.post_data_json["id"],
                                     "active": True, "until": 4102444800000})
            if action == "alerts/remove":
                assert request.post_data_json["id"] == extra_alerts[0]["id"]
                extra_alerts.clear()
            if action == "trip":
                assert request.post_data_json["confirm"] is (not plus_active)
                assert request.post_data_json["params"]["destination"]["lat"] == 48.9
                trip_charges.append(request.post_data_json["id"])
                if not plus_active:
                    credits -= 1
                best = {"id": "1", "address": "Station vérifiée côté serveur", "city": "Vincennes",
                        "lat": 48.84, "lon": 2.44, "price": 1.7, "total": 29, "minutes": 2, "km": 1.2}
                other = {"id": "2", "address": "Station avec détour court", "city": "Paris",
                         "lat": 48.86, "lon": 2.35, "price": 1.73, "total": 30, "minutes": 1, "km": 0.5}
                result = {"verified": 2, "choices": [
                    {"label": "Coût total le plus bas", "station": best},
                    {"label": "Prix au litre le plus bas", "station": best},
                    {"label": "Détour le plus court", "station": other},
                ]}
            now = round(time() * 1000)
            route.fulfill(json={"credits": credits, "claimed": action == "claim", "serverTime": now,
                                "nextClaimAt": now + 86400000 if claimed_today else None,
                                "canClaimToday": not claimed_today,
                                "analysis": {"unlocked": analysis_unlocked,
                                             "expires": 4102444800000 if analysis_unlocked else None},
                                "billing": {"test": True, "hasCustomer": False, "canCheckout": True},
                                "rewards": {"mode": "simulation", "limit": 10, "remaining": 10 - simulations},
                                "history": [{"amount": 1, "reason": "daily", "time": 1795734000000}]
                                           if action == "claim" else [],
                                "trip": True, "alerts": extra_alerts, "result": result,
                                "plus": {"active": plus_active, "lifetime": False,
                                         "until": 4102444800000 if plus_active else None}}, headers=cors)
    elif "carburant-proxy." in request.url and request.url.endswith("/account"):
        route.fulfill(json={"ok": True, "data": {}}, headers=cors)
    else:
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(**pw.devices["Pixel 7"], locale="fr-FR", service_workers="block")
    page = ctx.new_page()
    page.route("**/*", respond)
    page.add_init_script("""
      localStorage.setItem('cr_onboarding_vu', 'true');
      localStorage.setItem('cr_tuto_vu', 'true');
      localStorage.setItem('cr_account_token', 'session-fixture');
      localStorage.setItem('cr_reps', JSON.stringify([{name: 'Travail', lat: 48.8, lon: 2.3}]));
      Object.defineProperty(Notification, 'permission', {value: 'granted'});
      const registration = new EventTarget();
      registration.scope = location.origin + '/';
      registration.pushManager = {getSubscription: async () => ({toJSON: () => ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/fixture',
        keys: {auth: 'AAAAAAAAAAAAAAAAAAAAAA', p256dh: 'A'.repeat(87)}
      })})};
      const service = new EventTarget();
      service.register = async () => registration;
      service.ready = Promise.resolve(registration);
      Object.defineProperty(navigator, 'serviceWorker', {value: service});
    """)
    page.goto(ORIGIN + "/france/")
    expect(page.locator("#splash")).to_be_hidden()
    page.get_by_role("button", name="Crédits disponibles : 5").click()
    credits_page = page.locator("#page-credits")
    panel = page.locator("#page-plus")
    expect(credits_page.locator("[data-credit-number]")).to_have_text("5")
    credits_page.get_by_role("button", name="Réclamer 1 crédit gratuitement").click()
    expect(credits_page.locator("[data-credit-number]")).to_have_text("6")
    expect(page.locator("#crHeaderCreditCount")).to_have_text("6")
    expect(credits_page.locator(".cr-money-cooldown strong")).to_be_visible()
    page.reload()
    page.get_by_role("button", name="Crédits disponibles : 6").click()
    expect(credits_page.locator(".cr-money-cooldown strong")).to_be_visible()
    credits_page.get_by_role("button", name="Passer à CarburantRadar Plus", exact=False).click()
    expect(panel.get_by_role("button", name="Choisir l’offre mensuelle")).to_be_visible()
    panel.get_by_role("button", name="Choisir l’offre annuelle").click()
    expect(panel.get_by_text("Le lien Stripe est indisponible.")).to_be_visible()
    assert page.url == ORIGIN + "/france/"
    panel.get_by_role("button", name="Retour").click()
    prepare_ad = credits_page.get_by_role("button", name="Regarder une publicité", exact=False)
    ad = page.get_by_role("dialog", name="Publicité de démonstration")
    prepare_ad.click()
    ad.get_by_role("button", name="Plus tard").click()
    prepare_ad.click()
    ad.get_by_role("button", name="Simuler la récompense").click()
    ad.get_by_role("button", name="Fermer la publicité").click()
    prepare_ad.click()
    ad.get_by_label("Simuler une annonce indisponible").check()
    ad.get_by_role("button", name="Simuler la récompense").click()
    expect(ad.get_by_text("Aucune publicité disponible pour le moment.")).to_be_visible()
    assert "simulation/finish" not in calls
    expect(credits_page.locator("[data-ad-remaining]")).to_have_text("10/10")
    ad.get_by_label("Simuler une annonce indisponible").uncheck()
    ad.get_by_role("button", name="Simuler la récompense").click()
    expect(credits_page.get_by_text("2 crédits de préproduction ajoutés.")).to_be_visible()
    expect(credits_page.locator("[data-ad-remaining]")).to_have_text("9/10")
    expect(page.locator("#crHeaderCreditCount")).to_have_text("8")
    credits_page.get_by_role("button", name="Retour").click()
    page.locator("#nav-analyse").click()
    analysis_click = """() => {
      document.getElementById('analyseList').innerHTML = '<div id="analyseLoading"></div>';
      window.dessinerGraphique = (dates, series) => {window.receivedAnalysis = {dates, series};};
      document.getElementById('analyseList').insertAdjacentHTML('beforeend', '<div id="analyseGraphContainer"></div>');
      chargerSerieZone(48.8, 2.3, 5, 30, 'E10', ++analyseReqId);
    }"""
    page.evaluate(analysis_click)
    confirmation = page.locator('dialog[aria-labelledby="crCreditConfirmTitle"]')
    expect(confirmation.get_by_text("Il te restera 7 crédits.")).to_be_visible()
    if "PLUS_SCREENSHOTS_DIR" in environ:
        page.screenshot(path=Path(environ["PLUS_SCREENSHOTS_DIR"]) / "confirmation-analyse-android.png", animations="disabled")
    confirmation.get_by_role("button", name="Plus tard").click()
    assert "analysis" not in calls
    expect(page.locator("#crHeaderCreditCount")).to_have_text("8")
    page.evaluate(analysis_click)
    confirmation.get_by_role("button", name="Utiliser 1 crédit").click()
    page.wait_for_function("window.receivedAnalysis?.series[1] === 1.7")
    expect(page.locator("#crHeaderCreditCount")).to_have_text("7")
    page.evaluate(analysis_click)
    expect(confirmation).to_be_hidden()
    page.get_by_role("button", name="Menu", exact=True).click()
    page.get_by_role("button", name="Alertes prix", exact=False).click()
    page.get_by_role("button", name="Alertes supplémentaires", exact=False).click()
    alerts = page.locator("#page-alertes-plus")
    alerts.get_by_label("Carburant", exact=True).select_option("E10")
    alerts.get_by_role("button", name="Activer 7 jours", exact=False).click()
    expect(confirmation.get_by_text("Il te restera 5 crédits.")).to_be_visible()
    confirmation.get_by_role("button", name="Utiliser 2 crédits").click()
    expect(alerts.get_by_text("Travail · E10", exact=False)).to_be_visible()
    expect(page.locator("#crHeaderCreditCount")).to_have_text("5")
    alerts.get_by_role("button", name="Supprimer").click()
    expect(alerts.get_by_text("Travail · E10", exact=False)).to_be_hidden()
    page.get_by_role("button", name="Menu", exact=True).click()
    expect(page.locator("#crV07Main").get_by_role("button", name="CarburantRadar Plus", exact=False)).to_have_count(0)
    page.locator("#crV07Main").get_by_role("button", name="Compte", exact=False).click()
    page.locator("#crV07Detail").get_by_role("button", name="CarburantRadar Plus", exact=False).click()
    panel.get_by_role("button", name="J’ai un code").click()
    code = panel.get_by_label("Code Plus")
    code.fill("1234-5678-90AB-CDEF-1234-5678")
    panel.get_by_role("button", name="Vérifier le code").click()
    expect(panel.get_by_text("Ce code ajoute 6 mois de Plus", exact=False)).to_be_visible()
    panel.get_by_role("button", name="Activer le code").click()
    expect(panel.get_by_text("Ton accès Plus est activé.")).to_be_visible()
    expect(panel.get_by_text("Ton accès Plus est actif jusqu’au", exact=False)).to_be_visible()
    assert "redeem" in calls
    panel.get_by_role("button", name="Retour").click()
    expect(page.locator("#crV07Title")).to_have_text("Compte")
    page.locator("#crV07Close").click()
    alerts.get_by_role("button", name="Retour").click()
    page.locator("#crV07Close").click()
    expect(panel).to_be_hidden()
    page.locator("#nav-trajet").click()
    page.evaluate("""() => {
      window.comparisonFixture = [
        {id:'1', adresse:'Station A', prix:1.75, crTotal:29, detour:60},
        {id:'2', adresse:'Station B', prix:1.79, crTotal:30, detour:120}
      ];
      crTripRun += 1;
      window.crTripVerifiedMeta = {origin:{lat:48.8,lon:2.3}, destination:{lat:48.9,lon:2.4}, fuel:'Gazole'};
      crTripRenderAlternatives(window.comparisonFixture);
    }""")
    comparison = page.get_by_role("button", name="Comparer les autres stations · inclus dans Plus")
    expect(comparison).to_be_visible()
    expect(page.locator("#crTripAlternatives")).to_be_hidden()
    comparison.click()
    expect(confirmation).to_be_hidden()
    expect(page.locator("#crTripAlternatives")).to_be_visible()
    expect(page.get_by_text("Station vérifiée côté serveur", exact=False)).to_be_visible()
    expect(page.locator(".cr-trip-compare-card")).to_have_count(2)
    expect(page.locator(".cr-trip-compare-card.recommended").get_by_text("Meilleur coût total", exact=False)).to_be_visible()
    expect(page.locator(".cr-trip-station-difference").first).to_contain_text("1,00")
    page.evaluate("crTripRenderAlternatives(window.comparisonFixture)")
    expect(page.locator("#crTripAlternatives")).to_be_visible()
    expect(comparison).to_be_hidden()
    assert len(trip_charges) == 1
    plus_active = False
    credits = 0
    page.evaluate("++crTripRun; crTripRenderAlternatives(window.comparisonFixture)")
    page.get_by_role("button", name="Comparer les autres stations · 1 crédit").click()
    expect(confirmation.get_by_text("Tu peux obtenir des crédits gratuitement.")).to_be_visible()
    confirmation.get_by_role("button", name="Obtenir des crédits gratuits").click()
    expect(credits_page.locator("[data-credit-number]")).to_have_text("0")
    assert len(trip_charges) == 1
    ctx.close()

    devices = {
        "android": pw.devices["Pixel 7"], "iphone": pw.devices["iPhone 13"],
        "tablette-portrait": pw.devices["iPad Mini"],
        "tablette-paysage": pw.devices["iPad Mini landscape"],
        "pc": {"viewport": {"width": 1440, "height": 900}},
    }
    for name, device in devices.items():
        screen = browser.new_context(**device, service_workers="block", locale="fr-FR")
        page = screen.new_page()
        attempts = [0]
        return_from_stripe = [False]

        def billing_response(route):
            request = route.request
            if request.method == "POST" and request.url.endswith("/plus/status"):
                returning = return_from_stripe[0] and request.post_data_json.get("refresh") is True
                if returning:
                    attempts[0] += 1
                active = returning and attempts[0] >= 2
                expiry = 4102444800000 if active else None
                route.fulfill(json={
                    "credits": 5, "nextClaimAt": None, "history": [], "rewards": {"mode": "simulation", "limit": 10, "remaining": 10},
                    "analysis": {"expires": None}, "trip": True, "alerts": [],
                    "plus": {"active": active, "lifetime": False, "until": expiry},
                    "billing": {"test": True, "hasCustomer": active, "canCheckout": not active,
                                "subscription": {"plan": "month", "status": "active", "paidUntil": expiry,
                                                 "periodEnd": expiry, "cancelAtPeriodEnd": False} if active else None},
                }, headers={"access-control-allow-origin": "*"})
            else:
                respond(route)

        page.route("**/*", billing_response)
        page.add_init_script("""localStorage.setItem('cr_onboarding_vu', 'true');
            localStorage.setItem('cr_tuto_vu', 'true');
            localStorage.setItem('cr_account_token', 'session-fixture');""")
        page.goto(ORIGIN + "/france/")
        expect(page.locator("#splash")).to_be_hidden()
        page.get_by_role("button", name="Crédits disponibles : 5").click()
        current_credits = page.locator("#page-credits")
        expect(current_credits.get_by_role("heading", name="Mes crédits")).to_be_visible()
        expect(current_credits.locator("[data-ad-remaining]")).to_have_text("10/10")
        if "PLUS_SCREENSHOTS_DIR" in environ:
            screenshots = Path(environ["PLUS_SCREENSHOTS_DIR"])
            screenshots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=screenshots / f"credits-{name}.png", animations="disabled", full_page=True)
        current_credits.get_by_role("button", name="Passer à CarburantRadar Plus", exact=False).click()
        plus = page.locator("#page-plus")
        expect(plus.get_by_text("−16,67 %")).to_be_visible()
        expect(plus.get_by_text("Alertes supplémentaires", exact=True)).to_be_visible()
        expect(plus.get_by_text("Crédits disponibles", exact=True)).to_have_count(0)
        assert plus.evaluate("element => element.scrollWidth <= element.clientWidth")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert page.locator("header").evaluate("element => element.scrollWidth <= element.clientWidth")
        if "PLUS_SCREENSHOTS_DIR" in environ:
            page.screenshot(path=screenshots / f"plus-{name}.png", animations="disabled", full_page=True)
        attempts[0] = 0
        return_from_stripe[0] = True
        page.goto(ORIGIN + "/france/?plus=retour")
        expect(plus.get_by_text("Vérification de ton abonnement…")).to_be_visible()
        expect(plus.get_by_text("Abonnement de test confirmé.")).to_be_visible(timeout=12000)
        expect(plus.get_by_text("Offre mensuelle · 1 €/mois", exact=False)).to_be_visible()
        expect(plus.get_by_role("button", name="Choisir l’offre mensuelle")).to_be_hidden()
        expect(plus.get_by_role("button", name="Gérer mon abonnement de test")).to_be_visible()
        expect(plus.get_by_text("Vérification de ton abonnement…")).to_be_hidden()
        screen.close()
    browser.close()
