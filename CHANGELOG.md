## Payment flow and Pro unlock hardening (Dec 2026)

## Auto-mix retune + stronger panning
- Auto Mix: parametric vocal EQ (160/240/500/5k/8k/15k), 7.5 kHz de-esser (-26 dB, 4 dB max), +3 dB vocal gain, steady + leveler stage, two-stage "Vocal leveler" compressor.
- **Auto-pan now actually renders.** It was removed from the audio graph by the light-effects filter, so the Panning card's Auto pan did nothing. It is now allowed through (`RENDER_FX_KEYS`).
- FX page: new **Telephone** group (Telephone free; Light Phone, Old Phone, Tiny Handset Pro). Uses the EQ Telephone preset; the Strength slider in the dock fades it.
- Auto-pan is stronger: sweeps at least 70% of full width (100% at full amount), shaped LFO that lingers near each side, Hard ping 95% wide. Ping-pong echo pans fully L/R; chorus voices pan wider.


- Checkout moved into `billing.ts` (`beginCheckout`): 12 s timeout, one retry with a fresh ID token on 401, clear messages for 401/404/429/network errors, https-only checkout URLs, and a guard against double-opening.
- A pending order is remembered. When the payer returns (redirect, app resume or focus) the app polls `/api/billing/status` until the server reports a later expiry, then unlocks Pro, closes the paywall and confirms with a message. "Confirming your payment" notice with Check now / I didn't pay on the Pro page and the paywall.
- `/api/billing/status` calls are de-duplicated and retried once on 5xx. A definite "not active" answer is no longer treated as an outage.
- Server contract updated in `BILLING-SERVER.md`. The Flutterwave v4 backend is still not part of this repository.

## De-esser, Delay and Pro Auto Clean (Dec 2026)

- Clip menu: new **De-esser** (strength slider plus Soft / Strong / Air modes) that renders the same sibilance control as the effect rack into the clip. Free.
- Effects page: new **Delay** group (Slapback, 8th Note, Dotted Quarter, Ping-Pong free; Triplet Bounce, Right to Left, Slinky, Coin Drop, Long Tail Pro). Cards carry their own delay time and repeats. `echo` is now part of the light effect set so these are audible in playback, monitor and export.
- Auto Clean removed from the clip menu and the volume (mixer) card. It stays on the Effects page and is now **Pro**: free users can try it, export needs Pro (tracked as the "Auto Clean" Pro tool).

## Live Auto Tune (Dec 2026)

True real-time pitch correction while monitoring, via a new AudioWorklet (`public/dfox-tuner.worklet.js`).

- With the Pitch effect on and Monitor on, the live voice is corrected to the project's key/scale using the same YIN detector, note choice and strength curve as the offline Auto Tune. Strength and retune speed update live without rebuilding the tuner.
- Streaming design: causal retune smoothing + a period-synchronous delay-line shifter (TD-PSOLA-style jumps by whole source periods, cross-correlation refined). Adds about 9-19 ms in the monitor path only; the tuner is left out of the graph when Pitch is off.
- The recorded take is still the dry mic; the offline Auto Tune/Auto Balance remain the authoritative result.
- Falls back to untuned monitoring if AudioWorklet is unavailable. Service worker cache bumped to v7 (worklet precached).
- Tests: `npm run test:livetune` (accuracy, strength curve, bit-exact bypass, noise passthrough, block-size independence, NaN safety, latency, CPU, parity with the offline worker).
- Known limits: corrections capped at +-3 semitones; formants move with pitch; vibrato is reduced, not flattened (causal lag); not yet verified on a real phone/voice (see below).

## Studio effects: easy tier (Dec 2026)

Seven new effects, wired through the same shared graph builder as the existing rack, so live playback and WAV export match.

