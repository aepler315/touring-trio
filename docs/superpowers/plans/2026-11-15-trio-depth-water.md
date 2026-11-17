# Trio visibility, ridge depth and reflecting water

**Goal:** Keep Midio readable through acrobatics, restore the moving Dancing
Ridge and reflected water, and replace repeated triangular mountain faces and
the straight far shore with branching foothills.

**Design:** Retain the measured Teton skyline and finite heard-time pan. Its
interior spurs and headlands are artistic interpretation, anchored to source
stations rather than regenerated per frame. They do not claim measured depth.
The fixed water-level camera, shared physical support and output-resolution
wireframe performers remain unchanged. Restore the old music-deformed ridge
without allocating procedural strip bitmaps. Reflect the completed scenery
before the physical foreground and performers, using bounded canvas self-blits.

**Implementation:**

- [x] Reproduce Midio's collapsed backflip pose and add a visibility regression;
  correct its rotation without replacing the actor or choreography.
- [x] Test source-anchored spur branching, varied shoreline and bounded drawing
  in `TouringRangeBackdrop.js`; replace the regular triangle facets.
- [x] Restore L2 dance motion in a focused painter; replace floating triangular
  debris with small glints, preserving deterministic particle physics.
- [x] Restore reflecting water in a focused allocation-free output painter,
  clipped around headlands and run before the high-resolution cast.
- [x] Compare matched real-audio renders, repeated seeks and operation/residency
  costs at normal and reduced quality. Review consecutive Midio poses.
- [x] Run relevant and full tests, lint, module checks and production staging;
  get a fresh review and prepare focused commits and PR evidence.
  Delivery status is recorded in `docs/touring-trio-depth-water.md`.

No changes to the separate Midio Pixel repository. No merge or deployment is
part of this task. Captures remain under `.smoke/`; physical JOYING performance
must be reported as unrun unless independently measured.
