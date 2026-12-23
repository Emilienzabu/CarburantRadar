# SEO_REPORT — pages générées

Données : jeu officiel « Prix des carburants en France — flux instantané v2 », dernière mise à jour de prix enregistrée : 23/12/2026 09:39 UTC. Rapport déterministe (aucun horodatage de génération).

## Volumétrie

| Indicateur | Valeur |
|---|---|
| Pages France générées par le nouveau système | 472 |
| Pages villes (France) | 187 dont 186 indexables et 1 en noindex |
| — dont communes ajoutées automatiquement (hors villes.json) | 84 |
| Pages départements | 83 |
| Pages régions | 13 |
| Pages ville + carburant | 188 |
| — dont Gazole | 71 |
| — dont SP95 | 2 |
| — dont SP98 | 50 |
| — dont E10 | 55 |
| — dont E85 | 10 |
| — dont GPL | 0 |
| Pages hub (liste des villes France) | 1 |
| Pages Espagne / Italie (pipeline inchangé) | 1275 villes, 159 hubs |
| URLs dans le sitemap | 1721 |
| Stations analysées (jeu de données) | 9852 |
| Jours d'historique enregistrés | 30 (du 2026-11-23 au 2026-12-23) |

## Espagne (pages enrichies)

- Source : API officielle du Ministerio ; 11563 stations exploitables ; données du 23/12/2026 09:00 UTC.
- **API indisponible : dernier jeu de données valide en cache utilisé (0.0 j)** : URLError: <urlopen error [Errno 101] Network is unreachable>
- Pages villes : 461 dont 460 indexables (358 ajoutées automatiquement) ; pages provinces : 50.

## Italie (pages enrichies)

- Source : CSV du MIMIT ; 21396 stations exploitables ; données du 22/12/2026 08:03 UTC.
- Pages villes : 814 dont 814 indexables (711 ajoutées automatiquement) ; pages provinces : 107.

## IndexNow (Bing, Yandex, Naver, Seznam)

- En production, la soumission suit le déploiement et la vérification du sitemap public. Résultat dans GitHub Actions.

## Correctifs appliqués aux applications

- france : véhicules et classement par coût total : déjà intégré dans le fichier
- espagne : véhicules et classement par coût total : appliqué
- italie : véhicules et classement par coût total : appliqué

## Unicité des balises (pages générées France)

| Balise | Valeurs distinctes / pages |
|---|---|
| Titles | 472 / 472 |
| Meta descriptions | 472 / 472 |
| H1 | 472 / 472 |
| Canonicals | 472 / 472 |

## Qualité du contenu

- Pages avec moins de 250 mots (zone principale) : 0
- Pages villes avec peu de données (score < 45 ou < 3 stations ou < 2 carburants → noindex) : 1
- Pages villes sans station : 0 (rayon de 12 km)
- Pages villes sans prix : 0
- Pages villes sans ville voisine affichée : 17
- Pages villes sans département identifié : 0

## Maillage interne (pages France générées)

- Liens internes distincts au total : 4814 ; moyenne par page : 10.2
- Pages orphelines indexables : 0 ; pages noindex non liées : 3

## Pages les plus / moins riches (villes)

| Plus riches | Score | Stations | Carburants |
|---|---|---|---|
| Allauch | 100 | 76 | 6 |
| Asnières-sur-Seine | 100 | 178 | 6 |
| Cergy | 100 | 54 | 6 |
| Clichy | 100 | 186 | 6 |
| Drancy | 100 | 144 | 6 |

| Moins riches | Score | Stations | Carburants |
|---|---|---|---|
| La Rochelle | 44 | 4 | 4 |
| Troyes | 45 | 5 | 4 |
| Orléans | 45 | 5 | 4 |
| Angoulême | 45 | 5 | 4 |
| Ajaccio | 45 | 15 | 2 |

## Doublons de contenu (zone principale, séquences de 6 mots)

- Pages villes : contenu unique moyen 51 % (min 41 %) ; paires quasi identiques (Jaccard ≥ 0.5) : 0
- Pages ville + carburant : contenu unique moyen 34 % (min 24 %) ; paires quasi identiques (Jaccard ≥ 0.5) : 0
- Pages départements / régions : contenu unique moyen 45 % (min 36 %) ; paires quasi identiques (Jaccard ≥ 0.5) : 0

## Validation

- Erreurs : 0 ; avertissements : 0
- Test lien France : `/france/prix-carburant/avignon/` + `../../` → `/france/` (OK)

