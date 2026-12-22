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
