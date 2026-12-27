from os import environ
from pathlib import Path
from re import compile as pattern

from playwright.sync_api import expect, sync_playwright


ORIGIN = "http://localhost:8765"
ROOT = Path(__file__).resolve().parents[1]
ASSETS = {
    "/france/": ("france/index.html", "text/html"),
    "/espagne/": ("espagne/index.html", "text/html"),
    "/italie/": ("italie/index.html", "text/html"),
    "/france/ui.js": ("france/ui.js", "application/javascript"),
    "/france/ui.css": ("france/ui.css", "text/css"),
    "/france/swipe.js": ("france/swipe.js", "application/javascript"),
    "/france/swipe.css": ("france/swipe.css", "text/css"),
    "/france/plus.js": ("france/plus.js", "application/javascript"),
    "/france/plus.css": ("france/plus.css", "text/css"),
    "/france/plus-rewarded.mjs": ("france/plus-rewarded.mjs", "application/javascript"),
    "/icons/icon-96.png": ("icons/icon-96.png", "image/png"),
}


def respond(route):
    asset = ASSETS.get(route.request.url.removeprefix(ORIGIN))
    if asset:
        filename, mime = asset
        route.fulfill(body=(ROOT / filename).read_bytes(), content_type=mime)
    elif route.request.url.startswith("https://unpkg.com/leaflet@1.9.4/dist/"):
        route.continue_()
    else:
        route.abort()


def setup(context, path="/france/"):
    page = context.new_page()
    dialogs = []
    def dismiss(dialog):
        dialogs.append(dialog.type)
        dialog.dismiss()
    page.on("dialog", dismiss)
    page.route("**/*", respond)
    page.add_init_script("""
      localStorage.setItem('cr_onboarding_vu', 'true');
      localStorage.setItem('cr_tuto_vu', 'true');
      localStorage.setItem('cr_vehicles', JSON.stringify([
        { id: 'small', nom: 'Citadine', reservoir: 42, conso: 5.3, type: null },
        { id: 'long', nom: 'Familiale', reservoir: 55, conso: 6.5, type: null }
      ]));
      localStorage.setItem('cr_vehicle_default', 'small');
      localStorage.setItem('cr_reps', JSON.stringify([{name: 'Travail', lat: 48.8, lon: 2.3}]));
    """)
    page.goto(ORIGIN + path)
    expect(page.locator("#splash")).to_be_hidden()
    return page, dialogs


def check_layout(browser, profile, options):
    with browser.new_context(**options, locale="fr-FR", service_workers="block") as context:
        page, dialogs = setup(context)
        page.locator("#nav-trajet").click()
        position = page.get_by_role("radio", name="Ma position")
        position.focus()
        position.press("ArrowRight")
        expect(page.get_by_role("radio", name="Saisir une adresse")).to_be_checked()
        expect(page.locator("#trajetOrigine")).to_be_visible()

        trip = page.locator("#page-trajet")
        trip.get_by_role("radio", name="E10", exact=True).check()
        expect(page.locator("#trajetCarb")).to_have_value("E10")
        expect(page.locator("#trajetCarb")).to_be_hidden()
        car = trip.get_by_role("combobox", name="Choisir un véhicule")
        car.focus()
        car.press("ArrowDown")
        menu = page.get_by_role("listbox", name="Choisir un véhicule")
        expect(menu).to_be_visible()
        expect(menu.get_by_role("option", name="Citadine", selected=True)).to_be_visible()
        assert menu.evaluate("(el) => el.getBoundingClientRect().right <= document.documentElement.clientWidth")
        car.press("End")
        car.press("Enter")
        expect(car).to_be_focused()
        expect(car).to_have_text("Familiale")
        expect(menu).to_be_hidden()

        car.click()
        expect(menu).to_be_visible()
        page.locator("header").click(position={"x": 4, "y": 4})
        expect(menu).to_be_hidden()
        car.click()
        car.press("Escape")
        expect(menu).to_be_hidden()
        expect(car).to_be_focused()

        fill_info = trip.get_by_role("button", name="Comprendre le pourcentage à acheter")
        fill_info.click()
        info = page.get_by_role("dialog", name="Quantité de carburant")
        expect(info).to_be_visible()
        info.get_by_role("button", name="Compris").click()
        expect(fill_info).to_be_focused()

        page.get_by_role("button", name="Menu", exact=True).click()
        page.get_by_role("button", name="Véhicules et réglages", exact=True).click()
        theme = page.get_by_role("checkbox", name="Activer le thème clair")
        theme.focus()
        theme.press("Space")
        expect(page.locator("html")).to_have_attribute("data-theme", "light")
        theme.press("Space")
        delete = page.locator("#crVehiclesCard").get_by_role("button", name="Supprimer").last
        delete.click()
        confirm = page.get_by_role("dialog", name="Supprimer ce véhicule ?")
        expect(confirm.get_by_role("button", name="Annuler")).to_be_focused()
        page.keyboard.press("Escape")
        expect(delete).to_be_focused()
        expect(page.locator("#crVehiclesCard .cr-vrow")).to_have_count(2)
        delete.click()
        confirm.get_by_role("button", name="Supprimer").click()
        expect(page.locator("#crVehiclesCard .cr-vrow")).to_have_count(1)
        assert page.evaluate("document.documentElement.scrollWidth === document.documentElement.clientWidth"), profile
        assert not dialogs

        screenshot_dir = environ.get("PLUS_SCREENSHOTS_DIR")
        if screenshot_dir:
            page.evaluate("closeMenu()")
            car.click()
            output = Path(screenshot_dir)
            output.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(output / f"selection-{profile}.png"), animations="disabled")
        print(f"{profile} : sélections, clavier, focus, panneau, confirmation et dimensions")


