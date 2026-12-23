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

    def test_groupes_disjoints(self):
        mesures = list(self.exemples())
        for m in mesures[1::2]:
            m["video_id"] += "-autre"
        bilan = synthese(mesures, self.lundi.date())
        self.assertIsNone(bilan["accroche"])
        self.assertEqual(bilan["videos_appariees"], {"ville": 0, "montant": 0})
        self.assertTrue(bilan["comparaisons"])

    def test_retention_incomplete_et_date_incoherente(self):
        mesures = list(self.exemples())
        mesures[1].pop("visionnage_moyen_ms")
        for champ in ("publie_le", "mesure_le"):
            mesures[-1][champ] += timedelta(hours=1)
        bilan = synthese(mesures, self.lundi.date())
        self.assertEqual(bilan["videos_appariees"], {"ville": 2, "montant": 2})
        self.assertIsNone(bilan["accroche"])

    def test_video_isolee_ne_change_pas_la_decision(self):
        mesures = list(self.exemples())
        mesures.extend(dict(mesures[-1], video_id=str(i), vues=10000) for i in range(5))
        bilan = synthese(reversed(mesures), self.lundi.date())
        self.assertEqual(bilan["videos_appariees"], {"ville": 3, "montant": 3})
        self.assertEqual(bilan["accroche"], "ville")

    def test_rotation_grille_sur_quatre_semaines(self):
        from courts.programme import GRILLE
        from unittest.mock import patch
        jours = [i for i, (matin, _) in enumerate(GRILLE) if matin == "ville"]
        for gagnant in (None, "ville", "montant"):
            with patch("courts.hebdo.synthese", return_value={"accroche": gagnant}):
                semaines = []
                for semaine in range(4):
                    lundi = self.lundi.date() + timedelta(weeks=semaine)
                    matins = [ouverture([], lundi + timedelta(days=i), "matin") for i in jours]
                    semaines.append(matins)
                    attendu = {None: 2, "ville": 1, "montant": 3}[gagnant]
                    self.assertEqual(sum(matins), attendu)
                    if gagnant is None:
                        self.assertTrue(all(a != b for a, b in zip(matins, matins[1:])))
                    samedi = lundi + timedelta(days=5)
                    self.assertEqual(ouverture([], samedi, "soir"),
                                     ouverture([], lundi, "matin"))
                for colonne in zip(*semaines):
                    self.assertEqual(sum(colonne), attendu)
