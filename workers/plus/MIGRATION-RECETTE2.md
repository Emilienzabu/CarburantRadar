# Recette finale de migration — phase 2 (3 décembre 2026)

Cette phase est **isolée** : aucune donnée ou liaison de production, aucun paiement, aucune publicité ni notification réelle, aucune fusion. La configuration déployée de préproduction France n'est pas modifiée. Les six ressources de la première recette sont conservées et ne sont jamais utilisées ici.

## Parcours utilisateur, trois langues

`prepare-migration-preview.mjs` génère une copie séparée de l'interface actuelle dans `.migration-assets/` pour France, Espagne et Italie. Il ne remplace pas le site public, change le proxy vers l'origine isolée, supprime les scripts publicitaires/analytics et désactive l'enregistrement du service worker. La copie n'est pas publiée.

- Le lien « Récupérer mon ancien compte » est ajouté dans le panneau Compte existant. Le formulaire reprend la carte sécurisée du parcours e-mail précédent, avec son style sombre/orange. Il existe en français, espagnol et italien.
- L'utilisateur peut demander une revue indépendante, recevoir une référence de dossier et demander un réexamen. Aucun document, ancien mot de passe ou jeton de session n'est demandé. Un code de revendication distinct de 64 caractères, saisi dans un champ masqué, permet de demander un nouveau lien de vérification de boîte. Le code de revendication n'est ni ajouté à l'URL, ni stocké côté navigateur.
- Lien de réinitialisation temporaire à usage unique, nouveau mot de passe, connexion et suppression de compte via les API sécurisées. Les liens contenant des jetons restent dans le fragment et celui-ci est retiré de l'historique avant usage.
- L'identité et le solde de crédits sont partagés entre les trois pays. Les favoris, noms et préférences sont stockés séparément par pays, afin d'éviter d'écraser des stations aux identifiants identiques dans deux pays. Le profil historique original est préservé ; une préférence de carburant spécifique donne une indication de pays. Les cas sans indication restent disponibles pour un choix explicite du propriétaire après authentification, sans écraser un profil déjà enregistré. Cette indication ne constitue pas une preuve de l'origine d'une station historique : une éventuelle ancienne liste mélangée nécessite une revue.
- Le formulaire d'alertes Espagne/Italie utilise les carburants propres à chaque pays, les repères enregistrés ou la position explicitement demandée, le rayon et le seuil. Les créations sont soumises à confirmation et le serveur garantit le débit unique. Les alertes sont filtrées par pays et modifiables, suspendables ou supprimables. La France conserve son interface Plus validée, avec filtrage par pays. Les anciennes routes push restent interdites côté candidat et aucun envoi ne peut être lancé par ces interfaces.
- Le Radar, Trajet et les autres écrans internationaux existants ne sont pas refondus. L'étendue des fonctionnalités avancées par pays reste celle de leur implémentation existante ; cette phase concerne comptes, crédits et alertes.

## Propriété et recours

La revue est un processus humain, **et non une déduction automatique à partir de l'e-mail**. L'ancien système n'enregistrait pas de mécanisme de preuve cryptographique du propriétaire. La boîte de réception, le nom d'une station, les coordonnées de résidence ou une capture d'écran seule ne suffisent pas.

