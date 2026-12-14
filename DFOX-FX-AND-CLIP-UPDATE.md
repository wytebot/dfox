# DFOX effects and clip update

- Removed the Vocal Doubler category from the Effects page. The underlying chorus/doubler engine is retained for existing projects so saved sessions do not lose their settings.
- Increased the Punch card's transient, bass and saturation targets. The transient shaper now produces a stronger attack/body envelope; Tight Punch and Soft Punch remain differentiated by their transient and bass presets.
- Raised the clip-tool starting strengths for Denoise Voice (82%) and De-esser (68%). The spectral denoiser now applies stronger subtraction at higher strengths with a lower protective gain floor.
- Bumped the native stem cache version so previously rendered stems are not reused after the DSP change.

## Validation

This source update was made against the supplied ZIP. A production build and Android runtime verification were not run in this environment because the archive does not include `node_modules` and dependency installation was not performed.

## Remaining requested UI work

The supplied project still uses the Fade sheet with separate Fade in and Fade out controls and an Apply action. The requested single dual-ended fade control drawn across the top of each clip, with independently draggable front/back handles and live fade curves, is not implemented in this update. It needs a clip-level persistent fade model and timeline gesture integration; it should not be represented as complete until that is wired and tested.
