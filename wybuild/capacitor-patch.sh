#!/usr/bin/env bash
# WyBuild runs this from the repository root after `npx cap sync android` (see wybuild-twa.yml).
# It guarantees the Onion native audio engine (Oboe + DfoxAudioPlugin) is wired into the Android project.
# If android/ was committed with the plugin already installed this changes nothing (the installer is idempotent).
set -euo pipefail
node native/install-android.mjs "${WB_ANDROID_DIR:-android}"
