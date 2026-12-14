"""Génère les vidéos verticales du planning en mode aperçu."""
import argparse
import json
import re
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from functools import partial
from math import cos, radians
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

    def __init__(self, fiche, carburant, scenes, *, ouverture):
        super().__init__(fiche, carburant, scenes)
        self.ouverture = ouverture
        self.prix = f"{fiche['prix_litre']:.3f}".replace(".", ",")
        self.jour = datetime.fromisoformat(fiche["prix_releve_le"]).astimezone(
            ZoneInfo("Europe/Paris")).strftime("%d/%m/%Y")
        self.fond = Image.new("RGB", (1080, 1920))
        d = ImageDraw.Draw(self.fond)
        for y in range(self.fond.height):
            intensite = 1 - abs(y - 580) / 1340
            d.line((0, y, 1080, y), fill=(int(15 + 24 * intensite), int(14 + 9 * intensite), 22))
        self.prix_initial = self.carte_prix()
        self.adresse = self.carte_adresse()
        self.lien = self.carte_lien()
        carte = json.loads((Path(__file__).with_name("assets") / "france-metropolitaine.json").read_text())
        self.anneaux = [[self.projeter(lon, lat) for lon, lat in anneau] for anneau in carte["anneaux"]]
        position = fiche.get("position")
        self.cible = self.projeter(position["lon"], position["lat"]) if position else None
        self.etiquette = Image.new("RGBA", (260, 74))
        d = ImageDraw.Draw(self.etiquette)
        d.rounded_rectangle((0, 0, 259, 73), radius=25, fill=self.ORANGE)
        self.texte(d, 18, 19, self.prix + " €/L", 39)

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
        img = Image.new("RGBA", (720, 276))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((0, 0, 719, 275), radius=30, fill=self.PANNEAU, outline="#805636", width=3)
        nombre = self.fiche.get("stations")
        titre = f"Minimum sur {nombre} stations" if nombre else "Prix le plus bas relevé"
        self.bloc_ajuste(d, titre, 30, 25, 36, 655, 1, self.ORANGE)
        self.bloc_ajuste(d, self.fiche["adresse"], 30, 85, 49, 655, 3, self.BLANC)
        return img

    @staticmethod
    def projeter(lon, lat):
        return lon * cos(radians(46.5)), -lat

    def trace_carte(self, d, mouvement):
        x, y = 478, 920
        centre_pays = self.projeter(2.5, 46.7)
        cible = self.cible if self.cible is not None else centre_pays
        centre = tuple(a + (b - a) * mouvement for a, b in zip(centre_pays, cible))
        echelle = 79 * (8.5 ** mouvement) if self.cible is not None else 79

        def ecran(point):
            return x + (point[0] - centre[0]) * echelle, y + (point[1] - centre[1]) * echelle

        for anneau in self.anneaux:
            points = [ecran(point) for point in anneau]
            d.polygon(points, fill="#293d44")
            d.line(points, fill="#5b7e83", width=4, joint="curve")
        return ecran(cible)

    def carte_lien(self):
        img = Image.new("RGBA", (760, 94))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((0, 0, 759, 93), radius=25, fill=self.ORANGE)
        self.texte(d, 31, 21, "carburantradar.fr · lien en bio", 37)
        return img

    @staticmethod
    def coller(img, calque, x, y, opacite=1):
        alpha = calque.getchannel("A")
        if opacite < 1:
            alpha = alpha.point(lambda a: round(a * opacite))
        img.paste(calque, (round(x), round(y)), alpha)

    def frame(self, t):
        img = self.fond.copy()
        d = ImageDraw.Draw(img)
        _, station, mobile = self.scenes
        approche = station["start"] - .48
        zoom = an.progression(t, approche + .19, .74)
        arrivee_carte = an.progression(t, approche, .30) if self.ouverture == "prix" else 1
        ouverture = an.progression(t, station["start"] + .42, .25)
        recul = an.progression(t, mobile["start"], .42)

        if arrivee_carte:
            couche = img.copy()
            cx, cy = self.trace_carte(ImageDraw.Draw(couche), zoom)
            img = Image.blend(img, couche, arrivee_carte)
            d = ImageDraw.Draw(img)
        else:
            cx, cy = 478, 850

        self.texte(d, 76, 207, "CarburantRadar", 42, self.BLANC)
        self.bloc_ajuste(d, self.fiche["commune"], 76, 341, 88, 795, 2, self.BLANC)
        if .5 < arrivee_carte and zoom < .55:
            self.texte(d, 76, 1450, "FRANCE", 37, self.GRIS_CLAIR)

        if self.ouverture == "enjeu" and t < approche:
            self.texte(d, 76, 1272, "Où faire le plein ?", 69, self.ORANGE)
        if self.ouverture == "prix" and arrivee_carte < 1:
            impulsion = .04 * (an.progression(t, 0, .17) - an.progression(t, .17, .24))
            echelle = 1 + impulsion - .67 * arrivee_carte
            prix = self.prix_initial.resize((round(802 * echelle), round(440 * echelle)),
                                             Image.Resampling.BICUBIC)
            self.coller(img, prix, 478 - prix.width / 2, 850 - prix.height / 2, 1 - arrivee_carte ** 2)
        if t >= approche:
            epingle = an.progression(t, approche + .18, .24)
            halo = an.progression(t, station["start"] + .20, .38)
            if self.cible is not None and 0 < halo < 1:
                rayon = round(18 + 83 * halo)
                d.ellipse((cx-rayon, cy-rayon, cx+rayon, cy+rayon), outline=self.ORANGE, width=4)
            self.coller(img, self.etiquette, cx - 130, cy - 145, epingle)
            if self.cible is not None:
                an.epingle(img, (cx, cy), epingle, 23)
        if ouverture:
            y = cy + 90 + 38 * (1 - ouverture) - 25 * recul
            largeur = round(self.adresse.width * (1 - .16 * recul))
            hauteur = round(self.adresse.height * (1 - .16 * recul))
            panneau = self.adresse.resize((largeur, hauteur), Image.Resampling.BICUBIC)
            self.coller(img, panneau, cx - largeur / 2, y, ouverture)
        if recul:
            self.texte(d, 92, 1308, "Cherche ta ville dans le Radar", 43, self.BLANC)
            self.coller(img, self.lien, 76, 1395 + 65 * (1 - recul), recul)
        return img


