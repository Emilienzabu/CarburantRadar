"""Contrôle en lecture seule des identifiants confirmés par le Worker."""
import datetime as dt
import io
import json
import re
import subprocess
import zipfile
from relais import confirmations

BASE = "repos/Emilienzabu/CarburantRadar"


def api(chemin):
    return subprocess.check_output(["gh", "api", f"{BASE}/{chemin}"],
                                   stderr=subprocess.PIPE, timeout=12)


def recu(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        fichiers = archive.infolist()
        if len(fichiers) != 1 or fichiers[0].filename != "video-du-jour.publications.json" or fichiers[0].file_size > 65536:
            raise ValueError("Archive inattendue")
        return json.loads(archive.read(fichiers[0]))


def comparer(lots):
    par_slot, par_media = {}, {}
    for run, lignes in lots:
        if not lignes:
            continue
        confirmations(lignes)
        for ligne in lignes:
            if ligne.get("publication_source") != "confirmation_worker":
                continue
            slot = ligne["id_video"]
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}:(matin|soir)", slot):
                continue
            dt.date.fromisoformat(slot[:10])
            site, ref = ligne["plateforme"], ligne["video_id"]
            par_slot.setdefault((site, slot), {}).setdefault(ref, int(run))
            par_media.setdefault((site, ref), {}).setdefault(slot, int(run))
    bilan, erreurs = [], []
    for index, motif in [(par_slot, "plusieurs vidéos sur un créneau"),
                          (par_media, "même vidéo sur plusieurs créneaux")]:
        for (site, _), donnees in index.items():
            if len(donnees) > 1:
                liens = ", ".join(f"[{n}](https://github.com/Emilienzabu/CarburantRadar/actions/runs/{n})"
                                  for n in donnees.values())
                bilan.append(f"- {site} — {motif} à vérifier · {liens}")
                erreurs.append(f"conflit {site}")
    bilan.append(f"- Identifiants vidéo distincts vérifiés sur 36 h — {len(par_media)}")
    return bilan, erreurs


def verifier(maintenant, lire=api):
    lots = []
    incomplet = False
    try:
        reponse = json.loads(lire("actions/artifacts?name=references-publication&per_page=100"))
        for item in reponse["artifacts"]:
            date = dt.datetime.fromisoformat(item["created_at"].replace("Z", "+00:00"))
            if maintenant - date > dt.timedelta(hours=36):
                continue
            source = item["workflow_run"]
            if source["head_branch"] != "main" or source["head_repository_id"] != source["repository_id"]:
                continue
            try:
                run = int(source["id"])
                if json.loads(lire(f"actions/runs/{run}"))["path"] != ".github/workflows/video-du-jour.yml":
                    continue
                if item["expired"] or not 0 < item["size_in_bytes"] < 131072:
                    incomplet = True
                    continue
                contenu = lire(f"actions/artifacts/{int(item['id'])}/zip")
                lots.append((run, recu(contenu)))
            except (subprocess.SubprocessError, ValueError, KeyError, zipfile.BadZipFile, OSError):
                incomplet = True
        bilan, erreurs = comparer(lots)
    except (subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError,
            zipfile.BadZipFile, RuntimeError, OSError):
        bilan, erreurs = [], []
        incomplet = True
    if incomplet or not lots:
        bilan.append("- Contrôle des identifiants incomplet, reçus à vérifier.")
        erreurs.append("lecture des identifiants")
    return bilan, erreurs
