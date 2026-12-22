import unittest
from datetime import datetime, timedelta, date
from courts.adaptation import decision, attente, PARIS


def lot(cat, vues, heure, duree=3500, n=8):
    result = []
    for i in range(n):
        d = datetime(2026, 12, 16, heure, tzinfo=PARIS) - timedelta(days=i)
        result.append(dict(video_id=f"{cat}-{heure}-{i}", plateforme="instagram",
                           organique=True, identite_visuelle="ambre-v1", categorie=cat,
                           publie_le=d, mesure_le=d+timedelta(hours=50), horizon_jours=2,
                           vues=vues, visionnage_moyen_ms=duree,
                           creneau="matin" if heure < 12 else "soir"))
    return result


class Adaptation(unittest.TestCase):
    vendredi = date(2026, 12, 25)

    def test_bascules(self):
        def choix(lignes):
            return decision(lignes, self.vendredi, "matin", "ville")[0]
        self.assertEqual(choix([]), "ville")
        villes = lot("ville_du_jour", 100, 8)
        self.assertEqual(choix(villes + lot("astuce", 125, 18)), "conseil")
        for essais in (lot("astuce", 124, 18), lot("astuce", 220, 18, 3000),
                       lot("astuce", 220, 18, None), lot("astuce", 220, 18, n=7)):
            self.assertEqual(choix(villes + essais), "ville")
        samedi = self.vendredi + timedelta(days=1)
        self.assertEqual(decision(villes + lot("astuce", 60, 18), samedi, "soir", "conseil")[0], "ville")
        for cle, valeur in (("organique", False), ("plateforme", "youtube"),
                            ("identite_visuelle", "beige-v1")):
            self.assertEqual(choix(villes + [dict(m, **{cle:valeur}) for m in lot("astuce", 200, 18)]), "ville")

    def test_heure(self):
        m = lot("ville_du_jour", 100, 8) + lot("ville_du_jour", 150, 9, n=4)
        self.assertEqual(decision(m, self.vendredi, "matin", "ville"), ("ville", 9))
        d = datetime(2026, 12, 25, 8, 30, tzinfo=PARIS)
        self.assertEqual([attente(d, h) for h in (None, 8, 9, 10)], [0, 0, 1800, 0])

    def test_retention_relative(self):
        villes = [dict(m, duree_s=7) for m in lot("ville_du_jour", 100, 8)]
        astuces = lot("astuce", 180, 18, 4000)
        for duree, attendu in [(15, "ville"), (8, "conseil"), (None, "ville"), (0, "ville")]:
            lignes = villes + [dict(m, duree_s=duree) for m in astuces]
            self.assertEqual(decision(lignes, self.vendredi, "matin", "ville")[0], attendu)

    def test_vues_sans_visionnage(self):
        villes = lot("ville_du_jour", 100, 8)
        astuces = lot("astuce", 90, 18) + lot("astuce", 900, 19, None, n=10)
        self.assertEqual(decision(villes + astuces, self.vendredi, "matin", "ville")[0], "ville")

    def test_heure_sans_visionnage(self):
        lignes = (lot("ville_du_jour", 100, 8) + lot("ville_du_jour", 150, 9)
                  + lot("ville_du_jour", 900, 10, None))
        self.assertEqual(decision(lignes, self.vendredi, "matin", "ville"), ("ville", 9))
