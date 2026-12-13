# DFox vocal power, crop and reverb stability update

- Live reverb and spring now share a single convolution bus per playback session instead of allocating a separate convolver for every amount/preset combination. This prevents reverberation-heavy projects from multiplying convolution CPU cost. The shared live reverb uses a common hall character; offline export continues to render the full per-track effect settings.
- Bass body and low harmonics, transient punch, and EQ intensity have stronger ranges. FX-card strength uses a steeper response so shorter slider travel is more audible.
- Auto Clean now runs adaptive denoise, residual-noise expansion, steadiness, leveling, stronger pitch correction, compression, de-essing, EQ, bass and punch, followed by peak limiting. Noise reduction is adaptive to the recording; it cannot recover detail that the microphone never captured and aggressive suppression can affect breaths/consonants.
- Added a delete icon directly on each track label.
- Added ruler drag selection and a Crop All Tracks toolbar action. It destructively keeps only the selected time window across every track; audio outside the selection is removed from the project and therefore cannot export. The project history supports Undo.

Physical-device testing is still required for Android WebView audio load, different microphone noise profiles, and final loudness/tonal safety.
