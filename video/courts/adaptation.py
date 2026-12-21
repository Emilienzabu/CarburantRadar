"""Décisions hebdomadaires sur des relevés Instagram comparables."""
from collections import defaultdict
from datetime import timedelta, datetime, time
from statistics import median
from zoneinfo import ZoneInfo
from performance import mesures_eligibles, instant

PARIS = ZoneInfo("Europe/Paris")
FORMATS = {"astuce": "conseil", "ville_du_jour": "ville"}


def meilleur(a, b, minimum):
    if min(len(a), len(b)) < minimum:
        return False
    va, vb = (median(m["vues"] for m in g) for g in (a, b))
    if va < max(1, vb * 1.25):
        return False
    # Une durée manquante ne vaut jamais zéro.
    da, db = ([m["visionnage_moyen_ms"] for m in g
               if type(m.get("visionnage_moyen_ms")) is int] for g in (a, b))
    return min(len(da), len(db)) >= minimum and median(da) >= median(db)


def decision(mesures, jour, creneau, initial):
    # Dernières fenêtres de 48–60 h entièrement closes avant lundi.
    lundi = datetime.combine(jour - timedelta(days=jour.weekday()), time(), PARIS)
    fin = lundi.timestamp() - 60 * 3600
    formats, heures = defaultdict(list), defaultdict(list)
    for m in mesures_eligibles(mesures):
        if (m["plateforme"] != "instagram" or m["horizon_jours"] != 2
                or m.get("identite_visuelle") != "ambre-v1"):
            continue
        date = instant(m["publie_le"]).astimezone(PARIS)
        if not fin - 28 * 86400 <= date.timestamp() < fin:
            continue
        genre = FORMATS.get(m.get("categorie"))
        if genre:
            formats[genre].append(m)
        if m.get("creneau") == creneau:
            heures[genre or m.get("categorie"), date.hour].append(m)
    genre = initial
    # Vendredi et samedi, l'autre créneau reste respectivement détour et appli.
    if jour.weekday() == 4 and creneau == "matin" and meilleur(formats["conseil"], formats["ville"], 8):
        genre = "conseil"
    elif jour.weekday() == 5 and creneau == "soir" and meilleur(formats["ville"], formats["conseil"], 8):
        genre = "ville"
    debut = 7 if creneau == "matin" else 17
    candidats = range(debut, debut + 4)
    valides = [h for h in candidats if len(heures[genre, h]) >= 4]
    cible = None
    if len(valides) >= 2:
        premier, second = sorted(valides, key=lambda h: median(
            m["vues"] for m in heures[genre, h]), reverse=True)[:2]
        if meilleur(heures[genre, premier], heures[genre, second], 4):
            cible = premier
    return genre, cible


def attente(maintenant, cible):
    if cible is None:
        return 0
    local = maintenant.astimezone(PARIS)
    secondes = (local.replace(hour=cible, minute=0, second=0, microsecond=0) - local).total_seconds()
    return int(secondes) if 0 < secondes <= 3600 else 0