1. Le formulaire public crée une référence aléatoire et ne révèle jamais si l'adresse correspond à un compte ancien. Le registre conserve le pseudonyme de l'adresse, l'état, la date d'expiration (30 jours), la référence et, le cas échéant, le lien vers un recours. Les demandes sont limitées par adresse et réseau.
2. Une personne habilitée doit examiner une preuve indépendante de contrôle antérieur. Catégories privées : `verified_device_control` (preuve de possession vérifiable et préexistante, **pas** un ancien jeton) ou `documented_prior_control` (trace antérieure authentifiable, vérifiée via une source indépendante). Ne pas demander de pièce d'identité, de mot de passe, de secret de notification, de copie de session ni de données de localisation. Les justificatifs éventuels sont évalués dans un canal sécurisé agréé et ne sont pas stockés dans l'API.
3. Sans preuve indépendante suffisamment fiable, laisser le compte réservé et le dossier en attente/refusé ; ne pas livrer les données historiques. Les préférences connues et la boîte seule sont des indices, pas une autorisation.
4. La validation privée `resolveReview` exige une référence opaque du cas, un identifiant du responsable et une preuve attestée. Une validation est consommée à l'émission d'un code ; le code expire dans les 24 h et reste lié à l'adresse et à l'empreinte exacte du profil. Toute modification de la source invalide la revendication.
5. Le recours se lie à un dossier refusé sous le même pseudonyme. Une autre personne habilitée doit prendre la décision, avec une preuve indépendante. Si la preuve n'est pas disponible, ne jamais restaurer les anciens éléments automatiquement ; proposer un parcours de compte neuf sans aucun accès aux anciennes données, après décision de conservation de la personne responsable. Ne pas ouvrir un compte ancien sur simple demande.
6. Les alertes dont le propriétaire reste inconnu restent en quarantaine. Elles ne sont ni attribuées ni livrées. Toute preuve d'origine d'un abonnement push est distincte de la preuve du compte. Après validation, l'alerte est importée en pause sans débit ni ancienne clé push.

Les tests utilisent uniquement des attestations simulées, jamais des preuves d'identité réelles. La décision sur les preuves acceptables et sur la personne indépendante qui traite les recours reste à valider par le responsable de l'activité avant toute ouverture.

## Import italien quotidien

Le transfert national est séparé des requêtes publiques. Le runner Node lit les deux CSV MIMIT (`anagrafica_impianti_attivi.csv`, `prezzo_alle_8.csv`) hors du CPU du Worker gratuit. La validation refuse des dates incohérentes, une couverture insuffisante, des lignes contradictoires, mal formées ou une taille excessive ; les prix self-service sont prioritaires. Seuls des CSV fictifs ont été utilisés pour cette phase. Le format et volume de la source réelle devront être mesurés sur un exercice autorisé de lecture des prix publics.

- L'adaptateur privé `ItalyRefresh` coordonne un seul écrivain. Le verrou et l'avancement sont persistés dans D1 : une autre exécution du même manifeste reprend son lot, un manifeste différent le même jour est rejeté. Les lots de 32 stations sont ordonnés, avec empreintes et contrôle de répétition. Le mode de préparation ne fait jamais de requête d'import depuis le navigateur.
- Deux emplacements de snapshot sont alternés ; les lectures utilisent la génération publiée. Un lot interrompu ne peut rendre visible un fichier partiel. La publication nécessite la totalité du manifeste et sa chaîne d'empreintes, puis un changement atomique de pointeur. Les anciens enregistrements d'emplacements restent non visibles ; leur nettoyage peut être qualifié séparément en dehors du budget quotidien.
- Le quota interne réserve au plus 75 000 unités estimées d'écriture D1 par jour UTC, avec trois unités prudentes par station et marge par lot. Même un échec consomme sa réservation ; le budget est relu avant chaque lot, et un coût observé trop élevé arrête la publication. D1 compte aussi les index. La limite gratuite de 100 000 écritures est **partagée par le compte**, donc ce plafond ne garantit pas à lui seul le quota global : contrôler les usages des autres bases avant adoption. Le seuil minimal réel est 10 000 stations ; les fixtures autorisent une taille plus petite.
- La route `/it` en mode `ITALY_ATOMIC_IMPORT=1` ne déclenche aucun import. Elle retourne la date de génération et refuse une copie absente ou âgée de plus de 48 h. Le lecteur historique est séparé et ne sera pas remplacé sans accord.
- La passerelle privée `italy-refresh-gateway.mjs` exige un mode explicitement autorisé et un secret, et n'est pas incluse dans le proxy public. `examples/wrangler.italy-refresh.example.jsonc` utilise un identifiant fictif et le mode désactivé. `examples/italy-refresh-workflow.example.yml` propose une planification quotidienne à 09 h 15 UTC, mais **ne se trouve pas dans .github/workflows**, donc n'est pas active. Le runner ne peut joindre une destination privée dédiée que sous autorisation explicite ; la recette actuelle lit des fixtures et n'appelera aucune base réelle.

