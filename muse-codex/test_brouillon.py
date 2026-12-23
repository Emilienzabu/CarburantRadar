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
