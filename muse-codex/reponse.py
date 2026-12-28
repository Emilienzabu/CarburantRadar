"""Réponses documentaires prédéfinies. Ne recopier aucun corps de message."""
from datetime import datetime, timedelta, timezone
import re
import hashlib
import unicodedata
from zoneinfo import ZoneInfo
from brouillon import ROOT
from messages import attentes, blocs

FICHES = {
    "references": "Le [relevé par plateforme](references.md) indique les confirmations disponibles des vidéos ville compatibles. Une absence ne prouve pas un échec. Pour Instagram, utiliser l’heure réelle du Reel quand elle est connue.",
    "accroche": "Les variantes « ville » et « montant » affichent le montant au premier écran. Elles modifient aussi la conclusion. Pour isoler l’effet du début oral, conserver la même conclusion, le même visuel et une durée comparable. Voir le [protocole proposé](historique-tests.md) avant de conclure sur l’effet de l’accroche.",
    "mesure": "Comparer les Reels de format et durée proches à 48 h puis à 7 jours après diffusion réelle. Séparer matin et soir. Tenir compte de l’abandon et de la part de durée regardée. Voir la [méthode](ameliorations-videos.md).",
    "rotation": "La sélection écarte les communes des 14 jours précédents et du jour même, y compris les deux villes d’un duel. Le retour est possible à J+15. Voir le [planning](../video/planning_editorial.py).",
}


def forme(texte):
    texte = unicodedata.normalize("NFD", texte.casefold())
    texte = "".join(c for c in texte if not unicodedata.combining(c))
    return " ".join(texte.replace("‑", "-").split()).replace(" ?", "?")


QUESTIONS = {forme(k): v for k, v in {
    "comment comparer les accroches ?": "accroche",
    "quelle accroche tester ?": "accroche",
    "comment mesurer la rétention ?": "mesure",
    "quand comparer les reels ?": "mesure",
    "où trouver les références publiques des reels ?": "references",
    "quand peut-on réutiliser une ville ?": "rotation",
    "comment tester les accroches ?": "accroche",
    "quelle accroche tester en priorité ?": "accroche",
    "quels indicateurs suivre pour les reels ?": "mesure",
    "comment comparer la rétention des reels ?": "mesure",
    "à quel moment comparer les reels ?": "mesure",
    "où trouver les liens des reels ?": "references",
    "où consulter les références des reels ?": "references",
    "quel délai entre deux vidéos sur la même ville ?": "rotation",
    "après combien de jours peut-on reprendre une ville ?": "rotation",
    "quand peut-on réutiliser la même ville ?": "rotation",
}.items()}


def fiche_pour(msg):
    commandes = re.findall(r"^Question ou proposition — (.*)$", msg.texte, re.M)
    if len(commandes) != 1:
        return None
    question = forme(commandes[0])
    if not question.startswith("/fiche "):
        question = re.sub(r"^(?:bonjour, |salut, )?(?:peux-tu (?:me )?(?:dire|rappeler|indiquer) )?", "", question)
        question = re.sub(r",? (?:stp|s['’]il te plait)\?$", "?", question)
    fiche = question[7:] if question.startswith("/fiche ") else QUESTIONS.get(question)
    if fiche is None:
        return None
    if fiche not in FICHES or len(msg.sujet) > 80:
        raise ValueError("Demande de fiche non reconnue")
    return fiche


ANGLES = {
    "debut": "Essaie deux débuts pour le même Reel. Annonce l’économie en euros dans un cas et pose une question dans l’autre. Garde le même premier écran et la même fin.",
    "trajet": "Montre deux stations, puis fais varier le volume prévu. Choisis un exemple vérifié où le coût du détour change le classement et montre le point de bascule.",
    "ville": "Ouvre sur le nom de la ville et compare deux stations pour le même carburant et le même volume. Indique combien de stations ont été comparées.",
    "prix": "Compare le même carburant dans la même station à deux dates. Affiche l’écart en euros sur 50 L et choisis un exemple où la différence est nette.",
    "rythme": "Teste un montage où le curseur avance pendant que les lignes du classement changent de place. Garde la même voix et la même durée pour la comparaison.",
    "partage": "Teste une fin qui invite à envoyer le Reel à un proche qui fait souvent le plein. Garde le reste de la vidéo identique.",
}
MESURES = {
    "abandon": "Compare les abandons dans les premières secondes à 48 h.",
    "duree": "Compare la part moyenne de la vidéo regardée à 48 h.",
    "envois": "Compare les partages par compte touché à 48 h.",
}


CLASSEMENT = ("Montre le volume en litres au-dessus du classement. À chaque changement de place, "
              "garde la couleur de chaque station et laisse le total trajet compris visible. "
              "Compare avec le même Reel sans animation.")
