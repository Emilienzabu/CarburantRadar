from os import environ
from pathlib import Path
from time import time

from playwright.sync_api import expect, sync_playwright


ORIGIN = "http://localhost:8765"
files = {"/france/": ("index.html", "text/html"),
         "/france/app-navigation.js": ("app-navigation.js", "application/javascript"),
         "/france/app-navigation.css": ("app-navigation.css", "text/css"),
         "/france/guest-credits.js": ("guest-credits.js", "application/javascript"),
         "/france/plus.js": ("plus.js", "application/javascript"),
         "/france/ui.js": ("ui.js", "application/javascript"),
         "/france/ui.css": ("ui.css", "text/css"),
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
                credits += 1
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
                if not plus_active:
                    credits -= 1
                settings = request.post_data_json["settings"]
                assert settings["name"] == ("Ma position" if plus_active else "10 Rue de Paris, Vincennes")
                assert "sub" not in settings
                extra_alerts.append({**settings, "id": request.post_data_json["id"], "active": True, "until": None})
            if action == "alerts/edit":
                assert request.post_data_json["id"] == extra_alerts[0]["id"]
                extra_alerts[0].update(request.post_data_json["settings"])
            if action == "alerts/toggle":
                assert request.post_data_json["id"] == extra_alerts[0]["id"]
                active = request.post_data_json["active"]
                extra_alerts[0].update({"active": active, "paused": not active})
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
            route.fulfill(json={"credits": credits, "claimed": action == "claim", "rewarded": action == "simulation/finish", "serverTime": now,
                                "nextClaimAt": now + 86400000 if claimed_today else None,
                                "canClaimToday": not claimed_today,
                                "analysis": {"unlocked": analysis_unlocked,
                                             "expires": 4102444800000 if analysis_unlocked else None},
                                "billing": {"test": True, "hasCustomer": False, "canCheckout": True},
                                "rewards": {"mode": "simulation", "limit": 10, "remaining": 10 - simulations},
                                "history": [{"amount": 1, "reason": "daily", "time": 1795734000000}]
                                           if action == "claim" else [],
                                "trip": True, "alerts": extra_alerts, "alertsPreview": True, "result": result,
                                "plus": {"active": plus_active, "lifetime": False,
                                         "until": 4102444800000 if plus_active else None}}, headers=cors)
    elif "data.geopf.fr/geocodage/search" in request.url and "10+rue" in request.url.lower():
        route.fulfill(json={"features": [
            {"geometry": {"coordinates": [2.4359, 48.8448]}, "properties": {"label": "10 Rue de Paris, Vincennes"}}
        ]}, headers=cors)
    elif "carburant-proxy." in request.url and request.url.endswith("/account"):
        route.fulfill(json={"ok": True, "data": {}}, headers=cors)
    else:
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(**pw.devices["Pixel 7"], locale="fr-FR", service_workers="block",
                              geolocation={"latitude": 48.8, "longitude": 2.3}, permissions=["geolocation"])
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
    expect(credits_page.get_by_text("1 crédit de préproduction ajouté.")).to_be_visible()
    expect(credits_page.locator("[data-ad-remaining]")).to_have_text("9/10")
    expect(page.locator("#crHeaderCreditCount")).to_have_text("7")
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
    expect(confirmation.get_by_text("Il te restera 6 crédits.")).to_be_visible()
    if "PLUS_SCREENSHOTS_DIR" in environ:
        page.screenshot(path=Path(environ["PLUS_SCREENSHOTS_DIR"]) / "confirmation-analyse-android.png", animations="disabled")
    confirmation.get_by_role("button", name="Plus tard").click()
    assert "analysis" not in calls
    expect(page.locator("#crHeaderCreditCount")).to_have_text("7")
    page.evaluate(analysis_click)
    confirmation.get_by_role("button", name="Utiliser 1 crédit").click()
    page.wait_for_function("window.receivedAnalysis?.series[1] === 1.7")
    expect(page.locator("#crHeaderCreditCount")).to_have_text("6")
    page.evaluate(analysis_click)
    expect(confirmation).to_be_hidden()
    page.get_by_role("button", name="Menu", exact=True).click()
    page.locator("#crV07Main").get_by_role("button", name="Mes alertes", exact=True).click()
    alerts = page.locator("#page-alertes-plus")
    activate = alerts.get_by_role("button", name="Activer l’alerte", exact=False)
    place_select = alerts.get_by_role("combobox", name="Lieu à surveiller")
    fuel_select = alerts.get_by_role("combobox", name="Carburant", exact=True)
    radius_select = alerts.get_by_role("combobox", name="Rayon", exact=True)
    expect(place_select).to_have_text("Ma position")
    expect(radius_select).to_have_text("5 km")
    place_select.click()
    expect(page.get_by_role("option", name="Ma position", selected=True)).to_be_visible()
    page.get_by_role("option", name="Choisir une adresse").click()
    expect(place_select).to_have_attribute("aria-expanded", "false")
    activate.click()
    expect(alerts.get_by_text("Choisis une adresse dans les suggestions.")).to_be_visible()
    assert "alerts/add" not in calls
    address = alerts.get_by_role("combobox", name="Adresse à surveiller")
    address.fill("10 rue de Paris")
    expect(alerts.get_by_role("option", name="10 Rue de Paris, Vincennes")).to_be_visible()
    address.press("ArrowDown")
    address.press("Enter")
    expect(address).to_have_value("10 Rue de Paris, Vincennes")
    fuel_select.press("ArrowDown")
    fuels = page.get_by_role("listbox", name="Carburant", exact=True)
    expect(fuels.get_by_role("option")).to_have_count(6)
    expect(fuels.get_by_role("option", selected=True).locator(".cr-ui-select-check")).to_be_visible()
    if "PLUS_SCREENSHOTS_DIR" in environ:
        page.screenshot(path=Path(environ["PLUS_SCREENSHOTS_DIR"]) / "alertes-menu-carburant-android.png", animations="disabled")
    fuels.get_by_role("option", name="E10", exact=True).click()
    expect(fuel_select).to_have_text("E10")
    expect(fuels).to_be_hidden()
    activate.click()
    confirmation.get_by_role("button", name="Plus tard").click()
    assert "alerts/add" not in calls
    activate.click()
    expect(confirmation.get_by_text("Il te restera 5 crédits.")).to_be_visible()
    confirmation.get_by_role("button", name="Utiliser 1 crédit").click()
    saved_alert = alerts.locator(".cr-alert-card")
    expect(saved_alert.get_by_text("10 Rue de Paris, Vincennes")).to_be_visible()
    expect(saved_alert.get_by_text("E10 · 5 km · seuil 3 %")).to_be_visible()
    expect(page.get_by_text("Alerte activée", exact=True)).to_be_visible()
    expect(page.locator("#crHeaderCreditCount")).to_have_text("5")
    saved_alert.locator("summary").click()
    saved_alert.get_by_role("button", name="Modifier").click()
    expect(fuel_select).to_have_text("E10")
    radius_select.click()
    radii = page.get_by_role("listbox", name="Rayon", exact=True)
    expect(radii.get_by_role("option")).to_have_count(4)
    radii.get_by_role("option", name="20 km", exact=True).click()
    expect(radius_select).to_have_text("20 km")
    alerts.get_by_role("slider").press("ArrowRight")
    alerts.get_by_role("button", name="Enregistrer les modifications").click()
    expect(saved_alert.get_by_text("E10 · 20 km · seuil 4 %")).to_be_visible()
    saved_alert.locator("summary").click()
    saved_alert.get_by_role("button", name="Désactiver").click()
    expect(saved_alert.get_by_text("En pause", exact=True)).to_be_visible()
    saved_alert.locator("summary").click()
    saved_alert.get_by_role("button", name="Réactiver").click()
    expect(saved_alert.get_by_text("Active", exact=True)).to_be_visible()
    expect(confirmation).to_be_hidden()
    expect(page.locator("#crHeaderCreditCount")).to_have_text("5")
    saved_alert.locator("summary").click()
    saved_alert.get_by_role("button", name="Supprimer").click()
    removal = page.get_by_role("dialog", name="Supprimer cette alerte ?")
    removal.get_by_role("button", name="Supprimer").click()
    expect(saved_alert).to_have_count(0)
    page.get_by_role("button", name="Menu", exact=True).click()
    page.locator("#crV07Main").get_by_role("button", name="CarburantRadar Plus", exact=True).click()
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
    expect(page.locator("#crV07Title")).to_have_text("Menu")
    page.locator("#crV07Close").click()
    expect(alerts.locator("[data-alert-cost]")).to_be_hidden()
    activate.click()
    expect(saved_alert.get_by_text("Ma position", exact=True)).to_be_visible()
    expect(confirmation).to_be_hidden()
    expect(page.locator("#crHeaderCreditCount")).to_have_text("5")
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
        test_billing = name != "pc"
        portal_label = "Gérer mon abonnement de test" if test_billing else "Gérer mon abonnement"
        attempts = [0]
        return_from_stripe = [False]

        def billing_response(route):
            request = route.request
            if request.method == "POST" and request.url.endswith("/plus/status"):
                returning = return_from_stripe[0] and request.post_data_json.get("refresh") is True
                if returning:
                    attempts[0] += 1
                active = return_from_stripe[0] and attempts[0] >= 2
                expiry = 4102444800000 if active else None
                route.fulfill(json={
                    "credits": 5, "nextClaimAt": None, "history": [],
                    **({"rewards": {"mode": "simulation", "limit": 10, "remaining": 10}} if test_billing else {}),
                    "analysis": {"expires": None}, "trip": True, "alertsPreview": True,
                    "alerts": [{"id": "alert-fixture", "name": "10 Rue de Paris, Vincennes", "carburant": "E10",
                                "rayon": 20, "seuil": 4, "active": True, "lat": 48.84, "lon": 2.43}],
                    "plus": {"active": active, "lifetime": False, "until": expiry},
                    "billing": {"test": test_billing, "amounts": {"month": 100 if test_billing else 99, "year": 1000 if test_billing else 999},
                                "hasCustomer": active, "canCheckout": not active,
                                "subscription": {"plan": "month", "status": "active", "paidUntil": expiry,
                                                 "periodEnd": expiry, "cancelAtPeriodEnd": True} if active else None},
                }, headers={"access-control-allow-origin": "*"})
            else:
                respond(route)

        page.route("**/*", billing_response)
        page.add_init_script("""localStorage.setItem('cr_onboarding_vu', 'true');
            localStorage.setItem('cr_tuto_vu', 'true');
            localStorage.setItem('cr_account_token', 'session-fixture');
            localStorage.setItem('cr_vehicles', JSON.stringify([
                {id:'fixture', nom:'Véhicule E85', reservoir:45, conso:6, type:'e85'}
            ]));
            localStorage.setItem('cr_vehicle_default', 'fixture');""")
        if name == "android":
            page.add_init_script("localStorage.setItem('cr_preferred_fuel', 'SP98');")
        page.goto(ORIGIN + "/france/")
        expect(page.locator("#splash")).to_be_hidden()
        expect(page.get_by_role("button", name="Crédits disponibles : 5")).to_be_visible()
        page.get_by_role("button", name="Menu", exact=True).click()
        page.locator("#crV07Main").get_by_role("button", name="Mes alertes", exact=True).click()
        current_alerts = page.locator("#page-alertes-plus")
        expect(current_alerts.get_by_role("heading", name="Nouvelle alerte")).to_be_visible()
        expect(current_alerts.get_by_role("combobox")).to_have_count(3)
        expect(current_alerts.get_by_role("combobox", name="Carburant", exact=True)).to_have_text(
            "SP98" if name == "android" else "E85")
        expect(current_alerts.get_by_role("combobox", name="Lieu à surveiller")).to_have_text("Ma position")
        expect(current_alerts.get_by_role("combobox", name="Rayon", exact=True)).to_have_text("5 km")
        expect(current_alerts.get_by_text("E10 · 20 km · seuil 4 %")).to_be_visible()
        if name in ("android", "iphone"):
            assert current_alerts.locator(".cr-alert-form").bounding_box()["height"] <= 400
        assert current_alerts.evaluate("element => element.scrollWidth <= element.clientWidth")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if "PLUS_SCREENSHOTS_DIR" in environ:
            screenshots = Path(environ["PLUS_SCREENSHOTS_DIR"])
            screenshots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=screenshots / f"alertes-{name}.png", animations="disabled", full_page=True)
        current_alerts.get_by_role("button", name="Retour").click()
        expect(page.locator("#crV07Title")).to_have_text("Menu")
        page.locator("#crV07Close").click()
        page.get_by_role("button", name="Crédits disponibles : 5").click()
        current_credits = page.locator("#page-credits")
        expect(current_credits.get_by_role("heading", name="Mes crédits")).to_be_visible()
        if test_billing:
            expect(current_credits.locator("[data-ad-remaining]")).to_have_text("10/10")
        else:
            expect(current_credits.locator("[data-ad-remaining]")).to_be_hidden()
        if "PLUS_SCREENSHOTS_DIR" in environ:
            screenshots = Path(environ["PLUS_SCREENSHOTS_DIR"])
            screenshots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=screenshots / f"credits-{name}.png", animations="disabled", full_page=True)
        current_credits.get_by_role("button", name="Passer à CarburantRadar Plus", exact=False).click()
        plus = page.locator("#page-plus")
        expect(plus.get_by_text("−16,67 %" if test_billing else "−15,91 %")).to_be_visible()
        expect(plus.locator("[data-plus-price=month]")).to_have_text("1 €" if test_billing else "0,99 €")
        expect(plus.locator("[data-plus-price=year]")).to_have_text("10 €" if test_billing else "9,99 €")
        expect(plus.get_by_text("Activation des alertes incluse", exact=True)).to_be_visible()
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
        confirmation_text = "Abonnement de test confirmé." if test_billing else "Abonnement confirmé."
        expect(plus.get_by_text(confirmation_text)).to_be_visible(timeout=12000)
        expect(plus.get_by_text("Offre mensuelle · " + ("1 €/mois" if test_billing else "0,99 €/mois"), exact=False)).to_be_visible()
        expect(plus.get_by_role("button", name="Choisir l’offre mensuelle")).to_be_hidden()
        expect(plus.get_by_role("button", name=portal_label, exact=True)).to_be_visible()
        expect(plus.get_by_text("Vérification de ton abonnement…")).to_be_hidden()
        expect(plus.get_by_text("Fin de l’abonnement le", exact=False)).to_be_visible()
        page.get_by_role("button", name="Crédits disponibles : 5").click()
        expect(current_credits.get_by_text("Ton abonnement est actif")).to_be_visible()
        expect(current_credits.locator("[data-credit-plus]")).to_be_hidden()
        if "PLUS_SCREENSHOTS_DIR" in environ:
            page.screenshot(path=screenshots / f"credits-plus-actif-{name}.png", animations="disabled", full_page=True)
        current_credits.get_by_role("button", name="Gérer mon abonnement").click()
        expect(plus.get_by_role("button", name=portal_label, exact=True)).to_be_visible()
        screen.close()
    browser.close()
