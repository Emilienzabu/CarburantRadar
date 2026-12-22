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
        from collections import Counter
        self.assertEqual(Counter(x for jour in GRILLE for x in jour),
                         dict(conseil=6, ville=4, evolution=1, duel=1, detour=1, appli=1))
        self.assertEqual(len(GRILLE), 7)
        for matin, soir in GRILLE:
            self.assertNotEqual(matin, soir)

    def test_accroches(self):
        from courts.programme import CONSEILS, liste
        for item in CONSEILS:
            a, b = [liste("conseil", item, i) for i in (0, 1)]
            self.assertEqual(a["erreurs"], b["erreurs"])
            self.assertEqual(b["erreurs"], item[0].startswith(("3 erreurs", "3 pièges")))
            self.assertEqual(a["voix"][-1], b["voix"][-1])
            self.assertNotEqual(a["voix"][0], b["voix"][0])
            self.assertEqual(a["voix"][1:4], b["voix"][1:4])
            self.assertEqual(b["voix"][0], b["ecrans"][0][0])

    def test_varier(self):
        j = self.instant.date()
        a = selection(j, "soir", [], self.instant)
        b = selection(j, "soir", [(j, Sujet("astuce", sujet=a["sujet"]))], self.instant)
        self.assertNotEqual(a["sujet"], b["sujet"])

    def test_ecarts(self):
        a = dict(ville="reims", date="2026-12-14", prix=1.85, stations=4)
        b = dict(a, date="2026-12-21", prix=1.75)
        info = comparaison(
            "evolution", dict(valeurs=[a, b], carburant="gazole", ecart=-0.10)
        )
        self.assertEqual(info["ecrans"][3], ("5,00 €", "de moins sur 50 L"))
        info = comparaison(
            "duel",
            dict(
                valeurs=[a, dict(b, ville="nantes", date=a["date"])],
                carburant="gazole",
                ecart=-0.10,
            ),
        )
        self.assertIn("Nantes", info["ecrans"][3][1])
        self.assertIn("#nantes", info["legende"])

    def test_reservation_unique_et_references(self):
        self.verifier_reservation(False)

    def test_reservation_unique_apres_secours(self):
        self.verifier_reservation(True)

    def verifier_reservation(self, secours):
        from controle_publication import RenduRefuse
        tentatives = []
        j = self.instant.date()
        reservations = []

        def produire(sujet, id_video, sortie):
            tentatives.append(sujet["sujet"])
            if secours and len(tentatives) == 2:  # après l’aperçu
                raise RenduRefuse(("audio:audio_muet",))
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
            self.assertEqual(reservations[0]["sujet"], tentatives[-1])
            if secours:
                self.assertEqual(len(tentatives), 3)
                self.assertNotEqual(tentatives[1], tentatives[2])
            self.assertEqual(
                len(json.loads(sortie.with_suffix(".publications.json").read_text())), 2
            )

    def test_identifiants_absents(self):
        for refs in ({}, {"instagram": {"video_id": "123"}, "youtube": {"video_id": None}}):
            reponse = dict(etat="complet", references=refs)
            controle = quotidien.verifier_references(reponse)
            self.assertEqual(controle["etat"], "incertain")
            self.assertEqual(controle["references"], refs)
            self.assertIn("youtube", controle["detail"])
        rejoue = dict(etat="complet", references={}, rejoue=True)
        self.assertIs(quotidien.verifier_references(rejoue), rejoue)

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

    def test_seuil_et_hausse(self):
        from courts.scenarios import ecart_admis

        for valeur in (1.805, 1.899, 1.701):
            self.assertFalse(ecart_admis(1.8, valeur))
        self.assertTrue(ecart_admis(1.8, 1.9))
        self.assertTrue(ecart_admis(1.9, 1.8))
        a = dict(ville="reims", date="2026-12-14", prix=1.8, stations=4)
        b = dict(a, date="2026-12-21", prix=1.95)
        f = dict(valeurs=[a, b], carburant="gazole", ecart=0.15)
        info = comparaison("evolution", f)
        self.assertEqual(
            info["ecrans"][1:4],
            [
                ("90,00 €", "Le 14 décembre"),
                ("97,50 €", "Le 21 décembre"),
                ("7,50 €", "de plus sur 50 L"),
            ],
        )
        with self.assertRaises(ValueError):
            comparaison(
                "evolution", dict(f, valeurs=[a, dict(b, prix=1.805)], ecart=0.005)
            )

