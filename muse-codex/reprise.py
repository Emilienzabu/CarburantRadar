"""Comparer la boîte courante à la dernière version de la veille UTC."""
import json
import re
import subprocess
from datetime import datetime, timedelta, timezone
from reponse import ROOT, cible_reprise, reprise_possible


def api(url, brut=False):
    args = ["gh", "api", url]
    if brut:
        args.extend(["-H", "Accept: application/vnd.github.raw+json"])
    return subprocess.check_output(args, timeout=20).decode("utf-8")


def selection(entree, sortie, maintenant, lire=api):
    cible = cible_reprise(entree, sortie)
    if not cible:
        return ""
    fin = maintenant.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    debut = fin - timedelta(days=1)
    base = "repos/Emilienzabu/CarburantRadar"
    fichier = "muse-codex/pour-codex.md"
    commits = json.loads(lire(f"{base}/commits?sha=main&path={fichier}&per_page=1"
                              f"&since={debut:%Y-%m-%d}T00:00:00Z&until={debut:%Y-%m-%d}T23:59:59Z"))
    if not commits:
        return ""
    sha = commits[0]["sha"]
    if not re.fullmatch("[a-f0-9]{40}", sha):
        raise ValueError("Révision invalide")
    archive = lire(f"{base}/contents/{fichier}?ref={sha}", True)
    date = commits[0]["commit"]["committer"]["date"]
    if not reprise_possible(entree, sortie, date, maintenant, archive):
        return ""
    return cible_reprise(archive, sortie).identifiant


if __name__ == "__main__":
    identifiant = selection((ROOT / "pour-codex.md").read_text(),
                            (ROOT / "pour-muse.md").read_text(), datetime.now(timezone.utc))
    print("CIBLE_MUSE=" + identifiant)
