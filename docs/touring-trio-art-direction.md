# Landscape art direction follow-up

The owner requested repairs to the shown rendering artifacts and a rework of the
overall look, preserving the water-level side scroller and three performers.

## Diagnosis and resulting behavior

The old touring renderer deformed a sliced bitmap, then shaded a separately
smoothed outline. Where the two silhouettes disagreed, opaque white in a
multiply gradient landed on transparency. Canvas multiply over transparency
retains that white source, producing the broad white cutouts. Independently
sheared slices also left vertical column seams. A controlled real-audio render
at 64 seconds retained the bands with snow disabled and removed them with the
multiply pass disabled (`.smoke/probe-*.png`).

`TouringRidgePainter.js` now paints the opaque body, clipping boundary, facets,
cover and neutral shading from the same live crest. It uses source-over blending
and the existing bounded, inferred ridge material descriptors. These descriptors
come from the procedural outline; they introduce no elevation data.

Far layers use sharper peaks; middle layers use broad massif shapes. Near layers
are darker, haze and additive fog are reduced, gully contrast is restrained,
and the luminous contour has a smaller glow and much less filled light. Sky art,
the water-level composition, actors and musical motion remain active. Eligible
section-driven snow caps use the same body clip, a restrained translucent tone
and the existing altitude/quality rules. The optional geographic renderer keeps
its previous drawing path.

## Verification

- Four new painter tests cover exact-outline painting, no bitmap slices or
  multiply shading, night/low-quality depth, active renderer routing, and bounded
  eligible snow caps. The related focused art/material suite passed.
- Independent review found the initial missing snow-cap path; that was restored
  and verified. No actionable P1/P2 findings remain.
- Five real `ds182.wav` checkpoints at 8, 64, 180, 340 and 500 seconds passed,
  including pixel/state replay checks. Inspected images use 1280×720 output and
  Classic+ scenery in muted headless Chromium / SwiftShader.
- Counted Canvas operations are 1772, 2042, 2121, 2145 and 2040 respectively.
  All have zero terrain scene GL draws, GL readbacks, DEM payload requests or
  graphics overcommit. Accounted graphics peak is 78.61 MiB.
- Low-quality Classic checks at 64 and 340 seconds also pass (1431 and 1502
  Canvas operations), with the cast and core landscape identity still present.
- Lint, 488-module linking and production staging pass. Full-suite results are
  **5753 tests: 5733 passed, 0 failed, 20 skipped**, recorded in
  `.smoke/art-full-tests.log`. The inherited planner timing test passed in this
  quiet run; its 50 ms threshold was not changed.

Evidence lives in `.smoke/art-direction-reviewed/` and
`.smoke/art-direction-low/`. Captures are not committed. Operation counts compare
different intended pictures and are not a matched-output speedup or device FPS
claim. Physical JOYING/Android performance remains unmeasured.
