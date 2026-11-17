# PR 3 merge resolution

Integrated `main` at `d9be697388fbe7651c9733e16d381dcb94d6c6db`
with `fix/trio-depth-water` at `b0eaffbb0bf5e64972323982d1654b28e3677b53`.
The merge retains the natural alpine presentation from PR 4 and the mountain
growth, curved branching spurs, finite song routes, full-resolution musical
ridge, shared support, sky drawings and playback controls from PR 3.

## Conflict decisions

- `BiomeManager`: pass night and directional light into the real-range painter
  alongside the ridge callback. The natural sky calls the seeded star/message
  painters once, replacing the duplicate sparse-star loop. Their visibility now
  follows the actual bounded night value rather than an always-dark art sky.
- `SpaceRidge`: keep the natural presentation opacity and inherited caller alpha.
- `TouringRangeBackdrop`: keep the growing geometry, coves and near parallax;
  paint source-space rock/snow before the musical ridge and nearer spurs.
  Quality shedding keeps canonical facet widths. Reflect the completed scenery
  once through the existing sliced-water pass, after the output ridge and before
  the cast. Do not reintroduce the standalone mountain-only reflection.

Tests cover material shedding, continuous noon lighting, caller-state restoration,
layer order, star/message integration, and the existing reflection ownership.
The superseded standalone-reflection test now checks the merged composition;
the separate `touringWaterReflection` tests retain mirror and slice assertions.

## Checks and captures

Node 25.9.0 / Chrome 157.0.8103.52. Node 24 and physical JOYING were not run.

- Lint, 501-module graph, production staging and diff checks passed.
- Separate ridgeview suite: 26 passed.
- Full application suite: 5,951 tests; 5,929 passed, 20 skipped, two failed.
  Both failures are existing directory-alias tests (`exportRuntime` and
  `touringTrioReview`): sandbox junction creation is denied (EPERM; the latter's
  cleanup surfaces ENOENT). No application assertion failed. Neither test was
  edited or disabled; staging and review CLIs both passed when executed directly.
- Focused Touring suite: 115 passed; one existing CLI alias test is blocked by
  sandbox junction creation. Cleanup reports ENOENT because no alias was created.
  Its assertion and thresholds are unchanged. The real CLI was executed directly
  for every capture below.
- `.smoke/merge-range-q0` and `.smoke/merge-range-q6`: all six sources at
  opening/build/mature/end, exact repeat pixels, source pins/bytes and forward/
  reverse motion checks pass. Relief grows from 199.28 to 390.08 logical pixels;
  near/far travel ratio remains 1.298 in both directions.
- `.smoke/merge-app-q0`: production audio upload/export at 8/64/340 seconds,
  1280x720 Classic+, quality 0. All cold-seek pixels/state, output ridge and cast
  checks pass; no scene GL draws, readbacks or unexpected terrain loads.
- `.smoke/merge-app-q6`: production export at 64/340 seconds, 1920x1080 Classic,
  quality 6, with the same checks passing. Author inspected the 720p 64/340s
  frames; user artistic approval is not implied.

Canvas operations were 1158/1017/1098 at the three 720p checkpoints and 803/839
at 1080p. These are composition/operation checks, not hardware FPS or GPU timings.
Runtime source digest for all four capture sets:
`67c61286db2d558962b3f7b4c2122f052e971cd91c010ba4a63ed05784a3438b`.
Captures and logs stay local under `.smoke/` or ignored log files.
