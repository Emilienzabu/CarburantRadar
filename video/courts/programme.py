"""Grille éditoriale des deux créneaux, avant réservation."""

from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import json, hashlib, os
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from comparatifs_beige import nom
from planning_quotidien import (
    RACINE,
    data_fr,
    fiches_communes,
    fiches_comparaisons,
    identite_commune,
)
from generator.geo import slugify
from courts.audience import potentiels, priorite as rang, recentes
from courts.scenarios import ecart_admis, astuce, ville, FUEL, mots

# Une ligne par jour, lundi d'abord. Deux sujets distincts même si le soir passe en premier.
GRILLE = (
    ("ville", "conseil"),
    ("evolution", "conseil"),
    ("ville", "conseil"),
    ("conseil", "duel"),
    ("ville", "detour"),
    ("appli", "conseil"),
    ("ville", "conseil"),
)
CONSEILS = [
    (
        "3 erreurs avant le plein",
        "Attendre la réserve",
        "Ignorer le détour",
        "Oublier de comparer",
    ),
    (
        "3 réflexes sur la route",
        "Anticipe les freinages",
        "Accélère en douceur",
        "Garde une allure régulière",
    ),
    (
        "3 gestes avant de partir",
        "Vérifie tes pneus à froid",
        "Retire le coffre de toit vide",
        "Repère ta station",
    ),
    (
        "E10 ou SP98 ?",
        "Consulte le manuel",
        "Vérifie la compatibilité",
        "Compare les prix au litre",
    ),
    (
        "3 pièges à la pompe",
        "Confondre les carburants",
        "Oublier le prix au litre",
        "Se fier au dernier plein",
    ),
    (
        "Tu pars en week-end ?",
        "Prévois tes arrêts",
        "Compare avant l’autoroute",
        "Vérifie les horaires",
    ),
    (
        "Le plein coûte plus cher ?",
        "Compare le prix au litre",
        "Vérifie le volume acheté",
        "Regarde la date du prix",
    ),
    (
        "3 détails à vérifier",
        "Le bon carburant",
        "La date du prix",
        "La distance par la route",
    ),
    ("Tu roules en ville ?", "Regarde loin devant", "Relâche tôt l’accélérateur", "Évite les départs brusques"),
    ("Un long trajet demain ?", "Vérifie la pression à froid", "Adapte-la à la charge", "Suis les valeurs du constructeur"),
    ("Ton détour vaut le coup ?", "Calcule le gain au litre", "Multiplie par les litres", "Déduis le coût du trajet"),
    ("Le prix date de quand ?", "Regarde la date affichée", "Compare le même carburant", "Vérifie le prix à la pompe"),
    ("Tu fais un petit plein ?", "Choisis le volume voulu", "Compare le coût total", "Compte aussi le retour"),
    ("Tu prends l’autoroute ?", "Compare avant de partir", "Repère les aires", "Anticipe ta pause"),
]
ACCROCHES = {
    "3 erreurs avant le plein": "Tu fais ces 3 erreurs ?",
    "3 réflexes sur la route": "Comment consommer moins ?",
    "3 gestes avant de partir": "Prêt à prendre la route ?",
    "E10 ou SP98 ?": "Quel carburant choisir ?",
    "3 pièges à la pompe": "À la pompe, attention !",
    "Tu pars en week-end ?": "3 réflexes avant le départ",
    "Le plein coûte plus cher ?": "Pourquoi ce plein coûte plus ?",
    "3 détails à vérifier": "Tu compares deux stations ?",
    "Tu roules en ville ?": "3 gestes en ville",
    "Un long trajet demain ?": "Tes pneus sont prêts ?",
    "Ton détour vaut le coup ?": "Un détour pour économiser ?",
    "Le prix date de quand ?": "Ce prix est à jour ?",
    "Tu fais un petit plein ?": "Juste quelques litres ?",
    "Tu prends l’autoroute ?": "Où faire une pause ?",
}
APPLI = [
    (
        "Tu manques de temps ?",
        "Ouvre le Radar",
        "Choisis « Plus rapide »",
        "Compare le temps et le prix",
    ),
    (
        "Où payer moins cher ?",
        "Ouvre le Radar",
        "Choisis « Moins cher »",
        "Regarde le total avec trajet",
    ),
    (
        "Une station sous la moyenne ?",
        "Dans le menu, ouvre « Mes alertes »",
        "Choisis ton secteur et ton carburant",
        "Fixe ton seuil et active l’alerte",
    ),
    (
        "Un plein près du boulot ?",
        "Ouvre les filtres du Radar",
        "Appuie sur « Saisir une adresse »",
        "Choisis ton repère « Travail »",
    ),
]


