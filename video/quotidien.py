"""Exécute le créneau éditorial demandé et garde son sujet en cas d’envoi incertain."""
import argparse
import json
import os
import subprocess
import sys
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

from comparatifs_beige import CARBURANTS, affichage_date, nom
from generate_video import WORKER_URL, ecrire_resume, publier
from metadonnees_video import ecrire_recu, extraire_hashtags
from performance import (PLATEFORMES_ACTIVES, experience_appariee, garder_temoin,
                         musique_confirmee, plateformes_confirmees)
from planning_editorial import SCENARIOS_APP
from planning_quotidien import CRENEAUX, historique_editorial, preparer
from generator.geo import slugify
from rendre_planning import rendre
from synchroniser_stats import appel, pages

PARIS = ZoneInfo("Europe/Paris")
URL_EDITORIALE = WORKER_URL.removesuffix("/api/upload") + "/api/editorial/upload"
HASHTAG_VILLE = "#prixcarburant"
FACTEURS_VILLE = {"musique": (3, 8), "hashtag": ("", HASHTAG_VILLE)}


def completer_hashtags_locaux(textes, villes):
    """Complète chaque légende indépendamment, sans modifier le titre ni doubler les accents."""
    titre, description, legende = textes
    attendus = {}
    for ville in villes:
        tag = "".join(m.capitalize() for m in slugify(nom(ville)).split("-"))
        if tag:
            attendus[tag.lower()] = "#" + tag

    def completer(texte):
        presents = {slugify(t).replace("-", "") for t in extraire_hashtags(texte)}
        ajouts = [tag for cle, tag in attendus.items() if cle not in presents]
        return texte + "\n" + " ".join(ajouts) if ajouts else texte

    return titre, completer(description), completer(legende)


def textes_publication(sujet, identifiant="", decisions=(), experience=None):
    fiche, categorie = sujet["donnees"], sujet["categorie"]
    fuel = sujet["carburant"]
    carburant = CARBURANTS[fuel][0] if fuel else ""
    communes = ()
    if categorie == "ville_du_jour":
        communes = (fiche["commune"],)
        prix = f"{fiche['prix_litre']:.3f}".replace(".", ",")
        titre = f"{fiche['commune']} · {carburant} à {prix} €/L"
        detail = f"{fiche['adresse']}. Minimum parmi {fiche['stations']} stations avec un prix récent dans la commune."
    elif categorie == "astuce":
        titre = fiche["titre"]
        detail = " • ".join(fiche["points"])
    elif categorie in ("fonctionnement", "avantage"):
        _, titre, detail = SCENARIOS_APP[fiche["scenario"]]
    else:
        a, b = fiche["valeurs"]
        gauche, droite = nom(a["ville"]), nom(b["ville"])
        communes = (gauche, droite)
        titre = (f"{carburant} à {gauche} · avant et maintenant" if gauche == droite
                 else f"{carburant} · {gauche} et {droite}")
        detail = " • ".join(f"{nom(v['ville'])}, {affichage_date(v['date'])} · "
                            f"{v['prix']:.3f} €/L".replace(".", ",") for v in fiche["valeurs"])
    tags_locaux = dict.fromkeys(
        "".join(part.capitalize() for part in slugify(commune).split("-")) for commune in communes
    )
    tags = " ".join(["#carburant", "#carburantradar",
                     *([f"#{fuel}"] if fuel else []),
                     *(f"#{tag}" for tag in tags_locaux if tag)])
    texte = f"{titre}\n{detail}\ncarburantradar.fr\n{tags}"
    cibles = ()
    if categorie == "ville_du_jour":
        if experience:
            if experience["facteur"] == "hashtag" and experience["bras"] == "variante":
                cibles = PLATEFORMES_ACTIVES
        elif not garder_temoin(identifiant + "/hashtag"):
            cibles = plateformes_confirmees("hashtag", categorie, "", HASHTAG_VILLE, decisions)
    youtube = f"{texte} #Shorts"
    return (titre[:100], f"{youtube} {HASHTAG_VILLE}" if "youtube" in cibles else youtube,
            f"{texte} {HASHTAG_VILLE}" if "instagram" in cibles else texte)


def images_mobiles(dossier):
    subprocess.run([sys.executable, "-m", "playwright", "install", "--with-deps", "chromium"], check=True)
    from capture_vitrine import capturer
    capturer(dossier)
    return dossier


