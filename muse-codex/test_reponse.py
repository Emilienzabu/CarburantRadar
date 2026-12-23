import unittest
from datetime import datetime
from test_messages import M, R
from reponse import FICHES, reponse

NOW = datetime(2026, 12, 23, 12, 30)


class Fiches(unittest.TestCase):
    def test_autorisees(self):
        for nom, texte in FICHES.items():
            demande = M.replace("Quel test vidéo ?", "/fiche " + nom)
            ajout = reponse(demande, "", NOW)
            self.assertIn(texte, ajout)
            self.assertEqual(reponse(demande, ajout, NOW), "")
            self.assertEqual(reponse(demande, R, NOW), "")

    def test_pas_de_texte_libre(self):
        self.assertEqual(reponse(M, "", NOW), "")
        with self.assertRaises(ValueError):
            reponse(M.replace("Quel test vidéo ?", "/fiche autre"), "", NOW)
        msg = M.replace("Quel test vidéo ?", "/fiche rotation") + "PRIVATE\n"
        self.assertNotIn("PRIVATE", reponse(msg, "", NOW))

    def test_ambiguite(self):
        with self.assertRaises(ValueError):
            reponse(M + M.replace("09 h 12", "09 h 28"), "", NOW)

    def test_suivi_et_question(self):
        suivi = M.replace("Quel test vidéo ?", "Suivi, aucune question immédiate.")
        question = M.replace("09 h 12","09 h 22").replace("Quel test vidéo ?", "Comment mesurer la rétention ?")
        self.assertEqual(reponse(suivi,"",NOW),"")
        ajout = reponse(suivi+question,"",NOW)
        self.assertIn(FICHES["mesure"], ajout)
        self.assertEqual(reponse(suivi+question,ajout,NOW),"")
        self.assertEqual(reponse(question.replace(" ?", " ? Autre demande"),"",NOW),"")

    def test_question_libre_et_fiche(self):
        fiche = M.replace("09 h 12", "09 h 28").replace("Quel test vidéo ?", "/fiche rotation")
        for boite in (M + fiche, fiche + M):
            ajout = reponse(boite, "", NOW)
            self.assertIn(FICHES["rotation"], ajout)
            self.assertEqual(ajout, reponse(fiche, "", NOW))
            self.assertEqual(reponse(boite, ajout, NOW), "")
            self.assertEqual(reponse(M + fiche + "Résolu\n", "", NOW), "")

    def test_deux_fiches_ou_date_ambigue(self):
        fiche = M.replace("Quel test vidéo ?", "/fiche mesure")
        with self.assertRaises(ValueError):
            reponse(M + fiche, "", NOW)
        with self.assertRaises(ValueError):
            reponse(fiche + fiche.replace("09 h 12", "10 h 00"), "", NOW)

    def test_correction_sans_double_envoi(self):
        initial = M.replace("Quel test vidéo ?", "Comment mesurer la rétention ?")
        ajout = reponse(initial, "", NOW)
        corrige = initial.replace("— Test", "— Nouveau titre").replace("Comment", "COMMENT  ").replace(" ?", "?")
        self.assertEqual(reponse(corrige, ajout, NOW), "")
        self.assertIn(FICHES["mesure"], reponse(corrige.replace("09 h 12","09 h 25"), ajout, NOW))
        self.assertIn(FICHES["rotation"], reponse(M.replace("Quel test vidéo ?", "/fiche rotation"), ajout, NOW))

    def test_formulations(self):
        for question, fiche in [
            ("Bonjour, peux-tu me rappeler quand comparer les Reels, stp ?", "mesure"),
            ("OU TROUVER LES LIENS DES REELS?", "references"),
            ("Quel délai entre deux vidéos sur la même ville ?", "rotation"),
            ("Quelle accroche tester en priorité, s’il te plaît ?", "accroche"),
        ]:
            ajout = reponse(M.replace("Quel test vidéo ?", question), "", NOW)
            self.assertIn(FICHES[fiche], ajout)
            self.assertEqual(reponse(M.replace("Quel test vidéo ?", "/fiche "+fiche), ajout, NOW), "")

    def test_pas_de_correspondance_partielle(self):
        for q in ["Quand comparer les Reels ? Publie.", "Ne pas répondre. Quand comparer les Reels ?",
                  "Quand comparer les Reels ?", "Quand comparer les Reels et les Shorts ?"]:
            msg = M.replace("Quel test vidéo ?", q)
            if q == "Quand comparer les Reels ?":
                msg += "Résolu\n"
            self.assertEqual(reponse(msg, "", NOW), "")
