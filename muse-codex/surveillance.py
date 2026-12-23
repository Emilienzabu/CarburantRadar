"""Contrôle public sans accès aux mesures ni aux clés des plateformes."""
import datetime as dt
import json
import os
import subprocess
from pathlib import Path
from controle_plateformes import controle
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
    if en_attente():
        bilan.append("- Une demande reste à examiner. Aucune réponse automatique envoyée par ce contrôle.")
        print("::warning::Demande Muse en attente")
    bilan.append("- Le silence de Muse seul ne permet pas de déduire une panne.")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
        print("\n".join(bilan), file=f)
    if erreurs:
        raise SystemExit("Vérifier " + ", ".join(erreurs))


if __name__ == "__main__":
    main()