- **Bitcrusher** (Lo-fi grit, Arcade 8-bit, Crunch): bit-depth quantiser with band-limiting either side. True sample-rate reduction needs an AudioWorklet and is not included.
- **Auto-pan** (Smooth sweep, Fast flutter, Hard ping): LFO on a stereo panner; LFO is low-passed so Hard ping never clicks.
- **Ring modulator** (Robot voice, Metallic bell, Slow tremor).
- **Lo-fi tape** (Warm cassette, Worn VHS, Warped cassette): wow + flutter via a modulated delay, dull tape tone, hiss bed.
- **Vinyl crackle** (Dusty record, Heavy crackle, Old 78): additive seeded crackle bed; dry voice is untouched.
- **Filter sweep** (Low-pass sweep, Band-pass sweep, Slow tide): resonant filter swept by an LFO in cents.
- **Voice character** (Super high, Baby voice, Behind you): Super high (+5..+19 st) and Baby voice (+3..+10 st) raise pitch by playback rate like Pitch Shift (new `voiceSemitones`, used by `trackRate`); Behind you is a darker, pre-delayed, roomy voice.

Tests: `npm run test:effects` (mock-graph smoke test, `tests/test-new-effects.cjs`). Not yet run: `npm run typecheck`/`build` with dependencies installed, and listening checks on a device. None of the new effects are in the premium gate (`PREMIUM_EFFECTS`).

## Haptics, app lifecycle, boundary fades, strict typing
- `src/haptics.ts`: Capacitor Haptics in the app, Vibration API on the web. Used for record/play, mic clipping, export and preview results and long-press selection. Settings has a Haptic feedback on/off row.
- `src/lifecycle.ts`: `watchAppState()` uses Capacitor `appStateChange` in the app (needs `npm install` for the new `@capacitor/app` dependency) and `visibilitychange` on the web, de-duplicated. Going to the background stops audio, finalises a take, syncs the transport UI and saves the project immediately.
- Fades at every boundary: 4 ms ramps at every clip start, end and seek point (before the effects, so reverb/echo tails ring out), a 20 ms session fade on stop and seek instead of cutting sources, 4 ms ramps at both edges of native stems, and a short head/tail ramp on exported mixes and stems.
- No `any` in `src`: typed worker replies, IndexedDB rows, archive manifest, `unknown` catches, wake lock via the DOM type. `npm run check:any` enforces it and runs in `build:strict`.

## Stem export + channel-strip controls
- Export: sample-rate selector (44.1 / 48 kHz) and "Save stems (ZIP)": one WAV per audible track, same length, post-fader and pre-master-bus, plus `stems.json`. A stem that exceeds full scale is written as 32-bit float instead of being clipped. `engine.renderStems()` shares `wireTrack()` with `renderMix()`.
- Per-track input trim (-24..+12 dB, before the effects chain) and reverb / echo sends (post-fader, shared buses; included in mix and stem exports). Sends play through Web Audio, so sessions that use them bypass the native Oboe mixer.
- Parametric EQ (4 bands: gain, frequency, Q) as an EQ mode; reverb shape overrides (decay, pre-delay, damping). All stored in the project, saved settings and `.dfox` archives.

## Metering suite (studio-grade phase 2)
- New `src/metering.ts` (pure maths, unit-tested): IEC-style digital peak ballistics (instant attack, 20 dB / 1.7 s fall, 1.5 s peak hold), VU-style RMS (300 ms), latching clip indicator, stereo phase correlation (-1..+1), momentary (400 ms) and short-term (3 s) BS.1770 loudness, log-spaced spectrum bars and 7-band tonal balance.
- New `src/meterTap.ts`: taps the post-limiter master output (ChannelSplitter -> L/R AnalyserNodes, plus K-weighting BiquadFilterNodes -> AnalyserNodes for LUFS). The spectrum is Meyda's amplitudeSpectrum (AnalyserNode FFT fallback). It is wired into the graph only while the panel is open, so a closed panel costs nothing. Falls back to the native engine's peak when Oboe owns playback.
- New `components/Meters.tsx`: one canvas drawn from its own requestAnimationFrame loop reading `engine.meter.state`; no React state, no re-renders. Peak + RMS bars with hold, clip LEDs (tap to reset), phase meter, limiter gain reduction, LUFS M / S, spectrum, tonal balance. Low-end devices draw at half rate with a slower spectrum.
- Studio top bar: new "Level meters" button (Activity icon), state remembered in localStorage.
- `npm run test:dsp` now runs the limiter, master-render and metering tests.

