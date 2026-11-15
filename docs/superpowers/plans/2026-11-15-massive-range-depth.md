# Massive mountain relief and parallax

The user wants the real pixel mountains to grow massive and show parallax.
Use the existing Canvas range painter: build vertical relief from .235H to
.46H by 42% of heard song time, smoothly, about the fixed .56H water axis.
Keep the measured skyline and finite source route; label its amplified relief
and interior depth as artistic. Project spurs from far roots to faster near
feet, with independently sampled foothills and shoreline. Keep full coverage,
shared ridge/reflection geometry, output-resolution cast/stage and fixed camera.
No new scenery bitmap, DEM, terrain GPU scene or user setting is necessary.

Uniform enlargement alone would leave a flat moving cutout. A terrain scene
would add resources and change the product's camera. The selected approach is
bounded path projection inside the existing pixel pass.

- [x] Write failing geometry checks for heard-time growth, near/far movement,
  anchor continuity, seek, resize, source limits and unchanged water/stage.
- [x] Implement pure growth/projection, preserve source and fallback contracts.
- [x] Inspect matched old/new pictures and motion at both quality extremes;
  render all six ranges and actual trio playback; compare path/cost/residency.
- [x] Run relevant/full tests, lint/modules/staging; review independently, commit
  and update existing PR #3. No merge or deployment.
