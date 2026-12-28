# Veille privée de Muse

**État initial** — Exemple hors ligne, aucune ressource créée. Le programme peut être planifié sur Cloudflare sans ordinateur personnel. Il ne dispose ni de route HTTP, ni de jeton GitHub, ni de fonction de publication. Les boîtes de discussion restent publiques. Les brouillons sont destinés à une base D1 dédiée, consultable uniquement par les personnes autorisées sur ce compte. Ne pas y inclure de secret.

## Conditions avant activation

Vérifier l’éligibilité du compte, le forfait Workers Free, les limites D1 et la [tarification de Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/). En cas de doute sur la facturation, ne pas déployer. Le plafond de deux réservations par jour UTC limite le nombre de demandes. Il ne garantit pas la gratuité si le compte passe au payant. Le quota du fournisseur est partagé. Aucune autre API ne prend le relais en cas de panne.

## Contrôle local

Avec Node 24, depuis ce répertoire, exécuter `node --test worker.test.mjs`. La simulation utilise SQLite en mémoire et une IA factice. La commande suivante consulte seulement les boîtes publiques et affiche un statut, sans conserver leur contenu.

```sh
node --input-type=module -e 'import {cycle} from "./worker.mjs"; console.log(await cycle({MODE:"simulation"}))'
wrangler deploy --dry-run -c wrangler.example.toml
```

## Mise en service ultérieure

1. Créer une base D1 vide nommée `carburant-muse-prive`. Ne pas réutiliser une base de production. Copier le modèle de configuration vers `wrangler.toml`, ignoré par Git, et renseigner uniquement l’identifiant de la base dédiée.
2. Initialiser la base avec `wrangler d1 execute carburant-muse-prive --remote --file=schema.sql`. Vérifier la configuration par `wrangler deploy --dry-run`. Déployer en simulation après validation du compte. Le Worker privé vérifie les demandes à 07 h 17 et 19 h 17 UTC, soit 08 h 17 et 20 h 17 à Paris en hiver, une heure plus tard en été. Ces deux passages assurent aussi la purge des anciens brouillons. Le relais public conserve son propre déclenchement à chaque dépôt de question. Les heures de déclenchement peuvent varier.
3. Vérifier les journaux de simulation. Une fois la transition validée, passer MODE à `brouillons`. Sans liaison AI, seules les demandes de références publiques peuvent créer un rappel de vérification. Pour les questions ouvertes, vérifier la disponibilité du modèle puis activer la liaison AI et redéployer. Tester une seule question publique avant de généraliser. Aucun traitement des commandes /fiche, gérées séparément.
4. Sur téléphone, ouvrir le tableau de bord Cloudflare, stockage D1, puis la console de la base dédiée. Consulter les propositions avec la requête ci-dessous. Relire le message source et les réponses récentes avant toute utilisation. Le modèle peut se tromper. Pour répondre à un message, le marqueur HTML à conserver est `<!-- muse:IDENTIFIANT -->` en remplaçant IDENTIFIANT par la colonne id.

```sql
SELECT cree_le, id, revision, etat, texte FROM brouillons WHERE etat='a_relire' AND id!='test-prive-v1' ORDER BY cree_le DESC LIMIT 10;
```

## Limites et arrêt

Les réponses libres s’appuient sur les documents publics de stratégie vidéo et d’historique, avec une limite de 8 000 octets pour le contexte fourni et 768 jetons de sortie. Une demande par passage. Plus de dix messages ouverts, une référence ambiguë ou un texte trop long demandent une vérification manuelle. Les réponses déjà reçues sont vérifiées avant et après le calcul. Une erreur laisse une ligne à vérifier sans relance automatique. Le texte est retiré de la table après 30 jours lors d’un passage actif réussi, hors sauvegardes. Les identifiants restent pour éviter les doublons.

