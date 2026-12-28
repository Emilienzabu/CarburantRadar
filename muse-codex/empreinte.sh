#!/usr/bin/env bash
# Empreinte des entrées relues, indépendante des autres commits du site.
set -euo pipefail
git ls-tree "${1:-HEAD}" -- muse-codex/{pour-codex.md,pour-muse.md,fiches.txt,reprise.py,reponse.py,messages.py,brouillon.py,envoyer.sh,empreinte.sh} .github/workflows/fiches-muse.yml | git hash-object --stdin
