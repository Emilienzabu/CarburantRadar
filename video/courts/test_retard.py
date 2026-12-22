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