## Master bus (studio-grade phase 1)
- New `src/masterBus.ts`: Master Mix -> layer trim -> Glue Compressor (2:1, 30 ms attack, level-neutral) -> Master EQ (20 Hz subsonic HPF + low shelf / mid bell / high shelf, +/-9 dB, zipper-free) -> look-ahead true-peak limiter. `engine.setMasterEq()` drives the EQ.
- New `public/dfox-limiter.worklet.js`: AudioWorklet brickwall limiter, 3 ms look-ahead, 4x Catmull-Rom inter-sample peak detection, stereo-linked, program-dependent release, ceiling -1 dBTP default. Reports gain reduction / peaks to `engine.masterBus.grDb` in batched MessagePort updates (no React state). A DynamicsCompressor stands in until it loads and takes over again if the processor errors.
- Export now uses the same graph (master fader, layer trim, glue, EQ) and then the same worklet in an offline pass. `src/masterRender.ts` iterates makeup gain against the BS.1770 measurement (max +12 dB, up to 3 passes), then guards the final true peak. `engine.lastMaster` holds LUFS / dBTP / gain; the preview toast shows them. JS limiter fallback if offline worklets are unavailable.
- Calibration clicks now play through the master bus so the measured round trip includes the limiter look-ahead.
- Service worker v6 pre-caches both worklets. Tests: `npm run test:dsp` (limiter) and tests/test-master-render.cjs.

## Compact timeline
- No gap between track labels and clips: the white line starts at the left edge and eases to the middle during play/record, then the tracks scroll under it. Tap the ruler to place the line.
- Removed the Add voice track row (still in the track menu, and new takes add a track automatically).
- Shorter track rows.

- Gap fix: clips can be snapped to the label with 'Snap to start' (clip menu / track actions, beats included); dragging within 0.25s of the start snaps to 0.
- Toolbar: new 'Play from beginning' button (skip-back icon) restarts playback from 0:00.
- Toolbar: new Auto Balance button (sparkles). Detects the beat's key, auto-tunes vocals to it, sets tone (EQ/de-esser/compressor) from the voice's brightness, and levels vocal, choir and instrumental so the voice sits clearly on top. One Undo reverts it.
- Mic repair on every take (any device): rebuilds clipped/distorted peaks, removes DC + rumble, adds bass body (more on thin phone mics), tames harsh 3 kHz; warns when the mic is clipping. Bass boost now on by default for voices (Warmth, 42) and set on recorded / Auto Balanced vocals.
- Android compatibility / smooth audio: device-tier detection (perf.ts) → bigger audio buffers + start margin and a lighter LIVE effect chain on weaker phones (export stays full quality); screen wake-lock + audio auto-resume while playing/recording; waveform canvas capped so long clips no longer lag or blank; UI updates throttled on low-end; build targets older Android WebViews (Chrome 70+). Override: localStorage 'dfox.perf' = high|mid|low.
- Playhead (white line): drag the knob/line anywhere, tap the ruler or an empty spot in a track lane to place it. It stays where you put it during play/record (tracks scroll under it). Zoom keeps it in place.
- Deploy safety: 'npm run build' no longer blocked by type errors (use build:strict to typecheck); Settings shows the build time; service worker v3 reloads automatically on a new deploy.

## Auto Balance uses the smooth chain; manual edits win
- Auto Balance applies the Smooth Afrobeats chain in order: clean (high-pass 80 Hz, gate), tune (note correction at 35% blend), compress, sweeten (EQ, de-esser, saturation), space (reverb 22%, echo 8%, stereo 15%).
- Any effect you change by hand (its panel, the card, add, remove, or a preset) is recorded and skipped by Auto Balance from then on.
- Brightness-based EQ and de-essing still adjust slightly around the chain values.
- src/autoChain.ts also holds Smooth R&B / Gospel and Smooth Rap / Drill for later selection. Afrobeats is the default.
- Not included: the notes' Voloco settings, the double-vocal trick, and separate low/mid/high EQ (the app has one EQ amount with preset shapes).

