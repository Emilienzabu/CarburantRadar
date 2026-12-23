"""Priorité éditoriale, sans prédiction du nombre de vues."""

from collections import defaultdict
from statistics import median, mean
from performance import visionnage_pct
from donnees import VILLES_POIDS
from planning_editorial import identite_commune, villes_recentes as recentes
from planning_quotidien import slugify


def potentiels(mesures):
    # Le retour utilisateur sur Saint-Denis est un signal initial, pas une mesure J+1.
    base = {**VILLES_POIDS, "saint-denis": 5}
    groupes = defaultdict(list)
    retention = defaultdict(list)
    vus = set()
    for m in mesures:
        if (
            not isinstance(m, dict)
            or m.get("plateforme") != "instagram"
            or m.get("horizon_jours") != 1
            or m.get("organique") is False
        ):
            continue
        if m.get("categorie") not in (
            "ville",
            "ville_du_jour",
            "ville_avant_maintenant",
        ):
            continue
        v = m.get("villes") or [m.get("ville")]
        n = m.get("vues")
        video = m.get("video_id")
        if (
            not isinstance(v, (list, tuple))
            or len(v) != 1
            or not isinstance(v[0], str)
            or not v[0]
            or type(n) != int
            or n < 0
            or not isinstance(video, str)
            or not video
            or video in vus
        ):
            continue
        vus.add(video)
        ville = identite_commune(slugify(v[0]))
        groupes[ville].append(n)
        pct = visionnage_pct(m)
        if pct is not None and n > 0 and m.get("organique") is True:
            genre = "evolution" if m["categorie"] == "ville_avant_maintenant" else "ville"
            retention[genre, m.get("identite_visuelle")].append((ville, pct))
    if not groupes:
        return base
    reference = max(1, median(n for ns in groupes.values() for n in ns))
    # Comparer la part regardée à format et style identiques.
    correction = defaultdict(float)
    for lot in retention.values():
        if len(lot) < 8:
            continue
        cible = median(pct for _, pct in lot)
        if cible <= 0:
            continue
        par_ville = defaultdict(list)
        for ville, pct in lot:
            par_ville[ville].append(pct)
        for ville, valeurs in par_ville.items():
            if len(valeurs) < 2:
                continue
            facteur = max(.85, min(1.15, median(valeurs) / cible))
            # Pondérer uniquement la fraction de l'historique documentée.
            correction[ville] += (facteur - 1) * len(valeurs)
    for ville, ns in groupes.items():
        # Une seule vidéo peut signaler un potentiel, sans atteindre le plafond.
        # À deux vidéos, ajouter la référence évite que la moyenne des deux
        # extrêmes soit interprétée comme une audience habituelle.
        if len(ns) == 1:
            audience = min(ns[0], 2 * reference)
        elif len(ns) == 2:
            audience = median([*ns, reference])
        else:
            audience = median(ns)
        score = min(12, 3 * audience / reference * (1 + correction[ville] / len(ns)))
        base[ville] = (2 * base.get(ville, 1) + len(ns) * score) / (2 + len(ns))
    return base


def priorite(villes, scores, ecart):
    audience = mean(scores.get(identite_commune(v), 1) for v in villes)
    return audience + min(abs(float(ecart)), 0.30) * 5, abs(float(ecart))
