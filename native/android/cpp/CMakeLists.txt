cmake_minimum_required(VERSION 3.18)
project(dfoxaudio)
set(CMAKE_CXX_STANDARD 17)
find_package(oboe REQUIRED CONFIG)
add_library(dfoxaudio SHARED dfox_engine.cpp)
# Keep the custom JNI library loadable on Android 15+ devices using 16 KB pages.
# NDK r28+ also emits 16 KB alignment by default; this explicit linker option
# protects builds that use a different NDK/linker configuration.
target_link_options(dfoxaudio PRIVATE "-Wl,-z,max-page-size=16384")
target_link_libraries(dfoxaudio oboe::oboe log android)
