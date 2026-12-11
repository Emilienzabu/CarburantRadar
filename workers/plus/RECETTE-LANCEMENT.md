# Recette avant lancement

## Plan compact de dernière recette — 3 décembre 2026

[Inventaire, CSV officiels italiens, estimation d'écritures D1 et procédure groupée](RECETTE-DISTANTE-PLAN.md). Deux D1 et cinq KV neufs suffisent ; aucune création ni recette distante à ce stade.

## Phase 2 de migration — 3 décembre 2026

Le candidat dispose d'une interface de récupération en trois langues, d'un parcours privé de revue et de recours, de profils et alertes cloisonnés par pays, d'un import italien quotidien préparé et d'une configuration de recette distante séparée. Les résultats et limites se trouvent dans [MIGRATION-RECETTE2.md](MIGRATION-RECETTE2.md). Aucun raccordement public, aucun import réel, aucune activation commerciale.

## Mise à jour — 3 décembre 2026

La PR contient désormais un candidat de bascule intégré du proxy historique, un inventaire durable fermé par défaut, une revendication à deux preuves, le contrôle de propriété des alertes et un registre indépendant d'effacement. Les tests incluent une interruption volontaire, une reprise et un retour arrière sur des données fictives. Voir [MIGRATION-REPETITION.md](MIGRATION-REPETITION.md) pour le périmètre, les résultats, les quotas gratuits et les conditions de raccordement restantes. Aucun déploiement ni accès aux ressources distantes de migration n'est effectué dans cette intervention.

## État de la recette — 2 décembre 2026

La PR #51 reste en brouillon. La préproduction est séparée des comptes et des données réels. Le lancement commercial, les publicités récompensées réelles et les nouvelles notifications réelles ne sont pas autorisés à ce stade.

| Domaine | État | Preuve ou limite |
|---|---|---|
| Comptes et Brevo | Validé en préproduction | Inscription, activation, 5 crédits initiaux, réinitialisation, connexion et suppression testées par l'utilisateur. Connexion Gmail et enregistrement du nouveau mot de passe également confirmés dans les journaux du serveur. |
| Crédits et Plus | Validé en tests et sur les parcours manuels déjà exécutés | Crédit quotidien glissant, absence de double débit, Radar 10 minutes, analyse, trajet, codes et simulation. La publicité réelle reste hors recette. |
| Stripe | Validé partiellement | Paiements mensuel et annuel de test, activation, portail et résiliation à échéance testés manuellement. Résiliation immédiate, renouvellement, échecs et événements hors ordre couverts par les tests serveur. Livraisons réelles en mode test de résiliation immédiate et cycle accéléré de renouvellement à contrôler dans Stripe. |
| Migration et restauration | Répétition distante réussie | Quatre KV et deux D1 isolés contiennent uniquement des données fictives. Préservation des profils, échéances et métadonnées, exclusion des comptes, sessions et alertes effacés confirmée. Aucun compte historique réel importé. |
| France, Espagne et Italie | Validé pour les parcours existants testés | Suite Playwright et contrôles du bundle avec prix simulés. La préproduction Plus actuelle sert la France. Une recette intégrée du futur proxy et des fonctionnalités destinées à chaque pays reste nécessaire avant leur activation respective. |
| Contrôles de livraison | Validé | 33 tests serveur, dry-run Wrangler et CI Plus du 2 décembre réussis. [CI Plus](https://github.com/Emilienzabu/CarburantRadar/actions/runs/46974623050) |

### Authentification des e-mails de sécurité

Test manuel du message de confirmation de suppression, avec suivi des clics et des ouvertures présent dans les deux cas.

| Indicateur | Gmail | Dynadot (essais précédents) |
|---|---|---|
| SPF | PASS | PASS |
| DKIM | PASS | FAIL — Computed bodyhash is different from the expected one |
| DMARC | PASS | Non indiqué |
| Domaine de signature | carburantradar.fr | carburantradar.fr |
| Sélecteur | brevo1 | brevo1 |
| Serveur d'envoi | gx.d.sender-sib.com | gx.d.sender-sib.com |
| IP d'envoi | 77.32.148.24 | 77.32.148.24 |
| Politique DMARC | p=none | p=none (DNS public vérifié précédemment) |

Brevo (ticket 5704352) a confirmé la bonne configuration du domaine et de la clé publique brevo1, la signature après réécriture des liens et l'indisponibilité de la désactivation du suivi sur cette offre. Le résultat Gmail écarte l'idée selon laquelle le suivi ferait systématiquement échouer DKIM. Il renforce l'hypothèse d'une différence dans la réception Dynadot ou sa vérification, sans établir où ni pourquoi le corps diverge. Transmettre au support Dynadot les résultats et les identifiants techniques, sans lien de sécurité actif. Aucun changement DNS ni désactivation du suivi nécessaire pour cette étape. Ne pas interpréter p=none comme une politique de rejet. [Vérification DKIM](https://www.rfc-editor.org/rfc/rfc6376.html)

### Diagnostic de connexion Gmail

Le compte préexistant était actif et contenait une empreinte de mot de passe du format attendu. Le serveur a confirmé `password_persisted` à 22 h 47 puis `session_issued` à 23 h 03, heure de Paris, après ouverture directe de la page de connexion. Aucune trace de connexion correspondante n'a été retrouvée pour la tentative infructueuse précédente. La cause exacte de cette tentative reste inconnue. Le diagnostic ciblé a expiré le 2 décembre à 23 h 05, heure de Paris, et ne peut plus émettre de nouvelles traces. Son instrumentation est retirée de la PR pour les prochains déploiements. Le contrôle de persistance du mot de passe est conservé.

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

La recette Cloudflare a été exécutée avec succès le 1er décembre sur les ressources ci-dessous. Elles ont été créées vides puis peuplées uniquement de données fictives. Les garder séparées du Worker public et de ses liaisons. La seconde base D1 permet de vérifier un import isolé sans restaurer la base source en place.

| Type | Nom | Rôle |
|---|---|---|
| KV | `carburant-preprod-migration-users-source` | Profils et sessions fictifs |
| KV | `carburant-preprod-migration-subs-source` | Alertes fictives |
| KV | `carburant-preprod-migration-users-restore` | Restauration des profils |
| KV | `carburant-preprod-migration-subs-restore` | Restauration des alertes |
| D1 | `carburant-preprod-migration-stats-source` | Statistiques fictives |
| D1 | `carburant-preprod-migration-stats-restore` | Cible de restauration des statistiques |

Avant toute nouvelle répétition, contrôler le nom et l'identifiant de chaque ressource dans Cloudflare et utiliser des cibles vides distinctes. Les six ressources de la première répétition contiennent désormais les fixtures. Ne réutiliser aucun identifiant de `carburant_users`, `carburant_subs`, `carburant-stats` ou `carburant-italie`. Le Worker de test local ne doit pas être publié.

1. Utiliser uniquement des espaces KV et D1 isolés avec des données fictives pour la première recette Cloudflare. Bloquer les écritures concurrentes pendant la capture. Prélever un inventaire et comparer les nombres de comptes, sessions et alertes sans afficher leurs clés.
2. Créer une clé aléatoire de 32 octets et la garder dans un coffre distinct de l'archive. `sealKvBackup` chiffre avec AES-256-GCM et conserve les valeurs, métadonnées et échéances. Retenir sept jours pour la recette, puis supprimer l'archive et la clé selon le calendrier approuvé. La limite cryptographique de lecture ne supprime pas le fichier.
3. Tenir un registre des effacements séparé des stockages restaurés. Avant d'ouvrir la cible, rejouer les demandes sur D1 et sur le stockage des comptes et de Plus. La restauration KV ignore les profils et alertes marqués effacés ainsi que les sessions historiques. Elle exige deux espaces vides, neufs, dont les identifiants Cloudflare ont été vérifiés indépendamment. Le registre indépendant réserve atomiquement chacun de ces identifiants avant écriture ; une réservation n'est jamais libérée, y compris en cas d'interruption. Conserver le registre et ses réservations hors du rollback. En cas d'échec partiel, conserver les cibles isolées et recommencer uniquement sur de nouveaux espaces distincts.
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

- [x] Recette automatisée, dry-run, test de compte Gmail et vérification de restauration fictive sur Cloudflare.
- [x] DKIM, SPF et DMARC validés sur Gmail pour la confirmation de suppression.
- [ ] Poursuivre l'investigation Dynadot. Suivre les autres boîtes et les refus de livraison. Ce défaut de réception reste à documenter avant ouverture publique.
- [ ] Finaliser le raccordement au proxy historique en préproduction. Construire une répétition intégrée de bascule avec comptes vérifiés et alertes attribuées. Vérifier les données de profil et l'identifiant Plus, puis l'effacement et la reprise des écritures après restauration. Prévoir l'inscription et la vérification par adresse réelle en environnement commercial seulement après validation.
- [ ] Finaliser les protections et routes héritées (authentification des alertes, statistiques, administration, limites et données personnelles). Valider CSP, CORS, isolation et coût avec les trois versions du site. Refaire le parcours normal de connexion Gmail sans lien direct pour exclure une régression de navigation.
- [ ] Exécuter le test Stripe en mode test de résiliation immédiate, vérifier les livraisons signées dans Workbench et tester le renouvellement avec une horloge Stripe. Vérifier l'absence de coupure pendant la finalisation, le retrait après expiration ou refus de paiement, et le portail.
- [ ] Faire valider les mentions légales, la confidentialité, les conditions d'abonnement, l'entité responsable et la conformité par la personne adulte responsable de l'activité. Confirmer les durées de conservation et le traitement des données des prestataires.
- [ ] Vérifier les conditions de distribution et de paiement de l'APK Google Play avant de proposer Plus dans l'application Android. [Règles de paiement Google Play](https://support.google.com/googleplay/android-developer/answer/9858738?hl=fr)
- [ ] Vérifier que le site peut être lancé avec les annonces et les récompenses publicitaires désactivées. L’approbation AdSense peut arriver après le lancement. Avant d’activer des récompenses réelles, valider la régie, la confirmation serveur et le parcours de consentement.
- [ ] Vérifier les métriques de quotas, définir les seuils et la procédure de dégradation. Refaire la recette finale sur mobile et ordinateur. Pour une ouverture par pays, valider les routes et règles propres à chaque pays.
- [ ] Faire approuver séparément la bascule et son heure par le responsable. Garder les stockages de test isolés. Conserver une version de repli, les critères d'arrêt et les responsables identifiés. Le transfert réel, la publication et les éventuelles activations commerciales exigent une décision explicite ultérieure.


## Validation distante intégrée du 4 décembre 2026

La répétition finale du candidat (données strictement fictives) a réussi sur Cloudflare, avec verrou durable contre la réutilisation de cibles KV partielles. Voir [preuves et mesures D1](RECETTE-DISTANTE-PLAN.md#relance-du-4-décembre-2026--validation-distante-complète). 9/10 bases D1 utilisées, une place restante, 108 lignes D1 écrites au total. Ce résultat ne constitue pas une migration de production : raccordement historique et dernières recettes Stripe en mode test restent à organiser. PR en brouillon.

## Complément du 5 décembre 2026 — droits Stripe et fin de Checkout

Le test serveur utilise des événements signés avec une clé fictive et des réponses Stripe simulées. Il couvre le retrait d’un tarif Plus pendant la période payée, sa réintroduction, une résiliation dont le tarif a disparu et la livraison tardive d’une ancienne facture. Le code offert et le solde du compte conservent leur valeur. Une réponse de liste incomplète peut être réessayée.

Avant un nouveau Checkout, le serveur recherche l’abonnement sur les pages suivantes de l’historique Stripe. Si le premier groupe de lignes d’un abonnement ne contient pas le tarif Plus, le serveur consulte la suite avant de conclure à son retrait. Un curseur incohérent ou la limite de huit pages supplémentaires suspend l’opération.

Pour les nouveaux Checkout de test, la confirmation signée libère la tentative locale lorsque la session, la tentative, le client et l’abonnement correspondent au compte. Le compte peut être supprimé après résiliation effective, même si Checkout vient de se terminer. Une ancienne tentative créée avant ce changement conserve son délai de sécurité d’une heure.

La prochaine vérification dans Stripe Workbench utilise un compte fictif de préproduction et une nouvelle session. Relever le type d’événement, le code HTTP et l’état Plus avant et après résiliation immédiate, puis renvoyer une ancienne facture. Vérifier également le renouvellement et le refus avec une horloge Stripe de test.


## Décision de lancement du 9 décembre 2026

Le lancement public vise la version complète de Plus, avec les abonnements opérationnels. Les vérifications Stripe en mode test sont déclarées terminées par le responsable du projet. Les livraisons correspondantes restent à rapprocher du commit testé si une preuve est nécessaire.

Avant l’ouverture, finaliser le raccordement des comptes et alertes au proxy, préparer Stripe en production et faire valider les conditions d’abonnement. Vérifier la configuration finale sur mobile et ordinateur, y compris avec les annonces désactivées. L’approbation AdSense est la seule validation qui peut intervenir après le lancement.

### Vérification Cloudflare du candidat Stripe

Le 9 décembre 2026, un Worker temporaire protégé sur `workers.dev` a exécuté le proxy et le gestionnaire Plus du candidat. Un webhook fictif conforme au mode production a reçu HTTP 200. Un événement de l’autre mode et un corps modifié après signature ont reçu HTTP 400. L’accès sans autorisation et la mauvaise méthode ont reçu HTTP 404. Le test SQLite a confirmé la persistance de l’abonnement mensuel fictif lorsque Cloudflare compte trois écritures pour une insertion.

Cette vérification utilise une clé Stripe fictive et ne contacte pas Stripe. Elle complète la recette de migration distante du 4 décembre. Le Worker temporaire utilise un objet durable isolé. Aucune base D1 ni liaison de production n’a été ajoutée au test. L’adresse publique de recette et les aperçus ont été désactivés après vérification.

### Vérification des tarifs Stripe réels le 10 décembre 2026

Le Worker privé a lu les deux tarifs avec la clé Stripe restreinte. Stripe a confirmé des tarifs actifs et récurrents en EUR, à 99 centimes par mois et 999 centimes par an. Le contrôle utilise uniquement des requêtes GET et confirme que Checkout reste désactivé. L’accès temporaire utilisé pour la vérification a ensuite été fermé.

Le point d’entrée webhook a refusé une signature invalide après raccordement des secrets. Une livraison réellement signée par Stripe reste à vérifier dans Workbench. Aucun client, abonnement ou paiement réel n’a été créé pour ce contrôle.


### Lancement avec les achats fermés

Le responsable du projet accepte une mise en ligne avant la fin des vérifications Stripe, avec `PLUS_CHECKOUT_LIVE=0`. La confirmation Workbench d’un `price.updated` signé avec HTTP 200 a été rapportée par le responsable. La destination est revenue aux six événements d’abonnement. L’ouverture des achats et celle des annonces restent des actions séparées.

Le Worker historique `carburant-proxy` reste en service. Son déclencheur quotidien à 05 h 10 UTC réécrit le champ `historique` des abonnements KV tout en conservant leurs paramètres. La migration ignore uniquement ce champ dans l’empreinte des alertes nouvellement vérifiées. Le test confirme qu’une mise à jour des prix conserve l’attribution et qu’une modification du rayon la bloque.

Avant de remplacer le proxy, répéter le passage d’une alerte témoin sans notification en double, confirmer la réception et conserver la possibilité de revenir à la version historique. Le candidat contient le transport Web Push issu du proxy historique et un gestionnaire planifié protégé par le réglage de livraison Plus. La configuration de recette ne programme aucun envoi. Le proxy historique continue à traiter les abonnements existants jusqu’à la mise en place d’un relais vérifié.

### Contrôle de l’expéditeur Brevo de production

Le 10 décembre 2026, le Worker privé a utilisé le secret de production pour lire la liste des expéditeurs Brevo. L’API a répondu HTTP 200 et a confirmé que `contact@carburantradar.fr` est actif. L’envoi était désactivé et aucun message n’a été généré. L’accès temporaire utilisé pour le contrôle a été fermé après vérification.


### Recette d’une alerte sur un appareil

Un Worker de recette isolé vérifie la liaison `VERIFICATION_MAIL` avec une lecture de l’expéditeur Brevo. Les envois d’e-mails restent désactivés. L’essai utilise des clés VAPID neuves et un profil fictif. Il importe l’alerte en pause, la réactive avec l’abonnement Web Push de la page de recette, puis exécute deux fois le calcul avec les mêmes stations fictives. La réservation quotidienne doit autoriser un seul envoi. Le test efface l’abonnement de son stockage après le calcul.

Vérifier la réception sur le téléphone. Aucune ressource KV ou D1 de production et aucun déclencheur du proxy historique ne sont reliés à cette recette.

Résultat sur téléphone du 10 décembre 2026. L’alerte fictive a été importée en pause puis réactivée. Deux exécutions du traitement ont donné une seule réservation et un seul envoi, accepté par le service push avec HTTP 201. Le destinataire a confirmé la réception. L’abonnement a été retiré du stockage d’essai et l’adresse du Worker de recette a été fermée. Les abonnements du site public restent gérés par le proxy historique.

### Inventaire avant ouverture des comptes

Préparer le Worker de maintenance avec la commande de bascule et l’option `--freeze`, à partir de la configuration du proxy historique. Les lectures continuent, les requêtes d’écriture répondent HTTP 503 et le traitement planifié est suspendu pendant cette étape. Conserver la version historique à 100 % comme point de retour et éviter la fenêtre du déclencheur des alertes.

Après le gel des anciennes écritures et la sauvegarde finale, appeler `step()` depuis un Worker opérateur privé via une liaison de service vers le point d’entrée nommé `MigrationInventory` du candidat. Répéter jusqu’à obtenir `complete: true`. Chaque appel traite jusqu’à 20 profils et renvoie uniquement l’état d’avancement. En cas d’erreur, conserver la fermeture des inscriptions et vérifier le registre avant toute reprise.

Vérifier ensuite que `GET /release-ready` répond HTTP 200 avec `ready: true` avant de publier les pages de compte. Garder Checkout désactivé pendant ce lancement.

Pour traiter une demande de récupération, le Worker opérateur doit appeler `MigrationReviews.resolveReview` via une liaison de service privée, après examen de la preuve indépendante du titulaire. `issueClaim` exige cette décision et la référence de la preuve. Toujours transmettre le code de reprise au titulaire via un canal vérifié.

### Tableau de bord et codes offerts

Le tableau admin affiche l’activité cumulée, les appareils distincts avant le changement de suivi du 10 décembre 2026 et l’activité journalière par pays. Depuis la bascule, l’identifiant d’appareil change chaque jour. La liste des comptes est accessible avec la clé admin. Les indications de ville viennent des anciennes données disponibles et ne constituent pas une localisation vérifiée. Le suivi journalier ne rattache aucune nouvelle visite à une adresse e-mail.

La page `/admin/plus.html` permet de créer un code offert après vérification de la clé admin. Le proxy transmet la demande au Worker Plus par sa liaison privée. La création de codes est indépendante de Checkout.

### Tableau à deux onglets

Exécuter `admin-activity.sql` sur la base de statistiques avant d’ajouter `ADMIN_ACTIVITY=1` au proxy. Publier d’abord le Worker Plus privé, puis le proxy, puis les pages. Le script de suivi compte chaque ouverture de page et déduplique les appareils par jour et par version de l’application. Les anciennes données conservent leurs compteurs journaliers. Le nombre d’ouvertures est disponible pour les visites mesurées après cette mise à jour. Le total additionne les trois versions de l’application.

La liste du jour utilise l’adresse du compte vérifié par la session. Le proxy ignore les adresses déclarées par le client. Avec `ADMIN_ACTIVITY_HISTORY=1`, le traitement planifié dissocie les adresses au bout de 12 mois. La suppression du compte dissocie ses adresses et retire ses jours du classement. Appliquer le fichier `admin-activity.sql` mis à jour avant l’activation et publier l’information de confidentialité dans les trois langues. Le classement interne ajoute au plus un jour par compte, même avec plusieurs appareils ou plusieurs versions de l’application. Les visiteurs sans session apparaissent sous « Anonyme ». Le registre Plus indique la date de création et les activations identifiées à partir de cette version. Le texte complet d’un code est montré à sa création. Les anciens codes conservent leur durée, leur limite d’activation et leurs utilisations restantes.
