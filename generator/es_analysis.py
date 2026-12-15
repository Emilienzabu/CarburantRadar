"""Publish measured daily prices for the Spanish Analysis screen."""
from datetime import timedelta
import urllib.error
import urllib.request
from zoneinfo import ZoneInfo

import datacache
from render_common import SITE_URL

DIRECTORY = "donnees/espagne-historique"
ARCHIVE = f"{DIRECTORY}/archive.json.gz"
FUELS = ("gazole", "sp95", "sp98", "e10", "e85", "gplc")
MADRID = ZoneInfo("Europe/Madrid")


def previous_history():
    try:
        with urllib.request.urlopen(f"{SITE_URL}/{ARCHIVE}", timeout=25) as response:
            loaded = datacache.decode(response.read())
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return {}
        raise
    if loaded.get("version") != 1 or not isinstance(loaded.get("provinces"), dict):
        raise ValueError("Format inconnu de l’historique espagnol")
    return loaded["provinces"]


def publish(root, stations, observed):
    provinces = previous_history()
    if stations:
        day = observed.astimezone(MADRID).date()
        cutoff = (day - timedelta(days=365)).isoformat()
        day = day.isoformat()
        for station in stations:
            province = station["dep_code"]
            if len(province) != 2 or not province.isascii() or not province.isdecimal() or not station["p"]:
                continue
            sid = station["id"].removeprefix("ES")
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
        datacache.save(root, f"{DIRECTORY}/{province}.json.gz", group)
    datacache.save(root, f"{DIRECTORY}/index.json.gz", index)
    datacache.save(root, ARCHIVE, {"version": 1, "provinces": provinces})
