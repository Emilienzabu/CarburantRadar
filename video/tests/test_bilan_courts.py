import unittest
from datetime import datetime, timezone, timedelta
from performance import bilan_courts


class Bilan(unittest.TestCase):
    def test_age_style_et_mesures_absentes(self):
        now = datetime(2026, 12, 21, 17, tzinfo=timezone.utc)

        def ligne(i, age, j=1, **options):
            debut = now - timedelta(hours=age)
            return dict(plateforme="instagram", video_id=str(i), publie_le=debut,
                        mesure_le=debut + timedelta(days=j), organique=True, vues=i, **options)

        lignes = [ligne(1, 36, visionnage_moyen_ms=0), ligne(2, 37),
                  ligne(3, 35), ligne(4, 372), ligne(1, 60, 2),
                  ligne(5, 180, 7), ligne(6, 50, identite_visuelle="ambre-v1")]
        bilan = bilan_courts(lignes, now)
        totaux = [r for r in bilan if r["axe"] == "ensemble"]
        self.assertEqual([r["videos"] for r in totaux], [2, 1, 1, 1])
        self.assertEqual(totaux[0]["vues"]["mediane"], 1.5)
        self.assertEqual(totaux[0]["visionnage_moyen_ms"], dict(n=1, mediane=0))
        self.assertIsNone(totaux[1]["visionnage_moyen_ms"]["mediane"])
        self.assertEqual(bilan[1]["valeur"], 6)
