# Crop interaction smoothing

- Coalesces crop-preview React state updates to at most one per animation frame.
- Keeps pointer movement calculations in the gesture ref, avoiding a render for every raw pointer event.
- Cancels pending preview frames and edge-scroll animation on pointer cancellation/unmount.
- Commits the final crop value once when the pointer is released.

The full production build was not run because dependencies are not installed in this environment.
