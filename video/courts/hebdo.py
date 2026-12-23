"""Bilans privés calculés sur des semaines closes en heure de Paris."""
from collections import defaultdict
from datetime import datetime, time, timedelta
from statistics import median
from courts.adaptation import PARIS, meilleur, lots_comparables
from performance import instant, mesures_eligibles


def indicateurs_question(lot):
    """Comparer la vidéo médiane au total sur les mêmes compteurs renseignés."""
    paires = [(m["vues"], m["commentaires"]) for m in lot
              if m["vues"] > 0 and type(m.get("commentaires")) is int
              and m["commentaires"] >= 0]
    vues = sum(v for v, _ in paires)
    commentaires = sum(c for _, c in paires)
    taux = [1000 * c / v for v, c in paires]
    return dict(
        n_taux=len(paires),
        vues_avec_compteur=vues if paires else None,
        commentaires_total=commentaires if paires else None,
        videos_commentees=sum(c > 0 for _, c in paires) if paires else None,
        commentaires_pour_1000_vues_mediane=round(median(taux), 3) if taux else None,
        commentaires_pour_1000_vues_global=round(1000 * commentaires / vues, 3) if vues else None,
        majorite_vues_sur_une_video=any(2 * v > vues for v, _ in paires) if vues else None,
        majorite_commentaires_sur_une_video=(
            any(2 * c > commentaires for _, c in paires) if commentaires else None),
    )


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
        question = m.get("question_finale")
        if cat == "ville_du_jour" and question in ("prix_local", "prochaine_ville"):
            groupes[m["plateforme"], j, cat, "question_finale", question].append(m)
        villes = m.get("villes") or []
        for axe, valeur in (("format", cat), ("accroche", m.get("variante")),
                            ("ville", villes[0] if len(villes) == 1 else None)):
            if isinstance(valeur, str) and valeur:
                groupes[m["plateforme"], j, cat, axe, valeur].append(m)
    recap = []
    for (plateforme, j, cat, axe, valeur), lot in groupes.items():
        recap.append(dict(plateforme=plateforme, jours=j, categorie=cat, axe=axe,
                          valeur=valeur, n=len(lot), vues_medianes=median(m["vues"] for m in lot)))
        if axe == "question_finale":
            recap[-1].update(indicateurs_question(lot))
    # Le descriptif garde les mesures isolées. La décision exige les deux échéances.
    cles = [(v, j) for v in ("ville", "montant") for j in (2, 7)]
    _, lots = lots_comparables(*(groupes["instagram", j, "ville_du_jour", "accroche", v]
                                 for v, j in cles))
    index = {cle: {m["video_id"]: m for m in lot if m.get("video_id")}
             for cle, lot in zip(cles, lots)}
    retenus = {}
    for variante in ("ville", "montant"):
        debut, fin = index[variante, 2], index[variante, 7]
        communs = [ref for ref in debut if ref in fin and
                   instant(debut[ref]["publie_le"]) == instant(fin[ref]["publie_le"]) and
                   debut[ref].get("duree_s") == fin[ref].get("duree_s")]
        for j in (2, 7):
            retenus[variante, j] = [index[variante, j][ref] for ref in communs]
    effectifs = {v: len(retenus[v, 2]) for v in ("ville", "montant")}
    choix = None
    for a, b in (("ville", "montant"), ("montant", "ville")):
        if all(meilleur(retenus[a, j], retenus[b, j], 3) for j in (2, 7)):
            choix = a
            break
    return dict(semaine=lundi.date().isoformat(), comparaisons=recap, accroche=choix,
                videos_appariees=effectifs,
                proposition=f"Tester davantage les ouvertures par {choix}" if choix else "Continuer l’alternance")


def demander_ville(jour):
    # Lundi et dimanche partagent une fin, mercredi et vendredi l’autre.
    # Inverser après un tour complet des quatre positions de l’accroche témoin.
    bloc = (jour.toordinal() - 1) // 28
    return (jour.weekday() in (0, 6)) != bool(bloc % 2)


def ouverture(mesures, jour, creneau):
    # Les quatre matinées ville (lu, me, ve, di) occupent les positions 0 à 3.
    # Décaler chaque semaine pour répartir les essais entre jours de diffusion.
    semaine = (jour.toordinal() - 1) // 7
    position = (0, 2, 1, 3, 2, 3, 3)[jour.weekday()]
    index = semaine + position + int(creneau == "soir")
    choix = synthese(mesures, jour)["accroche"]
    if choix is None:
        return index % 2
    return int((choix == "montant") != (index % 4 == 0))
