#!/usr/bin/env bash
# Runs the browser tests in the Playwright image CI uses, on podman or docker:
#
#   scripts/e2e-container.sh                                   every project
#   scripts/e2e-container.sh --project=chromium layout.spec.js
#
# Arguments go to `playwright test`. SITE_AUDIT names site-audit.mjs, by default
# the clone beside this repo that layout.spec.js looks for. WORKERS (default 8)
# is shared by all the projects of a run. A failed run leaves its traces and
# report in e2e-logs/container-<pid>/.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
audit=${SITE_AUDIT:-$repo/../site-audit/site-audit.mjs}
if [ ! -f "$audit" ]; then
  echo "e2e-container: no site-audit at $audit; set SITE_AUDIT to site-audit.mjs" >&2
  exit 2
fi
audit=$(cd "$(dirname "$audit")" && pwd)/$(basename "$audit")

engine=$(command -v podman || command -v docker) || {
  echo "e2e-container: needs podman or docker" >&2
  exit 2
}

# Read from the workflow, so the image has one pin.
image=$(grep -oE 'mcr\.microsoft\.com/playwright:[^[:space:]]+' "$repo/.forgejo/workflows/ci.yml" | head -n 1) || {
  echo "e2e-container: no Playwright image in .forgejo/workflows/ci.yml" >&2
  exit 2
}

out=$repo/e2e-logs/container-$$
mkdir -p "$out"

# The copy, npm's cache and the browser profiles are thrown away with the
# container. On its own layer they cost hundreds of MB of disk writes a run,
# and the default log driver stores every request line the test server prints.
scratch=rw,exec,mode=1777
status=0
# The quoted script expands inside the container, not here.
# shellcheck disable=SC2016
"$engine" run --rm --init --ipc=host --pids-limit=-1 --log-driver=none \
  --tmpfs "/w:$scratch,size=2g" \
  --tmpfs "/tmp:$scratch,size=2g" \
  --tmpfs "/root:$scratch,size=1g" \
  --tmpfs "/var/lib/apt/lists:rw,size=256m" \
  --tmpfs "/var/cache/apt:rw,size=256m" \
  -e CI=1 -e SITE_AUDIT=/site-audit.mjs -e "WORKERS=${WORKERS:-8}" \
  -v "$repo:/src:ro" -v "$audit:/site-audit.mjs:ro" -v "$out:/out" \
  "$image" bash -c '
    set -euo pipefail
    # A checkout in use holds the data and secrets of an instance.
    tar -C /src --exclude=./.git --exclude=./node_modules --exclude=./e2e-logs \
      --exclude=./test-results --exclude=./playwright-report --exclude=./users \
      --exclude=./data --exclude=./gpx --exclude=./.env --exclude=./site-config.json \
      --exclude=./tools/config.json --exclude="./tools/*.db*" -cf - . | tar -C /w -xf -
    cd /w
    # Gone from the image in v1.66.0; tests/e2e/server.py needs it.
    command -v python3 >/dev/null || {
      apt-get update -qq
      apt-get install -y -qq --no-install-recommends python3 >/dev/null
    }
    npm ci --silent
    status=0
    npx playwright test --workers="$WORKERS" "$@" || status=$?
    if [ "$status" -ne 0 ]; then
      for d in test-results playwright-report; do
        [ ! -d "$d" ] || cp -r "$d" /out/
      done
    fi
    exit "$status"
  ' e2e "$@" || status=$?

# Empty after a pass.
rmdir "$out" 2>/dev/null || echo "e2e-container: traces and report in $out" >&2
exit "$status"
