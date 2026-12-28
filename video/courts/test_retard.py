from datetime import date, datetime
import unittest
from quotidien import jour_prevu, encore_valide


class Retard(unittest.TestCase):
    def test_retard_constate_et_limite(self):
        debut = datetime.fromisoformat("2026-12-21T23:14:20+00:00")
        jour = jour_prevu(debut, "soir", True)
        self.assertEqual(jour, date(2026, 12, 21))
        self.assertTrue(encore_valide(jour, "soir", debut))
        self.assertFalse(encore_valide(jour, "matin", debut))
        self.assertFalse(encore_valide(jour, "soir", datetime.fromisoformat("2026-12-22T02:00:00+01:00")))
        self.assertEqual(jour_prevu(debut, "soir", False), date(2026, 12, 22))

    def test_ete_et_declenchement_apres_minuit_utc(self):
        for iso in ("2026-07-21T22:15:00+00:00", "2026-12-22T00:15:00+00:00"):
            d = datetime.fromisoformat(iso)
            self.assertEqual(jour_prevu(d, "soir", True).day, 21)
            self.assertTrue(encore_valide(jour_prevu(d, "soir", True), "soir", d))

    def test_matin_et_soir_distincts(self):
        d = datetime.fromisoformat("2026-12-22T16:40:00+00:00")
        for slot in ("matin", "soir"):
            self.assertEqual(jour_prevu(d, slot, True), d.date())

    def test_horloge_cloudflare(self):
        from unittest.mock import patch
        import quotidien
        for source, lance in [("2026-12-22T06:40:00.000Z", True),
                              ("2026-12-21T06:40:00.000Z", False)]:
            with patch.dict("os.environ", CR_HORLOGE=source, VIDEO_API_KEY="test",
                            GITHUB_EVENT_NAME="workflow_dispatch"), patch.object(
                    quotidien, "datetime", wraps=datetime) as horloge, patch.object(
                    quotidien, "executer") as executer, patch("sys.argv", [
                    "quotidien.py", "--creneau", "matin", "--declenche-le",
                    "2026-12-22T06:43:00Z", "--sortie", "test.mp4"]):
                horloge.now.return_value = datetime.fromisoformat("2026-12-22T07:43:00+01:00")
                quotidien.main()
                self.assertEqual(executer.called, lance)
                if lance:
                    self.assertEqual(executer.call_args.args[2:4], (date(2026, 12, 22), "matin"))

    def test_recu_par_plateforme(self):
        from quotidien import etat_creneau
        from io import StringIO
        from contextlib import redirect_stdout
        slot = "2026-12-22:soir"
        p = dict(id_video=slot, plateforme="instagram", video_id="123")
        sortie = StringIO()
        with redirect_stdout(sortie):
            etat_creneau(slot, [p, p, dict(p, plateforme="youtube", id_video="2026-12-22:matin")])
        self.assertIn("instagram : reçu confirmé", sortie.getvalue())
        self.assertIn("youtube : aucun reçu", sortie.getvalue())
        with redirect_stdout(sortie):
            etat_creneau(slot, [p, dict(p, video_id="456")])
        self.assertIn("plusieurs identifiants", sortie.getvalue())


class MesureRetard(unittest.TestCase):
    def test_seuil_et_fuseaux(self):
        from unittest.mock import patch
        from quotidien import suivre_retard
        for jour, heure, source, attendu in [
            ("2026-07-14", "08:54:59+02:00", "horloge", False),
            ("2026-12-28", "07:55:00+01:00", "", True),
            ("2026-12-28", "07:40:06+01:00", "horloge", False),
        ]:
            with patch.dict("os.environ", CR_HORLOGE=source), patch("builtins.print") as log:
                suivre_retard(date.fromisoformat(jour), "matin", datetime.fromisoformat(jour+"T"+heure))
                texte = log.call_args.args[0]
                self.assertEqual(texte.startswith("::warning::"), attendu)
                self.assertIn("Cloudflare" if source else "Secours GitHub", texte)
