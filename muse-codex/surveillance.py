"""Contrôle public sans accès aux mesures ni aux clés des plateformes."""
import datetime as dt
import json
import os
import subprocess
from pathlib import Path
from controle_plateformes import controle
from doublons import verifier
from stockage import surveiller
from brouillon import en_attente

ROOT = Path(__file__).resolve().parent


def diagnostic(runs, maintenant, limite):
    for run in runs:
        age = maintenant - dt.datetime.fromisoformat(run["createdAt"].replace("Z", "+00:00"))
        if age > dt.timedelta(hours=limite):
            break
        if run["status"] == "completed":
            return "OK" if run["conclusion"] == "success" else "exécution à vérifier"
        if age > dt.timedelta(hours=1):
            return "exécution bloquée"
    return "aucun passage récent confirmé"


def reprise(runs, maintenant):
    # Le premier passage prévu suit le déploiement du 27 décembre 2026.
    utc = maintenant.astimezone(dt.timezone.utc)
    cible = utc.replace(hour=0, minute=17, second=0, microsecond=0)
    if utc < cible + dt.timedelta(hours=2):
        cible -= dt.timedelta(days=1)
    if cible.date() < dt.date(2026, 12, 28):
        return "premier passage à venir", False
    for run in runs:
        debut = dt.datetime.fromisoformat(run["createdAt"].replace("Z", "+00:00"))
        if debut < cible or debut >= cible + dt.timedelta(days=1):
            continue
        if run["status"] != "completed":
            bloque = utc - debut > dt.timedelta(hours=1)
            return ("bloquée" if bloque else "en cours"), bloque
        if run["conclusion"] != "success":
            return "échec de la vérification", True
        return "vérification exécutée", False
    return "passage quotidien manquant", True


def main():
    maintenant = dt.datetime.now(dt.timezone.utc)
    erreurs = []
    bilan = []
    for nom, event, limite in (("relais-muse", "workflow_run", 24),
                               ("statistiques-video", "schedule", 18)):
        raw = subprocess.check_output(["gh", "run", "list", "-w", nom + ".yml",
            "-b", "main", "-e", event, "-L", "50", "--json", "createdAt,status,conclusion,databaseId"])
        runs = json.loads(raw)
        etat = diagnostic(runs, maintenant, limite)
        if nom == "relais-muse":
            lignes, incidents = controle(runs, maintenant)
            bilan.extend(lignes)
            erreurs.extend(incidents)
        bilan.append(f"- {nom} — {etat}")
        if etat != "OK":
            erreurs.append(nom)
    lignes, incidents = verifier(maintenant)
    bilan.extend(lignes)
    erreurs.extend(incidents)
    print(*lignes, sep="\n")
    passages = json.loads(subprocess.check_output([
        "gh", "run", "list", "-w", "fiches-muse.yml", "-b", "main",
        "-e", "schedule", "-L", "5", "--json", "createdAt,status,conclusion"]))
    etat, incident = reprise(passages, maintenant)
    bilan.append(f"- Reprise quotidienne Muse — {etat}")
    if incident:
        erreurs.append("reprise Muse")
    bilan.extend(surveiller())
    nombre = len(en_attente())
    bilan.append(f"- Demandes ouvertes sans réponse dans les fichiers Muse — {nombre}")
    if nombre:
        print(f"::warning::Demandes Muse en attente — {nombre}")
    bilan.append("- Le silence de Muse seul ne permet pas de déduire une panne.")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
        print("\n".join(bilan), file=f)
    if erreurs:
        raise SystemExit("Vérifier " + ", ".join(erreurs))


if __name__ == "__main__":
    main()
