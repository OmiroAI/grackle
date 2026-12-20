#!/bin/bash
# Build from the reviewed snapshot without copying a developer checkout.
set -euo pipefail
cd "$(dirname "$0")"
stage=$(mktemp -d)
trap 'rm -r -- "$stage"' EXIT
mkdir "$stage/src"
cp ../package.json ../package-lock.json ../LICENSE "$stage/"
cp ../src/{relay,config,app-token}.ts "$stage/src/"
cp Dockerfile main.mjs policy.mjs test.mjs "$stage/"
chmod 755 "$stage/src"
chmod 644 "$stage"/{*.mjs,*.json,LICENSE,src/*.ts}
docker build --pull=false -t grackle-restricted:local "$stage"
docker run --rm --network none --read-only --tmpfs /tmp grackle-restricted:local node --test test.mjs
