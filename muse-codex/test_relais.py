import unittest
from relais import ajouter, confirmations

YT = dict(id_video="2026-12-23:matin", categorie="ville_du_jour", identite_visuelle="ambre-v1",
          publication_source="confirmation_worker", publie_le="2026-12-23T06:41:45+00:00",
          variante="ville", plateforme="youtube", video_id="abcdefghijk", accroche="PRIVE")
IG = dict(YT, plateforme="instagram", video_id="123456789")


class Releves(unittest.TestCase):
    def test_partiel_et_complet(self):
        p = ajouter("", [YT], "12")
        self.assertIn("07 h 41", p)
        self.assertNotIn("Instagram", p)
        self.assertNotIn("PRIVE", p)
        q = ajouter(p, [YT, IG], "13")
        self.assertEqual(q.count("Short"), 1)
        self.assertIn("123456789", q)
        self.assertEqual(ajouter(q, [YT, IG], "14"), q)

    def test_absence_et_exclusions(self):
        for cas in ([], [dict(YT, publication_source="apercu")], [dict(YT, categorie="astuce")],
                    [dict(YT, variante="autre")]):
            self.assertEqual(ajouter("page", cas, "12"), "page")

    def test_incoherences(self):
        for cas in ([YT, YT], [dict(IG, video_id="123\n@tous")], [dict(YT, id_video="texte")],
                    [YT, dict(IG, variante="montant")], [dict(YT, publie_le="2026-12-23")]):
            with self.assertRaises(ValueError):
                ajouter("", cas, "12")

    def test_conflit(self):
        p = ajouter("", [IG], "12")
        with self.assertRaises(ValueError):
            ajouter(p, [dict(IG, video_id="987654321")], "12")

    def test_confirmations_decalees(self):
        tard = dict(IG, publie_le="2026-12-23T06:42:02Z")
        page = ajouter("", [YT, tard], "12")
        self.assertIn("07 h 42 | ville | Instagram", page)
        self.assertIn("07 h 41 | ville | [Short]", page)
        self.assertEqual(ajouter(page, [tard, YT], "13"), page)
        with self.assertRaises(ValueError):
            ajouter("", [IG, tard], "12")
        with self.assertRaises(ValueError):
            ajouter("", [YT, dict(tard, id_video="2026-12-23:soir")], "12")

    def test_variante_modifiee_entre_deux_runs(self):
        with self.assertRaises(ValueError):
            ajouter(ajouter("", [YT], "12"), [dict(IG, variante="montant")], "13")

    def test_bilan_toutes_categories(self):
        self.assertEqual(confirmations([dict(IG, categorie="astuce")]), ["instagram"])
        self.assertEqual(confirmations([YT, IG]), ["instagram", "youtube"])
        self.assertEqual(confirmations([dict(YT, publication_source="apercu")]), [])
        for cas in ([YT, YT], [YT, dict(IG, id_video="autre")], [dict(YT, video_id="x")]):
            with self.assertRaises(ValueError):
                confirmations(cas)

    def test_bilan_cli_recu_et_cumul(self):
        import json
        from pathlib import Path
        import shutil
        import subprocess
        import sys
        import tempfile

        with tempfile.TemporaryDirectory() as dossier:
            racine = Path(dossier)
            script = racine / "relais.py"
            shutil.copyfile(Path(__file__).with_name("relais.py"), script)
            page = racine / "references.md"
            page.write_text("")
            recu = racine / "recu.json"
            bilan = racine / "bilan"

            def verifier(lignes):
                recu.write_text(json.dumps(lignes))
                bilan.write_text("")
                subprocess.run([sys.executable, str(script), str(recu), "12",
                                "--bilan", str(bilan), "--appliquer"],
                               check=True, capture_output=True)
                return set(bilan.read_text().splitlines())

            self.assertEqual(verifier([dict(YT, publication_source="apercu")]), {"etat=aucune"})
            self.assertEqual(page.read_text(), "")
            for premier, second in [(IG, YT), (YT, IG)]:
                page.write_text("")
                for ligne in (premier, dict(second, publie_le="2026-12-23T06:55:00Z")):
                    attendu = {"etat=partiel", ligne["plateforme"] + "=oui"}
                    self.assertEqual(verifier([ligne]), attendu | {"nouveau=oui"})
                    self.assertEqual(verifier([ligne]), attendu)
                cumul = page.read_text()
                self.assertEqual(cumul.count("<!--"), 2)
                self.assertIn("07 h 55", cumul)
                self.assertEqual(verifier([IG, YT]), {"etat=complet", "instagram=oui", "youtube=oui"})
                self.assertEqual(page.read_text(), cumul)

class BilanPublication(unittest.TestCase):
    def test_soir_hors_comparatif(self):
        from relais import resume_publication
        lignes = [dict(x, categorie="astuce", id_video="2026-12-30:soir") for x in (YT, IG)]
        self.assertEqual(ajouter("", lignes, "123"), "")
        texte = resume_publication(lignes, "123")
        self.assertIn("30 soir", texte)
        self.assertEqual(texte.count("confirmée par le Worker"), 2)
        self.assertNotIn("PRIVE", texte)

    def test_partiel_et_apercu(self):
        from relais import resume_publication
        texte = resume_publication([dict(IG, id_video="PRIVE")], "12")
        self.assertNotIn("PRIVE", texte)
        self.assertIn("YouTube · sans confirmation", texte)
        self.assertIn("Instagram · confirmée", texte)
        apercu = resume_publication([dict(YT, publication_source="apercu")], "12")
        self.assertEqual(apercu.count("sans confirmation"), 2)
        self.assertNotIn("matin", apercu)
