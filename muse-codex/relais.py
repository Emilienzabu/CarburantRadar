"""Synthèse publique déterministe. Aucun texte libre issu des reçus n'est publié."""
import argparse
import datetime as dt
import json
from pathlib import Path
import re
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
PARIS = ZoneInfo("Europe/Paris")
FORMATS = {"instagram": r"[0-9]{6,24}", "youtube": r"[a-zA-Z0-9_-]{11}"}


def extraire(lignes):
    if not isinstance(lignes, list) or len(lignes) > 2:
        raise ValueError("Format des reçus inattendu")
    resultat = {}
    for ligne in lignes:
        if ligne.get("publication_source") != "confirmation_worker":
            continue
        if ligne.get("categorie") != "ville_du_jour" or ligne.get("identite_visuelle") != "ambre-v1":
            continue
        variante = ligne.get("variante")
        if variante not in ("ville", "montant"):
            continue
        slot = ligne["id_video"]
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}:(matin|soir)", slot):
            raise ValueError("Créneau invalide")
        dt.date.fromisoformat(slot[:10])
        heure = dt.datetime.fromisoformat(ligne["publie_le"])
        if heure.tzinfo is None:
            raise ValueError("Fuseau manquant")
        cle = (slot, variante)
        plateforme, ref = ligne["plateforme"], ligne["video_id"]
        if plateforme not in FORMATS or not re.fullmatch(FORMATS[plateforme], ref):
            raise ValueError("Référence invalide")
        if plateforme in resultat.setdefault(cle, {}) or len(resultat) != 1:
            raise ValueError("Reçus contradictoires")
        resultat[cle][plateforme] = (ref, heure.astimezone(PARIS).strftime("%d/%m/%Y à %H h %M"))
    return resultat


def confirmations(lignes):
    if not isinstance(lignes, list) or not 1 <= len(lignes) <= 2:
        raise ValueError("Reçu incomplet")
    resultats = set()
    for ligne in lignes:
        if ligne.get("publication_source") != "confirmation_worker":
            continue
        plateforme = ligne.get("plateforme")
        ref = ligne.get("video_id")
        if (plateforme not in FORMATS or not isinstance(ref, str)
                or not re.fullmatch(FORMATS[plateforme], ref) or plateforme in resultats):
            raise ValueError("Confirmation invalide")
        resultats.add(plateforme)
    if len(resultats) == 2 and lignes[0]["id_video"] != lignes[1]["id_video"]:
        raise ValueError("Vidéos différentes")
    return sorted(resultats)


def ajouter(page, lignes, run):
    if not re.fullmatch("[0-9]+", run):
        raise ValueError("Exécution invalide")
    for (slot, variante), refs in extraire(lignes).items():
        for ligne in page.splitlines():
            if ligne.startswith(f"| {slot} |") and ligne.split("|")[3].strip() != variante:
                raise ValueError("Variante incompatible avec le relevé existant")
        for plateforme, (ref, heure) in sorted(refs.items()):
            marque = f"<!-- {slot}/{plateforme}/{ref} -->"
            if marque in page:
                continue
            if f"<!-- {slot}/{plateforme}/" in page or f"/{plateforme}/{ref} -->" in page:
                raise ValueError("Doublon possible, contrôle humain nécessaire")
            lien = (f"[Short](https://www.youtube.com/shorts/{ref})" if plateforme == "youtube"
                    else f"Instagram · média {ref}")
            source = f"https://github.com/Emilienzabu/CarburantRadar/actions/runs/{run}"
            page += f"| {slot} | {heure} | {variante} | {lien} | [GitHub]({source}) {marque} |\n"
    return page


def creneau_confirme(lignes, date_controle):
    if not confirmations(lignes):
        return None
    slot = next(l.get("id_video") for l in lignes if l.get("publication_source") == "confirmation_worker")
    for periode in ("matin", "soir"):
        if slot == f"{date_controle}:{periode}":
            return periode
    return None


def resume_publication(lignes, run):
    """Séparer le suivi de diffusion du relevé éditorial réservé aux villes."""
    if not re.fullmatch("[0-9]+", run):
        raise ValueError("Exécution invalide")
    plateformes = confirmations(lignes)
    titre = "### Confirmations de publication"
    if plateformes:
        slot = next(l.get("id_video") for l in lignes if l.get("publication_source") == "confirmation_worker")
        if isinstance(slot, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}:(matin|soir)", slot):
            titre += " · " + slot.replace(":", " ")
    bilan = [titre, "", f"[Exécution vidéo](https://github.com/Emilienzabu/CarburantRadar/actions/runs/{run})", ""]
    for nom in ("Instagram", "YouTube"):
        statut = "confirmée par le Worker" if nom.lower() in plateformes else "sans confirmation dans ce reçu"
        bilan.append(f"- {nom} · {statut}")
    if len(plateformes) < 2:
        bilan.append("\nUne confirmation manquante ne prouve pas un échec. Vérifier avant tout nouvel envoi.")
    return "\n".join(bilan)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("fichier", type=Path)
    parser.add_argument("run")
    parser.add_argument("--appliquer", action="store_true")
    parser.add_argument("--jour")
    parser.add_argument("--bilan", type=Path)
    args = parser.parse_args()
    if args.fichier.is_symlink() or args.fichier.stat().st_size > 65536:
        raise ValueError("Reçu refusé")
    cible = ROOT / "references.md"
    if cible.is_symlink():
        raise ValueError("Destination invalide")
    avant = cible.read_text()
    lignes = json.loads(args.fichier.read_bytes())
    apres = ajouter(avant, lignes, args.run)
    if args.bilan:
        with args.bilan.open("a") as sortie:
            plateformes = confirmations(lignes)
            periode = creneau_confirme(lignes, args.jour) if args.jour else None
            if periode:
                print(f"periode={periode}", file=sortie)
            etat = ("aucune", "partiel", "complet")[len(plateformes)]
            print(f"etat={etat}", file=sortie)
            for plateforme in plateformes:
                print(f"{plateforme}=oui", file=sortie)
            if apres != avant:
                print("nouveau=oui", file=sortie)
        print(resume_publication(lignes, args.run))
        print("\n### Comparatif des Reels ville\n")
    print(apres[len(avant):] or "Aucune nouvelle ligne pour le comparatif des Reels ville.")
    if args.appliquer and apres != avant:
        cible.write_text(apres)
