"""Priorité éditoriale, sans prédiction du nombre de vues."""

from collections import defaultdict
from datetime import timedelta
from statistics import median, mean
from donnees import VILLES_POIDS
from planning_editorial import identite_commune
from planning_quotidien import slugify


def potentiels(mesures):
    # Le retour utilisateur sur Saint-Denis est un signal initial, pas une mesure J+1.
    base = {**VILLES_POIDS, "saint-denis": 5}
    groupes = defaultdict(list)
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
        groupes[identite_commune(slugify(v[0]))].append(n)
    if not groupes:
        return base
    reference = max(1, median(n for ns in groupes.values() for n in ns))
    for ville, ns in groupes.items():
        # Deux observations de poids initial pour amortir un succès isolé.
        score = min(12, 3 * median(ns) / reference)
        base[ville] = (2 * base.get(ville, 1) + len(ns) * score) / (2 + len(ns))
    return base


def priorite(villes, scores, ecart):
    audience = mean(scores.get(identite_commune(v), 1) for v in villes)
    return audience + min(abs(float(ecart)), 0.30) * 5, abs(float(ecart))


def recentes(jour, historique):
    return {
        identite_commune(v)
        for d, s in historique
        if jour - d < timedelta(days=21)
        for v in s.villes
    }
