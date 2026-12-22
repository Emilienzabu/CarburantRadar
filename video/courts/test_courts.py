import unittest
from courts.scenarios import concours, astuce, ville, PARIS, datetime


class Courts(unittest.TestCase):
    def test_calendrier(self):
        s = dict(open=True, opensAt=1797721200000, closesAt=1798066800000)
        c = concours(s, datetime(2026, 12, 23, 23, 59, tzinfo=PARIS))
        self.assertEqual((c["jour"], c["numero"]), ("MERCREDI", "23"))
        with self.assertRaises(ValueError):
            concours(s, datetime(2026, 12, 24, tzinfo=PARIS))
        with self.assertRaises(ValueError):
            concours(dict(s, open=False), datetime(2026, 12, 22, tzinfo=PARIS))

    def test_ecart(self):
        d = dict(
            commune="Reims",
            prix_litre=1.864,
            prix_max=2.01,
            stations=5,
            adresse="12 avenue Brébant, 51100 Reims",
            verifie_le="2026-12-21T13:00:00+00:00",
        )
        c = ville(d, "gazole")
        self.assertEqual(c["ecrans"][0][0], "7,30 €")
        self.assertIn("cinq stations", c["voix"][1])
        self.assertIn("#Reims", c["legende"])
        voix = ville(dict(d, adresse="58 Bd Président Wilson, 51100 Reims"), "gazole")[
            "voix"
        ]
        self.assertIn("boulevard", voix[2])
        with self.assertRaises(ValueError):
            ville(dict(d, prix_max=d["prix_litre"]), "gazole")

    def test_variantes(self):
        self.assertEqual(len({astuce(i)["voix"][-1] for i in range(3)}), 3)

class AdresseVille(unittest.TestCase):
    def test_adresses(self):
        from courts.dessin import route
        for rue, oral in [
            ("12bis Bd. St-Martin", "douze bis boulevard Saint-Martin"),
            ("RN113", "nationale cent treize"),
            ("RD 8", "départementale huit"),
            ("12-14 Av. du 1er Mai", "douze à quatorze avenue du premier Mai"),
        ]:
            info = ville(dict(commune="Reims", prix_litre=1.75, prix_max=1.9, stations=5,
                              adresse=rue + ", 51100 Reims", verifie_le="2026-12-21T12:00:00Z"), "e10")
            self.assertEqual(info["voix"][2].lower(), oral.lower() + ".")
            self.assertEqual(route(2.5, list(range(5)), info).size, (1080, 1920))

    def test_diction_sans_changer_affichage(self):
        from courts.bande_son import texte_piper
        info = ville(dict(commune="Reims", prix_litre=1.75, prix_max=1.9, stations=5,
                          adresse="RN113, 51100 Reims", verifie_le="2026-12-21T12:00:00Z"), "e10")
        self.assertIn("Rince", texte_piper(info["voix"][0]))
        self.assertIn("de sans plomb E dix", texte_piper(info["voix"][0]))
        self.assertEqual(info["titre"], "REIMS / SP95-E10")
        self.assertIn("#Reims", info["legende"])
        self.assertEqual(texte_piper("Reimsois"), "Reimsois")

class BoucleMusicale(unittest.TestCase):
    def test_tempo_sur_les_deux_formats(self):
        from courts.bande_son import rythme_boucle
        for duree in (7.25, 8.09, 8.13, 9.5, 10.03):
            temps, pas = rythme_boucle(duree)
            self.assertEqual(temps % 2, 0)
            self.assertAlmostEqual(temps * pas, duree)
            self.assertTrue(120 <= 60 / pas <= 140)
