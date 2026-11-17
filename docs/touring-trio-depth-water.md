# Trio visibility and mountain depth

The trio stays the subject. The Teton skyline, finite heard-time pan and fixed
water-level camera are retained; the separate Midio Pixel repository is untouched.

## Behavior

Midio's backflip and doubleflip used cosine scaling to turn his entire planar
body and eye through zero height. The repeated disappearance was a collapsed
silhouette, not a missing draw call. Complete reverse rotations with a modest
positive tuck keep him readable without changing jump physics or timing.

The real backdrop had bypassed the actual filled L2 Dancing Ridge and substituted
the horizon EQ aurora. A strip-free supporting ridge now uses the pre-elevation
L2 wave, delayed kick and foot-anchored deformation. It borrows source notches
without deforming the measured skyline. Nearer branching spurs and foothills
partially occlude it, preserving the original depth relationship. This is a
selective restoration of movement and volume, not a pixel-exact historical render.

Repeated summit-to-floor triangle facets are replaced by winding divides and
lateral branches, anchored to measured crest stations. Layered foothills and
coves break the straight mountain foot. Interior depth and the shoreline are
artistic interpretation of the scanned skyline, not measured terrain. Floating
triangular debris becomes small glints/motes; the physical stage uses a quieter
rectilinear wire mesh. The three bodies retain their output-resolution wireframes.

The Midio Pixel lake's mirror/sliced-ripple treatment returns across open water.
It samples the completed current scenery above a fixed axis, clips around the
same headlands used by the land painter, then draws before the physical foreground
and cast. Eight self-blits, four at reduced quality, add no owned graphics buffer
or second scene render. Overscan and export fit are accounted for explicitly.

## Verification, 2026-11-15

Base: `f837ed9` (same tree as `b5264f7`). Node 24.22.2, Windows, isolated muted
Chromium 156.0.8078.4. Full application suite: **5,846 cases, 5,826 passed,
20 skipped, zero failed** (`.smoke/depth-full-tests.log`). Focused actor, depth,
water, foreground and art checks: 44 passed. Separate `ridgeview`: 26 passed.
Lint, the 494-module graph, production staging and `git diff --check` passed.

Midio's 30-second deterministic probe went from 27 collapsed poses to zero.
The regression measures actual projected wire edges at 120 Hz for both flips.
Chrome filmstrips are under `.smoke/midio-probe/{before,after}.png`. A separate
pixel probe under `.smoke/water-probe` confirms reflected scenery color,
unchanged headland pixels and identical repeated heard-time output.

Real-audio captures use the private Dual Summits WAV, SHA-256
`c2d1c716391a16c0a789866d11dd288366fcf8b63caf30f9d1030d48e1d27e24`,
adopted seed `3764424885`. Production `beginBulkExport/renderExportFrame` renders
8/64/180/340/500 seconds at 1280x720, Classic+, quality 0. Matched 64/340-second
captures also cover 1920x1080, Classic, quality 6. Repeated cold-seek pixels and
state match. No errors, blank frames, extra terrain payloads, mountain strip sets,
terrain GL draws or GL readbacks were observed. Only the pinned Teton skyline
payload loads. Artifacts:

- `.smoke/depth-before` and `.smoke/depth-final`: normal-quality pictures/reports.
- `.smoke/depth-before-1080` and `.smoke/depth-final-1080`: reduced-quality output.
- `.smoke/depth-revised`: corrected depth order after the first draft obscured
  branching relief with the Dancing Ridge's body.

| Matched frame | Before Canvas operations | After | Extra reflection blits |
| --- | ---: | ---: | ---: |
| 1280x720, Q0, 8s | 1,522 | 1,580 | 8 |
| 1280x720, Q0, 64s | 1,775 | 1,849 | 8 |
| 1280x720, Q0, 340s | 1,878 | 1,968 | 8 |
| 1920x1080, Q6, 64s | 1,317 | 1,393 | 4 |
| 1920x1080, Q6, 340s | 1,375 | 1,468 | 4 |

Peak accounted graphics residency is unchanged: 15.82 MiB at normal quality,
33.40 MiB for the 1080p reduced-quality run. The reflection owns no canvas.
Frame redraw wall times are diagnostic single samples, not delivered FPS.
Q0 captures use SwiftShader; Q6 reports Canvas2D. Neither establishes hardware
performance. The existing engineering CPU benchmark comparison passed under
`.smoke/depth-engineering-{before,after}`; those geographic CPU scenarios are
regression coverage, not a benchmark of the new canvas reflection.

Two fresh reviewers inspected code and matched 64/340-second pictures. Their
initial occlusion finding was fixed by drawing the musical ridge behind nearer
spurs; revised pictures received no further blocking findings. The 64-second
night palette remains intentionally lower contrast. Physical JOYING delivery,
GPU time and thermal behavior were **not run**. Baseline images were not replaced.

Reproduce with `npm test`, `npm run lint`, `npm --prefix ridgeview test`,
`npm run check:modules`, `npm run stage:site` and
`node tools/touring-trio-review.mjs --out .smoke/NEW --browser CHROMIUM_PATH`.
Add `--times 64000,340000 --width 1920 --height 1080 --quality 6 --grid classic`
for the reduced-quality capture. Output directories must be new. The private
audio is local evidence, not a redistributed fixture.

The subsequent [starry-night revision](touring-trio-starry-night.md) records the
new sky and its later validation; measurements above describe the depth revision.
