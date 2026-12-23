import subprocess
import tempfile
import unittest
from pathlib import Path


class Concurrence(unittest.TestCase):
    def test_commits_intercales(self):
        script = Path(__file__).with_name("empreinte.sh").resolve()
        with tempfile.TemporaryDirectory() as dossier:
            def commande(*args):
                return subprocess.check_output(args, cwd=dossier, text=True).strip()

            def modifier(nom):
                fichier = Path(dossier, nom)
                fichier.parent.mkdir(parents=True, exist_ok=True)
                with fichier.open("a") as flux:
                    flux.write("modification\n")
                commande("git", "add", nom)
                commande("git", "-c", "user.name=Test", "-c", "user.email=test@example.org",
                         "commit", "-qm", "test")
                return commande("bash", str(script))

            commande("git", "init", "-q")
            initial = modifier("muse-codex/pour-codex.md")
            self.assertEqual(initial, modifier("generator/prix.json"))
            for nom in ("pour-codex.md", "pour-muse.md", "fiches.txt", "reponse.py", "messages.py"):
                suivant = modifier("muse-codex/" + nom)
                self.assertNotEqual(initial, suivant)
                initial = suivant
