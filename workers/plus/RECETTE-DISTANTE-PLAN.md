# Dernière recette distante — plan gratuit et qualification italienne

État au 3 décembre 2026 : inventaire Cloudflare consulté en lecture seule ; deux fichiers publics MIMIT analysés localement ; aucune ressource distante créée, modifiée ou vidée. La PR #51 reste en brouillon. Ce plan remplace celui de neuf ressources de la phase 2.

## 1. Inventaire et plan minimal

| D1 déjà présentes | Usage connu / conservation |
| --- | --- |
| carburant-italie, carburant-stats | Production historique — ne jamais lier |
| carburantradar-ledger, carburantradar-ledger-test | Registres existants — ne jamais lier |
| carburant-preprod-migration-stats-source, carburant-preprod-migration-stats-restore | Première recette — données fictives conservées |

Le tableau de bord affiche **6/10 D1** et sept KV, dont les quatre de la première recette. Au moment de la consultation : environ 1,2 k lectures et 24 écritures D1 sur la journée UTC, stockage 4,97 MB, consommation monétaire affichée 0 $. Ce relevé ponctuel n'est pas une mesure du pic quotidien. Aucun contenu de compte, statistique ou alerte historique n'a été lu.

La nouvelle recette crée, uniquement après accord, les ressources suivantes. Préfixe commun `carburant-migration-recette2-` :

| Type | Suffixes | Rôle |
| --- | --- | --- |
| KV | users-source, subs-source | Jeux historiques synthétiques |
| KV | users-restore, subs-restore | Restauration normale isolée |
| KV | users-partial | Cible distincte pour échec injecté |
| D1 | stats-source, stats-restore | Statistiques synthétiques et cible restaurée |

**Total : 2 D1 et 5 KV supplémentaires**, soit 8/10 D1, 12 KV. Deux places D1 restent libres. Le test Italie de 33 stations utilise des tables `italy_*` distinctes dans la nouvelle base stats-restore ; le test vérifie que les statistiques restaurées ne changent pas. Le scénario d'interruption se produit avant le traitement des abonnements ; un adaptateur de test refuse toute écriture sur la cible SUBS partielle plutôt que de partager la cible normale. Le Worker dédié est `carburant-migration-recette2`, avec six classes Durable Objects SQLite de test : le Worker HTTP contrôle les accès puis délègue la recette au verrou durable, sans consommer inutilement les 10 ms de CPU du Worker gratuit. Aucun cron, domaine, route publique ou secret commercial n'est nécessaire.

Le programme `prepare-remote-rehearsal.mjs --plan <baseline.json>` vérifie le nombre de places restantes et donne les noms. La configuration finale exige un manifeste local avec le relevé de tous les identifiants D1 et KV avant création et la correspondance officielle des sept nouvelles ressources. Elle refuse les doublons, tous les IDs de l'inventaire, les six IDs précédemment utilisés et les noms/hôtes non dédiés. Elle ne crée ou ne déploie rien elle-même.

## 2. CSV officiels — qualification locale