def experience_du_jour(sujet, reservations, decisions):
    categorie = sujet["categorie"]
    if categorie != "ville_du_jour":
        return None
    essais = (r.get("experience") or {} for r in reservations)
    comptes = Counter(e.get("facteur") for e in essais if e.get("contexte") == categorie)
    a_terminer = [f for f in FACTEURS_VILLE if comptes[f] % 2]
    if a_terminer:
        facteur = a_terminer[0]
    else:
        ouverts = [f for f, (temoin, variante) in FACTEURS_VILLE.items()
                   if not PLATEFORMES_ACTIVES <= plateformes_confirmees(f, categorie, temoin, variante, decisions)]
        if not ouverts:
            return None
        # Après confirmation, un créneau hors essai sur deux applique les choix validés.
        musique = musique_confirmee((8,), 3, decisions, categorie)
        hashtag = plateformes_confirmees("hashtag", categorie, "", HASHTAG_VILLE, decisions)
        if (musique is not None or hashtag & PLATEFORMES_ACTIVES) and len(reservations) % 2:
            return None
        facteur = min(ouverts, key=lambda f: comptes[f])
    paire, ordre = divmod(comptes[facteur], 2)
    return experience_appariee(facteur, categorie, *FACTEURS_VILLE[facteur],
                               f"quotidien-{paire + 1}", ordre + 1)


@contextmanager
def etape_publication(nom):
    try:
        yield
    except (Exception, SystemExit) as erreur:
        print(f"::error title=Vidéo du jour::{nom} a échoué ({type(erreur).__name__}).", flush=True)
        raise


def verifier_references(resultat):
    # Une réponse rejouée ne crée jamais de nouveaux reçus.
    if resultat["etat"] != "complet" or resultat.get("rejoue"):
        return resultat
    refs = resultat.get("references") or {}
    absentes = sorted(p for p in PLATEFORMES_ACTIVES if not refs.get(p, {}).get("video_id"))
    if absentes:
        return dict(resultat, etat="incertain", detail="identifiant_manquant_" + "_".join(absentes))
    return resultat


def etat_creneau(identifiant, publications):
    """Les réservations ne prouvent pas qu'une plateforme a reçu la vidéo."""
    for plateforme in sorted(PLATEFORMES_ACTIVES):
        ids = {p["video_id"] for p in publications
               if p.get("id_video") == identifiant and p.get("plateforme") == plateforme
               and p.get("video_id")}
        if len(ids) == 1:
            print(f"{identifiant} · {plateforme} : reçu confirmé.")
        elif ids:
            print(f"::warning::{identifiant} · {plateforme} : plusieurs identifiants, vérifier les doublons.")
        else:
            print(f"::warning::{identifiant} · {plateforme} : aucun reçu confirmé. Aucun nouvel envoi.")


def suivre_retard(jour, creneau, maintenant):
    heure = {"matin": 6, "soir": 16}[creneau]
    prevu = datetime(jour.year, jour.month, jour.day, heure, 40, tzinfo=timezone.utc)
    secondes = int((maintenant.astimezone(timezone.utc) - prevu).total_seconds())
    source = "Cloudflare" if os.getenv("CR_HORLOGE") else "Secours GitHub"
    niveau = "::warning::" if secondes >= 15 * 60 else ""
    print(f"{niveau}{source} · {jour} {creneau} · début de préparation {secondes} s après l’horaire prévu")


