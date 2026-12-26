#!/bin/bash
# Refuse a commit after BASE that its author has not signed off under the
# Developer Certificate of Origin (CONTRIBUTING.md, Sign-off).
set -euo pipefail

base=${1:?usage: check-signoff.sh BASE}
commits=$(git rev-list --no-merges "$base..HEAD")
fail=0
for c in $commits; do
  who=$(git log -1 --format='%an <%ae>' "$c")
  signed=$(git log -1 --format='%(trailers:key=Signed-off-by,valueonly)' "$c")
  if ! grep -qxF -- "$who" <<<"$signed"; then
    echo "$(git log -1 --format='%h %s' "$c"): no Signed-off-by: $who" >&2
    fail=1
  fi
done
exit "$fail"
