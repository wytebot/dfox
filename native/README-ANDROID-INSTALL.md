# Native audio plugin: Android install (one time)

## Fast path (recommended)

```
npm install
npm run build
npx cap add android          # once
npm run native:install       # node native/install-android.mjs : does every step below, safe to re-run
npx cap sync android
git add android && git commit -m "Add android project with native audio" # commit it so this is never repeated
```

`npm run native:install` is idempotent, so running it on an already installed project changes nothing. WyBuild runs it too
(`wybuild/capacitor-patch.sh`), which is why a build still works if `android/` was committed without the plugin.

**How to confirm the native engine is really running:** open a project, tap Studio Settings, look at the first line of the
Audio group. It must say `Audio engine: native engine active · Oboe · … burst`. If it says "browser audio" it also tells you why
(plugin missing from the build, or the engine failed to start). The WyBuild build log additionally prints
`Native library libdfoxaudio.so packaged for: arm64-v8a …` and fails if the library is not in the APK.

## Manual steps (what the installer does)

Run after `npx cap add android` (or in your existing `android/` project). Paths are relative to the `android/` folder.

1. Copy the files
   - `native/android/cpp/*` -> `android/app/src/main/cpp/`
   - `native/android/java/com/dfox/studio/*.kt` -> `android/app/src/main/java/com/dfox/studio/`
   - `native/android/res/xml/network_security_config.xml` -> `android/app/src/main/res/xml/network_security_config.xml`
2. `android/app/build.gradle`
   - top of file, apply Kotlin if it is not already: `apply plugin: 'kotlin-android'` (Capacitor 7 templates already include it)
   - inside `android { ... }` add:
     ```
     buildFeatures { prefab true }
     externalNativeBuild { cmake { path "src/main/cpp/CMakeLists.txt" } }
     ```
   - inside `defaultConfig { ... }` add:
     ```
     externalNativeBuild { cmake { cppFlags "-std=c++17"; arguments "-DANDROID_STL=c++_shared" } }
     ```
   - inside `dependencies { ... }` add: `implementation 'com.google.oboe:oboe:1.9.3'`
3. `MainActivity.java` (or .kt): register the plugin BEFORE `super.onCreate`:
   ```java
   @Override public void onCreate(Bundle savedInstanceState) {
     registerPlugin(DfoxAudioPlugin.class);
     super.onCreate(savedInstanceState);
   }
   ```
4. `AndroidManifest.xml` must contain `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` (already required by the web mic), and the `<application>` tag needs `android:networkSecurityConfig="@xml/network_security_config"`. That file permits cleartext HTTP to `127.0.0.1` only, which the fast stem upload uses. Without it, uploads silently fall back to the slower Base64 bridge.
5. Install the NDK + CMake from Android Studio > SDK Manager > SDK Tools, then:
   `npm run build && npx cap sync android` and run the app.

If the plugin is missing or fails to load, DFox silently keeps using the Web Audio engine.


**PCM bridge format:** `clipChunk` accepts little-endian Float32 PCM. Keep the JS `Float32Array` transfer and JNI decoder in sync if this bridge is changed; do not convert stems to Int16 unless reduced-precision transport is explicitly desired.

**Fast stem upload + disk cache:** `start()` also returns `uploadPort` and `uploadToken`. The JS engine then POSTs raw Float32 PCM to `http://127.0.0.1:<port>/stem?id=&ch=&sr=&frames=&keyHash=` with an `X-Dfox-Token` header. The server listens on loopback only, checks the token and exact `Content-Length`, streams the body to `cache/stems/<keyHash>.f32` (20-byte header `DF32 | ch | sr | frames`, then Float32 LE) and loads it with `nLoadClipFile`. `loadCachedStem` reloads a stem from disk without any transfer, so unchanged stems are not re-rendered after an app restart. The cache is capped at 250 MB (least recently used files are deleted first). **Bump `STEM_VERSION` in `src/nativeAudio.ts` whenever the offline effect/plugin rendering changes**, otherwise old cached stems keep playing.

**Take download:** the loopback server also answers `GET /take?offset=&frames=` (same `X-Dfox-Token` header) with raw little-endian Float32, at most 1,048,576 frames per request. `readTake` in `src/nativeAudio.ts` uses it and falls back to the Base64 `readTake` bridge method if it fails.

**Mixing core:** the realtime mixer lives in `native/android/cpp/dfox_mix.h` (no JNI/Oboe). Test it on a laptop with `npm run test:native`.