class EvolutionLocale(unittest.TestCase):
    def test_revelation_et_lieu(self):
        from courts.dessin import capsule
        a = dict(ville="saint-denis", date="2026-12-01", prix=1.85, stations=7)
        b = dict(a, date="2026-12-08", prix=1.72)
        f = dict(valeurs=[a, b], carburant="e10", ecart=-.13)
        info = comparaison("evolution", f)
        self.assertIn("#saintdenis", info["legende"])
        self.assertIn("#SP95E10", info["legende"])
        self.assertIn("6,50 € de moins", info["legende"])
        self.assertNotIn("6,50", info["ecrans"][0][0])
        for i in range(5):
            capsule(i + .5, list(range(6)), info)
        for erreur in [dict(b, ville="reims"), dict(b, date=a["date"])]:
            with self.assertRaises(ValueError):
                comparaison("evolution", dict(f, valeurs=[a, erreur]))

    def test_duel_minimum_meme_jour(self):
        from courts.dessin import capsule
        a = dict(ville="le-havre", date="2026-12-01", prix=1.75, stations=7)
        b = dict(a, ville="reims", prix=1.90)
        f = dict(valeurs=[a, b], carburant="gazole", ecart=.15)
        info = comparaison("duel", f)
        self.assertIn("Le Havre", info["ecrans"][3][1])
        self.assertIn("7,50 € de moins", info["legende"])
        for tag in ("#lehavre", "#reims"):
            self.assertIn(tag, info["legende"])
        for i in range(5):
            capsule(i + .5, list(range(6)), info)
        for mauvais in (dict(f, indicateur="moyenne"), dict(f, valeurs=[a, dict(b, date="2026-12-02")]),
                        dict(f, valeurs=[a, dict(b, ville=a["ville"])])):
            with self.assertRaises(ValueError):
                comparaison("duel", mauvais)

class DemoRadar(unittest.TestCase):
    def test_modes(self):
        from courts.programme import APPLI, liste
        from courts.dessin import capsule
        for item, mode in zip(APPLI, ["Plus rapide", "Moins cher", None, None]):
            info = liste("appli", item)
            self.assertEqual(info.get("mode_radar"), mode)
            for t in (0, 2.2, 3.5, 4.5):
                capsule(t, list(range(6)), info)

    def test_alertes_et_reperes(self):
        from courts.programme import APPLI, liste
        from courts.dessin import capsule
        for item, demo, mot in zip(APPLI[2:], ("alerte", "repere"), ("moyenne locale", "Travail")):
            info = liste("appli", item)
            self.assertEqual(info["demo"], demo)
            self.assertIn(mot, info["legende"])
            for t in (0, 1, 2.5, 3, 3.5, 4.5):
                capsule(t, list(range(6)), info)

class IllustrationsConseils(unittest.TestCase):
    def test_six_scenes_animees(self):
        from courts.programme import CONSEILS, liste
        from courts.dessin import capsule
        scenes = set()
        for item in CONSEILS:
            info = liste("conseil", item)
            if "animations" not in info:
                continue
            self.assertEqual(info["animations"], liste("conseil", item, 1)["animations"])
            for i, scene in enumerate(info["animations"], 1):
                scenes.add(scene)
                def image(p):
                    return capsule(i + p, list(range(6)), info).crop((80, 800, 950, 1350)).tobytes()
                self.assertNotEqual(image(0), image(.85))
        self.assertEqual(len(scenes), 6)

    def test_animation_des_la_premiere_image(self):
        from courts.programme import CONSEILS, liste
        from courts.dessin import capsule
        for item in (CONSEILS[0], CONSEILS[2]):
            info = liste("conseil", item)
            frames = [capsule(t, list(range(6)), info).crop((0, 770, 1000, 1250)).tobytes()
                      for t in (0, .04, .5, .95)]
            self.assertEqual(len(set(frames)), 4)

    def test_raccord_auto(self):
        from courts.programme import CONSEILS, liste
        from courts.dessin import capsule, plan_capsule
        for item in (CONSEILS[0], CONSEILS[2]):
            info = liste("conseil", item)
            times = [0, 1, 2, 3, 4, 6]
            self.assertEqual(capsule(0, times, info), capsule(6 - 1/60, times, info))
            self.assertEqual(capsule(5.6, times, info), plan_capsule(5.6, times, info))
            self.assertNotEqual(capsule(5.85, times, info), plan_capsule(5.85, times, info))

    def test_identifiant_montage(self):
        from courts.programme import CONSEILS, liste, montage
        for variante in (0, 1):
            self.assertEqual(montage(liste("conseil", CONSEILS[0], variante)), "auto-boucle-v1")
            self.assertEqual(montage(liste("conseil", CONSEILS[1], variante)), "conseil-v1")

