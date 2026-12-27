# CarburantRadar Plus

Ce service gère les crédits, les codes offerts et les abonnements Stripe. Le compte et la session restent vérifiés par `carburant-proxy`.

- Le solde démarre à cinq crédits sur chaque compte. La première récupération d’un crédit gratuit est possible immédiatement. Chaque récupération suivante est disponible 24 heures après la précédente. Les crédits réclamés s’accumulent.
- Les codes offrent six mois, douze mois ou un accès à vie. Une durée offerte prolonge un accès temporaire en cours. Les codes peuvent avoir une échéance et un quota global. Chaque compte peut utiliser un code une seule fois.
- L’identifiant transmis au service Plus est dérivé de l’identité et de la date de création vérifiées par le service de compte. Les codes sont conservés sous forme d’empreintes.

## Raccordement à carburant-proxy

La configuration Wrangler de ce dossier déclare un Worker privé appelé `carburant-plus`. Dans le projet source de `carburant-proxy`, ajouter une liaison de service `PLUS` vers ce Worker. Copier `src/proxy.mjs` près du fichier d’entrée et importer `forwardPlus`. Dans le gestionnaire HTTP, déclarer cette route après le traitement d’`OPTIONS` et avant la réponse de fin.

```js
if (path.startsWith('/plus/')) {
  return forwardPlus(request, env, headers, utilisateurDepuisJeton, adminAutorise);
}
```

Le secret `PLUS_ADMIN_TOKEN` est à générer et à installer dans les deux Workers. La page `/admin/plus.html` permet de créer un code avec la clé d’administration existante. Cette opération reçoit `{months: 1 | 6 | 12 | null, maxUses: nombre, deadline?: millisecondes UTC}` sur `POST /plus/issue` avec l’en-tête `X-Admin-Key`. La réponse contient le code en clair à transmettre au bénéficiaire. Les valeurs des secrets restent dans Cloudflare.

Les autres opérations `POST /plus/status`, `/plus/claim`, `/plus/preview` et `/plus/redeem` utilisent le jeton du compte CarburantRadar. Les deux dernières reçoivent `{code}`. L’identité et la date de création sont lues côté serveur.

## Préproduction Stripe et publicités

La configuration `wrangler.preprod.jsonc` crée un Worker et des espaces de stockage séparés. Elle contient les deux identifiants de tarifs de test. La page France, son manifeste et son service worker sont copiés avec le proxy de même origine. Le script de préparation retire les appels publicitaires et de mesure d’audience. Les comptes de test utilisent une adresse de la forme `mensuel@carburantradar.invalid` et un mot de passe réservé à la préproduction.

```sh
node workers/plus/prepare-preprod.mjs
npx --yes wrangler@4 deploy --dry-run --config workers/plus/wrangler.preprod.jsonc
npx --yes wrangler@4 deploy --config workers/plus/wrangler.preprod.jsonc
```

