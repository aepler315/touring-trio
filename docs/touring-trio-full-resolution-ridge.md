# Full-resolution Dancing Ridge

The musical Dancing Ridge now paints directly at output resolution. Its filled
body and quiet crest retain the same 161-point heard-time geometry, musical
deformation and colors. The real-range silhouette, branching spurs, foothills
and shore retain their native pixel raster. The fixed camera and performer-first
composition remain intact.

## Composition

The native range callback prepares an immutable ridge frame, then removes an
expanded window from the far-base fill before painting the existing nearer
features. The window follows the measured skyline's denser lattice and stays
two native cells below it. In the output background pass, matching base undercolor
and the full-resolution ridge fill that window. The native spurs, shadow and
foothills then composite over it with their existing alpha and pixel edges.

The frame retains resolved geometry, colors and heard time rather than live
music arrays. Cached sky creation stays ridge-free; the ridge paints after cached
or direct sky, before the native near features. Resized capture redraws the same
retained frame at its new destination fit, using the padded-stage crop. The
existing water mirror samples the finished scene before stage and cast drawing.
No extra canvas, mountain bitmap, readback or GPU scene is introduced. Direct,
native-only and non-Touring callers retain the complete native fallback.

## Verification, 2026-11-15

Node 24.22.2 / Windows, isolated muted Chromium 156.0.8078.4. Native/output and
presenter/capture tests first failed, then passed. The final relevant ridge,
range, presenter, reflection, capture-gate, pixel-compositor and sky-layer run
passes **91 tests**. Lint, the 500-module graph, production staging and diff
checks pass. The final full suite reports **5,921 cases: 5,901 passed, 20 skipped,
zero failed** (`.smoke/fullres-ridge-full-tests.log`); separate ridgeview: **26
passed**. The unchanged shot-planner timing gate passed at 48.0 ms in this run;
its earlier failures remain recorded in the preceding reviews.

The production audio harness now supports `--before-touring`, so both sources
use the same trio, camera, song, seed, grid and clock. The original `--before`
engineering comparison still defaults to the inherited landscape reference.
An initial capture without the new flag is retained as an engineering comparison,
not a matched ridge-only before/after.

Matched evidence uses clean `7aedf31` as before and target runtime source digest
`0d66eea98e80aa97a3c04985fcb3485550e29412731b6655dc95e5f7f2199ec6`.
The private Dual Summits audio/hash is recorded in [the sky review](touring-trio-starry-night.md).

| Capture | Checkpoints | Result |
| --- | --- | --- |
| 1280x720 Classic+ Q0 | 8/64/180/340/500s | Output-resolution ridge at every checkpoint |
| 1920x1080 Classic Q6 | 64/340s | Output-resolution ridge at both checkpoints |

All seven isolated actor images are byte-identical before/after; recorded cold
seeks reproduce exact pixels/state. The top 35% sky region has zero changed
pixels in all seven images. A three-pixel band around the analytic far crest
has 5–28 changed pixels out of 3,840 samples at 720p, and 9–31 out of 5,760 at
1080p. It is not pixel-identical; independent inspection found no visible halo
or geographic profile displacement. The author and fresh reviewer inspected
matched ridge edges, near-feature blending, reflection and the worst 500s/340s
edge cases. A six-range/seven-time geometry census verifies the cut margin.

Artifacts: `.smoke/fullres-ridge-final/{index.html,report.json}`,
`.smoke/fullres-ridge-final-1080`, `.smoke/fullres-ridge-pixel-comparison.json`
and `.smoke/fullres-ridge-independent-review.json`. Visual references were not
replaced.

## Cost and limitations

Accounted graphics peaks are unchanged: **15.82 MiB Q0 / 33.40 MiB 1080p Q6**.
The counted Canvas paint operations increase by two per frame: at 64/340s,
1,474/1,545 → 1,476/1,547 (Q0) and 1,018/1,045 → 1,020/1,047 (Q6). These counters
exclude individual path vertices. Bounded CPU path construction increases to
preserve the alpha/occlusion split without another bitmap. There are still no
terrain GL draws or readbacks. Single warmed redraw wall times are retained in
the reports; they are not a statistical speed claim or delivered device FPS.
Physical JOYING, GPU timing and thermal delivery were not run.

Reproduce with `node tools/touring-trio-review.mjs --out .smoke/NEW --before
BEFORE_CHECKOUT --before-touring --browser CHROMIUM_PATH`; use the existing
width/height/grid/quality flags for the second capture. Output directories must
be new. Main/live deployment is separate from this feature PR.
