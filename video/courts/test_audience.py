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

    def test_duel_homonymes_et_rotation(self):
        j = date(2026, 12, 22)
        villes = ["saint-denis-93", "saint-denis-974", "lyon", "paris"]
        hist = {"days": {str(j): {v: {"gazole": ["c", 5, 2, 1.7 + i / 10]}
                                  for i, v in enumerate(villes)}}}
        duel = Sujet("ville_contre_ville", ("saint-denis", "lyon"), "gazole")
        for age in (14, 15):
            exclus = recentes(j, [(j - timedelta(days=age), duel)])
            paires = [s.villes for s, _ in fiches_comparaisons(hist, j, exclus, audience=potentiels([]))]
            self.assertEqual(bool(paires), age == 15)
            self.assertFalse(any(set(p) == set(villes[:2]) for p in paires))

    def test_journee_sans_prix(self):
        from unittest.mock import patch
        from courts.programme import selection
        j = date(2026, 12, 22)
        with patch("courts.programme.data_fr.load", side_effect=RuntimeError("indisponible")), \
             patch("courts.programme.fiches_comparaisons", return_value=[]):
            matin = selection(j, "matin", [], None, format_choisi="duel")
            historique = [(j, Sujet("astuce", sujet=matin["sujet"]))]
            soir = selection(j, "soir", historique, None, format_choisi="ville")
        self.assertNotEqual(matin["sujet"], soir["sujet"])
        for sujet in (matin, soir):
            self.assertEqual(sujet["categorie"], "astuce")
            self.assertFalse(sujet["villes"])


class AudienceLimitee(TestCase):
    def scores(self, vues):
        mesures = [
            dict(plateforme="instagram", horizon_jours=1, organique=True,
                 categorie="ville_du_jour", villes=[ville], vues=n, video_id=f"{ville}-{i}")
            for ville, lot in (("essai", vues), ("stable", [200]*4), ("repere", [100]*8))
            for i, n in enumerate(lot)
        ]
        return potentiels(mesures)

    def test_pic_isole(self):
        for vues in ([100000], [100, 100000], [100000, 100], [100, 100000, 100]):
            scores = self.scores(vues)
            self.assertLess(scores["essai"], scores["stable"])
        self.assertEqual(self.scores([100, 100000]), self.scores([100, 100]))

    def test_succes_repete(self):
        scores = self.scores([300, 350])
        self.assertGreater(scores["essai"], scores["stable"])
        self.assertGreater(self.scores([150])["essai"], self.scores([100])["essai"])
