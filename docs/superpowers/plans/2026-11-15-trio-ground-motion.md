# Smooth Touring ground motion

**Goal:** Remove ground stutter while keeping the high-resolution wire stage and
performer contacts on one shared support curve, with a fixed side-view camera.

**Findings:** The current slice-by-slice presentation offset recenters the entire
floor/cast every 90 world pixels (about 409 ms). Separately, the foreground ignores
render interpolation and displays the last 120 Hz actor tick on faster screens.
The 48-pixel mesh phase wraps correctly; it is not the source of the jump.

- [x] Capture before/after consecutive motion and quantitative point traces.
- [x] Add Touring-only continuous support through existing slice centers, with
  exact line vertices shared by physics contacts and the foreground mesh. Keep
  the inherited geographic/legacy ground unchanged.
- [x] Anchor the physical presentation to the base support height, interpolate
  horizontal travel, and compensate rendered actor contacts from the same
  displayed world coordinate without mutating physics or seek history.
- [x] Verify 60/144 Hz motion, slice/mesh boundaries, grounded contact, replay,
  normal/reduced-quality render/export fit, bounded operations and residency.
- [x] Run relevant/full tests, lint, modules, staging and benchmark comparison;
  get a fresh review and update the existing feature PR with evidence and gaps.

No merge, deployment or changes to Midio Pixel. Keep artifacts under `.smoke/`;
software/browser evidence does not establish physical JOYING delivery.