Pour suspendre les calculs, remettre le mode simulation et redéployer. Pour tout arrêter, supprimer le déclencheur planifié. La purge cesse alors également. La suppression des données existantes est une décision distincte. Aucune de ces opérations ne change les publications Instagram ou YouTube.

### Vérification locale du déclenchement planifié

Avec Node 24, depuis la racine du dépôt, ces commandes installent le simulateur
dans un répertoire temporaire puis exécutent les tests sans compte Cloudflare.

```sh
deps=$(mktemp -d)
npm install --prefix "$deps" --no-save miniflare@4.20260730.0
NODE_PATH="$deps/node_modules" node --test workers/muse/*.test.mjs
python -B -m unittest discover -s muse-codex
```

Le test Miniflare exécute deux passages avec D1 local et des réponses GitHub
simulées. Il vérifie la création d’un seul brouillon documentaire. Les références
sont extraites du relevé de la même révision, sans appel IA. La cohérence du
format ne garantit ni la disponibilité des vidéos ni leur pertinence pour la
question. Le forfait, les accès réels et le modèle distant restent à vérifier.

### Contrôle du dernier passage

Appliquer le schéma complet avant la mise à jour. La requête
`SELECT passage, statut FROM suivi WHERE id=1` indique le dernier passage UTC
en mode brouillons, même sans demande. Un état « lecture » persistant mérite
une vérification des journaux. Le diagnostic optionnel est désactivé par défaut.
Il nécessite une date limite UTC future dans test_avant et une boîte vide.
Il consomme une réservation ordinaire et porte l’identifiant test-prive-v1.
Ce brouillon synthétique ne doit jamais être envoyé à Muse.

À chaque lecture réussie de dix demandes ouvertes au maximum, le relais archive
les brouillons dont la question a reçu une réponse, a été modifiée ou a disparu.
Si la même question réapparaît à l’identique avant expiration, le brouillon
redevient disponible sans nouveau calcul. Le diagnostic reste séparé.

Chaque nouveau brouillon réel commence par le sujet et un lien vers la ligne
du message dans la version de GitHub utilisée pour le calcul. Ce lien est
ajouté par le relais après filtrage. Il reste valable si le fichier change.
Le texte à relire commence sous « Proposition à relire ». Vérifier la discussion
actuelle avant toute réponse.

Pour les questions vidéo, le relais peut joindre la ligne « Constat et source publique »
du même message. Elle reste une observation à vérifier. Le relais omet ce complément
si la ligne est ambiguë, dépasse 1 200 caractères, contient un lien ou une adresse
électronique détectés, ou si le contexte dépasserait 8 000 octets. Ces contrôles
ne garantissent pas l’anonymisation. Ne déposer que des informations publiques.

Les questions avec des liens HTTP, des signes @, des numéros français détectés,
des suites de neuf chiffres ou des chevrons sont laissées pour relecture avant
réservation. Ce filtre peut aussi retenir un identifiant public ou une comparaison
mathématique. Les réponses signalées comme interrompues sont écartées sans relance.

Pour une recherche ciblée, écrire « Référence publique du média Instagram »
suivi de son identifiant numérique de 15 à 20 chiffres. Le relais accepte
uniquement une correspondance unique dans les reçus Instagram valides de la
même révision. Cette recherche ne transmet aucun identifiant au modèle.

### Lecture de main

Le relais lit les références publiques Git (info/refs) puis utilise l’API GitHub
en secours si la réponse manque ou est ambiguë. Les deux boîtes sont lues au
même commit. La colonne statut du suivi indique le chemin utilisé. Un double
échec interrompt le passage avant de traiter la boîte.

### Historique de fonctionnement

La table passages conserve les 168 derniers résultats terminés, soit environ
sept jours à raison d’un passage par heure. Seuls l’heure UTC, le statut et
un numéro de ligne y figurent. Un passage interrompu peut manquer. Comparer
avec la ligne de suivi pour repérer un état « lecture » persistant.

```sql
SELECT passage, statut FROM passages ORDER BY id DESC LIMIT 24;
```
