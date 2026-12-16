"""Publish measured daily prices for the Spanish and Italian Analysis screens."""
from datetime import timedelta
import urllib.error
import urllib.request
from zoneinfo import ZoneInfo

import datacache
from render_common import SITE_URL

COUNTRIES = {
    "espagne": ("Europe/Madrid", "ES"),
    "italie": ("Europe/Rome", "IT"),
}
FUELS = ("gazole", "sp95", "sp98", "e10", "e85", "gplc")


def previous_history(archive):
    try:
        with urllib.request.urlopen(f"{SITE_URL}/{archive}", timeout=25) as response:
            loaded = datacache.decode(response.read())
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return {}
        raise
    if loaded.get("version") != 1 or not isinstance(loaded.get("provinces"), dict):
        raise ValueError("Format inconnu de l’historique")
    return loaded["provinces"]


def publish(root, stations, observed, country="espagne"):
    timezone, prefix = COUNTRIES[country]
    directory = f"donnees/{country}-historique"
    archive = f"{directory}/archive.json.gz"
    provinces = previous_history(archive)
    if stations:
        day = observed.astimezone(ZoneInfo(timezone)).date()
        cutoff = (day - timedelta(days=365)).isoformat()
        day = day.isoformat()
        for station in stations:
            province = station["dep_code"]
            valid_province = province.isdecimal() if country == "espagne" else province.isalpha()
            if len(province) != 2 or not province.isascii() or not valid_province or not station["p"]:
                continue
            sid = station["id"].removeprefix(prefix)
            if not sid:
                continue
            group = provinces.setdefault(province, {})
            entry = group.setdefault(sid, [station["lat"], station["lon"], station["cp"], station["adr"], station["ville"], {}])
            entry[-1][day] = [round(station["p"][fuel] * 1000) if fuel in station["p"] else None for fuel in FUELS]
        for province, group in tuple(provinces.items()):
            for sid, entry in tuple(group.items()):
                entry[-1] = {d: prices for d, prices in entry[-1].items() if d >= cutoff}
                if not entry[-1]:
                    del group[sid]
            if not group:
                del provinces[province]

    index = {}
    for province, group in provinces.items():
        latitudes = [r[0] for r in group.values()]
        longitudes = [r[1] for r in group.values()]
        index[province] = [min(latitudes), min(longitudes), max(latitudes), max(longitudes)]
        datacache.save(root, f"{directory}/{province}.json.gz", group)
    datacache.save(root, f"{directory}/index.json.gz", index)
    datacache.save(root, archive, {"version": 1, "provinces": provinces})
