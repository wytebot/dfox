# Native audio plugin: Android install (one time)

Run after `npx cap add android` (or in your existing `android/` project). Paths are relative to the `android/` folder.

1. Copy the files
   - `native/android/cpp/*` -> `android/app/src/main/cpp/`
   - `native/android/java/com/dfox/studio/*.kt` -> `android/app/src/main/java/com/dfox/studio/`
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
4. `AndroidManifest.xml` must contain `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` (already required by the web mic).
5. Install the NDK + CMake from Android Studio > SDK Manager > SDK Tools, then:
   `npm run build && npx cap sync android` and run the app.

If the plugin is missing or fails to load, DFox silently keeps using the Web Audio engine.


**PCM bridge format:** `clipChunk` accepts little-endian Float32 PCM. Keep the JS `Float32Array` transfer and JNI decoder in sync if this bridge is changed; do not convert stems to Int16 unless reduced-precision transport is explicitly desired.
