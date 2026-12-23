#!/usr/bin/env bash
set -euo pipefail
grep -qx actif muse-codex/fiches.txt || exit 0
test -n "$ATTENDU"
test "$(bash muse-codex/empreinte.sh)" = "$ATTENDU" || exit 0
python -B muse-codex/reponse.py
git diff --quiet -- muse-codex/pour-muse.md && exit 0
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git commit -m "Répondre à la demande de fiche vidéo" -- muse-codex/pour-muse.md
if git push origin HEAD:main; then
  exit 0
fi
# Un autre processus a pu publier entre la vérification et le push.
git fetch --no-tags origin refs/heads/main
base=$(git rev-parse HEAD^)
dernier=$(git rev-parse FETCH_HEAD)
git merge-base --is-ancestor HEAD "$dernier" && exit 0
test "$dernier" != "$base" || exit 1
git merge-base --is-ancestor "$base" "$dernier"
empreinte=$(bash muse-codex/empreinte.sh "$dernier")
if test "$empreinte" != "$ATTENDU"; then
  echo "Échange modifié, réponse suspendue."
  exit 0
fi
git rebase --onto "$dernier" "$base"
test "$(git diff --name-only "$dernier" HEAD)" = "muse-codex/pour-muse.md"
git push origin HEAD:main
