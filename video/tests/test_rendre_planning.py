import sys
import unittest
from pathlib import Path

VIDEO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(VIDEO))

from controle_publication import DUREE_MIN
from rendre_planning import specifier


class RendusDuPlanning(unittest.TestCase):
    def test_six_categories_et_duree_minimale(self):
        ville = {"commune": "Marseille", "prix_litre": 1.99, "adresse": "171 boulevard Paul-Claudel, Marseille"}
        comparaison = {"carburant": "gazole", "indicateur": "minimum", "valeurs": [
            {"ville": "marseille"}, {"ville": "marseille"},
        ]}
        autre_ville = {**comparaison, "valeurs": [{"ville": "marseille"}, {"ville": "lyon"}]}
        fiches = {
            "ville_du_jour": ville,
            "astuce": {"titre": "Trois conseils", "points": ["Un", "Deux", "Trois"]},
            "fonctionnement": {"scenario": "quantite"},
            "avantage": {"scenario": "detour"},
            "ville_avant_maintenant": comparaison,
            "ville_contre_ville": autre_ville,
        }
        for categorie, fiche in fiches.items():
            with self.subTest(categorie=categorie):
                defs, creer, musiques = specifier(
                    {"categorie": categorie, "carburant": "gazole", "donnees": fiche}, Path("captures"))
                self.assertGreaterEqual(sum(d["min"] for d in defs), DUREE_MIN)
                self.assertTrue(callable(creer))
                self.assertNotEqual(*musiques)

    def test_quantite_sans_capture_et_inversion_du_classement(self):
        from unittest.mock import patch
        defs, creer, _ = specifier(
            {"categorie": "fonctionnement", "carburant": None, "donnees": {"scenario": "quantite"}}, None)
        scene = next(s for s in defs if s["id"] == "grand")
        rendu = creer([dict(scene, start=0, dur=scene["min"])])
        for temps, premiere, bilan in [(0, "Proche", "1 € de plus"), (4, "Éloignée", "2 € de moins")]:
            with patch.object(rendu, "texte") as texte:
                rendu.frame(temps)
                lignes = {c.args[2]: c.args[3] for c in texte.call_args_list if c.args[1] in (135, 95)}
                self.assertEqual(lignes[min(y for y in lignes if y > 976)], premiere)
                self.assertIn(bilan, lignes[1360])
