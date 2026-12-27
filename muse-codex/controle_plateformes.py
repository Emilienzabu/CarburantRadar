"""Chercher des confirmations explicites dans les contrôles automatiques."""
import datetime as dt
import json
import subprocess

PLATEFORMES = ("Instagram", "YouTube")
# Les anciens contrôles ne distinguaient pas les confirmations par plateforme.
DEBUT = dt.datetime.fromisoformat("2026-12-23T22:56:21+00:00")
FENETRE = dt.timedelta(hours=26)


def etapes(numero):
    url = f"repos/Emilienzabu/CarburantRadar/actions/runs/{int(numero)}/jobs?per_page=100"
    sortie = subprocess.check_output(["gh", "api", url], timeout=15)
    return {step["name"] for job in json.loads(sortie)["jobs"] for step in job["steps"]
            if step["conclusion"] == "success"}


def controle(runs, maintenant, lire=etapes):
    preuves = {}
    lignes = []
    erreurs = []
    for run in runs:
        heure = dt.datetime.fromisoformat(run["createdAt"].replace("Z", "+00:00"))
        if heure < max(DEBUT, maintenant - FENETRE) or run["status"] != "completed":
            continue
        numero = int(run["databaseId"])
        lien = f"https://github.com/Emilienzabu/CarburantRadar/actions/runs/{numero}"
        if run["conclusion"] != "success":
            lignes.append(f"- [Contrôle à vérifier]({lien})")
            erreurs.append("relais")
            continue
        try:
            noms = lire(numero)
        except (subprocess.SubprocessError, json.JSONDecodeError):
            lignes.append(f"- [Reçu inaccessible]({lien}) — confirmation indéterminée")
            erreurs.append("lecture GitHub")
            continue
        for plateforme in PLATEFORMES:
            if f"Confirmation {plateforme} par le Worker" in noms:
                preuves.setdefault(plateforme, lien)
        if "Confirmation partielle dans ce reçu" in noms:
            lignes.append(f"- [Reçu partiel]({lien}) — vérifier avant toute intervention.")
            print("::warning::Reçu partiel à examiner")
    for plateforme in PLATEFORMES:
        if plateforme in preuves:
            lignes.append(f"- [{plateforme} confirmé]({preuves[plateforme]})")
        elif "lecture GitHub" in erreurs:
            lignes.append(f"- {plateforme} — contrôle incomplet")
        elif maintenant < DEBUT + FENETRE:
            lignes.append(f"- {plateforme} — première fenêtre de surveillance en cours")
        else:
            lignes.append(f"- {plateforme} — aucune confirmation automatique depuis 26 h")
            erreurs.append(plateforme)
    return lignes, erreurs
