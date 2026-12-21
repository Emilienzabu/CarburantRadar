# Reels courts CarburantRadar

Depuis la racine du dépôt, utiliser Python 3.12, FFmpeg et FFprobe.
Installer les dépendances dans un environnement isolé. Fournir le modèle français
Piper fr_FR-siwis-medium et son fichier .onnx.json voisin, sous réserve de la licence
du modèle. Le modèle vocal est externe. La police Outfit est distribuée sous OFL.

```sh
python -m pip install -r video/courts/requirements.txt
python video/reel_court.py ville --ville reims --carburant gazole --modele "$MODELE" --sortie /tmp/reel-reims
python video/reel_court.py astuce --variante 1 --modele "$MODELE" --sortie /tmp/reel-detour
python video/reel_court.py concours --modele "$MODELE" --sortie /tmp/reel-concours
(cd video && python -m unittest courts.test_courts)
```

Chaque sortie doit être nouvelle. Le dossier contient le MP4, la couverture, la planche de contrôle,
la légende, les paramètres de génération et le manifeste technique. Les durées admises
sont de 7 à 13 secondes pour les villes et de 7 à 15 secondes pour les autres modèles courts.
Le contrôle par défaut des anciennes vidéos conserve son seuil de 12 secondes.

Le format ville utilise le flux France du planificateur et son seuil de fraîcheur.
Le calcul sur 50 L compare les extrêmes des stations retenues, hors trajet.
Carburants disponibles pour ce format : gazole, e10, sp95.
Les variantes de l’astuce changent la demande de partage du même exemple.
Le concours exige un statut ouvert avec clôture à minuit à Paris. Le dernier jour
inclus est calculé localement. Vérifier de nouveau les conditions avant diffusion.

Ces commandes ne réservent aucun créneau et ne publient rien.
