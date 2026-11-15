# Midasus finished drawings

**Goal:** Midasus traces a complete figure before switching or returning, and its
finished linework remains intact through constellation fade and the star atlas.

The screenshot and direct reproductions expose truncated mathematical periods,
stamp collection stopping at a pen lift, and sparse star spacing being used as
line geometry. Keep the current three 3.2-second drawing slots, but traverse one
full mathematical cycle per slot. Freeze the geometry for that drawing; melody
still colors and accents her work. Thomas remains an intentionally open trace.
The current figure completes before a requested return. Preserve the fixed sky
placement, trio focus, explicit pen lifts, bounded storage and heard-time replay.

- [x] Add failing real SkyVoyage checks for complete high-order/long-period
  curves, multistroke text, bounded dense geometry, onset retuning, return requests
  and deterministic reconstruction.
- [x] Separate bounded figure strokes from sparse star anchors and the decorative
  fading trail. Normalize mathematical traversal and retain exact endpoints.
- [x] Draw completed/atlas strokes as batched explicit subpaths, with renderer
  tests for gaps, home-state retention and output scaling.
- [x] Render matched before/after sequential drawing states, measure retained
  points and Canvas operations, run focused/full tests, lint, staging and module
  checks, obtain fresh review and update PR #3 with evidence and limitations.

Final evidence: [finished drawings](../../touring-trio-finished-drawings.md).
Review also caught full-cycle frame clipping and the Touring overscan crop;
uniform whole-figure fitting and nominal-stage projection resolve both. Final
55 focused checks, 24 matched lifecycle pictures, whole-app 720p/1080p exports,
repeat seeks and independent review pass. The full suite retains the unchanged
shot-planner CPU timing failure; its measurements are reported, not weakened.

No new canvas/GPU allocation, no fake closing chord across open traces or pen
lifts, no Midio Pixel edits, and no merge/deployment.
