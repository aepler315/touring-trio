# Real range variety

The repeated silhouette in the reported crop is the Teton L2 skyline. A contour
fit gives .994 correlation over stations 1014–1066; the smaller left peak,
taller central peak and right shoulder align. Ocean island/landmark painters do
not have that outline. The old painter's flat base and regular facet explain
the lower wedge. Its source was reused for every song.

## Current behavior

Normal song preparation now chooses among six pinned, already-baked real ranges:

| Source | Region | L2 samples | Module bytes |
| --- | --- | ---: | ---: |
| Teton Range | Wyoming | 1,455 | 46,574 |
| North Cascades | Washington | 1,449 | 46,563 |
| Sawtooth Range | Idaho | 1,629 | 51,742 |
| Sierra Nevada | California | 2,187 | 68,716 |
| Alaska Range | Alaska | 2,189 | 70,932 |
| Olympic Mountains | Washington | 2,155 | 67,319 |

Selection uses the retained song identity, independently of a later performer
seed override. Each song also gets a finite 32–40% view window, varied starting
framing. Every route pans forward (see
[the ridge-snow notes](touring-trio-ridge-snow.md)), so the far range drifts
with the walk. Heard-time progress traverses that finite
source without wrapping, fitting every local peak to the screen, or changing
the measured skyline. Different songs can still choose the same real range;
this is variety, not a promise of unique geography for every track.

The selected source and route stay on the timeline through seek, replay,
analysis adoption and export. Explicit new performer/sky seeds keep the song's
backdrop. Existing failed/late loading retains procedural scenery; the timeout
commitment guard is unchanged. Loader failures/pin mismatches are unit-tested;
denied/late browser scenarios were not rerun in this revision.

Only the chosen profile module loads in the application. Runtime validation
checks its source grid checksum/provider, sample count and 30 m spacing before
adoption. Two decoded profiles are cached; adopted timelines retain their own
references. The browser's module cache may retain the six imported baked
modules. There is no terrain GPU/DEM preparation or mountain strip bitmap.
Names, regions and credits follow the actual selected source. The original
unseeded Teton loader/route remain available to existing engineering tests.

The musical Dancing Ridge has its own seeded relief instead of copying the
measured skyline at roughly 45% height. The distant crest only limits occlusion;
it no longer supplies a second, smaller copy of every peak. Nearer spurs and
headlands retain their depth order and shared reflection shoreline. The trio,
fixed water-level camera and continuous wireframe stage are preserved.

The second-track capture also exposed a separate Midio visibility bug. A larger
actor's recycled scratch array retained foreign trailing vertices when reused
for Midio. His support-bound check then lifted the entire body offscreen. Scratch
arrays now match the exact public vertex count, and the eight-entry cache admits
recent sizes rather than permanently excluding new ones when full. Warm matching
draws reuse their buffers; deformation helpers still allocate as before. This
does not change jump or trajectory physics.

## Verification, 2026-11-15

Node 24.22.2, muted isolated Chromium 156.0.8078.4, Windows. Thirty-nine focused
catalogue, route, preparation, legacy, ridge and review tests pass; lint, the
498-module graph, production staging and diff checks pass. Separate ridgeview:
26 passed. After the scratch-buffer correction, the final combined actor, mesh,
catalogue, route, preparation, ridge and review run passes all 57 checks
(`.smoke/range-variety-final-focused.log`); lint, modules and production staging
were rerun.

The final full suite reports **5,885 cases: 5,864 passed, 20 skipped, one failed**
(`.smoke/range-variety-final-full-tests.log`). The unchanged geographic shot-planner
50 ms gate failed with a fresh-library minimum of 50.7 ms. The earlier pre-mesh
run also failed that gate at 50.0 ms (5,882 cases: 5,861 passed, 20 skipped, one
failed). A serial isolated control on the prior `b5264f7` source failed at 53.0 ms;
the candidate passed all 28 shot-planner tests at 49.6 ms. Its source and test are
unchanged. Both full-suite failures and the control/candidate logs are retained;
the isolated pass does not turn the full suite green.

The initial engineering CPU comparison had one desktop-bias2 p95 outlier:
28.47 ms against the prior 15.24 ms reference while the full suite/browser work
was active. All output hashes matched. A sequential prior-source control and
candidate comparison passed (14.63/17.21 ms p95 for that case), with the same
workload/output hashes. Both reports remain under `.smoke/range-variety-engineering`
and `.smoke/range-variety-{control,serialized}`. These geographic CPU cases are
regression coverage, not timing of the new Canvas painter or physical hardware.

`tools/touring-range-variety-review.mjs` rendered all six sources at start,
midpoint and end at both Q0 and Q6: 36 pictures with identical context/palette.
Six unique source geometries and midpoint pictures, correct provider pins and
module byte counts, recorded module SHA-256 hashes, exact repeated midpoint
pixels, finite/clamped/nonwrapping routes and peer-seed route differences all
passed. See `.smoke/range-variety-final-q0/{index.html,report.json}` and the Q6
directory. Its two probe canvases are test-harness resources, not new runtime
buffers. Painter readbacks and extra reflection buffers are zero.

Whole-app real-audio production exports use the private Dual Summits track/hash
from [the sky review](touring-trio-starry-night.md), identity seed `3764424885`.
It selects Tetons. (That revision used a reverse route; routes are now
always forward.) Five 1280x720 Q0 frames and two 1920x1080 Q6
frames pass repeated cold-seek pixel/state checks. A second, original 32-second
synthetic note/kick fixture selects Sierra Nevada (identity `1155166484`) and
passes production upload/export and cold replay at 4/12/24s. The final harness
also records Midio's actual transformed wire bounds rather than only a draw-call
marker. Bounds are finite and visible in every final frame at both resolutions.
The synthetic 12s before/after shows absent Midio restored: before the pool fix
his bounds were approximately y=-2062 to -1909; afterward y=403 to 557. Each run
requests only its selected range payload. Final artifacts:
`.smoke/range-variety-cast-final`, `.smoke/range-variety-cast-final-1080`,
`.smoke/range-variety-second-track-fixed`. The earlier
`.smoke/range-variety-second-track` capture retains the offscreen failure, despite
passing the old draw-call-only gate.

Peak accounted graphics remains 15.82 MiB at Q0 / 33.40 MiB for 1080p Q6.
Q0 operation counts at 64/340s are 1,491/1,590; Q6 is 1,035/1,090. No terrain GL
draw/readback, extra terrain payload or mountain strip is observed. Software
submission timing and counts are not delivered FPS; physical JOYING, GPU time
and thermal delivery were not run.

Fresh independent range review passed 37 relevant checks and inspected all six
midpoints. A second independent reviewer passed 20 mesh/visibility checks and
inspected the synthetic 12s before/after and final visible-bound reports. No
introduced blocking finding remained. The author also inspected the final 720p
and 1080p canonical images and the Sierra image. Existing visual baselines were
not replaced. The published main build remains separate from these feature-PR
changes until an authorized merge/deployment.

Reproduce with `node tools/touring-range-variety-review.mjs --out .smoke/NEW
--browser CHROMIUM_PATH` (add `--quality 6` for the reduced-quality pass), and the
existing `tools/touring-trio-review.mjs` for full application/audio evidence.
Output directories must be new.
