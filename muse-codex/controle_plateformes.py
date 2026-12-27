"""Chercher des confirmations explicites dans les contrôles automatiques."""
import datetime as dt
import json
import subprocess
from zoneinfo import ZoneInfo

PLATEFORMES = ("Instagram", "YouTube")
# Les anciens contrôles ne distinguaient pas les confirmations par plateforme.
DEBUT = dt.datetime.fromisoformat("2026-12-23T22:56:21+00:00")
FENETRE = dt.timedelta(hours=26)


def etapes(numero):
    url = f"repos/Emilienzabu/CarburantRadar/actions/runs/{int(numero)}/jobs?per_page=100"
    sortie = subprocess.check_output(["gh", "api", url], timeout=15)
    return {step["name"] for job in json.loads(sortie)["jobs"] for step in job["steps"]
            if step["conclusion"] == "success"}


def attendus(maintenant):
    # Horaires UTC de video-du-jour.yml, avec une heure de marge.
    utc = maintenant.astimezone(dt.timezone.utc)
    for periode, heure in (("matin", 6), ("soir", 16)):
        cible = utc.replace(hour=heure, minute=40, second=0, microsecond=0)
        if utc < cible + dt.timedelta(hours=1):
            cible -= dt.timedelta(days=1)
        if cible.date() >= dt.date(2026, 12, 28):
            yield cible.date(), periode


def controle(runs, maintenant, lire=etapes):
    preuves = {}
    details = {}
    partiels = {}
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
                for periode in ("matin", "soir"):
                    if f"Créneau confirmé du {periode}" in noms:
                        jour = heure.astimezone(ZoneInfo("Europe/Paris")).date()
                        details.setdefault((jour, periode, plateforme), set()).add(lien)
        if "Confirmation partielle dans ce reçu" in noms:
            periodes = [p for p in ("matin", "soir") if f"Créneau confirmé du {p}" in noms]
            cle = (heure.astimezone(ZoneInfo("Europe/Paris")).date(), periodes[0]) if len(periodes) == 1 else None
            partiels[lien] = cle
    for lien, cle in partiels.items():
        if cle and all((*cle, plateforme) in details for plateforme in PLATEFORMES):
            lignes.append(f"- [Reçu partiel]({lien}) — les deux plateformes sont désormais confirmées pour ce créneau.")
        else:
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
    for jour, periode in attendus(maintenant):
        for plateforme in PLATEFORMES:
            nom = f"{jour:%d/%m} {periode} · {plateforme}"
            liens = sorted(details.get((jour, periode, plateforme), ()))
            if len(liens) > 1:
                references = ", ".join(f"[contrôle {i}]({url})" for i, url in enumerate(liens, 1))
                lignes.append(f"- {nom} confirmé par plusieurs contrôles — {references}. "
                              "Comparer les identifiants des vidéos avant de conclure à un doublon.")
            elif liens:
                lignes.append(f"- [{nom} confirmé]({liens[0]})")
            elif "lecture GitHub" in erreurs:
                lignes.append(f"- {nom} — contrôle incomplet")
            else:
                lignes.append(f"- {nom} — confirmation manquante")
                erreurs.append(nom)
    return lignes, erreurs
