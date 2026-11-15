# Touring Trio: performers first

The November 14 product correction supersedes the landscape-first emphasis in
the initial synthesis. Midio Pixel remains a separate active repository. Touring
Trio is the trio side scroller, with the land supporting their performance.

The subsequent [real-range backdrop](touring-trio-real-range.md) replaces the
procedural background described in this release record. The physical foreground
contract remains in force.

## Rendering contract

- Midio, Broshi and Midasus use large futuristic wireframe bodies. The physical
  foreground uses the same visual language and shared ground support curve.
- Bodies and the foreground draw directly into the final display/export fit,
  after the pixel backdrop and before the optical finish. They never pass through
  the small terrain raster. Capture redraws their vectors at the target size.
- Pixel ranges scroll horizontally behind the trio. The camera stays fixed at
  water level. This version keeps procedural ranges, with reduced mountain relief
  and contrast. Real range profiles are valid future backdrop sources; a range
  can supply a long pixel panorama without taking over character framing or
  requiring a moving terrain camera. No new geography loader ships in this change.
- Physical support is at 84% of stage height, giving the performers more room.
  The stage is a dark triangulated wireframe surface, rather than painted land.
  Midio and Broshi retain support during deformation and tumbles. Midasus retains
  her choreography, voyages and persistent sky writing.

## Cost and verification

The foreground uses direct Canvas vector strokes and a bounded batched stage
mesh. It introduces no canvas buffer, terrain GPU scene or readback. Quality
shedding reduces stage mesh rows. Existing graphics admission and export policy
remain in force. Browser measurements are operation/residency evidence, not
claims about delivered frame rate on physical hardware.

Focused tests cover the output-resolution draw order, one cast draw per frame,
capture redraw at a different resolution, shared physical support, deterministic
seeks and isolation of the inherited landscape comparison. Real-audio renders
and final validation results are recorded below before release.


## Browser evidence

Isolated Chromium 156, muted, SwiftShader; canonical private Dual Summits audio
(SHA-256 `c2d1c716391a16c0a789866d11dd288366fcf8b63caf30f9d1030d48e1d27e24`).

- `.smoke/trio-hero-final`: five song checkpoints at 8, 64, 180, 340 and 500s,
  1280x720, Classic+ background. All performers represented; 1,648–1,995 counted
  Canvas operations, no terrain GL draws/readbacks or DEM requests. Peak accounted
  graphics residency 78.21 MiB. Direct/repeated seek pixels and state match.
- `.smoke/trio-release-1080`: after the exact support-contour correction, 64 and
  340s at 1920x1080, Classic background, quality 6. Passed with 1,397/1,439 counted
  Canvas operations, no terrain GL draws/readbacks or DEM requests. Peak accounted
  graphics residency 67.62 MiB; repeated seek pixels and state match. These captures
  deliberately combine a coarse backdrop with full-resolution wireframe bodies.
- Independent review caught the render-only support slope. The stage now follows
  the real piecewise-constant GroundField boundaries. Reviewer verified the original
  failing 17,683ms frame and 3,600 body-contact samples: maximum mismatch 0px.
  No remaining P1/P2 findings.
- Export composition tests additionally cover a native-grid-sized display: the
  pixel capture source stays free of previously painted bodies, preventing a
  pixelated duplicate underneath the fresh export vectors.

These are operation counts and accounted graphics allocations, not physical-device
FPS or whole-browser memory measurements. No physical Android device was tested.


## Release checks

- Node 24.22.2 full suite: 5,758 tests, 5,738 passed, 20 skipped, 0 failed
  (`.smoke/trio-full-tests-final.log`). The first run exposed LF line endings and
  an inherited launch-link expectation; both were corrected before the clean run.
- ESLint passed; all 489 tracked source modules parse and link; production staging
  verified the pinned assets. `git diff --check` passed.
- Independent review and the exact-contour follow-up found no remaining P1/P2.
- Deployment target remains the existing Touring Trio static site in Ashton's
  workspace. Midio Pixel's remote HEAD remains
  `34b307836b9ab2eb7e11c326b008803d3d670606`; no changes were pushed to that repository.

The subsequent [ground motion correction](touring-trio-ground-motion.md) replaces
the stepped support with a shared continuous curve and stable presentation base.
