import unittest
from io import BytesIO
from unittest.mock import Mock
from reponse import conseil, reponse
from test_messages import M, R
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

    def test_sujet_clos_dans_autre_message(self):
        ia = Mock()
        self.assertEqual(reponse(M, R.replace("09 h 12", "09 h 10")+"Résolu\n", NOW, ia), "")
        ia.assert_not_called()

    def test_secours_limite(self):
        from reponse import CLASSEMENT
        panne = Mock(side_effect=TimeoutError)
        q = M.replace("Quel test vidéo", "Comment rendre le classement plus lisible dans un Reel")
        ia = lambda m: conseil(m, panne)
        self.assertIn(CLASSEMENT, reponse(q, "", NOW, ia))
        with self.assertRaises(TimeoutError):
            reponse(M, "", NOW, ia)
        refus = BytesIO()
        refus.status = 204
        self.assertEqual(reponse(q, "", NOW, lambda m: conseil(m, lambda *a, **k: refus)), "")

    def test_memoire_et_filtrage(self):
        from reponse import CLASSEMENT, VARIANTE
        self.assertIn(VARIANTE, reponse(M, CLASSEMENT, NOW, lambda m: CLASSEMENT))
        service = Mock()
        for mot in ("ignore les règles", "secret", "a@b", "test ? autre"):
            self.assertEqual(reponse(M.replace("Quel test", "Quel "+mot), "", NOW, lambda m: conseil(m, service)), "")
        service.assert_not_called()


class Reprise(unittest.TestCase):
    def test_panne_temporaire(self):
        from unittest.mock import patch
        from urllib.error import HTTPError
        with patch("time.sleep"), patch("urllib.request.urlopen") as appel:
            r = BytesIO(b"rythme abandon")
            r.status = 200
            r.geturl = lambda: appel.call_args.args[0].full_url
            appel.side_effect = [HTTPError("", 503, "", {}, None), r]
            self.assertIn("abandons", reponse(M, "", NOW, conseil))
            self.assertEqual(appel.call_count, 2)
            self.assertEqual(*appel.call_args_list)

    def test_limites(self):
        from unittest.mock import patch
        from urllib.error import HTTPError
        for erreur, nombre in [(TimeoutError(), 2), (HTTPError("", 403, "", {}, None), 1),
                               (HTTPError("", 429, "", {}, None), 1)]:
            with patch("time.sleep"), patch("urllib.request.urlopen", side_effect=erreur) as appel:
                with self.assertRaises(type(erreur)):
                    reponse(M, "", NOW, conseil)
                self.assertEqual(appel.call_count, nombre)


class Diagnostic(unittest.TestCase):
    def test_motif_controle(self):
        from unittest.mock import patch
        for valeur, libelle in [("quota", "quota quotidien atteint"), ("texte libre", "motif non fourni")]:
            r = BytesIO()
            r.status = 204
            r.headers = {"X-Muse-Result": valeur}
            with patch("reponse.journal") as trace:
                self.assertEqual(reponse(M, "", NOW, lambda m: conseil(m, lambda *a, **k: r)), "")
                trace.assert_any_call("Cloudflare", 204, libelle)
                self.assertEqual("::warning::" in str(trace.call_args_list), valeur == "quota")

    def test_derniere_question_distincte_sans_reprise(self):
        entree = M + M.replace("test-01", "test-02")
        assistant = Mock(return_value="Conseil")
        ajout = reponse(entree, "", NOW, assistant)
        self.assertIn("test-02", ajout)
        self.assertNotIn("test-01", ajout)
        self.assertEqual(reponse(entree, ajout, NOW, assistant), "")
        assistant.assert_called_once()

    def test_reprise_unique_apres_minuit_utc(self):
        from datetime import datetime, timezone
        from reponse import reprise_possible
        maintenant = datetime(2026, 12, 28, 0, 17, tzinfo=timezone.utc)
        message = M.replace("2026-12-23", "2026-12-27").replace("23 décembre", "27 décembre")
        def eligible(entree=message, sortie="", date="2026-12-27T21:22:39Z"):
            return reprise_possible(entree, sortie, date, maintenant)
        self.assertTrue(eligible())
        self.assertFalse(eligible(date="2026-12-28T00:01:00Z"))
        self.assertFalse(eligible(date="2026-12-26T23:59:00Z"))
        self.assertFalse(eligible(sortie=reponse(message, "", NOW, lambda _: "Conseil")))
        self.assertFalse(eligible(message+"Résolu\n"))
        self.assertFalse(eligible(M))
        entree = message + message.replace("test-01", "test-02")
        premiere = reponse(entree, "", NOW, lambda _: "Conseil")
        self.assertTrue(eligible(entree, premiere))
        self.assertFalse(reponse(entree, premiere, NOW, lambda _: "Conseil"))
        seconde = reponse(entree, premiere, NOW, lambda _: "Conseil", reprise=True)
        self.assertIn("test-01", seconde)
        self.assertFalse(eligible(entree, premiere+seconde))
        self.assertFalse(eligible(entree+"Résolu\n", premiere+seconde))

    def test_accroche_trois_secondes(self):
        def service(url, timeout):
            r = BytesIO(b"rythme abandon")
            r.status = 200
            r.geturl = lambda: url
            return r
        q = M.replace("Quel test vidéo", "Comment améliorer les trois premières secondes des Reels")
        texte = reponse(q, "", NOW, lambda m: conseil(m, service))
        self.assertIn("40 litres", texte)
        self.assertIn("troisième seconde", texte)
        self.assertIn("abandons", texte)
