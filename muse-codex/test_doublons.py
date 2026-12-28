import unittest
from doublons import comparer, verifier, dt
from test_relais import YT, IG


class Doublons(unittest.TestCase):
    def test_rejeu_et_plateformes(self):
        self.assertFalse(comparer([(1,[YT,IG]),(2,[IG]),(3,[YT])])[1])

    def test_conflits(self):
        for autre in (dict(YT, video_id="123456789ab"),dict(YT,id_video="2026-12-23:soir")):
            bilan, erreurs = comparer([(1,[YT]),(2,[autre])])
            self.assertEqual(erreurs, ["conflit youtube"])
            self.assertIn("runs/2", bilan[0])

    def test_apercu(self):
        lots = [(1,[YT]),(2,[dict(YT,publication_source="apercu",video_id="123456789ab")])]
        self.assertFalse(comparer(lots)[1])

    def test_indisponible(self):
        self.assertTrue(verifier(dt.datetime.now(dt.timezone.utc), lambda _: b'{}')[1])
