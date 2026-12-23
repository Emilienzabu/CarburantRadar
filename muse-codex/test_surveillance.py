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