def executer(session, cle, jour, creneau, sortie, maintenant, *, apercu=False, courts=False):
    """Un créneau déjà connu conserve son sujet, même si le premier envoi est incertain."""
    identifiant = f"{jour}:{creneau}"
    # La route éditoriale vérifie aussi la disponibilité du journal anti-doublon.
    with etape_publication("Lecture du registre"):
        reservations = list(pages(session, "editorial"))
        publications = list(pages(session, "publications"))
        lignes = reservations + publications
    with etape_publication("Lecture de l’historique éditorial"):
        historique, occupes = historique_editorial(lignes, jour)
    if creneau in occupes:
        print(f"Créneau {identifiant} déjà enregistré.")
        etat_creneau(identifiant, publications)
        return
    if not apercu and (os.getenv("CR_HORLOGE") or os.getenv("GITHUB_EVENT_NAME") == "schedule"):
        suivre_retard(jour, creneau, maintenant)
    concours = None
    if courts and os.getenv("GITHUB_REPOSITORY") == "Emilienzabu/CarburantRadar" and (
            apercu or os.getenv("GITHUB_EVENT_NAME") == "schedule" or os.getenv("CR_HORLOGE")):
        from suivi_concours import lire, choisir
        try:
            candidat = choisir(lire(session), jour, lignes, publications)
            if creneau == "soir":
                concours = candidat
        except (ValueError, KeyError, TypeError, RuntimeError, requests.RequestException) as exc:
            print(f"::warning::Résultat concours non vérifiable ({type(exc).__name__}), planning habituel.")
            if apercu:
                raise
    if concours:
        from resultat_concours import rendre_resultat
        pseudo, debut, reference = concours
        sujet = {"categorie": "avantage"}
        experience = None
        with etape_publication("Résultat du concours"):
            textes = rendre_resultat(pseudo, debut, identifiant, sortie, reference)
            if choisir(lire(session), jour, lignes, publications) != concours:
                raise RuntimeError("Résultat modifié pendant le rendu, envoi suspendu.")
            print("Résultat du concours validé pour le créneau du soir.")
    elif courts:
        from courts.programme import selection, produire
        experience = None
        with etape_publication("Sélection du sujet court"):
            from courts.adaptation import decision, attente
            from courts.programme import GRILLE
            import time
            choix = GRILLE[jour.weekday()][creneau == "soir"]
            cible, mesures = None, []
            try:
                mesures = list(pages(session, "mesures"))
                choix, cible = decision(mesures, jour, creneau, choix)
            except (OSError, RuntimeError, KeyError, TypeError, ValueError, AttributeError, OverflowError):
                mesures = []
                print("::warning::Statistiques indisponibles, grille habituelle.")
            if not apercu and (os.getenv("GITHUB_EVENT_NAME") == "schedule" or os.getenv("CR_HORLOGE")):
                delai = attente(datetime.now(PARIS), cible)
                if delai:
                    time.sleep(delai)
                    maintenant = datetime.now(PARIS)
                    if maintenant.date() != jour:
                        return
            sujet = selection(jour, creneau, historique, maintenant, mesures, format_choisi=choix)
        with etape_publication("Rendu et contrôle du Reel court"):
            from controle_publication import RenduRefuse
            from planning_editorial import Sujet
            try:
                textes = produire(sujet, identifiant, sortie)
            except RenduRefuse as erreur:
                if apercu or not erreur.remplacable():
                    raise
                print(f"::warning::Rendu refusé {erreur}. Une seule astuce de secours sera contrôlée.")
                exclu = Sujet(sujet["categorie"], tuple(sujet["villes"]), sujet["carburant"], sujet["sujet"])
                sujet = selection(jour, creneau, [*historique, (jour, exclu)], maintenant,
                                  format_choisi="conseil")
                textes = produire(sujet, identifiant, sortie)
    else:
        with etape_publication("Sélection du sujet"):
            plan = preparer(jour, lignes, maintenant)
            sujet = next((s for s in plan if s["creneau"] == creneau), None)
            if sujet is None:
                raise RuntimeError(f"Aucun sujet éligible pour {identifiant}")

        captures = None
        if sujet["categorie"] in ("fonctionnement", "avantage") and sujet["donnees"]["scenario"] != "quantite":
            from playwright.sync_api import TimeoutError as CaptureTimeout

            try:
                captures = images_mobiles(sortie.parent / "captures")
            except (CaptureTimeout, AssertionError, subprocess.CalledProcessError) as erreur:
                print(f"::warning title=Captures mobiles::{type(erreur).__name__}. Sélection d’un sujet sans capture.", flush=True)
                with etape_publication("Sélection du sujet de secours"):
                    plan = preparer(jour, lignes, maintenant, sans_captures=True)
                    sujet = next((s for s in plan if s["creneau"] == creneau), None)
                    if sujet is None:
                        raise RuntimeError(f"Aucun sujet de secours pour {identifiant}") from erreur
        decisions, experience = (), None
        try:
            decisions = appel(session, "GET", "decisions")["experiences"]
            experience = experience_du_jour(sujet, reservations, decisions)
            textes = textes_publication(sujet, identifiant, decisions, experience)
        except (OSError, RuntimeError, KeyError, TypeError, ValueError):
            decisions, experience = (), None
            textes = textes_publication(sujet)
            print("::warning::Rapport d’apprentissage indisponible. Variantes de référence utilisées.")
        with etape_publication("Rendu et contrôle de la vidéo"):
            rendre(sujet, identifiant, sortie, captures, decisions=decisions, experience=experience)
    fiche = json.loads(sortie.with_suffix(".creation.json").read_text(encoding="utf-8"))
    textes = completer_hashtags_locaux(textes, fiche["villes"])
    if apercu:
        print(f"Aperçu validé pour {identifiant}.")
        return
    reservation = {k: fiche[k] for k in ("id_video", "categorie", "villes", "carburant", "sujet", "sha256")}
    if experience:
        reservation["experience"] = experience
    with etape_publication("Réservation du créneau"):
        reserve = appel(session, "POST", "editorial", json=reservation)["reserve"]
    if not reserve:
        print(f"Créneau {identifiant} réservé par une autre exécution.")
        return
    with etape_publication("Envoi au Worker de publication"):
        resultat = publier(sortie, None, cle, identifiant, textes=textes, url=URL_EDITORIALE)
    resultat = verifier_references(resultat)
    ecrire_resume(identifiant, {"format": sujet["categorie"]}, resultat)
    manquants = ecrire_recu(sortie, fiche, resultat.get("references", {}), datetime.now(timezone.utc))
    for plateforme in manquants:
        print(f"::warning::Identifiant manquant pour {plateforme}")
    fichier = sortie.with_suffix(".publications.json")
    if any(r.get("video_id") for r in resultat.get("references", {}).values()) and fichier.exists():
        for recu in json.loads(fichier.read_text(encoding="utf-8")):
            try:
                appel(session, "POST", "recu", json=recu)
            except (OSError, RuntimeError) as err:
                print(f"::warning::Archivage différé vers GitHub Actions ({type(err).__name__})")
    if resultat["etat"] != "complet":
        detail = resultat.get("detail")
        if isinstance(detail, str) and detail.isascii() and detail.replace("_", "").isalnum() and len(detail) < 70:
            print(f"::error title=Réponse du Worker::{identifiant} · {detail}", flush=True)
        raise RuntimeError(f"Publication {identifiant} : {resultat['etat']}. Sujet conservé dans le registre.")


