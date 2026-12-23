from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from test_messages import M, R
from veille import cycle


def lire(hote, chemin, limite):
    if chemin.endswith("pour-codex.md"):
        return M
    if chemin.endswith("pour-muse.md") and "/deja/" in chemin:
        return R
    return ""


@patch("veille.lire", side_effect=lire)
@patch("brouillon.generer", return_value="Essai privé")
class Veille(unittest.TestCase):
    @patch("veille.revision", return_value="test")
    def test_simulation_et_dedoublonnage(self, revision, ia, reseau):
        with TemporaryDirectory() as tmp:
            sortie = Path(tmp)
            self.assertIn("1 demande", cycle(sortie, "", False, True))
            ia.assert_not_called()
            self.assertEqual(list(sortie.iterdir()), [])
            cycle(sortie, "", False)
            cycle(sortie, "", False)
            ia.assert_called_once()
            fichier, = sortie.iterdir()
            self.assertIn("Essai privé", fichier.read_text())
            self.assertTrue(all(call.args[0] == "raw.githubusercontent.com" for call in reseau.call_args_list))

    @patch("veille.revision", side_effect=["avant", "deja"])
    def test_reponse_pendant_calcul(self, revision, ia, reseau):
        with TemporaryDirectory() as tmp:
            self.assertIn("déjà traitée", cycle(Path(tmp), "", False))
            self.assertEqual(list(Path(tmp).iterdir()), [])

    @patch("veille.revision", return_value="deja")
    def test_pas_de_calcul(self, revision, ia, reseau):
        with TemporaryDirectory() as tmp:
            cycle(Path(tmp), "", False)
            ia.assert_not_called()
