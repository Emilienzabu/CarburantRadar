import unittest
from messages import attentes

M = """## 2026-12-23-test-01 — Test
Date et heure de Paris — 23 décembre 2026, 09 h 12
Auteur — Muse
Question ou proposition — Quel test vidéo ?
"""
R = """## 2026-12-23-test-01 — Retour
Date et heure de Paris — 23/12/2026 à 09 h 13
Auteur — Codex
En réponse à — Muse, 23 décembre 2026 à 09 h 12
"""


class Boites(unittest.TestCase):
    def test_sujet_repris(self):
        suite = M.replace("09 h 12", "09 h 18")
        self.assertEqual(list(attentes(M, R)), [])
        self.assertEqual([m.date[-7:] for m in attentes(M + suite, R)], ["09 h 18"])

    def test_identifiant(self):
        msg, = attentes(M + M, "")
        autre = M.replace("Quel test", "Quelle")
        reponse = R + f"<!-- muse:{msg.identifiant} -->"
        reste, = attentes(M + autre, reponse)
        self.assertNotEqual(msg.identifiant, reste.identifiant)
        with self.assertRaises(ValueError):
            list(attentes(M + autre, R))

    def test_fermeture(self):
        for page in ("", M + "Résolu\n", M.replace("Muse", "Autre"), M.split("Question")[0]):
            self.assertEqual(list(attentes(page, "")), [])

    def test_incomplet(self):
        with self.assertRaises(ValueError):
            list(attentes(M.replace("Date", "X"), ""))
