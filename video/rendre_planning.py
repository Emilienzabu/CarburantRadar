"""Génère les vidéos verticales du planning en mode aperçu."""
import argparse
import json
import re
from datetime import date, datetime
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw

import animations as an
import audio
import controle_publication as controle
from comparatifs_beige import CARBURANTS, Comparatif, scenes_comparaison
from metadonnees_video import ecrire_fiche
from performance import choisir_musique
from planning_quotidien import CRENEAUX
from pilotes_beige import GRIS, MUSIQUES, ORANGE_TEXTE, SCENARIOS, Pilote, RenduBeige
from rendu import truncate, wrap
from vitrine import attacher_mots

POLICES = Path(__file__).with_name("fonts")


class SujetBeige(RenduBeige):
    def __init__(self, fiche, carburant, scenes):
        super().__init__(scenes, POLICES)
        self.fiche = fiche
        self.carburant = carburant

    def bloc(self, d, texte, x, y, taille, largeur, couleur=an.NOIR):
        for i, ligne in enumerate(wrap(texte, self.fonts.get("bold", taille), largeur)):
            self.texte(d, x, y + i * (taille + 12), ligne, taille, couleur)

    def accroche(self, img, d, a, t):
        self.bloc(d, self.fiche["titre"], 88, 352, 86, 855)
        an.tracer(a, [(96, 1140), (450, 1140), (765, 1140)], an.progression(t, .1, .52), largeur=12)

    def conseil(self, scene, d, a, t):
        libelle = "Erreur" if "erreurs" in self.fiche["titre"].casefold() else "Point"
        self.texte(d, 88, 305, f"{libelle} {scene['idx'] + 1}", 73, ORANGE_TEXTE)
        self.panneau(d, (88, 570, 968, 1240))
        self.bloc(d, scene["caption"], 141, 718, 68, 770)
        an.surligner(a, (92, 574, 964, 1236), an.progression(t, .15, .55))

    def afficher_scene(self, scene, img, d, calque, t):
        if scene["id"] == "conseil":
            self.conseil(scene, d, calque, t)
        else:
            super().afficher_scene(scene, img, d, calque, t)