def check_localized_apps(browser):
    for path, fuel, title in [
        ("/espagne/", "SP98", "Análisis de precios"),
        ("/italie/", "Gasolio", "Analisi dei prezzi"),
    ]:
        with browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block") as context:
            page, dialogs = setup(context, path)
            page.locator("#nav-trajet").click()
            page.locator("#page-trajet").get_by_role("radio", name=fuel, exact=True).check()
            expect(page.locator("#trajetCarb")).to_be_hidden()
            page.locator("#nav-analyse").click()
            expect(page.locator("#nav-analyse")).to_have_attribute("aria-current", "page")
            expect(page.locator("#page-analyse").get_by_text(title, exact=True)).to_be_visible()
            assert not dialogs
            print(f"{path} : sélection du carburant et analyse localisée")


def check_localized_swipes(browser, path, profile, options):
    with browser.new_context(**options, service_workers="block") as context:
        page, dialogs = setup(context, path)
        cdp = context.new_cdp_session(page)
        header = page.locator("header .h1").bounding_box()
        x = header["x"] + header["width"] / 2
        y = header["y"] + header["height"] / 2
        price_requests = []

        def monitor(request):
            if "carburant-proxy." in request.url or "/route/v1/" in request.url:
                price_requests.append(request.url)

        def drag(start_x, start_y, delta):
            cdp.send("Input.dispatchTouchEvent", {
                "type": "touchStart", "touchPoints": [{"x": start_x, "y": start_y}],
            })
            for step in range(1, 7):
                cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [
                    {"x": start_x + delta * step / 6, "y": start_y},
                ]})
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

        def active(name):
            expect(page.locator(f"#nav-{name}")).to_have_attribute("aria-current", "page")
            expect(page.locator(f"#page-{name}")).to_have_class(pattern(r"\bactive\b"))

        page.on("request", monitor)
        active("radar")
        page.evaluate("document.querySelector('#content').style.minHeight='1600px'; scrollTo(0,140)")
        expect(page.locator("#nav-radar")).to_have_class(pattern(r"\bactive\b"))
        assert page.evaluate("scrollY") == 140
        drag(x, y, -110)
        active("trajet")
        expect(page.locator("#page-trajet")).to_have_class(pattern("cr-swipe-arrived"))
        assert page.locator("#page-trajet").evaluate("(el) => getComputedStyle(el).animationName") == "none"
        page.evaluate("""() => {
          document.getElementById('trajetDest').value = 'Verona';
          const fuel = document.getElementById('trajetCarb');
          fuel.selectedIndex = fuel.options.length - 1;
          crUi.refreshSelect(fuel);
          document.getElementById('trajetResult').textContent = 'Résultat déjà affiché';
        }""")
        fuel = page.locator("#trajetCarb").input_value()
        drag(x, y, -110)
        expect(page.locator("html")).not_to_have_class(pattern("cr-swipe-active"))
        active("analyse")
        expect(page.locator("#page-analyse")).to_be_visible()
        drag(x, y, -110)
        expect(page.locator("html")).not_to_have_class(pattern("cr-swipe-active"))
        active("analyse")
        drag(x, y, 130)
        active("trajet")
        expect(page.locator("#page-analyse")).to_be_hidden()
        expect(page.locator(".cr-ui-notice")).to_have_count(0)

        drag(x, y, 130)
        active("radar")
        assert page.evaluate("scrollY") == 140
        drag(x, y, 130)
        active("map")
        page.wait_for_function("() => typeof window.map?.getCenter === 'function'")
        before = page.evaluate("map.getCenter().lng")
        drag(page.viewport_size["width"] * 0.65, 150, -100)
        page.wait_for_function("(lon) => Math.abs(map.getCenter().lng - lon) > 0.001", arg=before)
        active("map")
        drag(x, y, -110)
        active("radar")
        drag(x, y, -110)
        active("trajet")
        expect(page.locator("#trajetDest")).to_have_value("Verona")
        expect(page.locator("#trajetCarb")).to_have_value(fuel)
        expect(page.locator("#trajetResult")).to_have_text("Résultat déjà affiché")

        page.locator("header .menu-btn").tap()
        expect(page.locator("#sideMenu")).to_have_class(pattern(r"\bon\b"))
        drag(x, y, 130)
        active("trajet")
        page.evaluate("closeMenu()")
        page.locator("#nav-radar").click()
        active("radar")
        assert not price_requests and not dialogs
        print(f"{path} {profile} : swipe, carte, onglet limite, défilement et résultats conservés")


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    profiles = {
        "android": pw.devices["Pixel 7"],
        "format-iphone": pw.devices["iPhone 13"],
        "tablette-portrait": {"viewport": {"width": 820, "height": 1180}, "has_touch": True},
        "tablette-paysage": {"viewport": {"width": 1180, "height": 820}, "has_touch": True},
        "pc": {"viewport": {"width": 1440, "height": 900}},
    }
    for profile, options in profiles.items():
        check_layout(browser, profile, options)
    check_localized_apps(browser)
    for path in ("/espagne/", "/italie/"):
        for profile in ("android", "tablette-portrait", "tablette-paysage"):
            check_localized_swipes(browser, path, profile, profiles[profile])
    browser.close()
