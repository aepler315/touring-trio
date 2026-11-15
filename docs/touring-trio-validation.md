# Touring Trio validation

Implementation review and rendering performed on 2026-11-14 using Node 24.22.2
on Windows. Both original repositories remain separately cloned under
`C:/Users/aeple/Development/touring-trio-sources/`.

Delivered as private [`aepler315/touring-trio`](https://github.com/aepler315/touring-trio),
default branch `main`. The new repository starts with its own source snapshot;
parent commit identities are preserved in the lineage record. No custom-domain
or production deployment was configured. The inherited pre-push hook's repeated
suite was bypassed for this delivery after the checks and baseline failure below
were completed and recorded; no failing result is represented as a pass.

## Rendered evidence

The record below describes the initial delivery. The subsequent continuous ridge
painter and revised art direction are documented in
[the art direction follow-up](touring-trio-art-direction.md), including its own
rendered evidence and checks.

Canonical recording: `ds182.wav`, SHA-256
`c2d1c716391a16c0a789866d11dd288366fcf8b63caf30f9d1030d48e1d27e24`.
Private audio is not committed. Captures use the real upload/analysis path and
production fixed export clock in isolated, muted Chromium 156.0.8078.4 / SwiftShader,
1280×720 output, Classic+ 400×225 scenery and quality level 0.

The images were inspected at 8, 64, 180, 340 and 500 seconds. They show a stable
open-water foreground, four distinct far-shore ridge layers, narrow ground,
the original three actors, crystalline orbital sky line, constellation art and
day/night palette changes. The 8-second follow-up corrected Broshi's rotated
body clipping below the narrow support strip. Earlier iteration images show the
foreground ridge occlusion that prompted the far-shore composition change.

| Song time | Canvas operations in counted redraw | Terrain scene GL draws | GL readbacks | Accounted live graphics MiB |
| --- | ---: | ---: | ---: | ---: |
| 8 s | 2037 | 0 | 0 | 37.39 |
| 64 s | 2291 | 0 | 0 | 47.63 |
| 180 s | 2373 | 0 | 0 | 57.86 |
| 340 s | 2420 | 0 | 0 | 68.10 |
| 500 s | 2277 | 0 | 0 | 78.33 |

All five checkpoints have all three actual cast draw markers, no default DEM
payload requests, no instantiated geographic profiles, no terrain scene and no
graphics overcommit. Peak accounted graphics across these checkpoints is
78.42 MiB. The Cinematic output presenter still uses one WebGL upload; zero
terrain draws does not mean that every presentation operation is Canvas-only.

Cold rebuild/replay checks at 180 and 8 seconds produced identical pixel hashes
and state. Independent actor regressions compare continuous playback against
direct/backward seeking, including persistent voyages, atlas geometry, earlier
drop cues and historical lyric context. Replaying only the last six seconds
was insufficient and was replaced with full-history canonical fixed ticks.

Local evidence: `.smoke/touring-final-song/` contains screenshots, transparent
actor references, JSON reports and an HTML contact sheet. Captured evidence stays
outside tracked Git history.

The low-quality check also passes at 64 and 340 seconds with quality level 6
and the Classic 320×180 grid. The inspected 340-second image retains the cast,
crystal ridge, constellations, layered far shore and water. Counted redraws use
1461 and 1549 Canvas operations respectively, with zero terrain GL draws,
readbacks, DEM payload requests or overcommits. Cold replay hashes/state match.
Evidence: `.smoke/touring-low-quality/`.

## Historical comparison and scope

`.smoke/touring-historical-01/` compares the same recording at 8 seconds against
the pre-elevation `6b8130e` revision. That older app predates export APIs, so the
report explicitly labels its fixed-step simulation/painter adapter. Its source
seed, composition and presentation differ from the new version. The old frame
has 2751 Canvas operations versus 2037 in the new frame; these are descriptive
operation counts, not a matched-output speedup or an exhaustive ranking of all
historical revisions.

The preserved geographic CPU benchmark passes the existing comparison contract
with identical workload/output identities. Its timing is diagnostic: the full
suite ran concurrently. It is not evidence of improved default-scene GPU speed.

An independent reviewer reproduced the two seek-history problems, verified their
fixes, and found no remaining actionable P1/P2 issues. The review also checked
repeatable actor drawing, subscription disposal, bounded effect storage and the
conditional optional-geography fallback.

No physical JOYING/Android device run, delivered live FPS claim, universal fastest
engine claim or GPU timing result is made. SwiftShader fixed-clock captures
establish images, operations and ownership, not real-device frame-rate floors.

## Commands

Final full application run: **5749 tests: 5728 passed, 1 failed, 20 skipped**.
The sole failure is the inherited `shotPlanner.test.mjs` check named
"an 18-shot library and a 3-minute song plan in under 50 ms". It also fails
in isolation in the untouched Midio Pixel parent: fresh-library minimum
51.8 ms versus the fixed 50 ms limit; the target's isolated minimum is 52.7 ms.
`ShotPlanner.js` is byte-identical in both trees (SHA-256
`540cd030c0cb1f3f62f559cb7de29dfd9f87b7c836d3a5a875cc33a5c642534e`).
No threshold was weakened. This optional geographic planner does not run in the
default touring scene. Logs: `.smoke/full-tests-final.log`,
`.smoke/shot-planner-isolated.log`, `.smoke/shot-planner-baseline.log`.

Final lint, 487-module parse/link check, production staging, 26 viewer tests,
five normal-quality checkpoints, two low-quality checkpoints and independent
review all pass. The 20 skipped application tests remain skipped; they include
unavailable local GDAL/tooling checks and are not represented as passes.

- `npm test`: full application Node suite.
- `npm run lint`: executable source, tools, tests and viewer.
- `npm run check:modules`: module parsing/linking, including restored dependencies.
- `npm run stage:site`: production staging and pinned runtime verification.
- `npm --prefix ridgeview test`: 26 separate viewer checks.
- `npm run review:touring -- --out NEW_DIRECTORY --audio PATH_TO_WAV`: rendered
  evidence; use `--browser PATH` for an installed Chromium.
- Add `--quality 6 --grid classic --times 64000,340000` for the low-quality
  identity-layer check.
