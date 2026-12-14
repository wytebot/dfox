# DFox Studio Android build reliability patch

- Android emulator smoke tests now wait for a fully booted, responsive ADB emulator and retry transient offline/daemon transport failures before failing.
- Removed the unnecessary `adb root` restart from the smoke-test startup path.
- The custom `libdfoxaudio.so` link now explicitly requests 16 KB ELF LOAD-segment alignment.

The log's 32-bit `armeabi-v7a` `libc++_shared.so` alignment warning is not silently suppressed or claimed fixed here: it is a prebuilt NDK runtime library, not the DFox CMake target. The Google Play 16 KB compatibility requirement is for 64-bit devices; verify every `arm64-v8a` and `x86_64` library and AAB ZIP alignment on the next build. The existing log showed the 64-bit libraries aligned.

The unmapped Android permission warnings are retained for now rather than removing permissions without tracing which selected plugins declare them. CAMERA and RECORD_AUDIO are explicit app features; plugin-added permissions need a manifest/source audit in the canonical WyBuild project.
