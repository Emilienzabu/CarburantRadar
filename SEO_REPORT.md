# SEO_REPORT — pages générées

Données : jeu officiel « Prix des carburants en France — flux instantané v2 », dernière mise à jour de prix enregistrée : 29/11/2026 15:03 UTC. Rapport déterministe (aucun horodatage de génération).

## Volumétrie

| Indicateur | Valeur |
|---|---|
| Pages France générées par le nouveau système | 466 |
| Pages villes (France) | 186 dont 185 indexables et 1 en noindex |
| — dont communes ajoutées automatiquement (hors villes.json) | 83 |
| Pages départements | 83 |
| Pages régions | 13 |
| Pages ville + carburant | 183 |
| — dont Gazole | 71 |
| — dont SP95 | 2 |
| — dont SP98 | 44 |
| — dont E10 | 53 |
| — dont E85 | 13 |
| — dont GPL | 0 |
| Pages hub (liste des villes France) | 1 |
| Pages Espagne / Italie (pipeline inchangé) | 1271 villes, 159 hubs |
| URLs dans le sitemap | 1716 |
| Stations analysées (jeu de données) | 9830 |
| Jours d'historique enregistrés | 30 (du 2026-10-27 au 2026-11-29) |

## Espagne (pages enrichies)

- Source : API officielle du Ministerio ; 11538 stations exploitables ; données du 27/11/2026 15:24 UTC.
- **API indisponible : dernier jeu de données valide en cache utilisé (2.0 j)** : RuntimeError: Téléchargement impossible (<urlopen error [SSL: UNEXPECTED_EOF_WHILE_READING] EOF occurred in violation of protocol (_ssl.c:1011)>) ; provinces en échec : ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '47', '48', '49', '50', '51', '52']
- Pages villes : 459 dont 458 indexables (356 ajoutées automatiquement) ; pages provinces : 50.

## Italie (pages enrichies)

- Source : CSV du MIMIT ; 21403 stations exploitables ; données du 27/11/2026 08:03 UTC.
- **Source indisponible : dernier jeu de données valide en cache utilisé (2.3 j)** : RuntimeError: Téléchargement impossible de prezzo_alle_8.csv (<urlopen error timed out>)
- Pages villes : 812 dont 812 indexables (709 ajoutées automatiquement) ; pages provinces : 107.

## IndexNow (Bing, Yandex, Naver, Seznam)

- 287 URLs signalées ; réponses HTTP : api.indexnow.org 200 (200 ou 202 = accepté).

## Correctifs appliqués aux applications

- france : véhicules et classement par coût total : déjà intégré dans le fichier
- espagne : véhicules et classement par coût total : appliqué
- italie : véhicules et classement par coût total : appliqué

## Unicité des balises (pages générées France)

| Balise | Valeurs distinctes / pages |
|---|---|
| Titles | 466 / 466 |
| Meta descriptions | 466 / 466 |
| H1 | 466 / 466 |
| Canonicals | 466 / 466 |

## Qualité du contenu

- Pages avec moins de 250 mots (zone principale) : 0
- Pages villes avec peu de données (score < 45 ou < 3 stations ou < 2 carburants → noindex) : 1
- Pages villes sans station : 0 (rayon de 12 km)
- Pages villes sans prix : 0
- Pages villes sans ville voisine affichée : 17
- Pages villes sans département identifié : 0

## Maillage interne (pages France générées)

- Liens internes distincts au total : 4738 ; moyenne par page : 10.2
- Pages orphelines indexables : 0 ; pages noindex non liées : 2

## Pages les plus / moins riches (villes)

| Plus riches | Score | Stations | Carburants |
|---|---|---|---|
| Allauch | 100 | 76 | 6 |
| Asnières-sur-Seine | 100 | 178 | 6 |
| Cergy | 100 | 53 | 6 |
| Clichy | 100 | 186 | 6 |
| Drancy | 100 | 144 | 6 |

| Moins riches | Score | Stations | Carburants |
|---|---|---|---|
| La Rochelle | 44 | 4 | 4 |
| Troyes | 45 | 5 | 4 |
| Angoulême | 45 | 5 | 4 |
| Ajaccio | 45 | 15 | 2 |
| Thonon-les-Bains | 46 | 6 | 4 |

## Doublons de contenu (zone principale, séquences de 6 mots)

- Pages villes : contenu unique moyen 51 % (min 42 %) ; paires quasi identiques (Jaccard ≥ 0.5) : 0
- Pages ville + carburant : contenu unique moyen 34 % (min 23 %) ; paires quasi identiques (Jaccard ≥ 0.5) : 0
- Pages départements / régions : contenu unique moyen 45 % (min 33 %) ; paires quasi identiques (Jaccard ≥ 0.5) : 0

## Validation

- Erreurs : 0 ; avertissements : 4
  - avertissement / : lien racine absolu (cassé sur un site de projet GitHub Pages) : /manifest.json
  - avertissement /espagne/ : 5 balises H1
  - avertissement /france/ : 5 balises H1
  - avertissement /italie/ : 5 balises H1
- Test lien France : `/france/prix-carburant/avignon/` + `../../` → `/france/` (OK)

