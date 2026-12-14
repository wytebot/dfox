#!/usr/bin/env bash
# Emulator smoke test for the release APK and/or the APKs bundletool derives from the AAB.
# GitHub-hosted Android emulators can briefly report "offline" while adbd restarts/boots.
# Wait for a stable, boot-complete emulator and retry transient ADB failures before failing.
set -euo pipefail
PACKAGE="$(node -p 'require("./.wybuild-out/capacitor-meta.json").packageId')"
SMOKE=.wybuild-out/smoke
mkdir -p "$SMOKE"

ADB_WAIT_SECONDS="${WYBUILD_ADB_WAIT_SECONDS:-180}"
ADB_RETRIES="${WYBUILD_ADB_RETRIES:-5}"

select_emulator() {
  if [ -n "${ANDROID_SERIAL:-}" ]; then return 0; fi
  local serial
  serial="$(adb devices | awk '$1 ~ /^emulator-/ && ($2 == "device" || $2 == "offline" || $2 == "unauthorized") {print $1; exit}')"
  [ -n "$serial" ] || return 1
  export ANDROID_SERIAL="$serial"
}

wait_for_device() {
  local deadline=$((SECONDS + ADB_WAIT_SECONDS)) state boot
  adb start-server >/dev/null 2>&1 || true
  while [ "$SECONDS" -lt "$deadline" ]; do
    select_emulator || { sleep 2; continue; }
    state="$(adb -s "$ANDROID_SERIAL" get-state 2>/dev/null || true)"
    if [ "$state" = "device" ]; then
      boot="$(adb -s "$ANDROID_SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
      if [ "$boot" = "1" ]; then
        # Wait until package manager responds too; boot_completed can precede service readiness.
        if adb -s "$ANDROID_SERIAL" shell pm path android >/dev/null 2>&1; then
          echo "ADB emulator ready: $ANDROID_SERIAL"
          return 0
        fi
      fi
    else
      adb -s "$ANDROID_SERIAL" reconnect offline >/dev/null 2>&1 || true
      adb start-server >/dev/null 2>&1 || true
    fi
    sleep 3
  done
  echo "::error::Android emulator did not become ready within ${ADB_WAIT_SECONDS}s. ADB state: ${state:-not detected}; devices:"
  adb devices -l || true
  return 1
}

adb_retry() {
  local attempt=1 rc=1
  while [ "$attempt" -le "$ADB_RETRIES" ]; do
    wait_for_device || return 1
    if "$@"; then return 0; else rc=$?; fi
    echo "ADB command failed (attempt $attempt/$ADB_RETRIES, exit $rc): $*" >&2
    adb -s "$ANDROID_SERIAL" reconnect offline >/dev/null 2>&1 || true
    adb start-server >/dev/null 2>&1 || true
    sleep 3
    attempt=$((attempt + 1))
  done
  echo "::error::ADB command failed after $ADB_RETRIES attempts: $*"
  return "$rc"
}

wait_for_device

