"""Volumes du dépôt public, sans accès à la facturation du compte."""
import json
import subprocess

BASE = "repos/Emilienzabu/CarburantRadar/actions"
MIO = 1024**2
SEUIL_CACHE = 8 * 1024 * MIO


def bilan(cache, archives):
    taille = cache["active_caches_size_in_bytes"]
    actifs = {a["id"]: a for a in archives if not a["expired"]}
    total = sum(a["size_in_bytes"] for a in actifs.values())
    apercus = sum(a["size_in_bytes"] for a in actifs.values()
                  if a["name"] == "apercus-carburant-plus")
    return [f"- Cache Actions — {taille / MIO:.1f} Mio",
            f"- Fichiers Actions actifs — {total / MIO:.1f} Mio dont {apercus / MIO:.1f} Mio d’aperçus Plus",
            "- Volumes instantanés du dépôt, hors Codespaces et facturation."], taille >= SEUIL_CACHE


def surveiller():
    try:
        cache = json.loads(subprocess.check_output(
            ["gh", "api", BASE + "/cache/usage"], timeout=15, stderr=subprocess.PIPE))
        donnees = subprocess.check_output(
            ["gh", "api", "--paginate", "--jq", ".artifacts[] | {id,name,size_in_bytes,expired}", BASE + "/artifacts?per_page=100"],
            timeout=30, stderr=subprocess.PIPE)
        lignes, alerte = bilan(cache, (json.loads(l) for l in donnees.splitlines() if l.strip()))
    except (subprocess.SubprocessError, ValueError, KeyError, TypeError):
        print("::warning::Mesure du stockage Actions indisponible")
        return ["- Stockage Actions non vérifié"]
    if alerte:
        print("::warning::Cache Actions au-dessus du seuil préventif de 8 Gio")
        lignes.append("- Seuil préventif de 8 Gio atteint pour le cache Actions.")
    return lignes
