# Recette avant lancement

## Constat sur le proxy historique

Le bundle Cloudflare fourni utilise `USERS` pour les profils et les sessions, `SUBS` pour les alertes, `DB_STATS` pour l'activité et `DB_ITALIE` pour les prix italiens. L'adaptateur de répétition conserve les trois routes de prix du bundle et dirige les routes de compte vers le stockage sécurisé. Il laisse les anciennes écritures et le déclencheur planifié hors de la répétition. Le bundle fourni reste hors du dépôt.

| Point | État et décision |
|---|---|
| Inscriptions et sessions historiques | L'adresse n'était pas vérifiée, la vérification d'unicité reposait sur KV et les sessions duraient 180 jours. Basculer les routes de compte ensemble. Vérifier la maîtrise de la boîte et de l'ancien compte avant import, préserver la date de création, réinitialiser le mot de passe et révoquer tous les anciens jetons. Traiter les collisions manuellement. |
| Compte et Plus | L'identité et la date de création viennent du serveur. L'identifiant Plus, les soldes et les droits ne viennent pas du client. Vérifier le transfert du compte témoin avec historique, puis rejouer les essais de crédit quotidien, récompense et débit simultané. |
| Alertes | Les alertes KV historiques ne portent pas l'identité du compte. Préserver la possibilité de les réassocier après preuve, par exemple via un identifiant d'alerte détenu et vérifié. Écarter les rattachements ambigus. Vérifier l'authentification des futures routes d'écriture et limiter les destinations push aux fournisseurs attendus. |
| Statistiques et administration | Le code historique accepte un e-mail fourni par le client et peut enregistrer une ville. Retirer cette collecte ou dériver l'identité d'une session vérifiée avant tout rapprochement. Revoir la nécessité des accès d'administration nominatifs. |
| Journaux | Les refus Brevo utilisent des catégories fixes et le statut HTTP. Contrôler aussi les journaux Cloudflare, Brevo et Stripe pour limiter les adresses, lieux, identifiants de session et liens de récupération. Ne publier que les résultats agrégés de recette. |

## Sauvegarde, effacement et restauration

La recette locale utilise `test/wrangler.migration.jsonc` et crée quatre espaces KV et deux bases D1 émulés. Les identifiants factices ne désignent aucune ressource distante. Ce fichier est réservé à `wrangler dev --local`.

Pour la recette Cloudflare, créer les ressources vides ci-dessous. Les garder séparées du Worker public et de ses liaisons. Une seconde base D1 vide permet de vérifier un import isolé sans restaurer la base source en place.

| Type | Nom | Rôle |
|---|---|---|
| KV | `carburant-preprod-migration-users-source` | Profils et sessions fictifs |
| KV | `carburant-preprod-migration-subs-source` | Alertes fictives |
| KV | `carburant-preprod-migration-users-restore` | Restauration des profils |
| KV | `carburant-preprod-migration-subs-restore` | Restauration des alertes |
| D1 | `carburant-preprod-migration-stats-source` | Statistiques fictives |
| D1 | `carburant-preprod-migration-stats-restore` | Cible de restauration des statistiques |

Avant le test distant, contrôler le nom et l'identifiant de chaque ressource dans Cloudflare et vérifier que les cibles sont vides. Ne réutiliser aucun identifiant de `carburant_users`, `carburant_subs`, `carburant-stats` ou `carburant-italie`. Le Worker de test local ne doit pas être publié.

1. Utiliser uniquement des espaces KV et D1 isolés avec des données fictives pour la première recette Cloudflare. Bloquer les écritures concurrentes pendant la capture. Prélever un inventaire et comparer les nombres de comptes, sessions et alertes sans afficher leurs clés.
2. Créer une clé aléatoire de 32 octets et la garder dans un coffre distinct de l'archive. `sealKvBackup` chiffre avec AES-256-GCM et conserve les valeurs, métadonnées et échéances. Retenir sept jours pour la recette, puis supprimer l'archive et la clé selon le calendrier approuvé. La limite cryptographique de lecture ne supprime pas le fichier.
3. Tenir un registre des effacements séparé des stockages restaurés. Avant d'ouvrir la cible, rejouer les demandes sur D1 et sur le stockage des comptes et de Plus. La restauration KV ignore les profils et alertes marqués effacés ainsi que les sessions historiques. Elle exige deux espaces vides. En cas d'échec partiel, conserver la cible isolée et recommencer sur des espaces vides.
4. Vérifier que les comptes supprimés, leurs sessions et les alertes attribuées ne reviennent pas. Vérifier qu'un compte témoin conserve ses préférences, ses crédits et ses droits. Garder les alertes ambiguës hors du service jusqu'à résolution. Documenter séparément les pièces à conserver et la purge des traces de Brevo.
5. Pour revenir en arrière, couper le trafic vers la version en échec. Conserver les écritures acceptées depuis la bascule pour les réconcilier avant de rouvrir le service. Restaurer dans des ressources isolées, rejouer les effacements, vérifier les compteurs puis remettre en service la dernière version validée avec les sessions anciennes révoquées. La restauration D1 en place écrase la base ciblée. Ne jamais l'exécuter sur la base de production pendant une répétition.

