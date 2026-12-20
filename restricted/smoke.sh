#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
d=$(mktemp -d)
trap 'rm -r -- "$d"' EXIT
umask 077
cat > "$d/.env" <<'FIXTURE'
SLACK_APP_ID='ATEST'
SLACK_APP_TOKEN='xapp-test'
SLACK_BOT_TOKEN='xoxb-test'
GROK_WEBHOOK_URL='https://grok.com/fixture'
GROK_WEBHOOK_KEY='fixture'
FIXTURE
docker run --network none --rm --read-only --tmpfs /tmp --tmpfs /state:uid=1000 \
  -v "$d:/access:ro" -v "$PWD/profile.example.json:/app/restricted/pilot.json:ro" \
  -v "$PWD/smoke.mjs:/app/restricted/smoke.mjs:ro" grackle-restricted:local node smoke.mjs
