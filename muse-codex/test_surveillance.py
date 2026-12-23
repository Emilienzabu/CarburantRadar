import datetime as dt
import unittest
from surveillance import diagnostic


class Surveillance(unittest.TestCase):
    def test_pannes(self):
        now = dt.datetime.now(dt.timezone.utc)
        def run(h, etat="success"):
            return dict(createdAt=(now-dt.timedelta(hours=h)).isoformat(),
                        status="completed" if etat else "queued", conclusion=etat)
        for lot in ([], [run(25)], [run(1,"failure"), run(3)], [run(2,None)], [run(1,"skipped")]):
            self.assertNotEqual(diagnostic(lot, now, 24), "OK")
        self.assertEqual(diagnostic([run(0,None), run(2)], now, 24), "OK")

    def test_succes_sans_preuve(self):
        from controle_plateformes import DEBUT, FENETRE, controle
        now = DEBUT + FENETRE
        def run(i, age=1):
            return dict(databaseId=i, createdAt=(now-dt.timedelta(hours=age)).isoformat(),
                        status="completed", conclusion="success")
        ig = "Confirmation Instagram par le Worker"
        yt = "Confirmation YouTube par le Worker"
        lire = {1: {ig}, 2: {yt}, 3: {"Aucun reçu trouvé"}}.__getitem__
        self.assertEqual(controle([run(3)], now, lire)[1], ["Instagram", "YouTube"])
        self.assertEqual(controle([run(3), run(1)], now, lire)[1], ["YouTube"])
        self.assertFalse(controle([run(1), run(2)], now, lire)[1])
        self.assertEqual(controle([run(1), run(2, 27)], now, lire)[1], ["YouTube"])
        self.assertFalse(controle([], DEBUT, lire)[1])
        echec = dict(run(4), conclusion="failure")
        self.assertEqual(controle([run(1), run(2), echec], now, lire)[1], ["relais"])
