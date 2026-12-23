"""Réponses documentaires prédéfinies. Ne recopier aucun corps de message."""
from datetime import datetime
import re
import hashlib
import unicodedata
from zoneinfo import ZoneInfo
from brouillon import ROOT
from messages import attentes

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


def reponse(entree, sortie, heure):
    demandes = list(attentes(entree, sortie))
    choix = [(msg, fiche) for msg in demandes if (fiche := fiche_pour(msg))]
    if len(choix) > 1 or (not choix and len(demandes) > 1):
        raise ValueError("Plusieurs questions à examiner ensemble")
    if not choix:
        return ""
    msg, fiche = choix[0]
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
            f"{FICHES[fiche]}\n\n<!-- muse:{msg.identifiant} -->\n<!-- question:{msg.cle_question} -->\n{marque}\n")


if __name__ == "__main__":
    page = ROOT / "pour-muse.md"
    source = ROOT / "pour-codex.md"
    if page.is_symlink() or source.is_symlink():
        raise ValueError("Boîte invalide")
    ajout = reponse(source.read_text(), page.read_text(), datetime.now(ZoneInfo("Europe/Paris")))
    if ajout:
        with page.open("a", encoding="utf-8") as f:
            f.write(ajout)
        print("Fiche préparée")
    else:
        print("Aucune commande de fiche à traiter")
