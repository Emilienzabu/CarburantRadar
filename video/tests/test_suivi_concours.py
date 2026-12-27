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

    def test_controle(self):
        from datetime import datetime, timezone, timedelta
        from suivi_concours import auditer
        t=datetime(2026,12,27,17,tzinfo=timezone.utc)
        r=dict(id_video="2026-12-27:soir",sujet="concours-2026-12-20",sha256="test")
        pubs=[dict(r,plateforme=p,video_id=p,publie_le=t.isoformat()) for p in ['instagram','youtube']]
        self.assertEqual(auditer([r],pubs,[],t),[])
        for cas in (pubs[:1],pubs+pubs,pubs[:1]+[dict(pubs[1],sha256="autre")]):
            self.assertTrue(auditer([r],cas,[],t))
        self.assertEqual(len(auditer([r],pubs,[],t+timedelta(days=2))),2)
        self.assertFalse(auditer([r],pubs,[dict(p,vues=0) for p in pubs],t+timedelta(days=2)))
