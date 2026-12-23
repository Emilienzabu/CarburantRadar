import json
import unittest
from unittest.mock import patch
from brouillon import contexte, generer, SOURCES


class Brouillon(unittest.TestCase):
    def test_contexte(self):
        messages = contexte()
        self.assertEqual(list(json.loads(messages[1]["content"])), list(SOURCES))
        self.assertLess(len(messages[1]["content"]), 20000)

    @patch("brouillon.http.client.HTTPConnection")
    def test_local(self, connexion):
        client = connexion.return_value
        rep = client.getresponse.return_value
        rep.status = 200
        rep.read.return_value = b'{"message":{"content":"Test"}}'
        self.assertEqual(generer([], "qwen3:4b"), "Test")
        connexion.assert_called_once_with("127.0.0.1", 11434, timeout=600)
        self.assertEqual(client.request.call_args.args[:2], ("POST", "/api/chat"))
        client.close.assert_called_once()

    @patch("brouillon.http.client.HTTPConnection")
    def test_aucune_redirection(self, connexion):
        connexion.return_value.getresponse.return_value.status = 307
        with self.assertRaises(RuntimeError):
            generer([], "qwen3:4b")
        connexion.return_value.request.assert_called_once()

    @patch("brouillon.generer")
    def test_preuves_sans_ia(self, ia):
        from brouillon import proposer
        from messages import Message
        from relais import ajouter
        from test_relais import YT, IG
        from pathlib import Path
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as tmp:
            dossier = Path(tmp)
            for fichier in SOURCES:
                (dossier / fichier).write_text("")
            refs = dossier / "references.md"
            page = ajouter("", [YT, IG], "12")
            demande = Message("test", "date", "Quelles références publiques ?")
            refs.write_text(page)
            texte = proposer(demande, dossier, "", False)
            self.assertIn("abcdefghijk", texte)
            self.assertIn("123456789", texte)
            refs.write_text(page.replace("youtube.com", "example.org"))
            texte = proposer(demande, dossier, "", False)
            self.assertNotIn("example.org", texte)
            self.assertNotIn("abcdefghijk", texte)
            self.assertIn("123456789", texte)
            ia.assert_not_called()