Le nom du Worker est `carburant-plus-preprod`. Avec le sous-domaine Workers actuel du projet, le site prévu est [CarburantRadar Plus de test](https://carburant-plus-preprod.emilienzabukovec09.workers.dev/france/) et le webhook est `https://carburant-plus-preprod.emilienzabukovec09.workers.dev/plus/stripe/webhook`. Valider l’URL affichée par Cloudflare après déploiement avant de l’enregistrer dans Stripe. Les Workers et les Durable Objects SQLite sont compatibles avec le forfait gratuit dans la limite de ses quotas. [Limites Workers](https://developers.cloudflare.com/workers/platform/limits/) · [Tarifs Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)

| Paramètre | Type | Usage |
|---|---|---|
| `PREVIEW_LOGIN_PASSWORD` | Secret Cloudflare | Mot de passe de test aléatoire, 24 caractères ou plus |
| `STRIPE_SECRET_KEY` | Secret Cloudflare | Clé Stripe de test avec le préfixe `sk_test_` |
| `STRIPE_WEBHOOK_SECRET` | Secret Cloudflare | Secret Stripe de la destination de préproduction avec le préfixe `whsec_` |
| `STRIPE_MONTHLY_PRICE`, `STRIPE_YEARLY_PRICE` | Variables | Identifiants de tarifs de test déjà renseignés |
| `STRIPE_RETURN_URL` | Variable | URL HTTPS de la page France de préproduction |
| `PLUS_BILLING_TEST` | Variable | `1` pour ouvrir Checkout et le portail de test, `0` pour les désactiver |
| `PLUS_REWARD_SIMULATION` | Variable | `1` permet la simulation dans le Worker de préproduction avec le mode Stripe de test. Le Worker privé de production ignore cette variable. |
| `PLUS_ADMIN_TOKEN` | Secret Cloudflare | Jeton interne pour les outils d’administration et une future intégration de récompenses vérifiées |

Dans Stripe Workbench, créer une destination de test pour **Votre compte** avec des événements **Snapshot**. Sélectionner `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`. Le serveur vérifie la signature sur les octets reçus, relit l’abonnement chez Stripe et traite un événement reconnu une seule fois dans la fenêtre de 31 jours. Les données de retour du navigateur ne déclenchent aucune activation. [Webhooks Stripe](https://docs.stripe.com/webhooks)

### Recette Stripe en préproduction

La destination Snapshot utilise `2026-11-18.endive`. Elle fournit l’identifiant d’abonnement des factures via `parent.subscription_details.subscription`. Le Worker relit ensuite l’abonnement via l’API Stripe fixée à `2025-04-30.basil`. Cette réponse fournit la date de fin par tarif dans `items.data[].current_period_end` et l’état de la dernière facture. Le test automatisé couvre cette combinaison à travers le proxy avec le corps brut signé. Une livraison de la destination du compte de test permet de vérifier la signature configurée sur Cloudflare. [Versionnement Stripe](https://docs.stripe.com/api/versioning) · [Structure des factures](https://docs.stripe.com/changelog/basil/2025-03-31/adds-new-parent-field-to-invoicing-objects)

Ouvrir la [page de préproduction](https://carburant-plus-preprod.emilienzabukovec09.workers.dev/france/). Se connecter dans **Menu → Compte** avec une adresse ci-dessous et le mot de passe de préproduction. Chaque adresse crée un compte de test distinct à la première connexion. Les tests de paiement se font dans l’espace Stripe de test avec la carte `4242 4242 4242 4242`, une échéance future et un CVC de trois chiffres. [Cartes de test Stripe](https://docs.stripe.com/testing)

| Scénario | Manipulation | Résultat attendu |
|---|---|---|
| Offre mensuelle | `mensuel@carburantradar.invalid` → **CarburantRadar Plus → Tester à 1 €/mois**. Terminer le paiement de test. | Checkout affiche 1 €/mois et revient sur la préproduction. Plus devient actif après confirmation Stripe. |
| Signature et abonnement | Dans l’espace de test Stripe, ouvrir **Workbench → Webhooks → destination CarburantRadar → Livraisons**. Sélectionner `checkout.session.completed` puis `invoice.paid`. | Les livraisons sont réussies avec HTTP 200 et la version indiquée est `2026-11-18.endive`. |
| Offre annuelle | Se déconnecter ou utiliser une fenêtre privée. Avec `annuel@carburantradar.invalid`, choisir **Tester à 10 €/an** et terminer le paiement de test. | Checkout affiche 10 €/an. Après livraison, Plus est actif avec une échéance annuelle. Les deux comptes gardent leurs droits indépendants. |
| Avantages Plus | Noter le solde d’un compte abonné, puis choisir une période de 30 jours dans **Analyse** après avoir sélectionné une zone avec des données. | Si la source renvoie le graphique, il est inclus dans Plus et le solde est identique. |
| Portail | Depuis le compte mensuel, ouvrir **Gérer mon abonnement de test**. Consulter la facture et l’écran du moyen de paiement. | Le portail Stripe de test présente l’abonnement et la facture du compte mensuel. Le lien de retour ramène à la préproduction. |
| Résiliation à échéance | Dans le portail du compte mensuel, sélectionner la résiliation à la fin de la période. Revenir à CarburantRadar. | `customer.subscription.updated` est livré. Plus reste actif jusqu’à la date payée. |
| Résiliation immédiate et rejeu | Dans le tableau Stripe de test, annuler immédiatement l’abonnement annuel identifié par son tarif, puis rouvrir Plus sur ce compte. Dans Workbench, renvoyer un ancien `checkout.session.completed` de ce même abonnement. | `customer.subscription.deleted` est livré. Le compte annuel repasse en gratuit et le renvoi ne réactive pas Plus. |
| Refus et abandon | Avec `refus@carburantradar.invalid`, utiliser la carte de test `4000 0000 0000 0002` dans Checkout, puis revenir à CarburantRadar sans terminer le paiement. | Stripe refuse la carte et le retour indique l’annulation. Le compte reste gratuit. |

Le renouvellement, l’expiration et l’échec d’un renouvellement sont couverts par la suite automatisée qui simule les réponses de Stripe. Les comptes créés par Checkout dans cette préproduction ne sont pas rattachés à une horloge de test. Pour qualifier un cycle accéléré côté Stripe, préparer séparément un client rattaché à une horloge. [Tests Billing Stripe](https://docs.stripe.com/billing/testing)

Pour le retour de recette, relever le type d’événement, le code HTTP et le statut Plus affiché. Le statut d’une livraison est visible dans Workbench et un événement peut être renvoyé depuis cette vue. [Vérifier les livraisons](https://docs.stripe.com/webhooks#view-event-deliveries)

`PLUS_ANALYSIS_PREVIEW=1` active les analyses de 30, 90 et 365 jours sur `POST /plus/analysis`. Le serveur lit l’historique public, agrège les prix par jour et vérifie l’accès avant de rendre la série. Il débite un crédit pour 24 h après une confirmation et uniquement quand il dispose d’une série exploitable. Le graphique de sept jours reste gratuit.

## Publicités récompensées

Un visionnage simulé terminé ajoute un crédit utilisable au solde du compte de préproduction. Un solde de 5 passe à 6 même si la confirmation arrive deux fois. Un refus, une fermeture anticipée ou une annonce indisponible laisse le solde intact. Les simulations et les récompenses vérifiées partagent un quota de dix attributions par compte sur cinq heures glissantes. Le composant suit les quatre événements GPT et teste les doublons sans charger GPT. L’historique affiche les 20 dernières opérations enregistrées. Les récompenses précédentes conservent leur valeur dans l’historique.

Google documente des rappels HTTP GET de validation serveur pour l’inventaire récompensé Web. Après l’ouverture d’Ad Manager, relever le chemin complet du bloc récompensé Web, vérifier que les réglages de validation serveur sont disponibles pour ce bloc et récupérer la documentation du format des rappels, de leur preuve d’authenticité et du mécanisme de référence utilisateur. Le détail de ces paramètres reste à vérifier avec Google. [Annonces récompensées Web](https://support.google.com/admanager/answer/9116812?hl=fr) · [Exemple GPT](https://developers.google.com/publisher-tag/samples/display-rewarded-ad)

Le point d’attribution privé `/reward` accepte un compte vérifié et un identifiant d’événement unique. L’attribution d’un crédit et son écriture au registre sont atomiques. Le raccordement Google devra vérifier le rappel, associer sa référence temporaire au compte de l’utilisateur, puis appeler cette opération avec l’identifiant stable de la régie. Un événement reçu dans le navigateur ne déclenche aucun crédit réel. Le site en ligne possède déjà `ads.txt`. Vérifier l’alignement de son identifiant éditeur avec les tags existants avant d’activer des annonces.

## Avant le lancement commercial

### Recette des e-mails Brevo

Les comptes de préproduction liés à une adresse réelle utilisent une base de test séparée. Seules les adresses exactes `contact@carburantradar.fr` et `carburantradar@gmail.com` sont autorisées. La clé `BREVO_API_KEY` reste un secret Cloudflare. Le plafond commun est de 25 tentatives d’envoi sur une fenêtre de 24 h, avec des limites supplémentaires par adresse et par réseau. Les liens expirent après 15 minutes et nécessitent une confirmation dans la page. Les reçus n’incluent aucun lien secret. [API Brevo](https://developers.brevo.com/reference/send-transac-email)

Dans le menu Compte de préproduction, créer un compte avec l’adresse autorisée, ouvrir le lien reçu, choisir un mot de passe, puis se connecter. Demander ensuite un nouveau lien via **Mot de passe oublié** et vérifier que l’ancienne session et l’ancien mot de passe ne fonctionnent plus. Terminer par **Supprimer mon compte de test**, saisir le mot de passe, puis confirmer depuis le message. Un paiement de test encore ouvert ou un abonnement qui n’a pas atteint sa fin effective bloque la suppression. Le Worker vérifie l’état Stripe avant d’effacer les données de compte et de Plus. Les reçus et les éventuelles factures restent respectivement dans la boîte de test et chez Stripe. Les comptes fictifs en `@carburantradar.invalid` continuent à fonctionner avec le mot de passe de préproduction.

La recette DKIM du message de confirmation de suppression a réussi sur Gmail (SPF, DKIM et DMARC validés avec le suivi actif), mais le défaut observé sur Dynadot reste à investiguer. Brevo a confirmé que le suivi ne peut pas être désactivé sur l'offre actuelle. Voir les résultats comparés et les prochaines étapes dans [RECETTE-LANCEMENT.md](RECETTE-LANCEMENT.md). Ne pas copier de liens secrets ni de contenu source dans les journaux.

La continuité Stripe est limitée à deux heures depuis la dernière échéance payée. Elle concerne uniquement un abonnement récurrent toujours actif, dont la prochaine facture est en brouillon avec finalisation automatique. Un refus de paiement met fin à cette continuité. Une résiliation immédiate retire les droits Stripe dès le traitement du changement.

Le module `src/secure-account-state.mjs` et la passerelle `src/account-gateway.mjs` sont prêts pour l'intégration au proxy historique. Le parcours demande un code par e-mail avec `POST /register`, puis crée le compte avec `POST /verify-email` et les champs `email`, `code`, `password` et `data`. `POST /login` émet une session de 14 jours et `POST /logout-all` révoque toutes les sessions du compte. La passerelle doit être appelée avant le CORS global du proxy. Le proxy doit utiliser l'identité issue de `/identity` sur le même objet sécurisé pour toutes ses routes privées, avec la date de création d'origine lors de la migration.

Avant de raccorder le module, il faut finaliser la reprise du proxy historique, le formulaire de vérification commun et la procédure de migration de ses comptes. La liaison privée `VERIFICATION_MAIL` se charge du message de vérification. La liaison privée `ACCOUNT_ERASURE` doit supprimer ou dissocier les données historiques dans KV, D1 et les abonnements push, et appliquer la durée de conservation validée pour les documents de facturation. Le module bloque les suppressions si cette liaison est absente. Pour un compte avec abonnement actif, la suppression renvoie un conflit jusqu'à la fermeture de l'abonnement. La préproduction envoie des e-mails uniquement aux deux adresses de test autorisées, sans envoi depuis le proxy historique.

Avant une migration, tester une restauration en préproduction et consigner les suppressions à réappliquer après restauration. D1 propose Time Travel et export SQL. Les objets durables SQLite ont une restauration à un point dans le temps sur 30 jours. Les données historiques dans KV nécessitent un export séparé et chiffré. Restreindre l'accès aux sauvegardes et documenter leur expiration. [Restauration D1](https://developers.cloudflare.com/d1/reference/time-travel/) · [Stockage SQLite Cloudflare](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) · [Droit à l'effacement](https://www.cnil.fr/fr/falc-droit-effacement)

### Répétition de la migration historique

La recette intégrée du nouveau candidat, les précautions d'inventaire et de restauration ainsi que les décisions de raccordement sont détaillées dans [MIGRATION-REPETITION.md](MIGRATION-REPETITION.md). Le candidat n'a aucune configuration de déploiement réel. Les configurations de recette sont exclusivement locales.

1. Récupérer le projet source exact de `carburant-proxy` et inventorier les liaisons et les schémas. La répétition utilise exclusivement des espaces de test distincts de `USERS`, `DB_STATS`, `SUBS` et Plus. Commencer avec des données fictives.
2. Vérifier la maîtrise de l’ancien compte et de la boîte mail avant d’associer un profil historique à une adresse. Les inscriptions historiques n’attestaient pas la maîtrise de la boîte. Vérifier les collisions et mettre de côté les cas ambigus. Le module `Accounts.importVerifiedLegacyAccount` conserve la date de création et les préférences et refuse d’écraser un compte existant. Ouvrir la session via un nouveau mot de passe après récupération. Les anciens jetons et hachages ne sont pas importés.
3. Répéter l’effacement avec `eraseLegacyAccount` sur des copies isolées. L’inventaire des sessions doit se faire hors du chemin de requête utilisateur, sur un instantané complet sans écritures concurrentes. Vérifier le rattachement des abonnements push avant de fournir leurs identifiants. Le format historique des abonnements ne porte pas l’adresse du compte. Les lignes de statistiques liées à l’adresse sont supprimées. Les activités anonymes sur un appareil partagé demandent une attribution vérifiée.
4. Conserver un registre séparé des effacements réussis à rejouer après restauration. Restaurer dans des espaces isolés, rejouer les effacements puis vérifier les comptes, les sessions, les liens, les préférences et l’accès Plus. Les tests locaux restaurent un fichier SQLite et simulent les anciens espaces KV. Effectuer un exercice Cloudflare sur des ressources jetables avant de valider la procédure serveur.

Les utilitaires ne sont exposés par aucune route publique et ne sont pas rattachés au Worker historique. L'exercice de migration et de restauration Cloudflare sur quatre KV et deux D1 isolés a réussi avec des données fictives. Aucun compte réel n'a été importé. L’intégration au proxy historique, le rapprochement des abonnements push et la recette de bascule complète restent à finaliser avant le lancement. Voir [RECETTE-LANCEMENT.md](RECETTE-LANCEMENT.md).

- Faire valider le titulaire du compte Stripe et AdSense et les informations du vendeur par le représentant légal. Préparer les CGU, CGV et mentions de confidentialité avec les traitements liés au compte, aux crédits, aux paiements et aux annonces. Faire vérifier le prix total, le renouvellement, le droit de rétractation applicable et le parcours de résiliation en ligne. [Règles françaises du commerce en ligne](https://entreprendre.service-public.gouv.fr/vosdroits/F23455)
- Vérifier les règles de paiement Google Play applicables à l’APK avant d’ouvrir l’abonnement dans la version distribuée sur le Store. [Règles Google Play sur les paiements](https://support.google.com/googleplay/android-developer/answer/9858738?hl=fr)
- Mettre en place et tester une CMP certifiée et les choix de consentement applicables en France et dans les autres régions visées avant toute demande publicitaire. Tester le refus et le retrait du consentement. [Exigences Google pour les CMP](https://support.google.com/admanager/answer/13554116?hl=fr) · [Cookies et traceurs, CNIL](https://cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ)
### Liaison privée pour les e-mails de compte

Le Worker décrit par `wrangler.verification-mail.jsonc` reçoit les demandes du proxy sécurisé via la liaison `VERIFICATION_MAIL`. Sa configuration coupe le sous-domaine public, les aperçus et les journaux de requêtes. Le Worker refuse les envois tant que `ACCOUNT_MAIL_LIVE=1` et le secret `BREVO_API_KEY` ne sont pas configurés. La liste de boîtes autorisées en préproduction reste appliquée par le Worker de test.

La commande `node workers/plus/prepare-migration-preview.mjs --production` assemble les pages d’accueil et les formulaires France, Espagne et Italie dans `workers/plus/.account-production-assets/`. Chaque formulaire peut appeler uniquement le proxy de production dans sa politique CSP. Les soumissions refusent les redirections et n'envoient pas de référent. La recette locale conserve ses appels à la même origine.

La CI superpose ces fichiers dans l’artefact de la PR. Le déploiement depuis `main` n’applique cette superposition que lorsque la variable GitHub `CARBURANT_SECURE_ACCOUNTS` vaut `1`. À ce moment-là, la génération exige aussi une réponse `{"ready":true}` du proxy public sur `/release-ready`. Le proxy ne déclare sa disponibilité qu’après configuration des liaisons, inventaire historique terminé, activation explicite de `PROXY_RELEASE_READY` et confirmation par le Worker Plus que le Radar et le Trajet sont actifs. Déployer le Worker Plus avant le proxy pour rendre ce contrôle disponible. En production, les deux outils sont actifs par défaut. Une valeur explicite différente de `1` désactive l’outil concerné et bloque la publication des pages tant que la vérification échoue. N’activer ces réglages qu’après validation de la bascule et du traitement des alertes. Vérifier `https://carburantradar.fr/france/compte.html` avant d'activer la liaison d'e-mails. Les liens de vérification, récupération et suppression utilisent un fragment. Les reçus ne contiennent aucun lien de sécurité. Vérifier la réception des trois messages sur des boîtes de recette autorisées avant l'ouverture.

### Continuité des alertes pendant la bascule

La commande `node workers/plus/prepare-proxy-cutover.mjs <export-du-worker-historique.mjs> <config-privee.json> <dossier-hors-depot>` assemble le proxy sécurisé avec le traitement planifié de l’export Cloudflare. Utiliser un export correspondant à la version déployée et conserver cette version pour le retour arrière. Le fichier combiné garde le traitement historique pour les alertes existantes. Quand la livraison Plus est configurée, il prend la liste des alertes Plus actives au début du traitement et écarte de l’ancien traitement uniquement celles qui correspondent à un transfert attribué et vérifié. En cas d’indisponibilité de Plus ou du registre, le traitement historique continue.

Tester le paquet avec `wrangler deploy --dry-run` et une recette isolée. Garder `PLUS_ALERTS_DELIVERY` désactivé tant que les liaisons et les clés VAPID du Worker de production n’ont pas été vérifiées. La configuration de recette ne programme aucun envoi.

### Configuration du candidat de production

Le [fichier exemple du proxy](examples/wrangler.proxy-candidate.example.jsonc) documente les liaisons et classes nécessaires. Il contient des identifiants fictifs et maintient le mode recette. Vérifier les liaisons KV/D1, Plus et e-mails dans une configuration privée dédiée. Configurer séparément les secrets `MIGRATION_REGISTRY_SECRET` et `PLUS_ADMIN_TOKEN`. La recette ne doit utiliser que des copies synthétiques et un service e-mail de test.


La configuration du dépôt prépare la facturation réelle et garde la création de Checkout désactivée. Pour la recette de production, utiliser un Worker Plus privé avec un stockage distinct de la préproduction. Relier le proxy au Worker privé avec la liaison `PLUS`. Les identifiants clients, les événements et les abonnements Stripe de test restent dans leur stockage de test.

- Configurer `PLUS_BILLING_LIVE=1` sur le Worker Plus privé pour recevoir les événements réels. Garder `PLUS_BILLING_TEST` désactivé. `PLUS_CHECKOUT_LIVE=0` bloque la création de sessions Checkout et masque les offres, y compris si Stripe est configuré. Après validation du lancement, l’ouverture des ventes demande `PLUS_CHECKOUT_LIVE=1` sur le Worker Plus et l’activation de la facturation sur le proxy public de l’application.
- Configurer les deux tarifs EUR de production (99 centimes par mois et 999 centimes par an), la clé Stripe de production, le secret de la destination et le retour HTTPS vers la page France de production. Configurer les clés exclusivement dans les secrets Cloudflare.
- Le Worker `carburant-plus-webhook` expose seulement `POST /plus/stripe/webhook` et transmet les octets signés au Worker privé via la liaison `PLUS`. Configurer cette URL comme destination Stripe en mode réel avec les mêmes types d’événements que la recette de test. Vérifier les livraisons avant la bascule publique de l’application. Le service vérifie que les tarifs, les abonnements relus et les événements correspondent au mode configuré.
- Garder les publicités désactivées au lancement. Les pages de pays conservent la balise de vérification AdSense. L’activation des annonces et des récompenses suit la validation du consentement et du mécanisme de confirmation serveur.

## Radar, trajets et alertes de préproduction

- `PLUS_TRIP_PREVIEW=1` active le calcul complet sur `POST /plus/trip`. Le départ peut être saisi ou fourni par la géolocalisation. Le serveur calcule le trajet, récupère les prix, vérifie les détours et compare les stations. Il utilise un crédit si au moins deux stations sont vérifiées et si le compte est gratuit. Une opération rejouée avec les mêmes paramètres retrouve son résultat pendant 24 h. `PLUS_OSRM_URL` permet de configurer un autre serveur de routage HTTPS côté serveur avec le suffixe `/route/v1/driving/`.
- `PLUS_ALERTS_PREVIEW=1` ouvre la gestion des alertes. Une nouvelle activation réussie utilise un crédit pour un compte gratuit. Une alerte existante peut être modifiée, suspendue, réactivée ou supprimée gratuitement. Le seuil est calculé par rapport à la moyenne de la zone. La préproduction garde l’envoi Web Push désactivé.
- Le traitement planifié `deliverExtraAlerts(env, sendNotification)` s’appuie sur la liaison de service privée et l’envoi Web Push existant. L’envoi requiert `PLUS_ALERTS_DELIVERY=1` sur les deux Workers concernés et réserve au plus une tentative par alerte et par jour.

## Tests

Depuis la racine du dépôt, avec Node 24.

```sh
node --test workers/plus/test/plus.test.mjs
```

Les tests exercent SQL avec une base SQLite en mémoire, les routes du proxy et du service Plus, et des réponses simulées de Stripe, de l’historique, des stations et d’OSRM. Relier les Workers dans un environnement Cloudflare séparé permet ensuite de vérifier les services réels, Stripe avec une carte de test et la réception des notifications sur un téléphone.
- `PLUS_RADAR_PREVIEW=1` autorise le serveur à ouvrir une session Radar de dix minutes pour un crédit après la première recherche exploitable. Les recherches suivantes utilisent la session du compte sur tous ses appareils. Un clic explicite est requis pour ouvrir une nouvelle session sur un compte gratuit. Avec Plus, les recherches sont illimitées et incluses.

## Concours CarburantRadar

La page permanente `/concours/` affiche le formulaire lorsque `CONTEST_OPENS_AT` est configurée sur le Worker Plus avec une date ISO 8601 et son fuseau. La clôture intervient 96 heures plus tard. Configurer une édition à la fois, environ tous les deux mois, et terminer l'envoi du lot avant de changer la date.

Dans l'administration, ouvrir **Concours**, contrôler les pseudos dans la liste des abonnés Instagram et cocher les participations admissibles. Après la clôture, **Tirer au sort** sélectionne une seule participation validée. Le code d'un mois est lié au compte gagnant. Pour envoyer le lot, le Worker Plus doit disposer de `CONTEST_MAIL_LIVE=1` et du secret `BREVO_API_KEY`. **Envoyer le code au gagnant** envoie uniquement à l'adresse vérifiée du compte. Si l'état indique que l'envoi doit être vérifié, consulter Brevo avant toute intervention. L'annonce publique utilise le pseudo du gagnant.
