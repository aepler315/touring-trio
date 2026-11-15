# Real Teton Range backdrop

The original Teton-only release described below is followed by
[song-selected real range variety](touring-trio-range-variety.md). The current
product retains one selected source and finite traversal per song.

Touring Trio now pans a real mountain skyline behind the performers. The trio,
physical foreground, support, camera and choreography retain the output-resolution
wireframe presentation. Midio Pixel remains separate and unchanged.

## Source and presentation

The source is the existing generated `src/world/terrain/ranges/tetons.js` asset:
Teton Range, Wyoming, USA. Its 1,455 skyline stations are spaced 30m apart across
43.62km. The source records Mapzen / AWS Terrain Tiles (Terrarium), a traced ridge
guide, WGS84 horizontal reference, source elevation units and source grid checksum
`410a076df6025bb165b14afa7983e962ddf46e681b82162041f01ec1bc83443c`.
The existing source asset and its provenance are unchanged. This is a baked
geographic skyline, not a photographic panorama or a new live DEM download.

`TouringRangeBackdrop.js` validates and normalizes the global angle span once.
Its 5,820-byte Float32 profile drives a direct Canvas painter inside the pixel
scenic pass. A fixed 38% window traverses the finite scan steadily over heard song
time. It clamps at both ends and never loops or re-fits each local window. Musical
energy does not deform the geographic crest. Interior spurs, coves, colors and relief
are artistic interpretation. Branching divides are anchored to measured crest
stations so they pan with the range; they do not claim surveyed depth. The previous synthetic spectrum massif is suppressed while the
real range is present. Stars and the musical sky remain background atmosphere.

The range appears in the **Backdrop details** disclosure, including the source
credit and the artistic interpretation. It does not introduce a landscape title
card over the performers. The recorded frames keep their musical title/choreography.

## Loading, ownership and failure

Song preparation dynamically imports only the 46,574-byte baked skyline module.
It retains the completed profile on the timeline for seeks, replay, analysis
updates and export. The envelope is marked `allLoaded` so offline export uses
the same preparation contract as other completed song scenery.

Failed, invalid or denied loading retains procedural scenery and no Teton credit.
If the live preparation deadline expires, that timeline commits the procedural
fallback: a late module cannot change its later seeks or export. Reloading the page can
retry a failed module download. Export-first preparation waits for the source to resolve.

The real backdrop bypasses procedural mountain strip prewarming and baking.
It allocates no offscreen panorama, DEM grid or terrain GPU scene. Geometry is
bounded to 513 crest/shore points per contour and a small source-anchored set
of branching spurs. Reduced quality omits one foothill layer. The separate
Dancing Ridge uses 161 samples and no baked strip. Reflections run before the
output-resolution bodies using eight self-blits (four at reduced quality),
without an extra canvas. See [the depth and visibility review](touring-trio-depth-water.md).
The inherited geographic comparison and procedural fallback keep their own paths.

## Verification evidence

- `.smoke/real-range-final`: actual production fixed-clock export, private Dual
  Summits audio, five checkpoints at 8/64/180/340/500s, 1280x720, Classic+.
  Real source identity observed on every frame; exactly the Teton skyline payload,
  no other terrain payloads, no procedural strip sets, no terrain GL draws or
  readbacks. Counted Canvas operations 1,522–1,878; peak accounted graphics
  residency 15.82 MiB. Repeated cold-seek pixels and state match.
- `.smoke/real-range-1080`: 1920x1080, Classic backdrop, quality 6, checkpoints
  64/340s. Full-resolution wireframe actors over coarse pixel scenery; repeated
  seek pixels/state match, no terrain GL work or strip sets. Peak accounted
  graphics residency 33.40 MiB; 1,317/1,375 counted Canvas operations. The isolated
  performer PNGs are byte-identical to the preceding wireframe release at both
  1080p checkpoints, confirming the cast presentation is unchanged.
- `.smoke/real-range-fallback`: real, blocked and 6.5s-delayed source requests in
  isolated Chromium. Verify correct range credit, trio rendering, no error banner
  and working production export. A late source leaves the committed fallback
  intact, including export after the source finishes.
- Unit/integration coverage includes bounded validation, finite pan endpoints,
  global relief, no strip allocation, source persistence on seek and the actual
  production export readiness guard. The initial render exposed the missing
  readiness flag; it was corrected before final captures.

These are operation counts and accounted graphics allocations under Chromium 156
with SwiftShader, not physical-device FPS or total browser memory measurements.


## PR validation

The clean full Node run passed: 5,766 cases, 5,746 passed, 20 skipped and zero
failures (`.smoke/real-range-full-tests-final.log`). The 141 focused release checks,
ESLint, 490-module graph and production staging also passed. Independent review
found no remaining P1/P2 after the export-readiness fix.

Opening the PR exposed an inherited Range v2 capture setup that had not selected
`touringScene=0`. Its evaluation entry URL now explicitly selects the geographic
comparison; this does not change product defaults. The subsequent 51 capture/review
tests and a real production Range v2 capture passed (`.smoke/real-range-ci-capture`).
GitHub Actions artifact uploads hit the account's storage quota; existing artifacts
were not modified. The PR retains this external CI limitation in its checks.
