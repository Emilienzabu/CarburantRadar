#!/usr/bin/env bash
set -euo pipefail
mode=muse-codex/mode.txt
if ! cmp -s "$mode" <(printf 'actif\n') && ! cmp -s "$mode" <(printf 'actif'); then
  echo "Relevé en pause."
  exit 0
fi
cible=muse-codex/references.md
releve=${1:?}
test -f "$cible" && test ! -L "$cible" || exit 1
test -f "$releve" && test ! -L "$releve" || exit 1
printf '%s  %s\n' "${EMPREINTE:?}" "$releve" | sha256sum --check --status
cmp -n "$(wc -c < "$cible")" "$cible" "$releve"
if cmp -s "$cible" "$releve"; then exit 0; fi
cp "$releve" "$cible"
