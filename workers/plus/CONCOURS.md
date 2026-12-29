# Clôture automatique du concours

Le Worker Plus peut fonctionner sans ChatGPT. Le déclencheur et la source privée restent désactivés dans le fichier de production du dépôt. Le relais éditorial public ne doit recevoir aucune inscription.

## Configuration par édition

Conserver la configuration effective du Worker, notamment ses liaisons, ses secrets et CONTEST_OPENS_AT avec fuseau. Le fichier du dépôt seul ne reproduit pas ces réglages. Après validation de la source en environnement isolé, fusionner les paramètres suivants avec la configuration effective. Remplacer les exemples et préserver les autres déclencheurs.

```json
{
  "triggers": {"crons": ["7,37 * * * *"]},
  "vars": {
    "CONTEST_OWNER": "compte_exemple",
    "CONTEST_AUTO_EDITION": "ouverture_en_millisecondes",
    "CONTEST_MAIL_LIVE": "1"
  },
  "services": [{"binding":"CONTEST_CHECKS","service":"verification-privee-exemple"}]
}
```

CONTEST_OWNER désigne le compte organisateur en minuscules sans @. CONTEST_AUTO_EDITION doit correspondre exactement à String(Date.parse(CONTEST_OPENS_AT)). Sa suppression désactive les prochains passages. BREVO_API_KEY reste un secret. Ne jamais utiliser un véritable destinataire pour les tests.

## Contrat privé

Le service interne reçoit un POST /verify contenant edition (ouverture Unix en millisecondes), owner et participants (liste des pseudos Instagram normalisés). Il doit vérifier chaque abonnement auprès d’une source autorisée. Une absence de preuve doit produire une réponse indisponible, jamais un faux négatif. Aucun accès aux courriels ni aux pseudos publics n’est nécessaire.

Exemple fictif de réponse HTTP 200 après quatre jours de participation.

```json
{"edition":1800000000000,"owner":"compte_exemple","checkedAt":1800345601000,"results":[{"instagram":"exemple_a","follows":true},{"instagram":"exemple_b","follows":false}]}
```

Autre possibilité si le fournisseur peut déposer le relevé privé dans Cloudflare KV, remplacer le service par une liaison CONTEST_REPORTS dédiée. Clé checks:<edition>, même JSON, expiration conseillée de 3 600 secondes. N’utiliser qu’une source. Restreindre l’écriture au fournisseur de confiance. Ne jamais déposer de relevé dans GitHub ou dans les journaux.

## Exploitation

Pendant les 24 heures suivant la fermeture, le traitement exige un relevé complet datant de moins d’une heure ou d’une heure exactement, établi après la clôture. Il refuse les doublons, les comptes inconnus et les réponses ambiguës. Une validation manuelle déjà présente suspend le tirage automatique. Le tirage et les validations sont enregistrés dans une même transaction. Une interruption entre le tirage et l’envoi laisse le lot en attente pour contrôle manuel.

- waiting indique un relevé absent ou invalide. configuration indique une source ou une configuration mail incorrecte.
- no_eligible indique qu’aucun participant ne remplit les conditions. Aucun lot n’est attribué.
- review, pending ou sending nécessitent un contrôle dans l’administration et, pour un envoi incertain, chez Brevo. Ne pas renvoyer automatiquement.
- sent indique l’acceptation par Brevo. La réception dans la boîte du gagnant reste à confirmer. Le planning vidéo existant peut alors sélectionner le pseudo public.

Tester avec `node --test workers/plus/test/*.test.mjs` depuis la racine. Le service de vérification Instagram réel reste à raccorder et à valider avant activation.
