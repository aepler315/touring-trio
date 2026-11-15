# Full-resolution Dancing Ridge

**Goal:** Paint the musical Dancing Ridge at output resolution, while real
mountains and the nearer scenic occluders remain on the native pixel grid.

The existing callback bakes the ridge into the terrain raster. Move its complete
body/crest to a retained output background layer. During native painting, remove
an expanded ridge window from the far-base fill, then paint the existing spurs,
shadow, foothills and shore over it. Matching base undercolor plus the sharp
ridge fill that window in the output pass, beneath the native near features.
Use existing canvases. The finished scene feeds the existing water reflection.

- [x] Add failing native/output, geometry retention, layer order, export scaling
  and no-extra-buffer checks.
- [x] Freeze each frame's geometry/colors/heard time; add the native window and
  output painter with a complete native fallback when no presenter is available.
- [x] Integrate the retained layer after the output sky and before native terrain,
  including cached-sky and resized-capture paths.
- [x] Render before/after at 720p/1080p, inspect near-feature occlusion and water,
  compare command/resource costs, run relevant/full tests, lint, module graph and
  production staging, get independent review and update PR #3.

Evidence: [full-resolution ridge](../../touring-trio-full-resolution-ridge.md).
The matched comparison explicitly keeps Touring active in both sources. Seven
actor references are byte-identical; all output-layer/cold-seek checks pass.
Final full suite: 5,901 passed, 20 skipped, zero failed. Graphics residency is
unchanged; independent source/render review found no blocking issue.

No change to musical deformation, fixed camera, performer resolution or Midio
Pixel. No new mountain bitmap, canvas, readback or GPU scene. No merge/deployment.
