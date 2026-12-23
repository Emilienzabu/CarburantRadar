"""Veille facultative sur les fichiers publics. Aucun jeton ni écriture distante."""
import argparse
import http.client
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import time
import urllib.request

from brouillon import SOURCES, ROOT, preparer, en_attente, generer

REPO = "Emilienzabu/CarburantRadar"


class SansRedirection(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def lire(hote, chemin, limite):
    requete = urllib.request.Request(f"https://{hote}{chemin}", headers={"User-Agent": "CarburantRadar-veille"})
    with urllib.request.build_opener(SansRedirection).open(requete, timeout=30) as rep:
        contenu = rep.read(limite + 1)
        if len(contenu) > limite:
            raise ValueError("Document trop grand")
        return contenu.decode("utf-8")


def revision():
    data = lire("api.github.com", f"/repos/{REPO}/git/ref/heads/main", 16384)
    sha = json.loads(data)["object"]["sha"]
    if not re.fullmatch("[a-f0-9]{40}", sha):
        raise ValueError("Version invalide")
    return sha


def charger(dossier, sha, sources):
    for nom in sources:
        chemin = f"/{REPO}/{sha}/muse-codex/{nom}"
        (dossier / nom).write_text(lire("raw.githubusercontent.com", chemin, 2000000), encoding="utf-8")


def cycle(sortie, modele, llama, lecture=False):
    boites = ("pour-codex.md", "pour-muse.md")
    with TemporaryDirectory() as tmp:
        dossier = Path(tmp)
        sha = revision()
        charger(dossier, sha, boites)
        demandes = [m for m in en_attente(dossier) if not (sortie / (m.identifiant + ".txt")).exists()]
        if lecture or not demandes:
            return f"{len(demandes)} demande(s) sans brouillon"
        msg = demandes[0]
        if len(msg.texte) > 3200:
            raise ValueError("Message long à relire manuellement")
        charger(dossier, sha, [n for n in SOURCES if n not in boites])
        messages = preparer(msg, dossier)
        texte = generer(messages, modele, llama)
        charger(dossier, revision(), boites)
        if msg not in en_attente(dossier):
            return "Demande déjà traitée ou modifiée"
        fichier = sortie / (msg.identifiant + ".txt")
        with fichier.open("x", encoding="utf-8") as f:
            f.write(f"Brouillon privé à vérifier — {sha}\n<!-- muse:{msg.identifiant} -->\n\n{texte}\n")
        return f"Brouillon à relire dans {fichier.name}"


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("dossier", type=Path)
    cli.add_argument("--lecture", action="store_true", help="Vérifier sans modèle ni brouillon")
    cli.add_argument("--horaire", action="store_true", help="Répéter tant que ce programme reste ouvert")
    cli.add_argument("--llama", action="store_true")
    cli.add_argument("--modele", choices=["qwen3:4b", "qwen3:8b"], default="qwen3:4b")
    args = cli.parse_args()
    sortie = args.dossier.resolve()
    if any((p / ".git" / "HEAD").is_file() or (p / ".git").is_file() for p in (sortie, *sortie.parents)) or sortie.is_relative_to(ROOT):
        cli.error("Choisir un nouveau dossier privé hors dépôt")
    if not args.lecture:
        sortie.mkdir(mode=0o700, parents=True, exist_ok=True)
        if sortie.stat().st_mode & 0o077:
            cli.error("Choisir un dossier accessible uniquement à son propriétaire")
    while True:
        try:
            print(cycle(sortie, args.modele, args.llama, args.lecture), flush=True)
        except (OSError, RuntimeError, ValueError, KeyError, http.client.HTTPException) as exc:
            if not args.horaire:
                raise SystemExit(f"Veille interrompue sans envoi. {exc}") from None
            print(f"Contrôle impossible ({type(exc).__name__}). Nouvel essai dans une heure.", flush=True)
        if not args.horaire:
            break
        time.sleep(3600)
