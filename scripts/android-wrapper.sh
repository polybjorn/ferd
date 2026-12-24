#!/bin/bash
# Fetches android/gradle/wrapper/gradle-wrapper.jar, which is not tracked: a
# binary in version control cannot be reviewed (OpenSSF Baseline OSPS-QA-05).
# The jar comes from the Gradle release tag named in gradle-wrapper.properties
# and must match the checksum Gradle publishes at
# https://gradle.org/release-checksums/ for that version.
#
# A Gradle bump changes three values together: distributionUrl and
# distributionSha256Sum in gradle-wrapper.properties, and WRAPPER_SHA256 here.
set -euo pipefail

WRAPPER_SHA256=621008afc4f5d59357fcf06ffa644dd5aade5e091bdc363742710445f73cdaf8

dir="$(cd "$(dirname "$0")/.." && pwd)/android/gradle/wrapper"
jar="$dir/gradle-wrapper.jar"

version="$(sed -n 's/.*gradle-\([0-9][0-9.]*\)-bin\.zip.*/\1/p' "$dir/gradle-wrapper.properties")"
[ -n "$version" ] || { echo "no Gradle version in gradle-wrapper.properties" >&2; exit 1; }

check() { echo "$WRAPPER_SHA256  $1" | sha256sum -c - >/dev/null 2>&1; }

if [ -f "$jar" ] && check "$jar"; then
  exit 0
fi

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
curl -fsSL --retry 3 -o "$tmp" \
  "https://raw.githubusercontent.com/gradle/gradle/v${version}/gradle/wrapper/gradle-wrapper.jar"
check "$tmp" || { echo "gradle-wrapper.jar for ${version} does not match the pinned checksum; update WRAPPER_SHA256 from https://gradle.org/release-checksums/" >&2; exit 1; }
mv "$tmp" "$jar"
trap - EXIT
echo "fetched gradle-wrapper.jar for Gradle ${version}"
