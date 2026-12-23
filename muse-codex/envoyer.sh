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
git push origin HEAD:main
