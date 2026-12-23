"""Réponses documentaires prédéfinies. Ne recopier aucun corps de message."""
from datetime import datetime
import re
from zoneinfo import ZoneInfo
from brouillon import ROOT
from messages import attentes

FICHES = {
    "references": "Le [relevé par plateforme](references.md) indique les confirmations disponibles des vidéos ville compatibles. Une absence ne prouve pas un échec. Pour Instagram, utiliser l’heure réelle du Reel quand elle est connue.",
    "accroche": "Les variantes « ville » et « montant » affichent le montant au premier écran. Elles modifient aussi la conclusion. Voir le [protocole proposé](historique-tests.md) avant de conclure sur l’effet de l’accroche.",
    "mesure": "Comparer les Reels de format et durée proches à 48 h puis à 7 jours après diffusion réelle. Séparer matin et soir. Tenir compte de l’abandon et de la part de durée regardée. Voir la [méthode](ameliorations-videos.md).",
    "rotation": "La sélection écarte les communes des 14 jours précédents et du jour même, y compris les deux villes d’un duel. Le retour est possible à J+15. Voir le [planning](../video/planning_editorial.py).",
}


def reponse(entree, sortie, heure):
    demandes = list(attentes(entree, sortie))
    if not demandes:
        return ""
    if len(demandes) != 1:
        raise ValueError("Plusieurs questions à examiner ensemble")
    msg = demandes[0]
    commandes = re.findall(r"^Question ou proposition — (.*)$", msg.texte, re.M)
    if len(commandes) != 1 or not commandes[0].startswith("/fiche "):
        return ""
    fiche = commandes[0][7:]
    if fiche not in FICHES or len(msg.sujet) > 80:
        raise ValueError("Demande de fiche non reconnue")
    return (f"\n## {msg.sujet} — Fiche {fiche}\n\n"
            f"Date et heure de Paris — {heure:%d/%m/%Y à %H h %M}\n\n"
            "Auteur — Relais documentaire CarburantRadar\n\n"
            f"En réponse à — Muse, message {msg.identifiant}\n\n"
            f"{FICHES[fiche]}\n\n<!-- muse:{msg.identifiant} -->\n")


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
