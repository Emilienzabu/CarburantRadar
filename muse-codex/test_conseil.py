import unittest
from io import BytesIO
from unittest.mock import Mock
from reponse import conseil, reponse
from test_messages import M
from test_reponse import NOW


class Conseil(unittest.TestCase):
    def test_selection(self):
        def service(url, timeout):
            self.assertRegex(url, r"/v1/[a-f0-9]{24}$")
            r = BytesIO(b"rythme duree")
            r.status = 200
            r.geturl = lambda: url
            return r
        ia = Mock(side_effect=lambda m: conseil(m, service))
        texte = reponse(M, "", NOW, ia)
        self.assertIn("curseur", texte)
        self.assertIn("48 h", texte)
        self.assertEqual(reponse(M, texte, NOW, ia), "")
        self.assertEqual(reponse(M+"Résolu\n", "", NOW, ia), "")
        ia.assert_called_once()

    def test_rejet(self):
        def service(url, timeout):
            r = BytesIO(b"rythme duree publication")
            r.status = 200
            r.geturl = lambda: url
            return r
        with self.assertRaises(ValueError):
            reponse(M, "", NOW, lambda m: conseil(m, service))
        self.assertEqual(reponse(M.replace("vidéo", "autre"), "", NOW, conseil), "")
