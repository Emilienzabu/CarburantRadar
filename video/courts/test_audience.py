from datetime import date, timedelta
from unittest import TestCase
from courts.audience import potentiels, priorite, recentes
from planning_editorial import Sujet
from planning_quotidien import fiches_comparaisons


class Audience(TestCase):
    def test_stats_comparables(self):
        ligne = dict(
            categorie="ville_du_jour",
            plateforme="instagram",
            horizon_jours=1,
            villes=["ville-a"],
            vues=130,
            video_id="1",
        )
        autre = dict(ligne, villes=["ville-b"], vues=50, video_id="2")
        scores = potentiels([ligne, autre])
        self.assertGreater(scores["ville-a"], scores["ville-b"])
        self.assertEqual(
            scores,
            potentiels(
                [
                    ligne,
                    autre,
                    ligne,
                    dict(ligne, horizon_jours=7, video_id="3"),
                    dict(ligne, plateforme="youtube", video_id="4"),
                    dict(autre, organique=False, video_id="5"),
                ]
            ),
        )

    def test_choix(self):
        p = potentiels([])
        self.assertGreater(
            priorite(["saint-denis"], p, 0.10), priorite(["petite-ville"], p, 0.28)
        )
        self.assertGreater(priorite(["paris"], p, 0.20), priorite(["paris"], p, 0.10))

    def test_rotation(self):
        j = date.today()
        s = Sujet("ville_du_jour", ("paris",), "gazole")
        self.assertIn("paris", recentes(j, [(j - timedelta(days=14), s)]))
        self.assertNotIn("paris", recentes(j, [(j - timedelta(days=15), s)]))

    def test_duel(self):
        j = date.today()
        h = {
            "days": {
                str(j): {
                    v: {"gazole": ["c", 4, 2, p]}
                    for v, p in [("lyon", 1.8), ("metz", 1.9), ("paris", 2)]
                }
            }
        }
        duels = [
            set(s.villes)
            for s, _ in fiches_comparaisons(h, j, set(), audience=potentiels([]))
        ]
        self.assertIn({"lyon", "paris"}, duels)

    def test_retention_par_format(self):
        lot = [dict(plateforme="instagram", horizon_jours=1, organique=True,
                    video_id=str(i), categorie="ville_du_jour", duree_s=10,
                    villes=["ville-a" if i < 4 else "ville-b"],
                    vues=110 if i < 4 else 100,
                    visionnage_moyen_ms=1000 if i < 4 else 6000) for i in range(8)]
        scores = potentiels(lot)
        self.assertGreater(scores["ville-b"], scores["ville-a"])
        for champ in ({"visionnage_moyen_ms": None}, {"duree_s": 0},
                      {"categorie": "ville_avant_maintenant"}, {"identite_visuelle": "autre"}):
            modifie = lot[:-1] + [dict(lot[-1], **champ)]
            self.assertEqual(potentiels(modifie), potentiels([dict(m, duree_s=None) for m in lot]))
        self.assertEqual(scores, potentiels(lot + lot))