Sources des limites : [D1 — limites](https://developers.cloudflare.com/d1/platform/limits/), [D1 — prix et écritures indexées](https://developers.cloudflare.com/d1/platform/pricing/). Les lots restent sous les 50 requêtes par invocation et les 100 paramètres liés par requête. Les [limites gratuites D1](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/) peuvent entraîner un refus de requête ; la génération précédente reste disponible si elle n'est pas périmée.

## Recette distante préparée (pas exécutée)

Pour éviter toute modification des ressources de la première recette, préparer un Worker dédié **`carburant-migration-recette2`** et neuf ressources nouvelles, dont la disponibilité et la vacuité devront être vérifiées avant tout accès en écriture :

- Six KV : `carburant-migration-recette2-users-source`, `-subs-source`, `-users-restore`, `-subs-restore`, `-users-partial`, `-subs-partial`.
- Trois D1 : `carburant-migration-recette2-stats-source`, `-stats-restore`, `-italy-fixture`.
- Vérifier que le compte dispose encore de trois emplacements D1 dans la limite gratuite de dix bases. S'il n'en dispose pas, ne supprimer aucune base : adapter le scénario à des ressources libres dûment autorisées.

Le script `prepare-remote-rehearsal.mjs` génère une configuration uniquement à partir d'un manifeste explicitement vérifié, rejette les IDs des six ressources de la première recette, les doublons et les noms/hôtes non dédiés. Le manifeste d'exemple ne comporte que des IDs fictifs. La vérification de correspondance nom/ID dans Cloudflare reste indispensable, car un fichier local ne constitue pas une preuve de leur identité. Le script ne fait aucun appel Cloudflare et ne déploie rien.

Le point d'entrée distant n'expose qu'une route POST de recette authentifiée, sous un hôte dédié et un mode exclusivement fictif. Un verrou durable autorise un seul essai (en cas d'échec, maintenir l'isolation et préparer de nouvelles cibles). Il contrôle la vacuité de chaque KV et D1 avant de les peupler ; tous les profils utilisent `example.invalid`, le mail est simulé, les données de prix sont synthétiques. Aucun service Brevo, Stripe, AdSense, Push ou Worker historique n'est lié. Le résultat ne renvoie que des booléens agrégés.

Le responsable autorisé devra, lors de la dernière recette distante, confirmer les neuf correspondances, les quotas et l'accès minimal et temporaire au Worker de test et à ses ressources neuves. Les secrets de la recette et du registre seront distincts et ne seront pas mis dans le dépôt ou transmis dans le chat. Aucune autorisation nouvelle n'est nécessaire pour les tests locaux. Aucun déploiement commercial ou de production n'est prévu.

## Validation

- Suite Node : 45 tests à ce stade, comprenant migration, recours, profils multi-pays, alerts pays/carburants, import italien, reprise et quota, protection du manifeste distant.
- Dry-runs Wrangler : préproduction existante, recette intégrée, interface isolée, recette distante avec manifeste fictif, import italien désactivé.
- CI : scénario Wrangler émulé KV/D1/DO, y compris publication italienne synthétique ; test Playwright sur smartphone portrait/paysage, tablette et PC, avec demandes de revue, revendication, nouveau mot de passe, solde partagé et alertes cloisonnées. Les navigateurs ne chargent aucune ressource externe pendant ce test.
- Les manipulations de preuve sont simulées. Les résultats ne doivent pas être interprétés comme une validation de l'import de comptes réels.

Avant une autre phase : attendre la réussite de la CI et, si nécessaire, regrouper la recette distante isolée avec la vérification des quotas et du format officiel des prix. Les tests Stripe de la prochaine phase restent séparés, exclusivement en mode test. Le lancement réel, les données historiques et tout service commercial restent bloqués.
