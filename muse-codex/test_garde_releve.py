from hashlib import sha256
from pathlib import Path
import subprocess
import tempfile
import unittest


class Garde(unittest.TestCase):
    def verifier(self, mode, contenu, valide=True, erreur=False):
        with tempfile.TemporaryDirectory() as dossier:
            racine = Path(dossier)
            cible = racine / "muse-codex/references.md"
            cible.parent.mkdir()
            cible.write_text("existant\n")
            cible.with_name("mode.txt").write_text(mode)
            (racine / "releve").write_text(contenu)
            empreinte = sha256((contenu if valide else "autre").encode()).hexdigest()
            resultat = subprocess.run(
                ["bash", str(Path(__file__).resolve().with_name("garde-releve.sh")), "releve"],
                cwd=racine, env={"EMPREINTE": empreinte}, capture_output=True)
            self.assertEqual(resultat.returncode != 0, erreur)
            return cible.read_text()

    def test_pause(self):
        for mode in ("simulation", "actif\nsimulation\n", ""):
            self.assertEqual(self.verifier(mode, "existant\nsuite"), "existant\n")

    def test_ajout(self):
        for mode in ("actif", "actif\n"):
            self.assertEqual(self.verifier(mode, "existant\nsuite"), "existant\nsuite")

    def test_integrite(self):
        self.assertEqual(self.verifier("actif", "existant\nsuite", False, True), "existant\n")
        self.assertEqual(self.verifier("actif", "modifie", erreur=True), "existant\n")