class PrixLocal(SujetBeige):
    """Carton dès la première image, dans la zone lisible de Reels et Shorts."""

    ORANGE = "#ffae25"
    BLANC = "#fff9ec"
    GRIS_CLAIR = "#cbc5be"
    PANNEAU = "#231e21"

    def __init__(self, fiche, carburant, scenes):
        super().__init__(fiche, carburant, scenes)
        self.prix = f"{fiche['prix_litre']:.3f}".replace(".", ",")
        self.jour = datetime.fromisoformat(fiche["prix_releve_le"]).astimezone(
            ZoneInfo("Europe/Paris")).strftime("%d/%m/%Y")
        self.fond = Image.new("RGB", (1080, 1920))
        d = ImageDraw.Draw(self.fond)
        for y in range(self.fond.height):
            intensite = 1 - abs(y - 580) / 1340
            d.line((0, y, 1080, y), fill=(int(15 + 24 * intensite), int(14 + 9 * intensite), 22))
        self.lien = self.carte_lien()
        self.cartons = {
            "prix_ville": self.carte_prix(),
            "adresse": self.carte_adresse(),
            "stations_comparees": self.carte_stations(),
            "comparaison": self.carte_comparaison(),
        }

    def bloc_ajuste(self, d, texte, x, y, taille, largeur, lignes, couleur):
        segments = re.split(r"(?<=-)|(?<= )", texte)
        while True:
            police = self.fonts.get("bold", taille)
            lignes_texte = [""]
            for segment in segments:
                ligne = lignes_texte[-1] + segment
                if lignes_texte[-1] and police.getlength(ligne.rstrip()) > largeur:
                    lignes_texte.append(segment.lstrip())
                else:
                    lignes_texte[-1] = ligne
            if taille <= 27 or (len(lignes_texte) <= lignes and
                                all(police.getlength(l.rstrip()) <= largeur for l in lignes_texte)):
                break
            taille -= 3
        for i, ligne in enumerate(lignes_texte[:lignes]):
            if i == lignes - 1 and len(lignes_texte) > lignes:
                ligne = " ".join(lignes_texte[i:])
            self.texte(d, x, y + i * (taille + 12), truncate(ligne.rstrip(), police, largeur), taille, couleur)

    def carte_prix(self):
        img = Image.new("RGBA", (802, 440))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((0, 0, 801, 439), radius=36, fill=self.PANNEAU, outline="#534032", width=3)
        self.texte(d, 44, 53, CARBURANTS[self.carburant][0], 51, self.BLANC)
        taille = 182
        while self.fonts.get("bold", taille).getlength(self.prix) > 603:
            taille -= 4
        self.texte(d, 35, 322 - taille, self.prix, taille, self.ORANGE)
        largeur = round(self.fonts.get("bold", taille).getlength(self.prix))
        self.texte(d, 57 + largeur, 255, "€/L", 57, self.ORANGE)
        self.texte(d, 45, 354, f"Signalé le {self.jour}", 39, self.GRIS_CLAIR)
        return img

    def carte_adresse(self):
        img = Image.new("RGBA", (802, 535))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((0, 0, 801, 534), radius=36, fill=self.PANNEAU, outline="#534032", width=3)
        self.texte(d, 120, 72, "Où faire le plein ?", 42, self.ORANGE)
        self.bloc_ajuste(d, self.fiche["adresse"], 48, 180, 71, 700, 4, self.BLANC)
        return img

    def carte_stations(self):
        img = Image.new("RGBA", (802, 418))
        d = ImageDraw.Draw(img)
        nombre = self.fiche["stations"]
        self.bloc_ajuste(d, str(nombre), 32, 25, 206, 715, 1, self.ORANGE)
        self.bloc_ajuste(d, "stations comparées", 32, 274, 74, 715, 2, self.BLANC)
        return img

    def carte_comparaison(self):
        img = Image.new("RGBA", (802, 420))
        d = ImageDraw.Draw(img)
        self.texte(d, 20, 63, "Compare les prix", 83, self.BLANC)
        self.texte(d, 20, 172, "près de chez toi", 83, self.BLANC)
        return img

    def carte_lien(self):
        img = Image.new("RGBA", (760, 94))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((0, 0, 759, 93), radius=25, fill=self.ORANGE)
        self.texte(d, 31, 21, "carburantradar.fr · lien en bio", 37)
        return img

    def frame(self, t):
        img = self.fond.copy()
        d = ImageDraw.Draw(img)
        scene = next((scene for scene in reversed(self.scenes) if scene["start"] <= t), self.scenes[0])
        identifiant = scene["id"]
        temps = t - scene["start"]
        avance = min(1, max(0, temps / scene["dur"]))
        arrivee = an.progression(temps, 0, .21)

        d.rounded_rectangle((76, 222, 113, 231), radius=4, fill=self.ORANGE)
        self.texte(d, 132, 204, "CarburantRadar", 39, self.BLANC)
        if identifiant == "prix_ville":
            self.bloc_ajuste(d, self.fiche["commune"], 76, 355, 106, 795, 2, self.BLANC)

        if identifiant != "prix_ville" and temps < .32:
            # Un volet diagonal or ponctue la coupe derrière le carton.
            angle = round(-470 + 1940 * an.progression(temps, 0, .32))
            d.polygon([(angle, 300), (angle + 88, 300),
                       (angle - 200, 1450), (angle - 288, 1450)], fill="#80501e")

        # Quatre entrées distinctes. Un seul carton reste dans le champ à chaque coupe.
        carton = self.cartons[identifiant]
        dx = dy = 0
        if identifiant == "prix_ville":
            rappel = an.progression(temps, .9, .18) - an.progression(temps, 1.08, .27)
            echelle = .92 + .16 * arrivee - .065 * an.progression(temps, .21, .22) + .032 * rappel
        elif identifiant == "adresse":
            dx = round(292 * (1 - arrivee))
            echelle = .97 + .05 * avance
        elif identifiant == "stations_comparees":
            dx = -round(280 * (1 - arrivee))
            echelle = .93 + .07 * arrivee + .03 * avance
        else:
            dy = round(145 * (1 - arrivee))
            echelle = .96 + .09 * arrivee - .035 * an.progression(temps, .21, .22)

        carton = carton.resize(
            (round(carton.width * echelle), round(carton.height * echelle)), Image.Resampling.BICUBIC)
        centre_y = 840 if identifiant == "prix_ville" else 906
        debut_y = centre_y - carton.height // 2 + dy - round(69 * avance)
        debut_x = 477 - carton.width // 2 + dx
        img.paste(carton, (debut_x, debut_y), carton)
        if identifiant == "adresse":
            impact = an.progression(temps, .19, .23)
            an.epingle(img, (debut_x + round(74 * echelle), debut_y + round(145 * echelle)),
                       impact, 25 * echelle)
        if identifiant == "comparaison":
            arrivee_lien = an.progression(temps, .24, .24)
            y = debut_y + 318 + round(62 * (1 - arrivee_lien))
            if arrivee_lien:
                lien = self.lien.resize((round(760 * (.84 + .16 * arrivee_lien)), 94),
                                         Image.Resampling.BICUBIC)
                img.paste(lien, (debut_x + 20, y), lien)
        return img