[KV Cloudflare](https://developers.cloudflare.com/kv/api/list-keys/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) · [Restauration SQLite Cloudflare](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)

## Quotas gratuits et vérifications

- Workers. 100 000 requêtes par jour, 10 ms de CPU et 50 sous-requêtes par invocation. Le parcours de connexion, le volume de géocodage et les tâches planifiées demandent des mesures séparées. [Limites Workers](https://developers.cloudflare.com/workers/platform/limits/)
- KV. 100 000 clés lues et 1 000 écritures, suppressions et opérations de liste par jour pour chaque catégorie d'opération. Un lot de 83 clés demande environ 83 lectures et deux listes à la taille actuelle. Garder les inventaires complets hors des requêtes utilisateurs. [Tarifs KV](https://developers.cloudflare.com/kv/platform/pricing/)
- D1. 5 millions de lignes lues et 100 000 écrites par jour, 5 Go au total. Surveiller en priorité l'import italien et les scans des statistiques, puis mesurer avant d'ajouter un index. [Tarifs D1](https://developers.cloudflare.com/d1/platform/pricing/)
- Durable Objects. 100 000 requêtes et 13 000 Go-secondes par jour, avec plafonds SQLite distincts. Un appel Plus peut traverser plusieurs objets et les écritures d'index sont comptées. Mesurer les appels et lignes écrites par opération, puis fixer un seuil d'alerte. Observability reste au réglage actuel vu la consommation déclarée. [Tarifs Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## Brouillon des mentions et conditions de lancement

- Mentions légales. Ajouter l'identité et les coordonnées publiques de l'éditeur, le directeur de la publication lorsque requis, les informations d'immatriculation et de TVA applicables, et l'identité et les coordonnées exactes des hébergeurs. Renseigner les champs après validation des informations. [Mentions obligatoires](https://entreprendre.service-public.gouv.fr/vosdroits/F37351)
- Confidentialité. Décrire le traitement des comptes, sessions, favoris, préférences, véhicules, noms personnalisés, localisation et alertes, crédits, facturation et e-mails. Pour chaque finalité, indiquer la base légale validée, les destinataires, les éventuels transferts, la durée ou ses critères, les droits et leur point de contact. Expliquer l'effacement, les sauvegardes temporaires et la conservation des pièces comptables. Prévoir un résumé au formulaire d'inscription et un lien accessible depuis l'application. [Information des personnes](https://www.cnil.fr/fr/conformite-rgpd-information-des-personnes-et-transparence)
- Abonnements. Confirmer l'entité qui facture, les prix et les taxes, les conditions, le renouvellement, le droit de rétractation applicable, le parcours de résiliation, la médiation et la conservation des documents. Vérifier les règles applicables si l'offre est ouverte à l'Espagne et à l'Italie. [Commerce en ligne](https://entreprendre.service-public.gouv.fr/vosdroits/F23455) · [Conservation des documents](https://entreprendre.service-public.gouv.fr/vosdroits/F10029)
- Publicités. Attendre la décision AdSense. Identifier les tags, le recueil du consentement lorsque requis et les règles de la régie avant activation. Vérifier la confirmation serveur avant toute récompense réelle.

## Feu vert de lancement

- Recette automatisée, dry-run, puis recette des prix en France, Espagne et Italie avec les stockages isolés. Recette des comptes, alertes, crédits, trajet, analyse, renouvellement et résiliation sur mobile et ordinateur.
- Vérifier l'effacement sur les copies historiques et après restauration. Vérifier que les écritures depuis la bascule sont récupérables et que le retour en arrière a été répété.
- Valider DKIM sur le message de suppression, les documents et contacts juridiques, puis les métriques et quotas. Valider séparément chaque activation commerciale et de notification.
- Faire approuver la bascule et son heure. Garder les fonctionnalités de test isolées. Conserver une version de repli, les critères d'arrêt et un responsable identifié.
