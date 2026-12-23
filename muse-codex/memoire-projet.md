# Reprendre CarburantRadar

État de référence du 23 décembre 2026. Vérifier la branche principale avant de modifier le projet. Un choix de conception décrit ici ne garantit pas sa présence dans toutes les versions.

## Objectifs et priorités

1. Aider à choisir une station en fonction du coût du plein, du trajet et du temps. Garder le résultat compréhensible au premier regard sur mobile.
2. Préserver la cohérence France, Espagne et Italie. Contrôler chaque pays après une évolution française, notamment les libellés, les prix et les véhicules liés au compte.
3. Faire découvrir une fonctionnalité utile par vidéo. Préserver les deux créneaux quotidiens sans doublon et mesurer la rétention avant de changer de format.
4. Privilégier les solutions sans abonnement obligatoire et sans frais automatiques. Aucun historique de conversation n’est requis pour lire ces fichiers.

## Où vérifier

- Interface dans les dossiers france, espagne et italie. Commencer par france/radar.js et les équivalents des autres pays. Voir [règles de design](regles-design.md).
- Génération et sélection dans video/courts/programme.py, video/courts/scenarios.py et video/planning_editorial.py. Les pilotes de video/pilotes_beige.py peuvent rester des aperçus.
- Planification dans .github/workflows/video-du-jour.yml et video/quotidien.py. Envoi dans video/generate_video.py, reçus dans video/metadonnees_video.py. Voir [vidéos](ameliorations-videos.md).
- Muse analyse les Reels. La boîte pour-codex.md recueille ses propositions. Les réponses publiques vont dans pour-muse.md. Consulter [la procédure de reprise](transition.md) avant de changer de système.

## Décisions et limites

Une observation, une proposition, un changement de code et une publication confirmée sont quatre états distincts. Tenir à jour [le journal des essais](historique-tests.md) avec date, hypothèse, preuves et résultat. En cas de conflit, vérifier le code et demander une décision avant tout changement sensible. Garder hors du dépôt public les données personnelles, statistiques non autorisées, accès et décisions commerciales privées.
