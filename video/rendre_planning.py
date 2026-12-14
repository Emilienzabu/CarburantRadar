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

    def frame(self, t):
        img = self.fond.copy()
        d = ImageDraw.Draw(img)
        scene = next((s for s in reversed(self.scenes) if s["start"] <= t), self.scenes[0])
        adresse = scene["id"] == "adresse"

        d.rounded_rectangle((76, 222, 113, 231), radius=4, fill=self.ORANGE)
        self.texte(d, 132, 204, "CarburantRadar", 39, self.BLANC)
        self.bloc_ajuste(d, self.fiche["commune"], 76, 338, 106, 795, 2, self.BLANC)

        d.rounded_rectangle((76, 615, 878, 1055), radius=36, fill=self.PANNEAU, outline="#534032", width=3)
        self.texte(d, 120, 668, CARBURANTS[self.carburant][0], 51, self.BLANC)
        taille_prix = 182
        while self.fonts.get("bold", taille_prix).getlength(self.prix) > 603:
            taille_prix -= 4
        self.texte(d, 111, 937 - taille_prix, self.prix, taille_prix, self.ORANGE)
        largeur_prix = round(self.fonts.get("bold", taille_prix).getlength(self.prix))
        self.texte(d, 133 + largeur_prix, 870, "€/L", 57, self.ORANGE)
        self.texte(d, 121, 969, f"Minimum sur {self.fiche['stations']} stations", 41, self.GRIS_CLAIR)

        if adresse:
            self.texte(d, 76, 1104, "Où faire le plein ?", 42, self.ORANGE)
            self.bloc_ajuste(d, self.fiche["adresse"], 76, 1167, 62, 800, 3, self.BLANC)
        else:
            self.texte(d, 76, 1117, f"Prix signalé le {self.jour}", 42, self.GRIS_CLAIR)
        self.texte(d, 76, 1455, "Compare près de chez toi", 48, self.BLANC)
        self.texte(d, 76, 1520, "carburantradar.fr · lien en bio", 38, self.ORANGE)
        d.rounded_rectangle((76, 1595, 878, 1603), radius=4, fill="#554139")
        avance = round(802 * min(1, max(0, t / self.total)))
        if avance:
            d.rounded_rectangle((76, 1595, 76 + avance, 1603), radius=4, fill=self.ORANGE)
        return img


def specifier(sujet, captures):
    categorie = sujet["categorie"]
    fiche = sujet["donnees"]
    if categorie == "ville_du_jour":
        _, voix = CARBURANTS[sujet["carburant"]]
        prix = f"{fiche['prix_litre']:.3f}".rstrip("0").replace(".", ",").rstrip(",")
        defs = [{"id": "prix_ville", "min": 3.8,
                 "texte": f"{voix} à {prix} euros le litre, à {fiche['commune']}."},
                {"id": "adresse", "min": 8.7,
                 "texte": f"{fiche['adresse'].split(',')[0]}. Compare près de chez toi sur CarburantRadar."}]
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
        audio.ecrire_wav(wav, audio.mixer(scenes, clips, seed=musique))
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
                  voix="espeak-ng" if voix_locale else voix_utilisee, identite_visuelle="prix-local-v2" if categorie == "ville_du_jour" else "beige-v1",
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
