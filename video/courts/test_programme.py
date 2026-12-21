from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import quotidien
from courts.programme import GRILLE, selection, comparaison
from courts.scenarios import PARIS
from planning_editorial import Sujet


class QuotidienCourt(unittest.TestCase):
    instant = datetime(2026, 12, 21, 17, tzinfo=PARIS)

    def test_deux_creneaux_distincts(self):
        self.assertEqual(len(GRILLE), 7)
        for matin, soir in GRILLE:
            self.assertNotEqual(matin, soir)

    def test_varier(self):
        j = self.instant.date()
        a = selection(j, "soir", [], self.instant)
        b = selection(j, "soir", [(j, Sujet("astuce", sujet=a["sujet"]))], self.instant)
        self.assertNotEqual(a["sujet"], b["sujet"])

    def test_ecarts(self):
        a = dict(ville="reims", date="2026-12-14", prix=1.81, stations=4)
        b = dict(a, date="2026-12-21", prix=1.75)
        info = comparaison(
            "evolution", dict(valeurs=[a, b], carburant="gazole", ecart=-0.06)
        )
        self.assertEqual(info["ecrans"][3], ("3,00 €", "de moins sur 50 L"))
        info = comparaison(
            "duel",
            dict(
                valeurs=[a, dict(b, ville="nantes", date=a["date"])],
                carburant="gazole",
                ecart=-0.06,
            ),
        )
        self.assertIn("Nantes", info["ecrans"][3][1])
        self.assertIn("#nantes", info["legende"])

    def test_reservation_unique_et_references(self):
        j = self.instant.date()
        reservations = []

        def produire(sujet, id_video, sortie):
            fiche = {k: sujet[k] for k in ("categorie", "villes", "sujet", "carburant")}
            fiche.update(id_video=id_video, sha256="b" * 64)
            sortie.with_suffix(".creation.json").write_text(json.dumps(fiche))
            return ("titre", "description", "legende")

        def appel(session, method, route, json):
            if route == "editorial":
                reservations.append(json)
            return {"reserve": True}

        response = {
            "etat": "complet",
            "references": {
                "instagram": {"video_id": "123"},
                "youtube": {"video_id": "abcdefghijk"},
            },
        }
        with TemporaryDirectory() as dossier, patch.object(
            quotidien,
            "pages",
            side_effect=lambda _, route: iter(
                reservations if route == "editorial" else []
            ),
        ), patch.object(quotidien, "appel", side_effect=appel), patch.object(
            quotidien, "publier", return_value=response
        ) as post, patch(
            "courts.programme.produire", side_effect=produire
        ), patch.object(
            quotidien, "ecrire_resume"
        ):
            sortie = Path(dossier) / "video.mp4"
            for apercu in (True, False, False):
                quotidien.executer(
                    None,
                    None,
                    j,
                    "soir",
                    sortie,
                    self.instant,
                    apercu=apercu,
                    courts=True,
                )
                if apercu:
                    self.assertFalse(reservations)
            post.assert_called_once()
            self.assertEqual(len(reservations), 1)
            self.assertEqual(
                len(json.loads(sortie.with_suffix(".publications.json").read_text())), 2
            )

    def test_correction_audio(self):
        import subprocess
        import controle_publication as controle
        from reel_court import normaliser_audio

        with TemporaryDirectory() as dossier:
            film = Path(dossier) / "test.mp4"
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=frequency=380:duration=8",
                    "-af",
                    "volume=10",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "192k",
                    "-use_editlist",
                    "0",
                    str(film),
                ],
                check=True,
            )
            self.assertIn("crete_audio_trop_haute", controle.verifier_audio(film))
            self.assertTrue(normaliser_audio(film))
            self.assertFalse(controle.verifier_audio(film))
            self.assertIsNone(normaliser_audio(film))