def modele():
    root = Path(os.environ.get("RUNNER_TEMP", Path.home() / ".cache")) / "cr-siwis"
    root.mkdir(exist_ok=True, parents=True)
    with requests.Session() as s:
        s.mount(
            "https://",
            HTTPAdapter(
                max_retries=Retry(
                    total=3, backoff_factor=1, status_forcelist=[429, 502, 503, 504]
                )
            ),
        )
        for suffix, sha in [
            ("", "b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef"),
            (
                ".json",
                "3b3efdbcdcae930c40d8255527170ec5c87bf05e510b67f53d75fd028df40f43",
            ),
        ]:
            path = root / ("fr.onnx" + suffix)
            if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == sha:
                continue
            r = s.get(
                "https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx"
                + suffix,
                timeout=120,
            )
            r.raise_for_status()
            if hashlib.sha256(r.content).hexdigest() != sha:
                raise ValueError("Modèle vocal non conforme")
            path.write_bytes(r.content)
    return root / "fr.onnx"


def capsule(kind, lines, voix, legende):
    return dict(type="capsule", genre=kind, ecrans=lines, voix=voix, legende=legende)


def economie(centimes, variante):
    volumes = {10: (10, 30), 5: (20, 40)}[centimes]
    gains = [v * centimes // 100 for v in volumes]
    question = "Ça vaut le détour ?" if variante % 2 else "Combien tu économises ?"
    intro = f"{centimes} centimes de moins par litre"
    voix = [f"{mots(centimes)} centimes de moins par litre. {question}"]
    for v, g in zip(volumes, gains):
        montant = "un euro" if g == 1 else mots(g) + " euros"
        voix.append(f"Sur {mots(v)} litres, {montant}.")
    reste = gains[-1] - 1
    net = "un euro" if reste == 1 else mots(reste) + " euros"
    voix += [f"Un euro de détour ? Il te reste {net}.",
             "Sur Carburant Radar, indique combien de litres tu comptes ajouter pour affiner le calcul."]
    return dict(type="capsule", genre="economie", titre="EXEMPLE", volumes=volumes, gains=gains,
                centimes=centimes, reglage=(volumes[0], 2 * volumes[1]),
                voix=voix, ecrans=[(intro, question)] +
                [(f"{g} €", f"sur {v} litres") for v, g in zip(volumes, gains)] +
                [(f"{reste} € de gain net", "Détour de 1 € déduit"), ("CarburantRadar", "Radar → Filtres")],
                legende=f"{intro}. {question}\n"
                f"Dans cet exemple, le détour coûte 1 € de plus. À {volumes[0]} L, les deux stations "
                f"reviennent au même prix. Au-delà, le détour devient rentable. "
                f"À {volumes[1]} L, tu gagnes {reste} € une fois le trajet déduit.\n"
                "Dans CarburantRadar, va dans Radar → Filtres → Quantité à acheter. "
                "Ajuste le curseur selon les litres que tu comptes ajouter pour comparer les stations, trajet inclus."
                "\ncarburantradar.fr #CarburantRadar #PrixDuCarburant #Économies")


def liste(kind, items, variante=0):
    titre, *points = items
    if kind == "conseil":
        if variante % 2:
            titre = ACCROCHES.get(titre, titre)
        action, fin = [
            ("Garde cette vidéo !", "Sur Carburant Radar, tu compares les prix. Garde cette vidéo !"),
            ("Abonne-toi !", "Carburant Radar compare les prix. Abonne-toi pour la suite !"),
            ("Envoie ça à un ami !", "Carburant Radar compare les prix. Envoie ça à un ami !"),
            ("Et toi, tu fais comment ?", "Sur Carburant Radar, tu compares les prix. Et toi, tu fais comment ?"),
        ][(variante // 2) % 4]
    else:
        action, fin = "Essaie l’appli !", "Essaie cette fonction sur l’appli Carburant Radar !"
        if points[1] == "Choisis « Plus rapide »":
            action, fin = "Plus rapide", "Sur Carburant Radar, tu vois ce que te coûtent les minutes gagnées."
        elif points[1] == "Choisis « Moins cher »":
            action, fin = "Moins cher", "Carburant Radar inclut le coût de l’aller-retour."
    tags = "#AstuceAuto #Économies" if kind == "conseil" else "#AppliAuto"
    info = capsule(
        kind,
        [(titre, "")]
        + [(s, f"{j} / 3") for j, s in enumerate(points, 1)]
        + [
            (
                "CarburantRadar",
                action,
            )
        ],
        [titre]
        + [
            s.replace("E10", "E dix").replace(
                "SP98", "sans plomb quatre-vingt-dix-huit"
            )
            + "."
            for s in points
        ]
        + [fin],
        titre
        + "\n"
        + " • ".join(points)
        + f"\n{action}\ncarburantradar.fr #CarburantRadar #Carburant {tags}",
    )
    if kind == "appli" and action in ("Plus rapide", "Moins cher"):
        info["mode_radar"] = action
        info["ecrans"][1] = (points[0], "Compare deux stations")
        info["ecrans"][2] = (points[1], "")
        rapide = action == "Plus rapide"
        info["ecrans"][3] = ("10 min gagnées", "6 € de plus") if rapide else ("6 € économisés", "10 min de plus à l’aller")
        info["voix"][3] = ("Ici, tu gagnes dix minutes pour six euros de plus." if rapide
                           else "Ici, tu économises six euros pour dix minutes de plus à l’aller.")
        info["legende"] = info["legende"].replace("\n" + action + "\n", "\n" + fin + "\n")
    if kind == "appli" and items == APPLI[2]:
        info["demo"] = "alerte"
        info["ecrans"] = [(titre, "Exemple"), ("Menu", "Mes alertes"),
                          ("Choisis ta zone", "et ton carburant"),
                          ("Règle le seuil", "puis active l’alerte"),
                          ("CarburantRadar", "Mes alertes")]
        info["voix"][3:] = ["Ici, on choisit trois pour cent sous la moyenne locale.",
                            "Active l’alerte sur Carburant Radar !"]
        info["legende"] += "\nExemple avec un seuil de 3 % sous la moyenne locale. Pense à autoriser les notifications."
    elif kind == "appli" and items == APPLI[3]:
        info["demo"] = "repere"
        info["ecrans"] = [(titre, "Avant de partir"), ("Radar", "Filtres"),
                          ("Saisir une adresse", "Repères enregistrés"),
                          ("Travail", "Repère sélectionné"),
                          ("CarburantRadar", "Près du boulot")]
        info["voix"][-1] = "Carburant Radar compare les stations près de ton travail."
        info["legende"] += "\nLe repère Travail doit déjà être enregistré."
    if kind == "conseil":
        animations = {
            "3 erreurs avant le plein": ("reserve", "detour", "prix"),
            "3 gestes avant de partir": ("pneu", "coffre", "station"),
        }
        if items[0] in animations:
            info["animations"] = animations[items[0]]
            info["voix"][-1] = "Compare les prix sur Carburant Radar !"
    info["erreurs"] = items[0].startswith(("3 erreurs", "3 pièges"))
    return info


def comparaison(kind, f):
    a, b = f["valeurs"]
    label, fuel = FUEL[f["carburant"]]
    villes = list(dict.fromkeys(nom(x["ville"]) for x in (a, b)))
    duel = kind == "duel"

    def datefr(x):
        return date.fromisoformat(x["date"]).strftime("%d/%m")

    def prix(x):
        return f"{x['prix']:.3f}".replace(".", ",") + " €/L"

    variation = Decimal(str(b["prix"])) - Decimal(str(a["prix"]))
    if not ecart_admis(a["prix"], b["prix"]) or variation != Decimal(str(f["ecart"])):
        raise ValueError("Écart trop faible ou incohérent")
    diff = (abs(variation) * 50).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)
    gain = str(diff).replace(".", ",") + " €"
    parole = mots(int(diff)) + " euros" if diff >= 2 else "un euro" if diff >= 1 else ""
    cents = int(diff * 100) % 100
    if cents:
        parole += " " + mots(cents) + (" centime" if cents == 1 else " centimes")
    gagnant = min([a, b], key=lambda x: x["prix"])
    sens = "de moins" if f["ecart"] < 0 else "de plus"
    intro = " ou ".join(villes) if duel else villes[0]
    titre = f"{intro} • {label}"
    if f.get("indicateur", "minimum") != "minimum":
        raise ValueError("Comparaison des prix minimums uniquement")
    if duel:
        if len(villes) != 2 or a["date"] != b["date"]:
            raise ValueError("Deux villes distinctes à la même date requises")
        verdict = nom(gagnant["ville"])
        lignes = [
            (intro, "Qui gagne sur 50 L ?"),
            (prix(a), villes[0]),
            (prix(b), villes[1]),
            (gain, f"de moins sur 50 L • {verdict}"),
            ("CarburantRadar", "Compare près de toi"),
        ]
        voix = [
            f"{intro} ? Où paies-tu ton {fuel} moins cher ?",
            f"{villes[0]}, {mots(a['stations'])} stations comparées.",
            f"{villes[1]}, {mots(b['stations'])} stations.",
            f"{verdict} gagne ! {parole} de moins sur cinquante litres !",
            "Compare près de toi sur Carburant Radar !",
        ]
    else:
        mois = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split()

        def quand(x):
            d = date.fromisoformat(x["date"])
            return f"{d.day if d.day != 1 else '1er'} {mois[d.month-1]}"

        def total(x):
            return (
                str(
                    (Decimal(str(x["prix"])) * 50).quantize(
                        Decimal(".01"), rounding=ROUND_HALF_UP
                    )
                ).replace(".", ",")
                + " €"
            )

        if len(villes) != 1 or a["date"] >= b["date"]:
            raise ValueError("Évolution attendue dans une même ville à deux dates croissantes")
        lignes = [
            (intro, "50 L • hausse ou baisse ?"),
            (total(a), "Le " + quand(a)),
            (total(b), "Le " + quand(b)),
            (gain, sens + " sur 50 L"),
            ("CarburantRadar", "Compare près de toi"),
        ]
        voix = [
            f"{intro} ! Le prix minimum du {fuel} a augmenté ou baissé ?",
            f"Voilà le prix de cinquante litres le {quand(a)}.",
            f"Et le {quand(b)} ?",
            f"Ça fait {parole} {sens} sur cinquante litres !",
            "Compare sur l’appli Carburant Radar !",
        ]
    leg = (
        titre
        + "\n"
        + "\n".join(
            f"{nom(x['ville'])} le {x['date']} • minimum {prix(x)} sur {x['stations']} stations"
            for x in (a, b)
        )
    )
    bilan = f"{verdict} arrive en tête avec {gain} de moins" if duel else f"{gain} {sens}"
    leg += (
        f"\n{bilan} sur 50 L. Compare sur carburantradar.fr\n#CarburantRadar #Carburant #{label.replace('-', '')} "
        + " ".join("#" + slugify(x).replace("-", "") for x in villes)
    )
    return dict(
        capsule(kind, lignes, voix, leg),
        source=f,
        titre=label + " • MINIMUM" + (" • " + datefr(a) if duel else " • " + intro),
    )


def selection(jour, creneau, historique, maintenant, mesures=(), *, format_choisi=None):
    kind = format_choisi or GRILLE[jour.weekday()][creneau == "soir"]
    used = recentes(jour, historique)
    scores = potentiels(mesures) if kind in ("ville", "duel", "evolution") else {}
    derniers = {}
    for d, sujet in historique:
        if jour - d < timedelta(days=15):
            derniers[sujet.sujet] = max(d, derniers.get(sujet.sujet, d))

    def pack(cat, info, slugs=(), fuel=None, title=None):
        return dict(
            categorie=cat,
            villes=list(slugs),
            carburant=fuel,
            sujet=title,
            donnees=info,
            creneau=creneau,
        )

    if kind == "detour":
        return pack("avantage", astuce(jour.isocalendar().week), title="detour")
    if kind in ("duel", "evolution"):
        try:
            hist = json.loads((RACINE / "france/prix-carburant/history.json").read_text())
            if not isinstance(hist, dict) or not isinstance(hist.get("days"), dict):
                raise ValueError("Historique invalide")
        except (OSError, ValueError):
            print("::warning::Historique indisponible, recherche de prix récents.")
            hist = {"days": {}}
        cat = "ville_contre_ville" if kind == "duel" else "ville_avant_maintenant"
        candidats_comparaison = []
        for s, f in fiches_comparaisons(
            hist, jour, used, audience=scores if kind == "duel" else None
        ):
            if (
                s.categorie != cat
                or s.carburant not in FUEL
                or not ecart_admis(0, f["ecart"])
                or min(x["stations"] for x in f["valeurs"]) < 4
            ):
                continue
            if (jour - date.fromisoformat(f["valeurs"][1]["date"])).days > 2:
                continue
            if any(len(nom(v)) > 17 for v in s.villes):
                continue
            if kind == "duel" and len({nom(v).casefold() for v in s.villes}) != 2:
                continue
            candidats_comparaison.append((s, f))
        if candidats_comparaison:
            s, f = max(
                candidats_comparaison,
                key=lambda pair: rang(pair[0].villes, scores, pair[1]["ecart"]),
            )
            return pack(cat, comparaison(kind, f), s.villes, s.carburant)
    if kind in ("ville", "duel", "evolution"):
        catalogue = json.loads((RACINE / "generator/villes.json").read_text())["villes"]

        def candidats():
            for v in catalogue:
                if v["pays"] == "france" and identite_commune(v["slug"]) not in used:
                    yield v

        try:
            stations, _ = data_fr.load()
        except (RuntimeError, OSError, ValueError):
            print("::warning::Prix indisponibles, sélection d’une astuce sans prix local.")
            return selection(jour, creneau, historique, maintenant, format_choisi="conseil")
        choix = [
            (s, f)
            for s, f in fiches_communes(candidats(), stations, maintenant)
            if s.carburant in FUEL
            and ecart_admis(f["prix_max"], f["prix_litre"])
            and f["stations"] >= 4
            and len(f["adresse"].rsplit(", ", 1)[0]) <= 32
            and len(f["commune"]) <= 20
        ]
        if choix:
            priorite = ("gazole", "e10", "sp95", "gazole")[jour.toordinal() % 4]
            s, f = max(
                choix,
                key=lambda p: (
                    rang(
                        p[0].villes,
                        scores,
                        Decimal(str(p[1]["prix_max"]))
                        - Decimal(str(p[1]["prix_litre"])),
                    ),
                    p[0].carburant == priorite,
                    p[1]["stations"],
                ),
            )
            from courts.hebdo import demander_ville, ouverture
            try:
                debut = ouverture(mesures, jour, creneau)
            except (TypeError, ValueError, KeyError):
                debut = ouverture([], jour, creneau)
            info = ville(f, s.carburant, debut, demander_ville=demander_ville(jour))
            return pack(s.categorie, info, s.villes, s.carburant)
    cat = "fonctionnement" if kind == "appli" else "astuce"
    bank = APPLI if kind == "appli" else CONSEILS
    # Garder l’ordre éditorial tant que des sujets inédits restent disponibles.
    # Si la liste est épuisée, reprendre le sujet le moins récent.
    item = min(bank, key=lambda x: derniers.get(x[0], date.min))
    variante = jour.toordinal() + (creneau == "soir")
    exemples = {"3 détails à vérifier": 10, "Tu fais un petit plein ?": 5}
    if kind != "appli" and item[0] in exemples:
        return pack(cat, economie(exemples[item[0]], variante), title=item[0])
    info = liste("appli" if kind == "appli" else "conseil", item, variante)
    if kind != "appli":
        info["variante"] = "question" if info["voix"][0].endswith("?") else "affirmation"
    return pack(cat, info, title=item[0])


def montage(info):
    if info.get("animations"):
        return "auto-boucle-v1"
    if info.get("mode_radar"):
        return "radar-modes-v1"
    return (info.get("demo") or info.get("genre") or info["type"]) + "-v1"


def produire(sujet, identifiant, sortie):
    from reel_court import rendre
    from metadonnees_video import ecrire_fiche
    from tempfile import TemporaryDirectory
    import shutil

    info = sujet["donnees"]
    rang_slot = date.fromisoformat(identifiant[:10]).toordinal() * 2 + int(sujet["creneau"] == "soir")
    info = dict(info, piste=1 + rang_slot % 3, pente=170 if (rang_slot // 2) % 2 else -170)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as dossier:
        root = Path(dossier) / "court"
        rendre(info, modele(), root, slot=identifiant)
        for suffix in (".mp4", ".manifeste.json"):
            shutil.copyfile(root / ("reel" + suffix), sortie.with_suffix(suffix))
        for nom_fichier in (
            "controle.jpg",
            "couverture.jpg",
            "scenario.json",
            "legende.txt",
        ):
            shutil.copyfile(root / nom_fichier, sortie.parent / nom_fichier)
    ecrire_fiche(
        sortie,
        id_video=identifiant,
        categorie=sujet["categorie"],
        villes=sujet["villes"],
        carburant=sujet["carburant"],
        sujet=sujet["sujet"],
        musique=info["piste"],
        voix="fr_FR-siwis-medium",
        identite_visuelle="ambre-v1",
        montage=montage(info),
        accroche=info["voix"][0],
        conclusion=info["voix"][-1],
        question_finale=info.get("question_finale"),
        variante=info.get("variante"),
        creneau=sujet["creneau"],
        experience=None,
    )
    texte = info["legende"]
    return texte.splitlines()[0][:100], texte, texte