def specifier(sujet, captures):
    categorie = sujet["categorie"]
    fiche = sujet["donnees"]
    if categorie == "ville_du_jour":
        prix = f"{fiche['prix_litre']:.3f}".rstrip("0").replace(".", ",").rstrip(",")
        defs = [{"id": "prix_ville", "min": 2.8,
                 "texte": f"{prix} euros le litre."},
                {"id": "adresse", "min": 3.3,
                 "texte": f"{fiche['adresse'].split(',')[0]}."},
                {"id": "stations_comparees", "min": 2.7,
                 "texte": "Le minimum relevé."},
                {"id": "comparaison", "min": 3.4,
                 "texte": "Compare près de chez toi. Lien en bio."}]
        return defs, partial(PrixLocal, fiche, sujet["carburant"]), (3, 8)
    if categorie == "astuce":
        defs = [{"id": "accroche", "min": 3.2, "texte": fiche["titre"]}]
        defs += [{"id": "conseil", "min": 3.2, "idx": i, "texte": texte}
                 for i, texte in enumerate(fiche["points"])]
        return defs, partial(SujetBeige, fiche, None), (8, 3)
    if categorie in ("fonctionnement", "avantage"):
        scenario = fiche["scenario"]
        if captures is None:
            raise ValueError(f"{categorie} exige des captures mobiles")
        defs = [{"id": nom, "min": duree, "texte": texte} for nom, duree, texte in SCENARIOS[scenario]]
        return defs, lambda scenes: Pilote(scenario, scenes, captures, POLICES), MUSIQUES[scenario]
    if categorie in ("ville_avant_maintenant", "ville_contre_ville"):
        defs = scenes_comparaison(fiche)
        defs[-1]["min"] = controle.DUREE_MIN + .5
        return defs, lambda scenes: Comparatif(fiche, scenes, POLICES), (3, 8)
    raise ValueError(f"Catégorie inconnue : {categorie}")


def rendre(sujet, slot, destination, captures=None, voix_locale=False, decisions=(), experience=None):
    defs, creer_rendu, (temoin, variante) = specifier(sujet, captures)
    categorie = sujet["categorie"]
    if experience:
        musique = variante if experience["facteur"] == "musique" and experience["bras"] == "variante" else temoin
    else:
        musique = choisir_musique((variante,), temoin, decisions, slot, categorie)
    moteur = "espeak" if voix_locale else "edge"
    destination.parent.mkdir(parents=True, exist_ok=True)
    voix_utilisee = audio.VOIX_DEFAUT

    def journal(message):
        nonlocal voix_utilisee
        if message.startswith("Voix : "):
            voix_utilisee = message.removeprefix("Voix : ")
        print(message)

    with TemporaryDirectory() as dossier:
        clips, mots = audio.synth_clips_mots(defs, dossier, log=journal, moteur=moteur)
        if any(c is None for c in clips):
            raise RuntimeError(f"Voix indisponible pour {slot}")
        scenes = audio.planifier(defs, clips, debut=.2, fin=.65)
        attacher_mots(scenes, defs, mots)
        wav = str(Path(dossier) / "mix.wav")
        audio.ecrire_wav(wav, audio.mixer(scenes, clips, seed=musique, rythme=categorie == "ville_du_jour"))
        rendu = creer_rendu(scenes)
        rendu.encode(wav, str(destination))

    manifeste = destination.with_suffix(".manifeste.json")
    controle.ecrire_manifeste(manifeste, controle.construire_manifeste(
        destination, rendu.derniere_commande, slot_id=slot, format_video=categorie))
    resultat = controle.valider_avant_publication(destination, manifeste, exiger_slot=True)
    if not resultat.accepte:
        raise RuntimeError(f"{slot} : " + ", ".join(resultat.erreurs))
    ecrire_fiche(destination, id_video=slot, categorie=categorie, villes=sujet["villes"],
                  sujet=sujet["sujet"], carburant=sujet["carburant"], musique=musique,
                  voix="espeak-ng" if voix_locale else voix_utilisee, identite_visuelle="prix-local-v6" if categorie == "ville_du_jour" else "beige-v1",
                  experience=experience)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("planning", type=Path)
    parser.add_argument("--sortie", type=Path, required=True)
    parser.add_argument("--captures-mobiles", type=Path)
    parser.add_argument("--voix-locale", action="store_true")
    parser.add_argument("--decisions", type=Path)
    args = parser.parse_args()
    plan = json.loads(args.planning.read_text(encoding="utf-8"))
    jour = date.fromisoformat(plan["jour"])
    if len(plan["sujets"]) > len(CRENEAUX):
        parser.error("Le planning comporte plus de deux sujets.")
    sujets = {s.get("creneau", c): s for c, s in zip(CRENEAUX, plan["sujets"])}
    if len(sujets) != len(plan["sujets"]) or not sujets.keys() <= set(CRENEAUX):
        parser.error("Les créneaux du planning doivent être distincts et valides.")
    decisions = json.loads(args.decisions.read_text(encoding="utf-8"))["experiences"] if args.decisions else ()
    for creneau, sujet in sujets.items():
        rendre(sujet, f"{jour}:{creneau}", args.sortie / f"{creneau}.mp4",
               args.captures_mobiles, args.voix_locale, decisions)


if __name__ == "__main__":
    main()
