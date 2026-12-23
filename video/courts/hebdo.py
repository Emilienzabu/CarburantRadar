"""Bilans privés calculés sur des semaines closes en heure de Paris."""
from collections import defaultdict
from datetime import datetime, time, timedelta
from statistics import median
from courts.adaptation import PARIS, meilleur
from performance import instant, mesures_eligibles


def synthese(mesures, jour):
    lundi = datetime.combine(jour - timedelta(days=jour.weekday()), time(), PARIS)
    groupes = defaultdict(list)
    for m in mesures_eligibles(mesures):
        j = m["horizon_jours"]
        if j not in (2, 7) or m.get("identite_visuelle") != "ambre-v1":
            continue
        age = (lundi.timestamp() - instant(m["publie_le"]).timestamp()) / 3600
        if not 180 <= age < 180 + 28 * 24 or instant(m["mesure_le"]) >= lundi:
            continue
        cat = m.get("categorie")
        villes = m.get("villes") or []
        for axe, valeur in (("format", cat), ("accroche", m.get("variante")),
                            ("ville", villes[0] if len(villes) == 1 else None)):
            if isinstance(valeur, str) and valeur:
                groupes[m["plateforme"], j, cat, axe, valeur].append(m)
    recap = []
    for (plateforme, j, cat, axe, valeur), lot in groupes.items():
        recap.append(dict(plateforme=plateforme, jours=j, categorie=cat, axe=axe,
                          valeur=valeur, n=len(lot), vues_medianes=median(m["vues"] for m in lot)))
    choix = None
    for a, b in (("ville", "montant"), ("montant", "ville")):
        def lot(j, variante):
            return groupes["instagram", j, "ville_du_jour", "accroche", variante]
        if all(meilleur(lot(j, a), lot(j, b), 3) for j in (2, 7)):
            choix = a
            break
    return dict(semaine=lundi.date().isoformat(), comparaisons=recap, accroche=choix,
                proposition=f"Tester davantage les ouvertures par {choix}" if choix else "Continuer l’alternance")


def ouverture(mesures, jour, creneau):
    index = jour.toordinal() + int(creneau == "soir")
    choix = synthese(mesures, jour)["accroche"]
    if choix is None:
        return index % 2
    return int((choix == "montant") != (index % 4 == 0))
