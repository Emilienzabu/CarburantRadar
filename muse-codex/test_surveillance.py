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

    def test_preuves_separees_par_creneau(self):
        from controle_plateformes import controle, attendus
        now = dt.datetime(2026, 12, 29, 17, 43, tzinfo=dt.timezone.utc)
        self.assertEqual(list(attendus(now-dt.timedelta(minutes=4)))[1][0], dt.date(2026,12,28))
        runs = [dict(databaseId=i, createdAt=now.replace(hour=h).isoformat(),
                     status="completed", conclusion="success") for i,h in [(1,7),(2,17)]]
        ig = "Confirmation Instagram par le Worker"
        yt = "Confirmation YouTube par le Worker"
        lire = {1:{ig,yt,"Créneau confirmé du matin"},2:{ig,"Créneau confirmé du soir"}}
        self.assertEqual(controle(runs,now,lire.get)[1],["29/12 soir · YouTube"])
        lire[2].add(yt)
        self.assertFalse(controle(runs,now,lire.get)[1])
        self.assertEqual(len(controle(runs[:1],now,lire.get)[1]),2)

    def test_recu_du_jour_uniquement(self):
        from relais import creneau_confirme
        from test_relais import YT
        jour = "2026-12-23"
        self.assertEqual(creneau_confirme([dict(YT,categorie="astuce")],jour),"matin")
        self.assertIsNone(creneau_confirme([YT],"2026-12-24"))
        self.assertIsNone(creneau_confirme([dict(YT,publication_source="apercu")],jour))

    def test_partiel_complete_sur_le_meme_creneau_seulement(self):
        from controle_plateformes import controle
        from unittest.mock import patch
        now = dt.datetime(2026, 12, 29, 17, 43, tzinfo=dt.timezone.utc)
        runs = [dict(databaseId=i, createdAt=now.replace(hour=h).isoformat(),
                     status="completed", conclusion="success") for i,h in [(1,7),(2,8),(3,17)]]
        ig = "Confirmation Instagram par le Worker"
        yt = "Confirmation YouTube par le Worker"
        matin, soir = "Créneau confirmé du matin", "Créneau confirmé du soir"
        lire = {1:{ig, matin, "Confirmation partielle dans ce reçu"},
                2:{ig,yt,matin}, 3:{ig,yt,soir}}
        with patch("builtins.print") as alerte:
            lignes, erreurs = controle(runs[::-1], now, lire.get)
            alerte.assert_not_called()
            self.assertFalse(erreurs)
            self.assertIn("plusieurs contrôles", str(lignes))
            self.assertIn("désormais confirmées", str(lignes))
            _, erreurs = controle(runs[::2], now, lire.get)
            alerte.assert_called_once()
            self.assertEqual(erreurs, ["29/12 matin · YouTube"])