VARIANTE = ("Pour le prochain essai, fige le curseur au moment où les stations échangent leur place. "
            "Compare deux durées de pause avec les mêmes volumes, les mêmes prix et la même voix.")


def journal(message, *details):
    if __name__ == "__main__":
        print(message, *details)


MOTIFS = {
    "cache": "sélection mémorisée", "ia": "nouvelle sélection Workers AI",
    "refus": "refus du modèle", "format": "sortie du modèle hors format",
    "reservation": "réservation en cours ou résultat historique inconnu",
    "multiple": "plusieurs questions ouvertes", "absente": "aucune question vue par le Worker",
    "decalage": "identifiant différent", "filtre": "filtre du Worker",
    "quota": "quota quotidien atteint",
}


def conseil(msg, ouvrir=None):
    import urllib.request
    import urllib.error
    lignes = re.findall(r"^Question ou proposition — (.+)$", msg.texte, re.M)
    if len(lignes) != 1 or len(msg.sujet) > 80 or not lignes[0].strip().endswith("?"):
        journal("Format de question non reconnu")
        return ""
    if not re.search(r"video|reel|short|accroche|montage|retention|carburantradar", forme(lignes[0])):
        journal("Sujet hors périmètre vidéo")
        return ""
    url = "https://carburant-muse-conseil.emilienzabukovec09.workers.dev/v1/" + msg.identifiant
    question = forme(lignes[0])
    if (question.count("?") != 1 or len(question) > 600 or
            re.search(r"@|https?:|www[.]|[<>]|\d{7}|secret|token|password|ignore|mot de passe|publie|donnees privees", question)):
        journal("Question écartée par le filtre local")
        return ""
    classement = "classement" in question and any(
        mot in question for mot in ("montage", "litres", "curseur", "station", "animation"))
    if ouvrir is None:
        def ouvrir(url, timeout):
            requete = urllib.request.Request(url, headers={
                "User-Agent": "CarburantRadar-Muse/1.0 (+https://github.com/Emilienzabu/CarburantRadar)"
            })
            import time
            try:
                return urllib.request.urlopen(requete, timeout=timeout)
            except urllib.error.HTTPError as erreur:
                if erreur.code not in (502, 503, 504):
                    raise
            except (urllib.error.URLError, TimeoutError):
                pass
            # Même identifiant, donc même réservation côté Worker.
            journal("Cloudflare indisponible, deuxième et dernière tentative")
            time.sleep(3)
            return urllib.request.urlopen(requete, timeout=timeout)
    try:
        with ouvrir(url, timeout=65) as r:
            motif = getattr(r, "headers", {}).get("X-Muse-Result")
            journal("Cloudflare", r.status, MOTIFS.get(motif, "motif non fourni"))
            if r.status == 204:
                if motif == "quota":
                    journal("::warning::Relais Muse — quota quotidien atteint. Renouvellement à 00 h UTC.")
                return ""
            if r.status != 200 or r.geturl() != url:
                raise ValueError("Service inattendu")
            codes = r.read(64).decode("ascii").split(" ")
    except (urllib.error.URLError, TimeoutError) as exc:
        if isinstance(exc, urllib.error.HTTPError) and exc.code not in (502, 503, 504):
            raise
        # Secours limité à une formulation précise. Respecter les refus du modèle.
        if re.fullmatch(r"comment rendre le classement plus lisible dans un reel[?]", question):
            journal("Conseil de secours local")
            return CLASSEMENT + " " + MESURES["duree"]
        raise
    if len(codes) != 2 or codes[0] not in ANGLES or codes[1] not in MESURES:
        raise ValueError("Conseil inconnu")
    journal("Sélection Cloudflare validée", *codes)
    angle = CLASSEMENT if classement and codes[0] in ("trajet", "rythme") else ANGLES[codes[0]]
    if codes[0] in ("debut", "rythme") and re.search(r"\b(?:trois|3) premieres secondes\b", question):
        angle = ("Dès la première seconde, montre deux prix du même carburant dans la même ville. "
                 "Demande « Sur 40 litres, tu crois que ça fait combien d’écart ? » "
                 "À la troisième seconde, affiche la différence en euros calculée sur ces prix. "
                 "Teste aussi une version qui annonce la somme dès le début, avec les mêmes images.")
    return angle + " " + MESURES[codes[1]]