launch_and_check() { # $1 = label
  adb_retry adb -s "$ANDROID_SERIAL" logcat -c || true
  adb_retry adb -s "$ANDROID_SERIAL" shell monkey -p "$PACKAGE" -c android.intent.category.LAUNCHER 1 >/dev/null
  sleep 25
  adb_retry adb -s "$ANDROID_SERIAL" logcat -d > "$SMOKE/logcat-$1.txt"
  PID="$(adb_retry adb -s "$ANDROID_SERIAL" shell pidof "$PACKAGE" | tr -d '\r' || true)"
  [ -n "$PID" ] || { echo "::error::[$1] The app process exited during the smoke test."; exit 1; }
  if grep -E "FATAL EXCEPTION|UnsatisfiedLinkError|Plugin not found" "$SMOKE/logcat-$1.txt"; then
    echo "::error::[$1] Fatal startup or native-plugin error. Inspect logcat-$1.txt."; exit 1
  fi
  adb_retry adb -s "$ANDROID_SERIAL" shell uiautomator dump /sdcard/wybuild-ui.xml >/dev/null 2>&1 && adb_retry adb -s "$ANDROID_SERIAL" pull /sdcard/wybuild-ui.xml "$SMOKE/ui-$1.xml" >/dev/null 2>&1 || true
  if [ -f "$SMOKE/ui-$1.xml" ] && grep -q "WyBuild could not start" "$SMOKE/ui-$1.xml"; then
    echo "::error::[$1] The startup error overlay is on screen."; exit 1
  fi
  if [ -s .wybuild-out/native-libs.txt ]; then
    adb_retry adb -s "$ANDROID_SERIAL" shell cat "/proc/$PID/maps" > "$SMOKE/maps-$1.txt" 2>/dev/null || true
    while IFS= read -r LIB; do
      [ -n "$LIB" ] || continue
      grep -qF "lib$LIB.so" "$SMOKE/maps-$1.txt" || grep -E "nativeloader.*lib$LIB\.so.*: ok" "$SMOKE/logcat-$1.txt" >/dev/null \
        || { echo "::error::[$1] lib$LIB.so was not loaded by the running app."; exit 1; }
    done < .wybuild-out/native-libs.txt
  fi
  adb_retry adb -s "$ANDROID_SERIAL" shell screencap -p /sdcard/wybuild-smoke.png
  adb_retry adb -s "$ANDROID_SERIAL" pull /sdcard/wybuild-smoke.png "$SMOKE/screenshot-$1.png" >/dev/null
  echo "[$1] Emulator smoke test passed: process $PID stayed alive."
}

install_or_skip() { # command... ; an ABI mismatch means "not tested", never "passed"
  local attempt=1
  while [ "$attempt" -le "$ADB_RETRIES" ]; do
    wait_for_device || return 1
    if "$@" > "$SMOKE/install.txt" 2>&1; then return 0; fi
    cat "$SMOKE/install.txt"
    if grep -qE "NO_MATCHING_ABIS|No matching|ABI" "$SMOKE/install.txt"; then
      echo "::warning::Smoke test NOT RUN: this build has no ABI the x86_64 emulator can run. Add x86_64 to ABI filters or test on a device."
      return 2
    fi
    if grep -qiE "device offline|device not found|no devices/emulators found|cannot connect to daemon|protocol fault" "$SMOKE/install.txt"; then
      echo "Transient ADB transport failure during install; reconnecting (attempt $attempt/$ADB_RETRIES)." >&2
      adb -s "$ANDROID_SERIAL" reconnect offline >/dev/null 2>&1 || true
      adb start-server >/dev/null 2>&1 || true
      sleep 3
      attempt=$((attempt + 1))
      continue
    fi
    echo "::error::Install failed for a non-transient reason."
    return 1
  done
  echo "::error::Install failed after $ADB_RETRIES ADB retries."
  cat "$SMOKE/install.txt"
  return 1
}

TESTED=0
case "${OUTPUT:-both}" in apk|both)
  APK="$(find .wybuild-out/dist -maxdepth 1 -name '*.apk' ! -name '*-debug.apk' | head -1)"
  test -n "$APK" || { echo "::error::No release APK to smoke-test."; exit 1; }
  if install_or_skip adb -s "$ANDROID_SERIAL" install -r "$APK"; then
    launch_and_check apk
    adb_retry adb -s "$ANDROID_SERIAL" uninstall "$PACKAGE" >/dev/null || true
    TESTED=1
  else
    code=$?
    [ "$code" = 2 ] && exit 0
    exit "$code"
  fi ;;
esac
case "${OUTPUT:-both}" in aab|both)
  test -f .wybuild-out/app.apks || { echo "::error::bundletool APK set is missing."; exit 1; }
  if install_or_skip java -jar "$WB_BUNDLETOOL" install-apks --apks=.wybuild-out/app.apks --adb="$(command -v adb)"; then
    launch_and_check aab; TESTED=1
  else
    code=$?
    [ "$code" = 2 ] && exit 0
    exit "$code"
  fi ;;
esac
[ "$TESTED" = 1 ] || { echo "::error::Nothing was smoke-tested."; exit 1; }
