import unittest
from courts.programme import economie
from courts.dessin import capsule, classement


class Economie(unittest.TestCase):
    def test_arrondi_demi_centime(self):
        info = economie(5, 0)
        for i in range(101):
            pct, _, loin, _ = classement(info, i / 100)
            self.assertEqual(loin, int(150 + 175 * pct / 2 + .5))

    def test_gain_net(self):
        for cents in (5, 10):
            for variante in (0, 1):
                info = economie(cents, variante)
                self.assertEqual(len(info["voix"]), len(info["ecrans"]))
                for t, sens in [(0, -1), (.4, 0), (1, 1)]:
                    pct, proche, loin, _ = classement(info, t)
                    self.assertEqual((proche > loin) - (proche < loin), sens)
                    self.assertEqual(proche - loin, pct / 2 * cents - 100)
                for percent in info["reglage"]:
                    self.assertIn(percent, range(5, 101, 5))
                for i, litres in enumerate(info["volumes"]):
                    self.assertEqual(info["gains"][i] * 100, litres * cents)
                    self.assertEqual(info["ecrans"][i + 1][0], f'{info["gains"][i]} €')
                gain = info["gains"][-1] - 1
                self.assertEqual(pct / 2, info["volumes"][-1])
                self.assertEqual(proche - loin, gain * 100)
                self.assertIn(f"{gain} € de gain net", info["ecrans"][3])
                self.assertIn(f"tu gagnes {gain} €", info["legende"])
                self.assertIn("Carburant Radar", info["voix"][-1])
                self.assertIn("litres", info["voix"][-1])
                self.assertIn("Quantité à acheter", info["legende"])
                for i in range(5):
                    frame = capsule(i + .5, list(range(6)), info)
                    self.assertEqual(frame.size, (1080, 1920))

    def test_rotation_conseils(self):
        from datetime import date, timedelta
        from types import SimpleNamespace
        from courts.programme import GRILLE, selection

        historique = []
        passages = {5: [], 10: []}
        for i in range(60):
            jour = date(2026, 12, 22) + timedelta(days=i)
            for slot, genre in zip(("matin", "soir"), GRILLE[jour.weekday()]):
                if genre != "conseil":
                    continue
                sujet = selection(jour, slot, historique, None)
                historique.append((jour, SimpleNamespace(**sujet)))
                info = sujet["donnees"]
                if info["genre"] == "economie":
                    passages[info["centimes"]].append(i)
                    seuil = 100 // info["centimes"]
                    self.assertIn(f"À {seuil} L, les deux stations", info["legende"])
        for jours in passages.values():
            self.assertGreaterEqual(len(jours), 2)
            for a, b in zip(jours, jours[1:]):
                self.assertGreaterEqual(b - a, 15)

    def test_repli_ville_sans_doublon(self):
        from datetime import date, timedelta
        from types import SimpleNamespace
        from unittest.mock import patch
        from courts.programme import CONSEILS, selection

        jour = date(2026, 12, 22)
        historique = [(jour - timedelta(days=1), SimpleNamespace(sujet=x[0], villes=[]))
                      for x in CONSEILS]
        ancien = CONSEILS[-1][0]
        historique.append((jour - timedelta(days=10), historique[0][1]))
        historique[-2] = (jour - timedelta(days=12), historique[-2][1])
        with patch("courts.programme.data_fr.load", return_value=([], None)), \
             patch("courts.programme.fiches_communes", return_value=[]):
            matin = selection(jour, "matin", historique, None, format_choisi="ville")
        self.assertEqual(matin["sujet"], ancien)
        historique.append((jour, SimpleNamespace(**matin)))
        soir = selection(jour, "soir", historique, None, format_choisi="conseil")
        self.assertNotEqual(soir["sujet"], ancien)