class SecoursQualite(unittest.TestCase):
    def test_refus_avant_reservation(self):
        from controle_publication import RenduRefuse
        instant = datetime(2026, 12, 21, 17, tzinfo=PARIS)
        for motif, apercu, essais in [
            ("decodage:image_figee_prolongee", False, 2),
            ("sonde:duree_incorrecte", True, 1),
            ("manifeste:sha256_incorrect", False, 1),
            ("audio:exception_RuntimeError", False, 1),
        ]:
            with self.subTest(motif=motif), patch.object(quotidien, "pages", return_value=[]), \
                 patch.object(quotidien, "appel") as appel, patch.object(quotidien, "publier") as post, \
                 patch("courts.programme.produire", side_effect=RenduRefuse((motif,))) as rendu:
                with self.assertRaises(RenduRefuse):
                    quotidien.executer(None, None, instant.date(), "soir", Path("test.mp4"),
                                       instant, apercu=apercu, courts=True)
                self.assertEqual(rendu.call_count, essais)
                if essais == 2:
                    self.assertNotEqual(*[c.args[0]["sujet"] for c in rendu.call_args_list])
                post.assert_not_called()
                self.assertFalse(any(c.args[1] == "POST" for c in appel.call_args_list))

class BilanPlateformes(unittest.TestCase):
    def test_completer_hashtags_locaux(self):
        textes = ("Titre", "#SaintDenis #ReimsCentre", "#REIMS")
        villes = ["saint-denis", "reims", "reims"]
        resultat = quotidien.completer_hashtags_locaux(textes, villes)
        self.assertEqual(resultat, ("Titre", "#SaintDenis #ReimsCentre\n#Reims", "#REIMS\n#SaintDenis"))
        self.assertEqual(quotidien.completer_hashtags_locaux(resultat, villes), resultat)
        self.assertEqual(quotidien.completer_hashtags_locaux(textes, []), textes)
        accents = ("Titre", "#SaintÉtienne", "#SaintEtienne")
        self.assertEqual(quotidien.completer_hashtags_locaux(accents, ["saint-etienne"]), accents)

    def test_hashtags_envoyes_par_plateforme_et_sans_rejeu(self):
        from generate_video import ecrire_resume
        from metadonnees_video import references_confirmees
        ok = {"success": True}
        with TemporaryDirectory() as dossier:
            fichier = Path(dossier) / "resume"
            with patch.dict("os.environ", GITHUB_STEP_SUMMARY=str(fichier)):
                for ig, rejoue in ((ok, False), ({}, False), (ok, True)):
                    refs = references_confirmees("#Lyon", "#lyon #Rhone", "#Villeurbanne", ok, ig)
                    fichier.write_text("")
                    ecrire_resume("matin", {"format": "ville"}, dict(
                        etat="complet" if ig else "partiel", references=refs, rejoue=rejoue))
                    yt, insta = fichier.read_text().split("- Instagram —")
                    self.assertEqual("Hashtags envoyés · #lyon #rhone" in yt, not rejoue)
                    self.assertEqual("#villeurbanne" in insta, bool(ig) and not rejoue)
                    self.assertNotIn("#villeurbanne", yt)
                    self.assertNotIn("#lyon", insta)

    def test_preuve_conservee_si_autre_reponse_illisible(self):
        from generate_video import publier, statut_plateforme
        for valide, autre, preuve in (
            ("youtube", "instagram", {"videoId": "abcdefghijk"}),
            ("instagram", "youtube", {"mediaId": "123"}),
        ):
            with self.subTest(valide=valide), patch("generate_video.requests.post") as post:
                post.return_value.json.return_value = {valide: {"success": True, **preuve}, autre: ["erreur"]}
                resultat = publier(__file__, {}, "test", "matin", textes=("titre", "", ""))
                post.assert_called_once()
                self.assertEqual(resultat["etat"], "incertain")
                self.assertEqual(set(resultat["references"]), {valide})
                self.assertIn("confirmée", statut_plateforme(resultat, valide))
                self.assertEqual(statut_plateforme(resultat, autre), "réponse illisible")

    def test_partiel(self):
        from generate_video import statut_plateforme
        resultat = dict(etat="partiel", references={"youtube": {"video_id": "abcdefghijk"}},
                        echecs=["instagram"])
        self.assertIn("shorts/abcdefghijk", statut_plateforme(resultat, "youtube"))
        self.assertEqual(statut_plateforme(resultat, "instagram"), "échec signalé")
        self.assertEqual(statut_plateforme({}, "instagram"), "aucune confirmation reçue")
        self.assertIn("manquant", statut_plateforme({"instagram": True}, "instagram"))

    def test_rejeu(self):
        from generate_video import statut_plateforme
        resultat = dict(rejoue=True, historiques={"instagram": {"video_id": "123"}})
        self.assertIn("existante", statut_plateforme(resultat, "instagram"))
        self.assertIn("123", statut_plateforme(resultat, "instagram"))