## MP3 / M4A export
- New `src/compressedExport.ts`. MP3 uses lamejs (`@breezystack/lamejs`, new dependency: run `npm install`), encoded in 1152x24-sample slices that yield to the UI. M4A uses WebCodecs `AudioEncoder` (AAC-LC) plus a dependency-free MP4 muxer (`muxM4a`, moov-first so files stream). M4A is offered only where the device/WebView can encode AAC; otherwise the option is disabled.
- Preview screen: Format (WAV / MP3 / M4A) and Bitrate (128-320 kbps) selectors; WAV keeps bit depth. Both compressed formats encode the already-mastered preview buffer (-14 LUFS, -1 dBTP), same Pro gate as WAV.
- `muxM4a` was verified with ffprobe/ffmpeg decode. MP3 and WebCodecs AAC paths need an on-device test (no npm registry access here).

## Parameter automation (volume + pan)
- New `src/automation.ts` (pure, unit-tested: `npm run test:automation`): per-track lanes of time/value points, linear between points, held before the first and after the last. A lane with points replaces that parameter's static fader; clip-level volume/pan still apply on top.
- Live playback schedules lanes on the clip gain / panner (`scheduleLane`, sample-accurate, restart-free). Editing points while playing reschedules from the playhead without a gap; clearing a lane hands control back to the fader without a jump. Offline renders (WAV / MP3 / M4A mix, stems) use the same scheduling, so exports match playback.
- Like sends, automation plays through Web Audio, not the native Oboe mixer (the native stems carry one static gain/pan each). Adding the first lane while native playback is running swaps to Web Audio seamlessly.
- Editor: FX page > Fine-tune effects > Automation (`components/Automation.tsx`). Tap to add a point, drag to move, select + Point to delete, Clear to remove the lane. One undo step per edit.
- Saved in the project (IndexedDB) and in `.dfox` archives (`automation` per track). Reset track clears it. Combining tracks is blocked while they have automation (it would be lost); combining clips on one track leaves the lane in place.
- Not included yet: recording fader moves live (Write/Touch mode), effect-amount lanes, per-clip lanes.

## Interface polish (capsule controls)
- `styles.css`: new "Professional polish layer" appended at the end (styling only, no markup or layout changes beyond the export selects).
- Capsule buttons everywhere (`.btn`, small and large sizes), solid blue primary with white text (AA contrast), working hover, disabled and keyboard-focus states. Icon buttons are circles.
- FX tabs, chips and the tools rail are capsules with a filled-blue selected state; the automation Volume/Pan switch is a segmented capsule.
- The bottom dock is a floating capsule rail; search box, text input, selects (custom chevron) and toasts are capsules.
- Removed leftover purple (export preview card, Pro page, premium list, old hover colour) so one blue accent is used throughout. Softer cards, sheets and shadows, translucent top bar, larger slider thumbs, `prefers-reduced-motion` support.
- Fixed: the export format/bit-depth/bitrate selects were being laid out as a flex row by an older `.premium-usage>div` rule; they are now a clean two-column grid.

## Pro billing: daily plan, naira prices, enforced expiry
- New Daily plan ($0.50 / 24 h). Every price (menu card, Pro page) shows its naira equivalent; rate comes from the server (`usdNgnRate`) or `VITE_USD_NGN_RATE`.
- `src/billing.ts`: server-verified entitlement with expiry, clock-rollback guard, offline grace only inside the paid period, auto-lock at period end, re-check on focus and before each export. Previously `isPro` was never set to true.
- Pro page shows active plan, time left, and "Extend". See `BILLING-SERVER.md` for the endpoints the backend must provide.

