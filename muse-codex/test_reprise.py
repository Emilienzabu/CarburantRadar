import json
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock
from reprise import selection
from reponse import reponse
from test_messages import M
from messages import blocs

NOW = datetime(2026, 12, 24, 1, 43, tzinfo=timezone.utc)
ACK = M.replace("test-01", "test-02").replace("Quel test vidéo ?", "Sans réponse attendue.")


class Reprise(unittest.TestCase):
    def choisir(self, entree, sortie="", archive=M):
        api = Mock(side_effect=[json.dumps([{"sha": "a"*40, "commit": {
            "committer": {"date": "2026-12-23T23:58:10Z"}}}]), archive])
        return selection(entree, sortie, NOW, api)

    def test_accuse_apres_minuit(self):
        self.assertEqual(self.choisir(M+ACK), next(blocs(M)).identifiant)

    def test_question_modifiee_ou_fermee(self):
        self.assertFalse(self.choisir(M.replace("Quel test", "Quelle astuce")))
        self.assertFalse(self.choisir(M+"Résolu\n"))

    def test_relecture_apres_envoi(self):
        sortie = reponse(M, "", NOW, lambda _: "Conseil")
        api = Mock()
        self.assertFalse(selection(M, sortie, NOW, api))
        api.assert_not_called()

    def test_nouvelle_question_absente_de_la_veille(self):
        nouvelle = M.replace("2026-12-23-test-01", "2026-12-24-test-03")
        entree = M + nouvelle
        cible = self.choisir(entree)
        self.assertEqual(cible, next(blocs(M)).identifiant)
        ajout = reponse(entree, "", NOW, lambda _: "Conseil", reprise=True, identifiant=cible)
        self.assertIn("test-01", ajout)
        self.assertNotIn("test-03", ajout)
        self.assertFalse(self.choisir(entree, ajout))
        self.assertFalse(reponse(entree, ajout, NOW, lambda _: "Conseil", reprise=True, identifiant=cible))
        self.assertFalse(self.choisir(nouvelle))
        self.assertFalse(self.choisir(M + M.replace("09 h 12", "09 h 30")))
