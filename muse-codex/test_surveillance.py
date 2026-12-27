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

    def test_reprise_quotidienne(self):
        from surveillance import reprise
        now = dt.datetime(2026, 12, 29, 5, 43, tzinfo=dt.timezone.utc)
        def run(age, conclusion="success"):
            return dict(createdAt=(now-dt.timedelta(hours=age)).isoformat(),
                        status="completed" if conclusion else "queued", conclusion=conclusion)
        for lot in ([], [run(24)], [run(4,"failure"), run(24)], [run(2,None)]):
            self.assertTrue(reprise(lot, now)[1])
        self.assertFalse(reprise([run(4)], now)[1])
        self.assertFalse(reprise([run(0,None)], now)[1])
        self.assertFalse(reprise([run(24)], now.replace(hour=1))[1])
        self.assertFalse(reprise([], now.replace(day=27))[1])

    def test_recu_inaccessible_ne_masque_pas_les_autres(self):
        import subprocess
        from controle_plateformes import controle, DEBUT, FENETRE
        now = DEBUT + FENETRE
        runs = [dict(databaseId=i, createdAt=now.isoformat(), status="completed",
                     conclusion="success") for i in [1, 2]]
        def lire(i):
            if i == 1:
                raise subprocess.TimeoutExpired("gh", 15)
            return {"Confirmation Instagram par le Worker"}
        lignes, erreurs = controle(runs, now, lire)
        self.assertEqual(erreurs, ["lecture GitHub"])
        self.assertIn("Instagram confirmé", str(lignes))
        self.assertIn("YouTube — contrôle incomplet", str(lignes))