## Native features and gestures
- `src/nativeFeatures.ts`: Android hardware back button / browser back closes the top-most layer (modal, search, menu, panels) then steps back through screens; at the library, press back twice to exit.
- Left-edge swipe goes back (opens the menu on the library); swipe left closes the menu. Ignored on sliders and while a take is recording or playing.
- Status bar styled for the dark UI. "Share mix" on the preview screen uses the native share sheet (same Pro gate as saving).

## Vocal tone plugins connected
- Mud cut, Presence and Air (`src/plugins.ts`) are now part of every track's chain (live, preview/stems, WAV/MP3/M4A export), applied before the effects chain. Amounts are 0 = off, each limited to about 3 dB.
- New "Vocal tone" sliders in FX > Fine-tune. Settings are saved with the project, with saved track settings, reset with "Reset track", and included in `.dfox` archives (imports are sanitised).

## Vocal Polish button
- FX page > Vocal Polish (Light / Balanced / Strong, Re-polish, Undo). Runs the existing `vocalPro.ts` chain (clean between phrases, parallel compression, level lift, stereo width, soft ceiling) on the selected vocal track's clips.
- Non-destructive within the session: re-polishing starts from the pre-polish take (no stacking); Undo restores it. Auto Tune re-applies the polish after re-tuning. After a reload the polish is baked into the saved take (undo is unavailable then).

## Tighter track layout
- The beat track no longer sticks to the bottom of the timeline: it sits right under the last voice layer. Track rows are shorter (66 px) so more layers fit on screen.

## Record into any layer
- Tap a layer's label to arm it (red edge and "Armed" status); tap again to disarm. Add layer still creates and arms a new empty layer. Beat tracks cannot be armed.
- Recording into an armed layer that already has a take replaces that take and keeps the layer's name, colour, level, pan and effects. The old take does not play back during the recording, so it cannot bleed into the mic. Undo restores it.

## Sub-effects in the dock
- Mud cut, Presence, Air (Vocal tone) and Reverb send / Echo send are now individual effects: each has its own entry in the dock + picker, its own dock icon and its own slider.
- They use the existing `track.plugins` and `track.sendReverb/sendEcho` fields, so the Fine-tune sliders stay in sync and saved projects need no migration. A sub-effect is on while its value is above 0.
- Code: `SUB_FX` registry and `withSubFx` helpers in `src/lib.ts`; `setSubFx/addSubFx/removeSubFx` in `src/useStudio.ts`; picker section, `SubFxPanel` and dock wiring in `src/screens/Studio.tsx`.

## Voice / Ring mod / Filter sweep split
- Voice character, Ring modulator and Filter sweep each held three different effects behind one slider. They are now nine separate effects (Super high, Baby voice, Behind you; Robot voice, Metallic bell, Slow tremor; Low-pass, Band-pass, Slow tide sweeps). Each has its own switch and slider, shows in the + picker and the dock, and several can run together.
- Projects saved with the old `voice`, `ringmod` or `filtersweep` keys are moved onto the matching new effect when loaded or imported (`migrateEffects` in `src/audio.ts`).

## Performance pass for slow and fast devices
- Adaptive audio latency hint, native poll interval and metronome lookahead by device tier.
- Frame-time governor that automatically calms the UI on struggling devices.
- Transform-based playhead, cached layout reads, change-only DOM writes, gated live-waveform repaint, coalesced clip waveform redraws.
- Lazy screens, deferred Firebase, on-demand JSZip, React vendor chunk, cache-first hashed assets (service worker v8).

## Auto Clean steadies shaky voices
- New `steadyVoice` step (offline worker): inside each detected note the pitch contour is averaged over ~130 ms to remove wobble, jitter and fast tremor-vibrato, capped at 80 cents per frame; real note changes and slides are kept and nothing snaps to a key. Loudness wobble is pulled toward the slow level curve only above the noise floor.
- Auto Clean order: repair -> denoise -> steady voice -> gate -> limiter. Tests: `npm run test:steady`.

