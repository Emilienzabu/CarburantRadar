"""Planification éditoriale indépendante du workflow de publication."""
import re
from collections import Counter
from dataclasses import dataclass
from datetime import date, timedelta

LOCALES = {"ville_du_jour": 1, "ville_avant_maintenant": 1, "ville_contre_ville": 2}
EXPLICATIVES = {"astuce", "fonctionnement", "avantage"}
CATEGORIES = LOCALES.keys() | EXPLICATIVES
CARBURANTS_VILLE = ("gazole", "e10")
CARBURANTS = ("gazole", "e10", "sp98", "e85", "gplc", "sp95")
SCENARIOS_APP = {
    "rayon": ("fonctionnement", "Comment élargir le rayon dans Radar",
              "Change le rayon sous le choix du carburant pour chercher plus loin autour de toi."),
    "analyse": ("fonctionnement", "Comment lire l’évolution des prix dans Analyse",
                "Ouvre Analyse, déplie la moyenne de ta zone et choisis la période du graphique."),
    "carte": ("fonctionnement", "Comment repérer les prix sur la carte",
              "Ouvre Carte et repère les prix affichés au niveau des stations."),
    "detour": ("avantage", "Une station moins chère vaut-elle le détour ?",
               "Compare le coût estimé de ton trajet avec et sans détour à la station."),
}


@dataclass(frozen=True)
class Sujet:
    categorie: str
    villes: tuple[str, ...] = ()
    carburant: str | None = None
    sujet: str | None = None


def identite_commune(slug):
    """Un suffixe départemental peut apparaître quand le flux découvre un homonyme."""
    return re.sub(r"-(?:\d{2,3}|2[ab])$", "", slug)


def choisir(jour: date, candidats, historique):
    """Renvoie jusqu'à deux sujets supplémentaires. L'ordre des candidats tranche les égalités."""
    historique = list(historique)
    mois = Counter(s.categorie for d, s in historique if (d.year, d.month) == (jour.year, jour.month))
    villes = {identite_commune(ville) for _, s in historique for ville in s.villes}
    derniere_diffusion = {}
    for d, s in historique:
        if s.sujet:
            cle = (s.categorie, s.sujet)
            derniere_diffusion[cle] = max(d, derniere_diffusion.get(cle, date.min))
    date_repetition = jour - timedelta(days=7)
    carburants = Counter((s.categorie, s.carburant) for _, s in historique if s.carburant)
    retenus = []
    selection_du_jour = [s for d, s in historique if d == jour]
    candidats = list(candidats)
    for _ in range(max(0, 2 - sum(d == jour for d, _ in historique))):
        eligibles = [s for s in candidats if s.categorie in CATEGORIES
                     and len(s.villes) == LOCALES.get(s.categorie, 0)
                     and len({identite_commune(v) for v in s.villes}) == len(s.villes)
                     and all(v and identite_commune(v) not in villes for v in s.villes)
                     and (s.carburant in CARBURANTS_VILLE if s.villes else s.carburant in (*CARBURANTS, None))
                     and (s.categorie in EXPLICATIVES or s.categorie == "ville_du_jour" or mois[s.categorie] < 2)
                     and (s.categorie in LOCALES or (s.sujet and
                          derniere_diffusion.get((s.categorie, s.sujet), date.min) <= date_repetition))]
        if not eligibles:
            break
        # Mercredi et dimanche sont consacrés aux formats explicatifs.
        ville_prevue = jour.weekday() not in (2, 6) and not any(s.villes for s in selection_du_jour)
        explicatives = [s for s in eligibles if s.categorie in EXPLICATIVES]
        locales = [s for s in eligibles if s.categorie in LOCALES]
        if explicatives and (not ville_prevue or not locales):
            precedente = selection_du_jour[-1].categorie if selection_du_jour else None
            s = min(explicatives, key=lambda s: (
                s.categorie == precedente,
                derniere_diffusion.get((s.categorie, s.sujet), date.min),
            ))
        else:
            categorie = locales[0].categorie
            s = min((s for s in locales if s.categorie == categorie),
                    key=lambda s: carburants[s.categorie, s.carburant])
        retenus.append(s)
        selection_du_jour.append(s)
        villes.update(map(identite_commune, s.villes))
        if s.sujet:
            derniere_diffusion[(s.categorie, s.sujet)] = jour
        mois[s.categorie] += 1
        carburants[s.categorie, s.carburant] += 1
    return retenus