def jour_prevu(declenche, creneau, automatique):
    """Dernière occurrence UTC du cron, même si GitHub le crée après minuit à Paris."""
    if not automatique:
        return declenche.astimezone(PARIS).date()
    utc = declenche.astimezone(timezone.utc)
    prevu = utc.replace(hour={"matin": 6, "soir": 16}[creneau], minute=40,
                        second=0, microsecond=0)
    if prevu > utc:
        prevu -= timedelta(days=1)
    return prevu.astimezone(PARIS).date()


def encore_valide(jour, creneau, maintenant):
    local = maintenant.astimezone(PARIS)
    return jour == local.date() or (
        creneau == "soir" and local.hour < 2 and jour == local.date() - timedelta(days=1)
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--creneau", choices=CRENEAUX, required=True)
    parser.add_argument("--declenche-le", required=True, type=datetime.fromisoformat)
    parser.add_argument("--sortie", type=Path, required=True)
    parser.add_argument("--apercu", action="store_true", help="Rendre le sujet sans réserver ni publier")
    args = parser.parse_args()
    if args.declenche_le.utcoffset() is None:
        parser.error("--declenche-le doit inclure son fuseau horaire.")
    maintenant = datetime.now(PARIS)
    automatique = os.getenv("GITHUB_EVENT_NAME") == "schedule" and not args.apercu
    source = os.getenv("CR_HORLOGE")
    if source and not args.apercu:
        args.declenche_le = datetime.fromisoformat(source)
        if args.declenche_le.utcoffset() != timedelta(0) or (
            args.declenche_le.hour, args.declenche_le.minute
        ) != ({"matin": 6, "soir": 16}[args.creneau], 40):
            parser.error("Horloge incompatible avec le créneau")
        if not timedelta(0) <= maintenant - args.declenche_le < timedelta(hours=2):
            print("::warning::Déclenchement Cloudflare périmé ou prématuré.")
            return
        automatique = True
    jour = jour_prevu(args.declenche_le, args.creneau, automatique)
    if not encore_valide(jour, args.creneau, maintenant) or (not automatique and jour != maintenant.date()):
        print(f"::warning::Créneau du {jour} expiré. Jour courant {maintenant.date()}.")
        return
    cle = os.environ["VIDEO_API_KEY"]
    with requests.Session() as session:
        session.headers["Authorization"] = f"Bearer {cle}"
        executer(session, cle, jour, args.creneau, args.sortie, maintenant, apercu=args.apercu, courts=True)


if __name__ == "__main__":
    main()