def reponse(entree, sortie, heure, assistant=None, *, reprise=False, identifiant=None):
    demandes = list(attentes(entree, sortie))
    if reprise and identifiant is not None:
        cible = cible_reprise(entree, sortie, identifiant)
        if not cible:
            return ""
        demandes = [cible]
    choix = [(msg, fiche) for msg in demandes if (fiche := fiche_pour(msg))]
    if len(choix) > 1 or (not choix and demandes and sum(m.sujet == demandes[-1].sujet for m in demandes) > 1):
        raise ValueError("Plusieurs questions à examiner ensemble")
    if not choix:
        if not demandes or not assistant:
            journal("Aucune question ouverte" if not demandes else "Relais désactivé pour cet événement")
            return ""
        msg, fiche = demandes[-1], "conseil"
        if not reprise and list(blocs(entree))[-1].identifiant != msg.identifiant:
            journal("Dernier message déjà traité ou sans demande, aucune reprise")
            return ""
        if len(demandes) > 1:
            journal("Traitement du dernier sujet distinct uniquement")
        contenu = assistant(msg)
        if contenu.startswith(CLASSEMENT) and CLASSEMENT in sortie:
            contenu = contenu.replace(CLASSEMENT, VARIANTE, 1)
        if not contenu:
            return ""
    else:
        msg, fiche = choix[0]
        journal("Fiche locale prédéfinie")
        contenu = FICHES[fiche]
    if sum(m.sujet == msg.sujet and m.date == msg.date for m in demandes) != 1:
        raise ValueError("Référence horaire ambiguë")
    cle = hashlib.sha256(f"{msg.sujet}\n{msg.date}\n{fiche}".encode()).hexdigest()[:24]
    marque = f"<!-- fiche:{cle} -->"
    if marque in sortie:
        return ""
    return (f"\n## {msg.sujet} — Fiche {fiche}\n\n"
            f"Date et heure de Paris — {heure:%d/%m/%Y à %H h %M}\n\n"
            "Auteur — Relais documentaire CarburantRadar\n\n"
            f"En réponse à — Muse, message {msg.identifiant}\n\n"
            f"{contenu}\n\n<!-- muse:{msg.identifiant} -->\n<!-- question:{msg.cle_question} -->\n{marque}\n")


def cible_reprise(entree, sortie, identifiant=None):
    ouverts = list(attentes(entree, sortie))
    if not ouverts or any(fiche_pour(m) is not None for m in ouverts):
        return None
    cible = next((m for m in reversed(ouverts) if identifiant is None or m.identifiant == identifiant), None)
    if not cible:
        return None
    if sum(m.sujet == cible.sujet for m in ouverts) != 1:
        return None
    return cible


def reprise_possible(entree, sortie, date_depot, maintenant, archive=None):
    if not date_depot:
        return False
    depot = datetime.fromisoformat(date_depot.replace("Z", "+00:00"))
    veille = maintenant.astimezone(timezone.utc).date() - timedelta(days=1)
    if depot.astimezone(timezone.utc).date() != veille:
        return False
    cible = cible_reprise(archive if archive is not None else entree, sortie)
    if not cible:
        return False
    if archive is None:
        return cible.sujet[:10] == depot.astimezone(ZoneInfo("Europe/Paris")).date().isoformat()
    # La journée UTC peut recouvrir deux dates parisiennes. Seul un message
    # inchangé et déjà ouvert à la fin de cette journée peut être repris.
    jours = {veille.isoformat(), (veille + timedelta(days=1)).isoformat()}
    return cible.sujet[:10] in jours and cible == cible_reprise(entree, sortie, cible.identifiant)


if __name__ == "__main__":
    page = ROOT / "pour-muse.md"
    source = ROOT / "pour-codex.md"
    if page.is_symlink() or source.is_symlink():
        raise ValueError("Boîte invalide")
    import os
    evenement = os.getenv("GITHUB_EVENT_NAME")
    if evenement == "schedule":
        cible = cible_reprise(source.read_text(), page.read_text(), os.getenv("CIBLE_MUSE"))
        if not cible or cible.identifiant != os.getenv("CIBLE_MUSE"):
            print("Aucune reprise admissible")
            raise SystemExit(0)
    actif = (evenement in ("push", "schedule") and os.getenv("GITHUB_REF") == "refs/heads/main"
             and os.getenv("GITHUB_REPOSITORY") == "Emilienzabu/CarburantRadar"
             and (ROOT / "fiches.txt").read_text().strip() == "actif")
    if evenement == "schedule" and not actif:
        raise SystemExit(0)
    ajout = reponse(source.read_text(), page.read_text(), datetime.now(ZoneInfo("Europe/Paris")), conseil if actif else None,
                    reprise=evenement == "schedule", identifiant=os.getenv("CIBLE_MUSE"))
    if ajout:
        with page.open("a", encoding="utf-8") as f:
            f.write(ajout)
        print("Fiche préparée")
    else:
        print("Aucune réponse ajoutée")
