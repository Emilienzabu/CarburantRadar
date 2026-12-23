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

    def test_fins_independantes_sur_huit_semaines(self):
        from collections import Counter
        from unittest.mock import patch
        from courts.hebdo import demander_ville
        from courts.programme import GRILLE
        for gagnant in (None, "ville", "montant"):
            with patch("courts.hebdo.synthese", return_value={"accroche": gagnant}):
                cas = Counter()
                for i in range(56):
                    jour = self.lundi.date() + timedelta(days=i)
                    if GRILLE[jour.weekday()][0] == "ville":
                        cas[ouverture([], jour, "matin"), demander_ville(jour)] += 1
                self.assertEqual(len(cas), 4)
                for debut in (0, 1):
                    self.assertEqual(cas[debut, True], cas[debut, False])

    def test_seule_la_premiere_phrase_change(self):
        from courts.scenarios import ville
        source = dict(commune="Reims", prix_litre=1.75, prix_max=1.9, stations=5,
                      adresse="1 rue de Paris, 51100 Reims", verifie_le="2026-12-21T12:00:00Z")
        for fin in (True, False):
            a, b = [ville(source, "e10", i, demander_ville=fin) for i in (0, 1)]
            self.assertEqual(a["question_finale"], "prochaine_ville" if fin else "prix_local")
            self.assertEqual(a["question_finale"], b["question_finale"])
            self.assertNotEqual(a["voix"][0], b["voix"][0])
            self.assertEqual(a["voix"][1:], b["voix"][1:])
            self.assertEqual(a["ecrans"], b["ecrans"])
            self.assertEqual(a["legende"], b["legende"])
            self.assertEqual("Quelle ville ensuite ?" in a["legende"], fin)
            self.assertEqual("Quelle ville ensuite ?" in a["ecrans"][-1], fin)

    def test_questions_par_plateforme_et_echeance(self):
        base = dict(next(self.exemples()), question_finale="prix_local")
        lot = [dict(base, video_id=str(i), vues=vues, commentaires=n)
               for i, (vues, n) in enumerate([(100, 0), (500, 3), (0, 0), (400, None)])]
        lot += [dict(base, plateforme="youtube", commentaires=3),
                dict(base, video_id="autre", question_finale="prochaine_ville"),
                dict(base, mesure_le=base["publie_le"]+timedelta(days=7), commentaires=6),
                dict(base, video_id="ancien", question_finale=None, commentaires=999)]
        bilan = synthese(lot, self.lundi.date())
        taux = {(r["plateforme"], r["jours"], r["valeur"]):
                (r["n_taux"], r["commentaires_pour_1000_vues_mediane"])
                for r in bilan["comparaisons"] if r["axe"] == "question_finale"}
        self.assertEqual(taux, {("instagram", 2, "prix_local"): (2, 3),
                                ("instagram", 7, "prix_local"): (1, 40),
                                ("youtube", 2, "prix_local"): (1, 20),
                                ("instagram", 2, "prochaine_ville"): (0, None)})

    def test_video_virale(self):
        from courts.hebdo import indicateurs_question
        bilan = indicateurs_question([dict(vues=100, commentaires=0)] * 4 +
                                     [dict(vues=9600, commentaires=40), dict(vues=90000)])
        self.assertEqual(bilan["commentaires_pour_1000_vues_mediane"], 0)
        self.assertEqual(bilan["commentaires_pour_1000_vues_global"], 4)
        self.assertEqual(bilan["videos_commentees"], 1)
        self.assertTrue(bilan["majorite_vues_sur_une_video"])
        self.assertTrue(bilan["majorite_commentaires_sur_une_video"])

    def test_zero_et_absence_de_compteurs(self):
        from courts.hebdo import indicateurs_question
        vide = indicateurs_question([dict(vues=0, commentaires=4), dict(vues=500)])
        self.assertIsNone(vide["commentaires_total"])
        self.assertIsNone(vide["commentaires_pour_1000_vues_global"])
        zero = indicateurs_question([dict(vues=500, commentaires=0)] * 2)
        self.assertEqual(zero["commentaires_pour_1000_vues_global"], 0)
        self.assertFalse(zero["majorite_vues_sur_une_video"])
        self.assertIsNone(zero["majorite_commentaires_sur_une_video"])
