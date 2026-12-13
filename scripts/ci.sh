#!/usr/bin/env bash
# Run only from a separately trusted checkout. The candidate is never checked out.
set -euo pipefail
: "${SEMGREP_BIN:?}" "${BASE_SHA:?}" "${HEAD_SHA:?}" "${RECORD:?}"
[[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ && "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ "$(git rev-parse HEAD)" == "$BASE_SHA" ]]
node dist/cli.js compare --repo . --base "$BASE_SHA" --head "$HEAD_SHA" \
  --policy examples/policy.json --original examples/original.json \
  --candidate examples/candidate.json --scanner "$SEMGREP_BIN" --out "$RECORD" --markdown
