# Catalogue des animations CarburantRadar

Les fonctions de `video/animations.py` dessinent sur un calque RGBA transparent. Le montage décide du fond, des captures, des textes et de la composition. Les positions et dimensions sont exprimées en pixels dans une vidéo verticale de 1080 × 1920. La fonction `progression` transforme un temps, un début et une durée en progression de 0 à 1.

| Animation | Paramètres | Exemple |
| --- | --- | --- |
| `tracer` | Points, couleur, largeur et progression | Trajet direct ou passage par une station |
| `epingle` | Position, taille et progression | Indiquer la station sur la carte |
| `tap` | Position et progression | Indiquer où appuyer dans une capture |
| `surligner` | Rectangle et progression | Mettre en évidence un prix ou un bouton |
| `zone` | Centre, rayon et progression | Illustrer une zone de recherche |
| `reveler` | Position, texte, police, couleur et progression | Faire apparaître un écart ou un résultat |

## Générer les pilotes

Avec les dépendances vidéo et FFmpeg installés, générer d'abord les captures via `video/capture_vitrine.py`, puis appeler le rendu depuis la racine du dépôt.

```sh
python video/pilotes_beige.py detour --captures-mobiles video/sortie/captures --sortie video/sortie/pilote-detour.mp4
python video/pilotes_beige.py quantite --captures-mobiles video/sortie/captures --sortie video/sortie/pilote-quantite.mp4
python video/pilotes_beige.py analyse --captures-mobiles video/sortie/captures --sortie video/sortie/pilote-analyse.mp4
python video/pilotes_beige.py carte --captures-mobiles video/sortie/captures --sortie video/sortie/pilote-carte.mp4
```

La commande utilise Remy par défaut. L'option `--voix-locale` sert aux essais avec eSpeak NG. Le pilote Radar illustre le changement de classement entre 10 L et 40 L, trajet inclus. Le pilote Analyse isole le choix de la période et le graphique de prix. Le pilote Carte met en évidence l'onglet puis les prix des stations. Le tracé illustratif du détour précède un résultat capturé dans l'application.

Un workflow GitHub Actions peut appeler ces mêmes commandes après sa propre étape de capture. Le rendu crée uniquement un fichier MP4 local.

Pour un aperçu « avant / maintenant » avec l'historique conservé dans ce
dépôt, par exemple :

```sh
python video/comparatifs_beige.py --gauche abbeville 2026-11-20 --droite abbeville 2026-11-21 --carburant e10 --sortie video/sortie/abbeville.mp4
```

Pour « ville contre ville », fournir deux villes au même jour. Les deux
formats exigent des relevés communaux comparables. Les dates disponibles
évoluent avec la rétention de l'historique.
