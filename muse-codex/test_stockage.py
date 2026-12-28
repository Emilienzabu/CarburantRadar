import unittest
from unittest.mock import patch
from subprocess import TimeoutExpired
from stockage import bilan, surveiller, MIO, SEUIL_CACHE


class Stockage(unittest.TestCase):
    def test_volumes_actifs_et_seuil(self):
        a = dict(id=1, name="apercus-carburant-plus", size_in_bytes=MIO, expired=False)
        for valeur, attendu in [(SEUIL_CACHE-1, False), (SEUIL_CACHE, True)]:
            lignes, alerte = bilan({"active_caches_size_in_bytes": valeur},
                [a,a,dict(a,id=2,expired=True),dict(a,id=3,name="autre")])
            self.assertEqual(alerte, attendu)
            self.assertIn("2.0 Mio dont 1.0 Mio", lignes[1])

    def test_indisponible(self):
        with patch("stockage.subprocess.check_output", side_effect=TimeoutExpired("gh",15)), patch("builtins.print"):
            self.assertIn("non vérifié", surveiller()[0])