def prix_a_dire(valeur, *, court=False):
    prix = Decimal(str(valeur))
    centimes = int((prix * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    euros, reste = divmod(centimes, 100)
    approximation = "Environ " if prix * 100 != centimes else ""
    if euros:
        devise = "un euro" if euros == 1 else f"{euros} euros"
        if reste and court:
            return f"{approximation}{devise} {reste:02d}."
        if reste:
            devise += f" et {reste} " + ("centime" if reste == 1 else "centimes")
    else:
        devise = f"{reste} " + ("centime" if reste == 1 else "centimes")
    return f"{approximation}{devise} le litre."


def specifier(sujet, captures, *, ouverture="enjeu"):
    categorie = sujet["categorie"]
    fiche = sujet["donnees"]
    if categorie == "ville_du_jour":
        accroche = prix_a_dire(fiche["prix_litre"], court=True)
        station = "Le prix le plus bas relevé."
        if ouverture == "enjeu":
            accroche = "Où faire le plein ici ?"
            station = prix_a_dire(fiche["prix_litre"], court=True).rstrip(".") + ", le plus bas relevé."
        defs = [{"id": "prix_ville", "min": 1.6, "texte": accroche},
                {"id": "adresse", "min": 2.95, "texte": station},
                {"id": "comparaison", "min": 2.65, "texte": "Cherche ta ville sur Carburant Radar, lien en bio."}]
        return defs, partial(PrixLocal, fiche, sujet["carburant"], ouverture=ouverture), (3, 8)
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


def rendre(sujet, slot, destination, captures=None, voix_locale=False, decisions=(), experience=None, *, ouverture="enjeu"):
    defs, creer_rendu, (temoin, variante) = specifier(sujet, captures, ouverture=ouverture)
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
        clips, mots = audio.synth_clips_mots(
            defs, dossier, log=journal, moteur=moteur,
            rate="+16%" if categorie == "ville_du_jour" else audio.DEBIT_VITRINE)
        if any(c is None for c in clips):
            raise RuntimeError(f"Voix indisponible pour {slot}")
        if categorie == "ville_du_jour":
            clips = [audio.resserrer_bords_voix(clip) for clip in clips]
            scenes = audio.planifier(defs, clips, debut=.04, fin=.13)
        else:
            scenes = audio.planifier(defs, clips, debut=.2, fin=.65)
            attacher_mots(scenes, defs, mots)
        wav = str(Path(dossier) / "mix.wav")
        audio.ecrire_wav(wav, audio.mixer(scenes, clips, seed=musique, voix_prioritaire=categorie == "ville_du_jour"))
        rendu = creer_rendu(scenes)
        rendu.encode(wav, str(destination))

    manifeste = destination.with_suffix(".manifeste.json")
    controle.ecrire_manifeste(manifeste, controle.construire_manifeste(
        destination, rendu.derniere_commande, slot_id=slot, format_video=categorie))
    resultat = controle.valider_avant_publication(
        destination, manifeste, exiger_slot=True,
        duree_min=controle.DUREE_MIN_PRIX_LOCAL if categorie == "ville_du_jour" else controle.DUREE_MIN)
    if not resultat.accepte:
        raise RuntimeError(f"{slot} : " + ", ".join(resultat.erreurs))
    ecrire_fiche(destination, id_video=slot, categorie=categorie, villes=sujet["villes"],
                  sujet=sujet["sujet"], carburant=sujet["carburant"], musique=musique,
                  voix="espeak-ng" if voix_locale else voix_utilisee, identite_visuelle=f"prix-local-v12-{ouverture}" if categorie == "ville_du_jour" else "beige-v1",
                  experience=experience)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("planning", type=Path)
    parser.add_argument("--sortie", type=Path, required=True)
    parser.add_argument("--captures-mobiles", type=Path)
    parser.add_argument("--voix-locale", action="store_true")
    parser.add_argument("--decisions", type=Path)
    parser.add_argument("--ouverture", choices=("prix", "enjeu"), default="enjeu")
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
               args.captures_mobiles, args.voix_locale, decisions, ouverture=args.ouverture)


if __name__ == "__main__":
    main()