## Legal pages for Play Store
- Menu and Settings: collapsible "Legal & policies" group with seven full pages (Privacy, Terms, Subscriptions & Refunds, Data & Account Deletion, Permissions & Data Safety, Copyright & Content, Open-source Licenses). Text is a separate lazy chunk (`src/legal/legal.json`).
- In-app deletion: "Delete data on this device" and "Delete my account and data" (server erase + Firebase user + local wipe, with re-sign-in when Firebase requires it).
- `npm run legal:pages` writes public web copies (`public/legal/*.html`) for Play Console URLs; `npm run check:legal` blocks the strict build while placeholders remain. See PLAY-STORE-LEGAL-CHECKLIST.md.


## Effect-card wiring audit

- Keep effect-card edits and removals synchronized with the track's saved preset base so removing a preset cannot resurrect removed effects.
- When a new effect card takes over a shared effect slot, retain the older card only for effects it still controls.
- Count only rendered effects from Pro effect cards in export gating; unrendered chorus, saturation, and stereo toggles do not independently create a Pro export block.

### FX strength response
- Reworked effect-card strength mapping with a perceptual curve so short slider movements create a clearly audible increase instead of barely changing the sound.
- Kept zero strength fully off and 100% at the card's authored maximum; reverb room-size character remains intact while its wet mix follows the stronger curve.
- Added regression coverage for low, mid, full and zero strength, including Spring Reverb.

## Beat-synced delay
- Delay cards: Beat Sync 1/4, 1/8, Dotted 1/8, 1/16, Triplet and Ping-Pong. The delay time is worked out from the Studio tempo (the same BPM the metronome and grid use), so repeats land on the beat.
- Changing the tempo re-times every synced delay automatically (one undo step; nothing happens when no delay is synced).
- Divisions too long for the 1.4 s delay line (very slow tempos) are halved until they fit.

## Robustness pass
- Saving: the session-only crop data (`trimFull`) is stripped from the stored clip, so a cropped clip saves and reloads like any other (without it, the save would have tried to store a raw AudioBuffer). It also counts toward the undo-history memory budget.
- Stem re-render rests between slices only while playing/recording and never while the app is in the background.
- Crop: a clip can never be cut below a few milliseconds or past the end of its take.
- New test: `npm run test:sync` (tempo maths, synced cards, delay tails). `test:effects`, `test:fades`, `test:fxcards`, `test:automation` still pass.

## Instant effect changes (2026-12-15)
- Effect Mix sliders now move the wet/dry gains in place on the live graph: no rebuild, no restart, heard as you drag (`updateLive` + wet/dry registry in `audio.ts`).
- Any other effect change while playing hops onto the live Web Audio graph immediately instead of waiting for a native stem re-render, and rebuilds seamlessly after ~60 ms (was 900 ms for slider drags, 220 ms for toggles). Native playback takes over again 1.4 s after the controls rest (`beginLiveEdit`).
- Live monitor chain rebuild during a drag: 120 ms -> 40 ms.

## Reverb stutter pass (2026-12-15)
- Reverb Mix and Amount now move in place on the live graph (no rebuild). The shared room is fixed per preset, so only the preset needs a new room.
- Rebuild pause after a non-in-place change is 220 ms in Smooth mode / low tier (60 ms otherwise): one rebuild per burst of slider moves.
- Smooth mode no longer hands playback back to native after an edit: the stable live graph keeps playing, so no stem render or switch-over can interrupt it.

## Adaptive noise guard (2026-12-15)
- New `dfox-voice-gate.worklet.js` (live monitor and web recording) and `src/voiceGate.ts` (finished native takes): a gate that learns the input's own noise floor (lowest level of the last ~3 s), opens ~12 dB above it and closes to -30 dB between words. Hiss ("sss"), breath and room "ahhh" noise are removed at any mic gain; the old fixed -42 dB threshold missed noise once the level was raised.
- It runs ahead of the existing band-split hiss expander. Same Studio setting, now named "Noise guard". Applies the next time the mic starts or you record.
- Synthetic test: noise from -55 to -35 dB dropped about 29 dB between phrases at every level, voice level unchanged.
