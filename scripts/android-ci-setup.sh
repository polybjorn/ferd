#!/bin/bash
# Prepares a forge job on the docker label (Debian) to build the Android app:
# a JDK, and an SDK directory holding only the accepted license. AGP then
# downloads the platform, build-tools and platform-tools the build names, so
# nothing here pins an SDK version that android/ would have to keep in step.
set -euo pipefail

sdk=/opt/android-sdk
apt-get update -qq
apt-get install -y -qq --no-install-recommends openjdk-21-jdk-headless >/dev/null

# The hash of the Android SDK license text, as `sdkmanager --licenses` writes
# it. The current cmdline-tools no longer write one and AGP still asks for it.
mkdir -p "$sdk/licenses"
printf '\n24333f8a63b6825ea9c5514f83c2829b004d1fee' > "$sdk/licenses/android-sdk-license"

echo "ANDROID_HOME=$sdk" >> "$GITHUB_ENV"
