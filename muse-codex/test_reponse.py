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
