import unittest
from datetime import date
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from suivi_concours import choisir

class Resultat(unittest.TestCase):
    def test_surete(self):
        jour=date(2026,12,27)
        d=dict(opensAt=1797721200000,closesAt=1798066800000,ready=True,name="Public",instagram="prive")
        self.assertIsNone(choisir({},jour,[],[]))
        self.assertIsNone(choisir(dict(d,ready=False),jour,[],[]))
        self.assertIsNone(choisir(d,date(2027,2,1),[],[]))
        with self.assertRaises(ValueError):
            choisir(dict(d,name="@prive"),jour,[],[])
        nom,_,ref=choisir(d,jour,[],[])
        self.assertEqual(nom,"Public")
        row=dict(sujet=ref,id_video="2026-12-27:soir")
        self.assertIsNone(choisir(d,jour,[row],[]))
        self.assertIsNone(choisir(d,jour,[row],[dict(row,plateforme='instagram',video_id='123')]))
