# Reels courts CarburantRadar

Depuis la racine du dépôt, utiliser Python 3.12, FFmpeg et FFprobe.
Installer les dépendances dans un environnement isolé. Fournir le modèle français
Piper fr_FR-siwis-medium et son fichier .onnx.json voisin, sous réserve de la licence
du modèle. Le modèle vocal est externe. La police Outfit est distribuée sous OFL.

```sh
python -m pip install -r video/requirements.txt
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

## Créneaux automatiques

Le workflow Vidéo du jour utilise quotidien.py lorsque CR_PLANNING_ACTIF vaut
true. Le chemin en ligne de commande active alors la grille de courts/programme.py.
Le mode diagnostic du workflow effectue le même rendu avec --apercu et s'arrête
avant la réservation. La publication manuelle du concours reste indépendante.
Ne jamais relancer un envoi incertain sans consulter le registre des plateformes.

La grille compte quatre prix locaux, deux évolutions, un duel, quatre listes,
deux présentations de fonctions et un exemple de détour chaque semaine.
Un comparatif sans archive exploitable de moins de trois jours est remplacé par
une ville. Lorsque les candidats locaux sont épuisés, une astuce prend le relais.
Les textes, images de contrôle et paramètres sont créés dans le dossier du rendu.
Le workflow conserve les MP4 et les références selon ses règles habituelles.

La voix fr_FR-siwis-medium est téléchargée depuis rhasspy/piper-voices et vérifiée
par SHA-256. Source de la voix : SIWIS French Speech Synthesis Database,
https://datashare.is.ed.ac.uk/handle/10283/2353 (CC BY 4.0).
Les variantes de musique et hashtag de l'ancienne identité sont écartées sur
cette grille pour ne pas attribuer aux nouveaux rendus les expériences précédentes.

Les formats ville, évolution et duel privilégient le plus grand écart disponible
parmi les candidats éligibles, avec au moins quatre stations par relevé et un
écart minimum de 0,100 €/L (5 € sur 50 L). L’évolution compare les minima
communaux à deux dates. Les stations disponibles peuvent changer entre les relevés.

Après filtrage des prix, le classement privilégie le potentiel d’audience. Les poids
initiaux du catalogue et le signal fourni pour Saint-Denis sont ajustés selon
les médianes de vues Instagram organiques à J+1 des sujets à ville unique.
Les duels utilisent la moyenne des deux scores. Le bonus lié au prix est plafonné
à 30 centimes par litre. Une ville redevient éligible après 15 jours.
