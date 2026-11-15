# Midasus finishes her drawings

The reported unfinished sky art had several causes. A 3.2-second drawing slot
could stop before the mathematical curve completed its period; a long-period
spirograph was especially incomplete. Stamping stopped at the first pen lift,
losing later letters and glyph details. Finished curves were then reduced to
roughly 28 stars and their longer connecting edges were discarded, leaving holes
even when the underlying trail had been sampled correctly.

## Behavior

Each finite mathematical recipe now traverses its entire natural cycle in its
existing 3.2-second slot. Geometry freezes when the pen goes down; melody still
changes hue, speed accents, sparkles and the next Lissajous tuning. Arc-length
pacing and monotonic progress prevent accent release from reversing the pen.
The natural endpoint is recorded before switching figures. Thomas remains an
open, finite attractor trace; no closing chord is invented.

The drawing's ink is separate from its decorative tail and sparse star anchors.
Its growing prefix retains the opening strokes, then the complete path transfers
to the bright constellation and permanent atlas. All explicit pen lifts survive;
text reaches its exact final endpoint. A return request finishes the current
figure before reentry instead of abandoning it. The existing 25-second song-end
guard leaves room for the remaining <=3.2-second slot and 0.62-second landing.

Full-curve bounds fit uniformly into the station's safety radius. Touring sky
coordinates use the centered nominal stage inside renderer padding, instead of
stretching art into overscan that the compositor subsequently crops. At the
normal padded 1408x848 stage, +64 pixels cancels the compositor's -64-pixel crop.
This applies to the completed paths, stars, active comet and accents. Legacy sky
scaling remains unchanged. Mountain occlusion remains part of the depth order.

Storage remains bounded: at most 2,049 vertices per planned drawing, four bright
constellations and eight atlas entries, plus the active drawing. Standard baked
recipes use about 1,025 vertices; star anchors stay at 29 or fewer. Authored paths
above the vertex limit use an explicit complete rose fallback with the diagnostic
label `authored-path-budget`; they are not rendered as skipped/cross-connected
letters. There is no new setting or canvas/GPU allocation.

## Verification, 2026-11-15

Node 24.22.2, Windows, isolated muted Chromium 156.0.8078.4. Regressions first failed
for partial periods, text pen lifts, return interruption, frame clipping and
overscan crop, then passed. The final combined completion, renderer, report-gate,
performer/replay, lyric, legacy-sky and output-layer suite passes **55 tests**.
Lint, the 499-module graph, production staging and diff checks pass. Separate
ridgeview: 26 passed.

The first full application run reports **5,907 cases: 5,886 passed, 20 skipped,
one failed** (`.smoke/sky-drawing-full-tests.log`). The unchanged geographic
shot-planner 50 ms CPU gate measured a 55.5 ms fresh-library minimum. That run
includes the completion/frame-fit changes. The final full run after the Touring
overscan correction reports **5,910 cases: 5,889 passed, 20 skipped, one failed**
(`.smoke/sky-drawing-output-final-full-tests.log`). The same unchanged 50 ms
shot-planner gate measured 50.1 ms. No other failure appeared and no threshold
was changed. The prior-source timing controls are retained in
[range variety evidence](touring-trio-range-variety.md).

The immutable before/after browser probe forces three diagnostic recipes: a
rose, a long-period hypotrochoid and the multi-stroke text `HI LOVE`. It captures
80% progress, completion, home and atlas at a fixed 120 Hz simulation clock.
All 24 before/after pictures repeat exactly after reconstruction. The target
retains complete geometry and every authored text endpoint/lift, with zero
false pen joins, production canvas allocations or pixel readbacks.

| Diagnostic | Before | After |
| --- | ---: | ---: |
| Rose natural-end separation | 46.63 px | <0.000001 px |
| Hypotrochoid natural-end separation | 86.92 px | <0.000001 px |
| Text retained authored pen lifts | 0 of 8 | 8 of 8 |
| Rose dense retained points / sparse stars | 0 / 31 | 1,025 / 29 |
| Text dense retained points / sparse stars | 0 / 12 | 114 / 24 |

See `.smoke/sky-drawing-review-complete/{index.html,report.json}`. The before
snapshot is clean `7bd5a21`; final target runtime source digest is
`5798ceb27e4f4c49fa2ff16eebadecf05c6b9c59b77260b7ebdd8729c8ac7ba4`.
The author inspected the completed rose and atlas text comparisons and the final
whole-app 720p/1080p images. Fresh independent review found no blocking issue.

An independent production geometry census of 5,000 seeds / 13,079 finite
drawings found zero clipped/nonfinite vertices; maximum 1,096 retained points
and longest standard drawable edge 11.999 pixels. The procedure, exact source
hashes and results are in `.smoke/sky-drawing-seed-scan.json`. A separate reviewer
checked 1,000 seeds and independently verified the renderer/crop contract.

Final real-audio whole-app production exports use the private Dual Summits
track/hash from [the sky review](touring-trio-starry-night.md). Captures at
20/28/50/64/340s, 1280x720 Classic+ Q0, and 28/64/340s, 1920x1080 Classic Q6, pass
repeated cold-seek pixel/state comparisons and visible actor checks, including
active sky voyage at 20s. Artifacts: `.smoke/sky-drawing-app-complete` and
`.smoke/sky-drawing-app-output-1080`. One earlier 1080p launch used an invalid
browser executable path and failed before capture; the corrected run above
passed. Earlier development captures remain separate.

## Performance scope and limits

Each active drawing uses two batched ink strokes; each completed/atlas figure
uses one, independently of its dense vertex count. In the matched diagnostic
rose-completion frame, total voyage stroke submissions fell from 770 to 3 while
retaining the completed 1,025-point curve. Line vertices increase because the
previous output was incomplete; this is an intentional visual change, not an
equal-output speed benchmark. Single host submission timings are diagnostic
only and cannot establish GPU time or device FPS.

Final whole-app accounted graphics peaks remain 15.82 MiB at Q0 and 33.40 MiB at
1080p Q6. Canvas operation totals at 64/340s are 1,474/1,545 (Q0), 1,018/1,045
(Q6); no terrain GL draws/readbacks or new graphics buffers are observed. Dense
ink adds bounded JavaScript geometry; the graphics ledger is not total JS heap.
Physical JOYING, GPU timing and thermal delivery were not run. Visual baselines
were not replaced. Main/live deployment is separate from this PR work.

Reproduce with `node tools/sky-drawing-review.mjs --out .smoke/NEW --before
BEFORE_SOURCE --browser CHROMIUM_PATH`, and the existing
`tools/touring-trio-review.mjs` for application/audio/cold-seek evidence. Output
directories must be new.
