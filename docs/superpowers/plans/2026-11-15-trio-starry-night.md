# Touring Trio starry night

**Goal:** A rich night sky with visible subpixel twinkles, recognizable
constellations and occasional messages hidden in star patterns.

**Design:** Replace Touring's inherited dim star painter with one seeded,
output-resolution catalogue. Preserve faint/bright contrast, color temperature,
smooth scintillation, and a structured galactic band. Stars keep fractional
centers; tiny sources carry partial pixel energy instead of blinking away.
Constellation figures and sparse message reveals share heard time, stay in the
sky, and sit behind celestial occlusion. The trio keeps the strongest contrast.
The separate Midio Pixel repository and the terrain pixel pass are untouched.

- [x] Establish matched real-song baseline frames and inspect the inherited
  catalogue, subpixel coverage and compositor ownership.
- [x] Implement/test `TouringStarAtlas.js`: seeded dense field, smooth bounded
  twinkles, star color/brightness hierarchy, structured galactic texture,
  batched drawing and retained low-quality identity without new canvases.
- [x] Implement/test `TouringSkyMessages.js`: recognizable constellation
  figures, rare star-written messages, deterministic reveal/fade, bounded cost.
- [x] Integrate once in the high-resolution sky, avoid duplicate catalogues
  and constellation paint, deepen night contrast, retain moon/terrain occlusion.
- [x] Render matched normal/reduced-quality frames, inspect consecutive
  twinkles and a message window, and compare operation/residency evidence.
- [x] Run relevant/full tests, lint, module checks, staging and CPU comparison;
  get a fresh review and add the result/evidence to the existing feature PR.

No baseline replacement, merge or deployment. Local renders use muted isolated
Chromium, and do not establish physical JOYING frame rate or GPU timing.
