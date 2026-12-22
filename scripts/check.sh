#!/bin/bash
set -eu -o pipefail
cd "$(dirname "$0")/.."
for file in app/*.mjs app/public/*.js tests/*.mjs; do node --check "$file"; done
node tests/locales.mjs
node tests/translation.mjs
node tests/integration.mjs
node tests/hosting.mjs
node tests/upgrade.mjs
node tests/company.mjs
node tests/team-flow.mjs
node tests/connected.mjs
node tests/picker.mjs
if [[ "${1:-}" == "--fast" ]]; then exit 0; fi
node tests/language-ui.mjs
node tests/ui.mjs
node tests/features-ui.mjs
node tests/phone.mjs
node tests/mobile.mjs
ANNECY_DOMAIN=talk.example.invalid docker compose --env-file /dev/null config --quiet
node tests/https.mjs