Sources : [MIMIT, dataset officiel](https://www.mimit.gov.it/it/open-data/elenco-dataset/carburanti-prezzi-praticati-e-anagrafica-degli-impianti) ; [métadonnées 2026](https://www.mimit.gov.it/images/stories/documenti/Metadati_prezzi_carburanti_20260128.pdf). Les deux fichiers obtenus le 3 décembre portaient l'extraction du 2 décembre 2026.

| Fichier | Octets | Lignes de données, hors 2 en-têtes |
| --- | ---: | ---: |
| anagrafica_impianti_attivi.csv | 3 581 078 | 23 995 |
| prezzo_alle_8.csv | 3 943 086 | 92 848 |
| Total | 7 524 164 | 116 843 |

UTF-8, séparateur pipe, ligne d'extraction ISO AAAA-MM-JJ et en-tête de colonnes. Le MIMIT publie les prix de 8 h de la veille ; ne pas confondre date de publication/extraction et date UTC du budget. Le champ individuel dtComu reste distinct. Le parseur de la phase 2 supposait une autre date : il a été corrigé. Le format contient aussi des guillemets littéraux et des séparateurs surnuméraires ; le nouveau parseur préserve les colonnes valides, accepte les champs cités non ambigus et ignore les lignes non interprétables, sans inventer leurs coordonnées.

| Résultat | Nombre |
| --- | ---: |
| Stations mal formées (séparateurs ambigus) | 116 |
| Coordonnées invalides | 4 |
| Stations à coordonnées valides | 23 875 |
| Stations avec au moins un prix compatible | **21 503** |
| Lignes de prix retenues | 73 977 |
| Prix d'autres carburants hors périmètre | 18 420 |
| Prix sans station exploitable | 451 |
| Lignes de prix mal formées / invalides | 0 |

Couverture 89,61 % de l'annuaire entier (90,06 % des stations géographiquement valides). Priorité au self-service ; les prix de méthane sont en €/kg, les autres unités usuelles en €/L. Aucun fichier brut n'est ajouté au dépôt. Les deux empreintes SHA-256 sont conservées dans le rapport local de l'opération : dcae04d9ca7e4e34825eb95d31036cf3d28ed387eec1bfadde9f646578af0cf8 et 544ec32a5af7ac4b9a62024501bd3c93c05922e8125741d91569a78fd8eaf02c.

## 3. Coût estimé et import mesuré

Le script `audit-italy-local.mjs <stations.csv> <prix.csv> <date extraction ISO>` appelle le véritable parseur et la logique d'import dans SQLite **en mémoire**, aucun accès à D1. Trois imports complets simulés : ouverture des deux emplacements et réutilisation du premier. Analyse locale 120 ms ; écritures 241, 231 et 221 ms hors réseau (pas une mesure de latence Cloudflare).

| Mesure par import | Valeur |
| --- | ---: |
| Stations écrites | 21 503 |
| Lots de 32 maximum | 672 |
| Lignes de contrôle mesurées localement | 1 346 |
| Écritures d'index secondaire estimées | 21 503 |
| Écritures D1 attendues, index compris | **44 352** |
| Réservation conservatrice (3 par station + 4 par lot + 12) | **67 209** |
| Plafond interne | 75 000 |
| Stockage SQLite 1 / 2 emplacements | 4 702 208 / 9 322 496 octets |
| Index géographique secondaire, deux emplacements | 1 413 120 octets |

L'index géographique est effectivement utilisé par SQLite. Exemple Rome, rayon 5 km : 678 lignes dans la bande de latitude, 310 candidates après filtre longitude ; la distance exacte est calculée ensuite. Les lectures D1 facturées dépendent du plan réel. L'ancien schéma avec sa clé primaire et ses deux index secondaires pourrait nécessiter environ quatre écritures par station insérée (86 012 sur la même population) avant autres opérations. Ce n'est pas une mesure de sa consommation réelle.

[Limites D1](https://developers.cloudflare.com/d1/platform/limits/) et [tarification](https://developers.cloudflare.com/d1/platform/pricing/) : compte gratuit, 10 bases, 500 MB par base, 5 GB au total, 5 millions de lignes lues et **100 000 lignes écrites** par jour UTC au niveau du compte, index compris. Un lot D1 groupé réduit les appels mais pas les lignes écrites. Les lots sont bornés, les mesures manquantes ou anormalement hautes interrompent le candidat. Aucun import national ne doit être lancé tant que le mécanisme historique peut écrire dans le même budget quotidien. Plafond local prudent ≠ quota global garanti. Avant activation future, relever les consommations de plusieurs journées et réserver la place pour les autres services ; si volume excessif, arrêter sans publication et garder le dernier snapshot valide.

## 4. Scénario exact — recette distante fictive

Préconditions : CI verte, compte gratuit, inventaire D1/KV actualisé, sept ressources neuves nom/ID contrôlés deux fois, aucune liaison existante autorisée. Les ressources doivent être vides avant le premier essai. Le Worker n'expose qu'une route POST protégée par le condensat d'un secret aléatoire et vérifie l'hôte exact et le mode fictif. Un verrou Durable Object rend l'essai non réexécutable, même après interruption.

1. Déployer le seul Worker isolé par configuration dédiée, sans cron, emails réels, Stripe, AdSense ni notification. N'utiliser que des valeurs de test et des noms en `example.invalid`.
2. Vérifier GET, POST sans authentification, et hôte incorrect : 404, aucune mutation. Vérifier que l'observabilité est désactivée et qu'aucun identifiant de production n'est lié.
3. Exécuter une fois la route autorisée. Le runtime vérifie que les KV et D1 de test sont vierges, construit la sauvegarde et les profils historiques, et vérifie l'isolation.
4. Restaurer avec erreur simulée au deuxième utilisateur, vérifier la quarantaine de la restauration partielle ; vérifier la restauration valide, le registre d'effacement indépendant, l'exclusion comptes/sessions/alertes supprimés, la révocation des anciennes sessions et la réconciliation D1.
5. Tester le parcours de récupération avec preuve attestée fictive, claim lié au profil, nouveau mot de passe, l'alerte vérifiée importée **en pause** et les crédits préservés. Les alertes sans preuve ne sont pas rattachées.
6. Importer uniquement **33 stations synthétiques** ; tester la garde d'import simultané, publication complète, fraîcheur et date. Contrôler que stats-restore n'a subi aucune modification de ses statistiques. Rapporter le nombre déclaré d'écritures des lots ; ne pas lancer les CSV nationaux réels.
7. Vérifier la réponse agrégée : isolated, partialQuarantined, accountMigrated, alertVerifiedPaused, sessionsRevoked, d1Reconciled, creditsPreserved, italyPublished, italyGuarded, italyStatsIsolated tous vrais ; erasedRestored faux ; compteur de lignes écrites des lots dans la plage attendue du jeu synthétique. Deuxième POST authentifié : 409.
8. Conserver la preuve agrégée et les ressources de test, révoquer l'accès temporaire. Pas de nouvelle tentative sur des ressources peuplées, aucun vidage automatique. Si échec, conserver la quarantaine et déterminer si un nouvel espace de test est possible sans dépasser le forfait.

Ce test vérifie l'intégration réelle Cloudflare sur des fixtures ; le parcours d'affichage multi-pays et mobile est couvert séparément par la CI Playwright. Il n'est pas une autorisation de migration réelle ou d'activation commerciale.

## 5. Procédure groupée — une seule intervention Cloudflare

Au moment de la recette, une personne habilitée confirme l'accord pour créer ces seules sept ressources et ce Worker. Vérifier d'abord que le quota et l'inventaire n'ont pas changé ; ne pas créer en cas de capacité insuffisante. Préférer un accès temporaire et de portée minimale ; les opérations de création de KV et D1 nécessitent leurs autorisations d'écriture au niveau du compte, éventuellement plus larges que les seules futures ressources (ne pas réutiliser un accès large permanent). Le Worker de test nécessite son autorisation d'édition et de configuration. Vérifier aussi les quotas des classes Durable Objects (100 gratuites, six nouvelles), Workers (100 gratuits), KV (1 000 écritures, 1 000 suppressions, 1 000 listes et 100 000 lectures par jour) et SQLite des Durable Objects. Voir [KV](https://developers.cloudflare.com/kv/platform/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/limits/) et [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/). Le petit scénario fictif reste très inférieur à ces seuils si le compte possède une marge suffisante avant la recette. [API D1](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/create/), [API KV](https://developers.cloudflare.com/api/python/resources/kv/subresources/namespaces/methods/create/), [API Worker](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/).

Créer les sept ressources en une opération préparée, enregistrer le manifeste vérifié hors dépôt, générer le fichier de configuration, effectuer le dry-run puis contrôler la liste exacte des liaisons. Générer trois secrets distincts de 32 octets aléatoires (hexadécimaux) pour le registre, le registre de crédits et les accès uniques. Stocker uniquement le condensat SHA-256 du dernier secret textuel dans MIGRATION_REHEARSAL_SHA256, et les deux autres dans MIGRATION_REGISTRY_SECRET et PLUS_ADMIN_TOKEN. Saisir les secrets spécifiques au test sans jamais les transmettre dans le chat ni les écrire dans le dépôt. Exécuter la recette une fois, enregistrer seulement le résultat agrégé et vérifier la consommation. Révoquer l'autorisation temporaire à la fin. Aucune intervention DNS, aucun changement de production, aucun service payant.

Décisions réellement restantes : autorisation de cette recette isolée ; conduite à tenir si la capacité gratuite évolue ; validation ultérieure des preuves historiques et de la procédure de récupération par une personne habilitée avant toute donnée réelle. Un import national distant ne fait pas partie de cette recette. Les derniers essais Stripe sont une étape séparée, exclusivement en mode test.



### Résultat de l'intervention du 3 décembre 2026 — deuxième recette distante

- Inventaire : 8/10 D1, 12 KV, 6 Workers, 9 classes Durable Objects ; les sept ressources du deuxième exercice étaient distinctes, vérifiées vides avant l'exécution. Les six ressources du premier exercice et la production n'ont pas été modifiées.
- Liaisons strictement conformes, aucun cron, aucun domaine personnalisé. Télémétrie désactivée, confirmée indépendamment dans le tableau de bord après que l'API a omis les réglages. Les trois refus de sécurité ont donné les réponses JSON 404 attendues. Une seule exécution authentifiée a atteint le code de recette.
- **Recette distante interrompue (HTTP 409, `partial quarantine`).** Le KV partiel contient deux profils fictifs au lieu d'un : une seconde restauration a pu passer un contrôle de vacuité reposant sur une liste KV périmée. La cohérence éventuelle de KV est documentée par [Cloudflare](https://developers.cloudflare.com/kv/concepts/how-kv-works/). L'adresse de test a été désactivée et les ressources peuplées sont conservées en quarantaine, sans relance ni effacement.
- Correctif : réservation atomique et irréversible des deux identifiants physiques de destination dans le registre SQLite indépendant avant toute écriture KV ; ce registre n'est jamais restauré avec les données. Tests de liste périmée, concurrence, identité de destination partagée et persistance après reconstruction du registre. Vérification locale de la recette compacte : HTTP 200, contrôle de rejeu HTTP 409, migration/restauration/effacement/crédits/Italie synthétique réussis, 68 écritures mesurées par l'import italien local. Cette mesure n'est **pas** une mesure distante de l'import.
- La validation distante de bout en bout demeure bloquée : une nouvelle exécution nécessite des cibles de test fraîches, sans réutiliser les ressources peuplées. Aucune migration réelle, aucun import italien national, aucune opération Stripe réelle. Le jeton temporaire doit être révoqué après l'intervention.


## Relance du 4 décembre 2026 — validation distante complète

Le correctif de réservation durable (commit `fa0dae947e257aff8cd380451760d770eba59999`) a été vérifié sur Cloudflare, dans le Worker indépendant `carburant-migration-recette3`. Un contrôle supplémentaire injecte volontairement une liste KV faussement vide et exige que la seconde restauration soit bloquée **avant toute nouvelle lecture de la liste ou écriture**. Le test utilise les ID physiques vérifiés des cibles réelles de recette, jamais les stockages historiques.

### Isolation et ressources

L'ancien Worker est demeuré fermé, sans cron. Les espaces recette2 users-source (3 clés), subs-source (2 clés), users-partial (2 clés) et D1 stats-source (1 table) sont conservés sans modification. Les destinations recette2 users-restore, subs-restore et stats-restore, confirmées vides par API et métriques, ont été réutilisées. Seulement trois KV et une D1 source neufs ont été créés (préfixe recette3). Inventaire : 9/10 D1, 15 KV, 7 Workers, 15 classes SQLite Durable Objects. Aucun effacement de stockage antérieur ni opération de production.

### Preuves

- HTTP 200, tous les contrôles réussis : isolation, quarantaine, migration des deux profils fictifs, alerte vérifiée en pause, retrait de l'identité effacée, sessions révoquées, réconciliation D1, 5 crédits préservés, 33 stations italiennes publiées, import protégé et tables statistiques isolées.
- Refus sans secret, mauvaise méthode et mauvaise route : 404 ; rejeu authentifié : 409. Vérification indépendante des cinq listes KV : une clé attendue dans chacune, exactement une écriture partielle persistante, aucune ancienne session ni donnée effacée dans la restauration réussie. L'ancien et le nouveau Worker sont fermés, sans activation commerciale.
- L'import italien a signalé 68 écritures de lots D1. Après propagation des statistiques, le tableau de bord a confirmé 8 lignes écrites dans la D1 source et 100 dans la D1 restauration (135 lignes lues au total sur 24 h), soit 108 lignes écrites, 0,108 % du quota D1 quotidien gratuit de 100 000 pour l'exercice. Les 68 ne sont pas à ajouter aux 100. Ce n'est pas une qualification distante de l'import national.
- Les résultats concernent exclusivement les fixtures. La procédure de production reste soumise à revue humaine, à l'inventaire et à la sauvegarde réels autorisés, ainsi qu'à la validation des preuves historiques. Ne jamais réutiliser les cibles désormais remplies. Révoquer le jeton temporaire de compte après la recette.

La recette distante intégrée est validée. Les derniers essais Stripe restent séparés et exclusivement en mode test.
