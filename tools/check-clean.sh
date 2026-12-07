#!/usr/bin/env bash
# Repository hygiene gate: prints every violation and exits 1; prints nothing and exits 0 when the tree is clean.
# Run it before every push (CI runs it too): `npm run check`.
#
# The patterns are assembled from fragments on purpose, so that this file does not contain the words it forbids.
cd "$(dirname "$0")/.." || exit 2

OLD_A='wo''und'              # the previous project's name, in any spelling: "<A> up", "<A>-up", "<A>_up", "<A>up"
HEADSET_A='Me''ta'           # the headset vendor, as a company or product name
HEADSET_B='Que''st'
HEADSET_C='Ocu''lus'
HEADSET_D='Hori''zon'
HEADSET_E='IW''ER'
ABBREV='w''u'                # the old two-letter key and prefix
PUBLISH='devvit'' publish'
# The one line that may name the vendor: the licence notice of @iwsdk/core, which its licence requires us to keep.
NOTICE_LINE="^THIRD_PARTY_NOTICES:[0-9]+:Copyright \\(c\\) ${HEADSET_A} Platforms, Inc\\. and affiliates\\.\$"

files() { git ls-files -co --exclude-standard -z 2>/dev/null; }
# The diagram SVGs carry their fonts as base64, where any letter pair turns up. They are scanned with that data removed.
scan() {
  files | xargs -0 grep -nI "$@" 2>/dev/null | grep -vE '^diagrams/[^:]*\.svg:'
  files | tr '\0' '\n' | grep -E '^diagrams/[^/]*\.svg$' | while IFS= read -r f; do
    sed -E 's/base64,[A-Za-z0-9+\/=]+//g' "$f" | grep -nI "$@" | sed "s|^|$f:|"
  done
}

{
  # 1 the old name, any spelling and case
  scan -iE "${OLD_A}[ _-]?up|${OLD_A}up"

  # 2 the headset vendor and products; the licence notice file may carry the vendor's copyright line, nothing else may
  scan -E "\\b${HEADSET_A}\\b|${HEADSET_A} Platforms" | grep -vE "$NOTICE_LINE"
  scan -iE "${HEADSET_C}|\b${HEADSET_B}\b" | grep -vE "$NOTICE_LINE"
  # npm package names of dependencies (the lockfile lists the ones our dependencies pull in) are not ours to rename
  scan -iE "\b${HEADSET_E}\b|\b${HEADSET_D}\b" | grep -vE "$NOTICE_LINE" | grep -v '^package-lock.json:' | grep -viE 'uikit-hori''zon'

  # 3 the old abbreviation (extras key, globals, prefixes, identifiers)
  scan -iE "\\b${ABBREV}|__${ABBREV}|\\.${ABBREV}\\b"
  scan -E "[a-z]${ABBREV^}\\b|[a-z]${ABBREV^}[A-Z]" | grep -v '^package-lock.json:'   # hashes in a lockfile contain any letter pair

  # 4 file and folder names; Blender sources never ship
  files | tr '\0' '\n' | grep -iE "${OLD_A}|(^|[/_.-])${ABBREV}([/_.-]|$)|\\.blend$"

  # 5 no outbound URL in the app code or the entry pages
  files | xargs -0 grep -nIE 'https?://' -- 2>/dev/null | grep -E '^src/' | grep -v '^src/client/public/'
  # 6 nothing that navigates away
  files | xargs -0 grep -nIiE 'youtube|youtu\.be|navigateTo\(|window\.open|location\.href *=|[v]ercel' -- 2>/dev/null | grep -E '^(src|tools|package\.json|devvit\.json)' | grep -v '^tools/check-clean.sh:'

  # 7 inside binary GLB files
  files | tr '\0' '\n' | grep -E '\.glb$' | xargs -d '\n' grep -alE "\"${ABBREV}\"|${OLD_A}" 2>/dev/null

  # 8 never publish: no launch script, no publish command in scripts or workflows
  scan -E "\"launch\"|${PUBLISH}" | grep -v '^tools/check-clean.sh:'

  # 9 the only Markdown file is README.md
  files | tr '\0' '\n' | grep -E '\.md$' | grep -v '^README\.md$'
} | sort -u > "${TMPDIR:-/tmp}/check-clean.$$"

if [ -s "${TMPDIR:-/tmp}/check-clean.$$" ]; then
  cat "${TMPDIR:-/tmp}/check-clean.$$"
  rm -f "${TMPDIR:-/tmp}/check-clean.$$"
  exit 1
fi
rm -f "${TMPDIR:-/tmp}/check-clean.$$"
