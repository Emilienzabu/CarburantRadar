import unittest
from datetime import datetime, timedelta
from courts.hebdo import PARIS, synthese, ouverture


class Hebdo(unittest.TestCase):
    lundi = datetime(2026, 12, 21, tzinfo=PARIS)

    def exemples(self):
        for variante in ("ville", "montant"):
            for i in range(3):
                debut = self.lundi - timedelta(days=10+i)
                for j in (2, 7):
                    yield dict(plateforme="instagram", video_id=variante+str(i),
                               publie_le=debut, mesure_le=debut+timedelta(days=j),
                               organique=True, variante=variante, villes=["Paris"],
                               categorie="ville_du_jour", identite_visuelle="ambre-v1",
                               vues=150 if variante == "ville" else 100, visionnage_moyen_ms=3000)

    def test_accord(self):
        mesures = list(self.exemples())
        jour = self.lundi.date()
        self.assertEqual(synthese(mesures, jour)["accroche"], "ville")
        self.assertEqual(sum(ouverture(mesures, jour+timedelta(days=i), "matin") for i in range(4)), 1)
        self.assertIsNone(synthese(mesures[:-1], jour)["accroche"])

    def test_prudence(self):
        mesures = list(self.exemples())
        for m in mesures:
            if m["variante"] == "ville" and (m["mesure_le"]-m["publie_le"]).days == 7:
                m["visionnage_moyen_ms"] = 100
        self.assertIsNone(synthese(mesures, self.lundi.date())["accroche"])
        self.assertEqual(synthese([], self.lundi.date())["comparaisons"], [])
