# Touring Trio: Groove Lock (2026-11-17)

Running record of the milestones in
[the Groove Lock + Stage Light plan](superpowers/plans/2026-11-17-groove-lock-stage-light.md).
Each section says what changed, what was measured, where the evidence is and
where the build departed from the plan. `.smoke/` paths are local captures and
are not committed. The private review audio is never committed either.

## M1: one song clock, plus the instrument to measure it

Branch `feat/groove-lock`, from `ac3c174`. The baseline ("before") is
`origin/main` `0b95b77`, checked out clean at `V:/Development/touring-trio-base`.

### What changed

- **`SongBeatTransport.writeSnapshot(tMs, out)`** fills a caller-owned object.
  It does no allocation and two binary searches: segment and meter. The old
  path searched segments twice. `snapshotAt` is now
  `Object.freeze(writeSnapshot(t, {}))`, and its output is unchanged. A test
  checks it against a verbatim copy of the old function at 500 random t on four
  fixtures.
- **`src/sim/GridAnchor.js`** (new) is the trio's song clock. It is
  allocation-free and the trio reads it once per fixed 120 Hz step.
  - `confidence` is the segment's tempo confidence × the opening taper
    `clamp01((analyzedThroughMs − t)/2000)`. It is 0 in free time.
  - `live` means confidence > .05 (`ANCHOR_MIN_CONFIDENCE`).
  - `phaseRad(t)` reuses the step's segment, so the pull loop allocates nothing.
  - `beat` (`periodMs`, `beatIndex`, `phase01`, `numerator`) is the felt beat
    that Broshi and later milestones read.
- **`TrioPerformance`** takes `songBeat`, `analyzedThroughMs` and `trioGroove`.
  - Simulation passes its own transport, so there is one clock for the show.
    It passes `analyzedThroughMs` only for an opening (partial) analysis.
  - In `groove` mode with a live grid, the ensemble gets the anchor and
    `hype.buildUp` × a swell gate. The gate's target is a 0.15 confidence ramp
    above .05 (0 when the grid is not live). The gate itself is slew-limited
    sim state, at most 1 per second, rebuilt from 0 by seek (fix pass).
  - When the grid is not live the ensemble gets no anchor. While the gate is
    still slewing down it gets `buildUp × gate`; once the gate reaches exactly
    0, the call is exactly the reactive one. `common` gains `swell` and
    `beat`; `beat` is null when the grid is not live.
- **`EnsembleDirector`**, groove mode with a live anchor:
  - the natural period is the grid period outright, with no lerp toward the kick EMA
  - the private detunes are scaled by `(1 − conf)`
  - the pull rate is 14 instead of 8
  - `ANCHOR_OFFSET` stays each character's pocket
  - `naturalPeriodMs` is exposed read-only for tests
- **`Broshi`**:
  - With a live grid, a surge lasts one felt bar (`periodMs·numerator`). A
    surge re-triggered while he is still surging (back-to-back energetic
    bars) coils him again, so every triggered bar keeps its pounce (fix pass).
  - With a live grid the echo hop lands on the next "and" of the felt beat:
    the next time `beat.phase01` reads .5, computed in closed form from the
    grid (`echoLeadToAndMs`), and at least the 70 ms hop rise after the
    landing (fix pass; first built as landing + period/2).
  - Without a grid he keeps the old constants: a 500 ms "bar" and a 120 ms flam.
- **Setting `trioGroove`**: `groove` | `reactive`, default `groove`. It sits in
  the Touring Trio group, developer tier, experimental, saved, reload lifecycle,
  and requires `touringScene`. `main.js` passes `settings.get('trioGroove')`
  into the Simulation options. `docs/url-parameters.md` is regenerated.
- **`src/eval/TrioSyncScore.js`** + **`TrioSyncFixtures.js`** (new) are a
  headless 120 Hz replay that scores any checkout's `TrioPerformance` against
  the felt beat. Per character it reports:
  - BAS
  - signed offset
  - coverage within 70 ms
  - phase lock R
  - downbeat ratio
  - for Midio, grounded % in kick sections and tricks per minute

  It also reports the confidence distribution and the cold-seek rebuild time.
  `tools/trio-sync-review.mjs` wraps it. It takes `--before CHECKOUT`, plus
  either `--analysis a.json,b.json --label …` or `--audio WAV`. With `--audio`
  it dumps the production analysis from a muted headless browser: derived
  numbers only, no audio.
- **`tools/touring-trio-review.mjs --clip START:DURMS:FPS`** (repeatable)
  renders fixed-clock frames through the production `renderExportFrame` into
  `clip/<run>-<start>/NNNN.png`, plus a 640 px GIF when ffmpeg is present.
  Each clip re-draws its middle frame from a cold re-arm, and the review fails
  unless time and pixels are equal.

### Analysis adoption rebuilds the Simulation (plan open risk, checked)

Finishing the whole-song analysis calls `adoptAudioSessionAnalysis` and then
`adoptFullAnalysis`. That replaces the analysis fields in place and deletes
`data.opening`. Next comes `adoptFullAnalysisLive` → `startTimeline(data, …)` →
`new Simulation(...)` (`main.js` around :1990). That Simulation's
`analyzedThroughMs` is `timelineData.opening ? … : null`, so it is null. The
trio, its GridAnchor and its taper are therefore rebuilt on the whole analysis
and cannot go stale.

One exception: while a bulk export is armed, `adoptFullAnalysisLive` returns
early. The test for this is a static source check plus a behavioural check of
`adoptFullAnalysis`. It does not run the browser path.

### Grid confidence on real audio, measured before fixing thresholds

`confidenceDistribution` samples `writeSnapshot(t).confidence` every 250 ms.
The last column shows the segments' own confidence, ignoring `freeTime`. Source:
`.smoke/m1-sync-head/sync-table.md`.

| song | freeTime | analysed bpm | p05 | p50 | p95 | >.05 | >.7 | segment conf p25/p50/p75 |
|---|---|---|---|---|---|---|---|---|
| fixtures (4/4, 1&3, waltz) | false | 120/120/150 | .90 | .90 | .90 | 100% | 100% | .90 |
| drift-112 fixture | false | 112 ±4% | .85 | .85 | .90 | 100% | 100% | .85/.85/.90 |
| **ds182** (private review song) | **true** | 243.9 | 0 | 0 | 0 | **0%** | 0% | .059/.071/.127 |
| gen anthem (120 bpm) | false | 120.1 | .54 | .69 | .87 | 100% | 48% | .66/.69/.82 |
| gen drop (128 bpm) | false | 255.6 (double) | .28 | .46 | .52 | 98% | 0% | .43/.46/.51 |
| gen groove (120 bpm) | false | 60.0 (half) | .81 | .85 | .85 | 100% | 100% | .83/.85/.85 |

The "gen" songs are `node tools/gen-song-wav.mjs <out.wav> anthem|drop` and a
120 bpm groove. Each was analysed by the production analyser in headless Chrome.

Decisions from these numbers:

- **On ds182 the grid is never live.** The analyser marks the song free time:
  meterConfidence 0, no bar grid, top-level confidence .098, and a 244 bpm
  double-time map. The free-time rule from the plan ("at conf ≤ .05 or in
  freeTime, today's path") therefore holds for the whole song. Even ignoring
  free time, half the segments sit at .06–.13, barely above .05.
  - Lowering the threshold would not help.
  - Overruling free time would lock the trio to a grid the analyser does not
    believe.
  - **The .05 threshold is kept.** Raising the grid on songs like ds182 is
    analyser work (meter/phase confidence), and it is out of scope for M1.
- **The plan's ".7" design point is not representative.** Generated songs run
  .28–.87. The drop song never reaches .7. The pull rate is scaled by
  confidence, so pocket error degrades smoothly; there is no second threshold.
  The swell ramp (0.15 above .05) is the only other confidence constant.
- **Real grids are an octave off.** The analyser reported 244 and 256 bpm for
  ~122/128 bpm music, and 60 bpm for a 120 bpm groove. GridAnchor folds the grid
  by **one octave factor per song**, taken from the median segment period, into
  400–800 ms (75–150 bpm). The folded beat keeps the grid's phase. The factor is
  per song because a per-segment fold flipped octaves where a 60 bpm map
  straddled the 1000 ms edge segment by segment (R .45). This fold is not in the
  plan (deviation 1).

### Sync table: baseline (`0b95b77`) vs M1

`.smoke/m1-sync-head/sync-table.md` has the full table, all three characters.
`before` is the base checkout's trio; `target` is this branch in `groove`;
`reactive` is this branch in `trioGroove=reactive`.

| song | Midio R before → M1 | Broshi R | Midasus R | Midio BAS | grounded % | tricks/min |
|---|---|---|---|---|---|---|
| four-120 | .047 → **1.000** | .013 → 1.000 | .042 → 1.000 | .881 → .881 | 0 | 42.8 |
| one-three-120 | .004 → **1.000** | → 1.000 | → 1.000 | .565 → .565 | 0 | 30.0 |
| waltz-150 | .003 → **1.000** | → 1.000 | → 1.000 | .288 → .288 | 0 | 49.7 |
| drift-112 | .049 → **1.000** | → 1.000 | → 1.000 | .886 → .886 | 0 | 28.0 |
| free-time | – (no grid) | – | – | – | 0 | 30.0 |
| ds182 | – (free time) | – | – | – | 18.7 | 0.1 |
| gen anthem | .022 → **.999** | .055 → .997 | .013 → .995 | .406 → .487 | 0 | 22.8 |
| gen drop | .034 → **.983** | .062 → .983 | .027 → .981 | .290 → .353 | 8.0 | 14.9 |
| gen groove | .010 → **1.000** | .002 → 1.000 | .009 → 1.000 | .383 → .427 | 0 | 0.0 |

- The **reactive rows equal the before rows in every column on every song.**
- **R is an internal clock lock.** It is measured against the same
  GridAnchor fold the trio locks to, so R ≈ 1 holds by construction once
  the pull works. It says nothing about visible motion, and a wrong tactus
  parity would still score 1. Visible sync is BAS and cov70. Before, the
  ensemble free-ran against the song (R ≈ 0). Now it holds a fixed pocket on
  every song with a live grid. The fix pass checked that clock against
  ground truth (see "M1 fix pass").
- **Midio's grounded %, tricks and kick-section motion do not move.** His jumps
  are kick-driven, and M2 changes them. His BAS does rise on the generated
  songs (.406→.487, .290→.353, .383→.427). The cause is the grounded strut
  and stomp (`MidioPerformer.js`, grounded branch), which ride
  `ensemble.phase(0)`, now locked to the beat. On the anthem, groove and
  reactive differ in Midio's y/scaleY on 48–49% of verse steps (65% of which
  are grounded) and 64% of bridge steps (100% grounded), but on only 0–3% of
  chorus steps (0–4% grounded). This is the one visible M1 change on Midio,
  and it is a positive one: in kickless and grounded stretches he now struts
  on the beat. (The first version of this record said "the cause was not
  isolated". An independent review found it.)
- **The baseline differs from the plan's probe expectation**, which was R about
  .5, 0% grounded and about 80 tricks/min:
  - Measured R is .00–.05.
  - Tricks are 15–50/min on fixtures and generated songs, and 0.1/min on ds182.
  - ds182 is 18.7% grounded, because its analysis has only 173 kicks in 8.5
    minutes, so Midio is often on the floor between them.

  The instrument cannot score BAS or R on ds182, because a free-time song has no
  grid beats.

### Tests (`test/trioGridAnchor.test.mjs`, plus clip parsing in `test/touringTrioReview.test.mjs`)

All items from the plan are covered:

- writeSnapshot ≡ snapshotAt ≡ the old snapshotAt (4/4, 3/4, drift, free time; 500 t each)
- Simulation's transport is the trio's
- R > .95 after four bars at conf .9; reactive stays < .5
- kicks on 1&3: average ω at the grid rate, and **ω0 = the grid period on every
  step**, with Midio's pocket error < 3° at conf .7
- reactive matches golden digests of the base trio. The digests were recomputed
  from `V:/Development/touring-trio-base` and matched.
- groove ≡ reactive in free time and at confidence .05
- the swell rises only on a live grid
- a 40% partial analysis tapers to 0 with no NaN
- the echo hop on the next grid "and" (on-beat and off-beat landings), and
  the one-bar surge (fix pass; first built as landing + period/2 ± 1 step)
- fix pass: the swell across a confidence-segment boundary (per-step change
  < .01), one pounce per back-to-back triggered bar, `echoLeadToAndMs`, and
  the downbeat gate plus ground-truth scoring in TrioSyncScore
- cold seek deep-equals continuous play at 20 random t (theta, swell, grid, Broshi, Midio, Midasus)
- the tactus fold
- adoption rebuild

Proof that the tests fail without the change: a scratch copy of HEAD with
`src/sim/TrioPerformance.js` reverted to `ac3c174` fails 8 of 12 tests. Phase
lock fails with groove R .206, and kicks-on-1&3 runs at ω 6.83 instead of 12.57.
The reactive golden-digest half of its test still passed, as it should.

Reverting only `EnsembleDirector.js` showed that the old 1&3 test could not see
the lerp, because the phase pull holds the average rate. The pocket test was
added for that case. With the lerp kept, Midio's pocket error is 23.2°, and the
test fails.

Measured pocket error with M1, as mean degrees over 8–30 s:

| conf | Midio | Broshi | Midasus |
|---|---|---|---|
| .7 | 1.0 | −3.8 | 3.8 |
| .9 | 0.4 | −2.4 | 2.3 |

The companions carry the Kuramoto pull toward the group mean in addition to the
detune term. With the old lerp the 1&3 error was 23°/38°/16°.

### Checks

All run with Node 24.22.2 via fnm:

| check | result |
|---|---|
| `npm test` | 5976 tests: 5956 pass, 0 fail, 20 skipped |
| `npm run lint` | clean |
| `npm run check:modules` | 505 modules parse and link |
| `npm --prefix ridgeview test` | 26/26 pass |
| `npm run stage:site` | staged `_site` with pins verified |
| JOYING device | not run |
| independent review | not run: self-review only |
| shot-planner 50 ms flake | did not occur |

### Performance

There is one `writeSnapshot` per step and no per-step allocation. Zero render
ops change: the before and target Canvas op counts are identical at every still.

Cold-seek rebuild to 500 s was timed in node with 12 interleaved rounds, round 0
dropped. This is wall time on this PC, not device FPS.

| song | before median | groove median | change |
|---|---|---|---|
| live-grid 120 bpm | 444.4 ms | 459.2 ms | **+3.3%** (min +2.9%) |
| ds182, as measured in `m1-sync-head` | 406.5 ms | 421.2 ms | +3.6% |
| ds182, after the free-time skip | 401.3 ms | 406.3 ms | **+1.2%**, the same as reactive |
| reactive | | | +0.3–0.7% |

All groove figures are within the ≤5% budget. The +3.6% on ds182 came from
GridAnchor reading the clock every step on a song whose grid can never go live.
A free-time song now builds no GridAnchor: `freeTime` is per song and immutable,
and groove already equalled reactive bit for bit there. Re-timed in
`.smoke/m1-sync-head/seek-ds182-freetime-skip.txt`, 12 rounds.

An earlier run under load measured +4.2% median and +8.4% min. A separate
30-round run measured +3.8% median. Medians on a quiet machine are the figure
to use.

### Production evidence

All runs use `--before V:/Development/touring-trio-base --before-touring`,
seed 315.

- **`.smoke/m1-gridlock`**: 720p Classic+ Q0 at 8/64/180/340/500 s, plus
  `--clip 64000:8000:30` and `--clip 180000:8000:30`, on the default private
  song (ds182). The run contains `--clip` output, so it was captured after
  `76d1701`. Commits after that touch only:
  - GridAnchor's fold
  - the tools and tests
  - one read-only field
  - the free-time skip

  None of these changes the free-time path. The final-code proof of the
  fallback is `m1-gridlock-1080`, which ran at `2c81d5f` and is byte-identical
  on ds182. The target snapshot digest is `21e030c8e4c1…`.
  - Every before/target still, actor reference and all 480 clip frames are
    **byte-identical**.
  - Canvas ops are identical (855–1099), with 0 scene GL draws.
  - All clips equal their cold-seek still.

  This is the free-time fallback proven in pixels, and the honest reason "what
  you will see" does not show on the review song.
- **`.smoke/m1-gridlock-1080`**: 1920×1080, `--quality 6 --grid classic --times 64000,340000`, ds182.
  Before and target stills and actor references are byte-identical. Canvas ops
  are 704 and 744, with 0 GL draws on both.
- **`.smoke/m1-gridlock-anthem`**: the generated anthem
  (`tools/gen-song-wav.mjs … anthem`), grid live at conf .54–.87. Stills at
  56/100 s, and clips `56000:8000:30` and `100000:8000:30`, before vs after.
  This is where the echo hop on the "and", the one-bar surge and the swell can
  be seen.
  - Canvas ops are unchanged (898 and 967).
  - Every clip frame differs between before and target, and every clip equals
    its cold-seek still.
  - Honest viewing: the change is subtle. Background, camera and placement are
    identical. What differs is the bodies: Broshi's hop height and timing shift
    by a few pixels between frames, and Midio and Midasus are slightly
    rescaled by the swell.
  - `zoom-56000-f64-96-before-over-target.png` puts frames 64–96 of the 56 s
    clip side by side, before over target.
  - This first verdict read: "it does not read as a new behaviour". The
    review corrected it. The visible Midio change is the grounded strut and
    stomp on the locked phase, in verse, bridge and other grounded stretches
    (see the sync-table notes). `.smoke/m1fix-anthem`, with verse and bridge
    clips, supersedes this bullet.
- **`.smoke/m1-sync-head`**: the sync table, confidence distribution and seek
  timings above. Earlier iterations of the sync table:
  - `.smoke/m1-sync-baseline`: the first baseline, base code only, with the ds182 analysis dump
  - `.smoke/m1-conf-*`: the generated-song analysis dumps
  - `.smoke/m1-sync-final`, and its `seek-30rounds.txt`

### Deviations from the plan

1. **Tactus fold** (GridAnchor). The grid period is folded into 400–800 ms by
   one octave factor per song, because real analyses come out at double or half
   time. Phase lock and BAS are scored against that same felt beat for every
   checkout.
2. **The swell is gated** by a 0.15 confidence ramp above the live threshold.
   The gate is slewed (deviation 9), so it never pops on when the grid
   becomes live, at a segment boundary, or when the grid stops being live.
3. **The thresholds stay at .05**, and there is no separate .7 gate. This follows
   from the measured distribution (see above). ds182's grid is never live
   because the analyser calls it free time.
4. **Pocket error at conf .7** is about 1° for Midio but 3.8° for the
   companions, against the plan's "under 3°". The Kuramoto coupling toward the
   group mean adds to the detune term the plan's estimate counted.
5. **The baseline does not match the plan's probe numbers.** R is ≈ 0, not .5,
   and there are 15–50 tricks/min, not 80. The plan's numbers were estimates;
   the table above is measured.
6. **The adoption-rebuild test is a static source check**, plus a behavioural
   test of `adoptFullAnalysis`, not a browser run.
7. **Production evidence on ds182 shows no change.** The visible M1 changes
   were captured on a generated song instead (`m1-gridlock-anthem`).
8. **The echo hop snaps to the grid's "and"** instead of the plan's literal
   landing + period/2 (fix pass). Landings follow detected kicks, which can
   sit on the off-beat. On gen-drop, the literal formula put 52 of 124 echoes
   on the beat.
9. **The swell gate is slewed sim state** (fix pass), not a pure function of
   confidence, so segment confidence steps cannot snap it.
10. **A surge re-trigger coils Broshi** (fix pass). This is not in the plan, but
    without it a one-bar surge halved his pounces.

### M1 fix pass (independent review of `ac3c174..c3fa186`)

Each finding was verified before it was fixed. Measurements are from a
scratch 120 Hz replay (not committed) of the generated-song
analysis dumps, plus a fixture whose localTempo confidence steps at 60 s.

| finding | verdict | disposition |
|---|---|---|
| Swell snaps at a confidence-segment boundary, or to 1 when the grid goes non-live (medium) | confirmed: boundary to .04 jumped 0.0553 in one step, to .12 jumped 0.0298 | **fixed**: slewed gate (≤ 1/s), decays to exactly 0 and then the call is exactly reactive. Test: per-step swell change < .01 across both boundaries. It fails on the old TrioPerformance. |
| Pocket-error comment says < 3° at conf .7 (low, reported twice) | confirmed | **fixed**: the comment states the measured ~1° Midio / ~4° companions and why |
| One-bar surge merges back-to-back bars, halving Broshi's pounces (medium) | confirmed: anthem 12 pounces groove vs 24 reactive, drop 19 vs 37 | **fixed**: re-trigger while surging coils again. Now 24 vs 24 and 37 vs 37. Test: one pounce per triggered bar, groove and reactive. It fails on the old Broshi. |
| Echo hop lands on the beat when Midio lands off-beat (medium) | confirmed: drop 52/124 echoes in octant 0, anthem 132/153 on the "and" | **fixed**: next grid "and", closed form. Now 146/146, 113/113, 74/74 in octant 4. Test with off-beat kicks. It fails on the old Broshi. |
| Downbeat ratio trusts a wrong bar phase (medium) | confirmed against generator truth: true downbeats on felt beat 1 (anthem, 83/83), 3 (drop, 74/74), 0 (groove, 44/44), at downbeatConfidence .22/.19/.32 | **fixed in the instrument**: `downbeatRatio` is null below downbeatConfidence .5 (raw kept), ground truth via `--truth` overrides. No M1 consumer reads `beatIndex % numerator`; Broshi uses only `numerator`. **Warning for M2/M4**: see "Bar phase" below. |
| R is true by construction (low) | confirmed | **fixed**: ground-truth columns (θ−truth, truth R), and the doc now describes R as an internal clock lock |
| Visual verdict misses the grounded strut (low) | confirmed (anthem verse 48–49%, bridge 64% of steps differ) | **fixed** in this record (sync table notes); `m1fix-anthem` adds verse and bridge clips |
| No real recorded song with a live grid (low) | confirmed: ds182 is free time | **deferred, open precondition for M2**: no non-free-time real recording is on disk in this worktree's evidence set. Before M2 keys behaviour on the grid, analyse one steady-groove real song and record its confidence distribution, a tap-phase truth and a clip. |
| ω0 steps when confidence crosses .05 (low, optional) | confirmed in code; no measured song crosses .05 while live (fixture p05 ≥ .28; ds182 never live) | **deferred to M2/M3** as the finding suggests: ramp the lock over a small band above .05, or add hysteresis, with a sweep test. The swell is no longer affected (slewed gate). |

#### Ground truth on the generated songs (`.smoke/m1fix-sync`)

`tools/trio-sync-review.mjs --truth anthem.form.json,drop.form.json,120`.
Truth is the generator's beat, starting at 0 ms with 4 beats per bar. θ−truth
includes each character's ANCHOR_OFFSET pocket: +.55 rad is about +44 ms for
Broshi, and −.42 rad is about −33 ms for Midasus.

| song | Midio θ−truth (truth R) | Broshi | Midasus | before Midio truth R |
|---|---|---|---|---|
| gen anthem | +10.0 ms (.998) | +46.1 ms (.992) | −19.6 ms (.996) | .026 |
| gen drop | +9.8 ms (.978) | +38.1 ms (.978) | −16.1 ms (.976) | .031 |
| gen groove | +13.1 ms (1.000) | +53.7 ms (1.000) | −18.6 ms (.999) | .010 |

The clock is musically right. The tactus parity is correct on all three
songs, and Midio sits about 10 ms behind the true beat.

#### Bar phase is not trustworthy on current analyses

| song | downbeatConfidence | true downbeats on felt beat 0 / 1 / 2 / 3 |
|---|---|---|
| gen anthem | .22 | 0 / 83 / 0 / 0 |
| gen drop | .19 | 0 / 0 / 0 / 74 |
| gen groove | .32 | 44 / 0 / 0 / 0 |

The beat phase is right, but the bar phase is wrong by one or three beats on
two of the three songs, and downbeatConfidence is low on all of them. M2's
metric weights already temper the downbeat by downbeatConfidence. M2 and M4
must not key a visible accent on `beatIndex % numerator` without that gate.
Better, they should score against ground truth on generated songs.

#### Sync table after the fix pass

`.smoke/m1fix-sync/sync-table.md`. Every reactive row still equals its before
row. The groove rows for Midio and Midasus match the M1 rows above: BAS,
offset, cov70 and R are unchanged. Broshi's BAS moves a little, because his
echo and pounce timing changed:

| song | Broshi BAS before / M1 fix | Broshi downbeat ratio before / M1 fix |
|---|---|---|
| four-120 | .154 / .163 | 1.16 / 1.48 |
| one-three-120 | .152 / .159 | 1.60 / 1.46 |
| waltz-150 | .150 / .154 | 1.82 / 1.52 |
| drift-112 | .157 / .160 | 1.22 / 1.52 |
| gen anthem | .156 / .148 | (truth) 1.10 / 1.08 |
| gen drop | .195 / .189 | (truth) .96 / .90 |
| gen groove | .134 / .112 | (truth) 2.61 / 2.54 |

Broshi's BAS stays near .15, because his hops follow the melody. M3 is where
his body moves onto the beat.

Cold seek to 500 s on the live-grid fixture, 12 interleaved rounds with
round 0 dropped: before 422.3 ms median (min 417.6), groove 442.1 ms (min
430.2), reactive 426.1 ms (min 419.8). Groove is **+4.7% median and +3.0%
min**, against M1's +3.3%, and within the ≤5% budget. The slewed gate adds
one clamp per step. The median moved more than the min, so most of the
difference is run-to-run noise on this PC.

#### Production evidence (fix pass): `.smoke/m1fix-anthem`

`node tools/touring-trio-review.mjs --out .smoke/m1fix-anthem --before
V:/Development/touring-trio-base --before-touring --audio <scratch>/anthem.wav
--times 24000,46000,56000,100000,118000 --clip 24000:8000:30 --clip
44000:8000:30 --clip 116000:8000:30`, 720p Classic+ Q0, seed 315.

- **Stills.** Canvas ops are unchanged before vs target: 712, 894, 898, 967
  and 1014, with 0 scene GL draws. The 56 s and 100 s target stills are
  byte-identical to `m1-gridlock-anthem`'s target stills. At those instants
  the fix pass changes nothing on screen: the swell gate is at 1, and no echo
  or re-triggered pounce is in progress.
- **Clips.** All 720 frames per run differ before vs target, and every clip
  equals its cold-seek still. Pixels differing by more than 24/255 per frame
  have a p50 of 7.0k in the verse (24 s), 12.0k in the build into the chorus
  (44 s) and 7.0k in the bridge (116 s), out of 922k.
- **Honest viewing.**
  - `zoom-44000-f96-126-before-over-target.png` (46.4–48.4 s, into the chorus
    drop) shows the clearest change. Midio and Broshi are visibly larger in
    the target at f102, f108 and f120: the build-up swell breathing into the
    drop. That swell is M1's, unchanged by this pass, because the gate sits
    at 1 here.
  - `zoom-116000-f0-21-before-over-target.png` (bridge, Midio grounded) and
    `zoom-24000-f0-30-before-over-target.png` (verse) differ only by a few
    pixels of pose and scale per frame: the grounded strut and stomp on the
    locked phase, and Broshi's hop timing. At a still frame neither reads as
    a new behaviour; it is a timing change, best judged in the GIFs
    (`clip/*.gif`).
  - The pounce and echo fixes are timing-only (a 180 ms crouch on each
    energetic bar, an 8 px echo hop on the "and"). The sync table and the
    replay counts above verify them; the stills do not.

#### Checks (fix pass)

| check | result |
|---|---|
| `node --test test/trioGridAnchor.test.mjs` + trio suites | 50/50 pass |
| new tests against the old sim files | the swell test fails on the old TrioPerformance, and the echo and pounce tests fail on the old Broshi |
| reactive golden digests | unchanged (pass) |
| `npm test` (Node 24.22.2) | 5980 tests: 5960 pass, 0 fail, 20 skipped |
| `npm run lint` | clean |
| `npm run check:modules` | 505 modules parse and link |
| shot-planner 50 ms flake | did not occur |

## M2: metrical jump grammar for Midio

Commits `67e5652`, `5dfaca6` and `1e11e16` (the legacy-landing bound and its
test) on `feat/groove-lock`, from `9e9cc76`. The
baseline ("before") is again `origin/main` `0b95b77` at
`V:/Development/touring-trio-base`, so before/target comparisons include M1.

### What changed

*The fix pass below supersedes parts of this list: the landing choice, the
standing rule between jumps, the trick gate (phrase starts, floored
velocity), the air-jump guard (no air jump in a grammar flight), and adds the
bar-phase estimate, grid re-centring and isolated-kick fallback.*

- **`src/sim/GrooveMap.js`** (new) decides once per song, from the analysis,
  what Midio's body does on every kick while the grid is live:
  - `LAUNCH`: take off here.
  - `LAND`: the jump scheduled from the previous launch touches down here.
  - `AIR`: a kick he flies over (dense or fast kicks).
  - `STOMP`: he is on the floor, and gets a squash on the kick.
  - `LEGACY`: the grid is not live at this kick, so today's `onKick` runs unchanged.

  It is built in the TrioPerformance constructor from immutable data (its own
  `GridAnchor`, the same kick list `setKickTimes` gets) and is never rebuilt by
  seek. After a `LEGACY` kick, the grammar treats Midio as airborne until the
  latest point today's jump can land: the first kick at least 320 ms on, and
  never later than 1320 ms (JumpController's 120 ms retarget fall, 200 ms
  landing floor and D_MAX). A flagged take-off therefore never finds him still
  in the air when the grid returns. A song whose grid is never live (free time, confidence ≤ .05 throughout)
  keeps no map. Formulas, as built:
  - `pos` is the felt beat in the bar, from the kick's nearest beat. A kick is
    `onGrid` when `|phase01 − round(phase01)| < .12`.
  - Metric weights are 4/4 `[1,.35,.7,.35]`, 3/4 `[1,.4,.4]` and 6/8
    `[1,.3,.3,.7,.3,.3]`. The downbeat weight is tempered to
    `lerp(.7, 1, downbeatConfidence)`.
  - `vel` is the kick's velocity ÷ the song's p90 kick velocity, capped at 1
    (deviation 3). It is floored at .8 × the loudest kick within half a bar
    (deviation 4).
  - `accent = quantizeJumpVel(vel)·w'[pos]·(onGrid ? 1 : .6)`.
  - `I_bar = clamp01(.6·barMean(globalEnergyNorm) + .4·pulseClarity)`.
    pulseClarity is the share of the bar's felt beats with any RHYTHM onset
    within 70 ms.
  - A candidate jump from kick i lands on the first kick at least 380 ms ahead
    (D_MIN). *(Superseded by the fix pass: the strongest live kick 380–1200 ms
    ahead, see "M2 fix pass" below.)* It is valid when that kick is at most 1200 ms ahead and live.
  - **The accent is scored at the landing kick** (deviation 1). The jump
    launches when all of these hold:
    - `accent ≥ lerp(.65, .3, I_bar)`
    - the previous launch is at least 2 felt beats back, or 1 when `I_bar > .8`
      and the felt beat is under 110 bpm (a .2-beat tolerance)
    - Midio has stood at least until the kick after his landing (except in
      that hot, slow case)
    - no kick before the landing would make a stronger jump (one step of
      lookahead)
  - Tricks come on a launch that lands on pos 0 with `vel > .8`, at least
    max(2 bars, 10 s) after the previous trick. The hot and fire pools open only
    when that bar % 8 is 0 or 1 (deviation 6).
  - Stomp depth is `A = .12·quantizeJumpVel(vel)·(pos 0 ? 1.4 : 1)`.
- **`TrioPerformance`** routes each kick by its role:
  - `LAUNCH` calls `jump.onKick(e, {noHalftime, minLandGapMs: D_MIN, quantizeVel})`.
  - `STOMP`, `LAND` and `AIR` call `jump.noteKickTiming(e.tMs)`, so the beat
    EMA still learns every kick. `STOMP` also calls `performer.onStomp`.
  - `LEGACY` calls today's `jump.onKick(e)`.

  `hype.onKick`, `performer.onKick` and `voyage.onKick` still fire on every
  kick. Two forward cursors over the map's take-off and stomp times feed the
  performer each step. A lead note's air jump is skipped when a grammar
  take-off is due within D_MAX (1200 ms) (deviation 7).
- **`JumpController`**: `onKick(evt, opts)` with three options:
  - `noHalftime` bypasses the >170 bpm ghosting.
  - `minLandGapMs` is threaded into `nextLandingKickMs(…, minGapMs)`.
  - `quantizeVel` takes H from the velocity tier.

  Without `opts`, every path is the old code.
- **`MidioPerformer`**:
  - `onStomp(tMs, amp)`.
  - A closed-form coil before each grammar take-off:
    `C = min(120, period/4)`, `k = (1 − (tL − t)/C)²`,
    `scaleY ·= 1 − .10k`, `scaleX ·= 1 + .06k`, lean `−4k°`.
  - A stomp on grounded kicks: a dip of `min(.06, A)·k²` over the 40 ms before
    the kick, then the landing recoil's shape at depth A over 200 ms.
  - The grammar trick gate and the heat-pool gate (`groove.trickOk`,
    `groove.heatOpen`), so `displayM` is not used.

  With `groove = null` it runs the old path exactly.
- **`TrioSyncScore`** adds Midio's `jumpsPerMin` and `landOnKickPct`. The sync
  table prints them, and the fixture set gains `four-90` and `four-174`.

`trioGroove=reactive` builds no map. The M1 golden digests of the base trio
still match. The M1 tests that free time and conf .05 are bit-identical
between groove and reactive also still pass.

### Sync table: baseline (`0b95b77`) vs M2 groove (Midio)

Source: `.smoke/m2-sync-final/sync-table.md`, at `5dfaca6`. Every
`target-reactive` row equals its `before` row: all 11 songs, every character
and every field, compared programmatically in `report.json`.

| song | grounded % before → M2 | tricks/min | jumps/min | downbeat ratio | offset ms | BAS | land on kick % |
|---|---|---|---|---|---|---|---|
| four-90 | 0 → **50.0** | 22.3 → 5.8 | 90 → 45 | 1.06 → **1.50** | 27.7 → 0.6 | .851 → .981 | 100 |
| four-120 (crescendo) | 0 → 68.4 | 42.8 → 3.2 | 120 → 38 | 1.04 → **1.57** | 23.8 → −0.4 | .881 → .986 | 100 |
| four-174 | 49.4 → 49.5 | 43.0 → 5.6 | 88 → 44 | 1.04 → **1.45** | 28.0 → 1.6 | .837 → .991 | 100 |
| one-three-120 | 0 → **50.5** | 30.0 → 5.7 | 60 → 29 | 2.32 → **12.4** | 19.4 → 12.7 | .565 → .720 | 100 |
| waltz-150 | 0 → **49.4** | 49.7 → 4.8 | 50 → 25 | 15.1 → **36.1** | −11.0 → 8.6 | .288 → .574 | 100 |
| drift-112 | 0 → **50.1** | 28.0 → 5.4 | 112 → 55 | 0.97 → **1.48** | 20.9 → 1.0 | .886 → .991 | 100 |
| free-time | 0 → 0 (unchanged) | 30 → 30 | 120 → 120 | – | – | – | 100 |
| ds182 (free time) | 18.7 → 18.7 (unchanged) | 0.1 | 3.5 | – | – | – | 53 → 53 |
| gen anthem | 0 → 68.9 | 22.8 → 2.5 | 55 → 18 | (truth) 1.44 → **0.61** | 11.7 → 12.1 | .406 → .635 | 92 → 100 |
| gen drop | 8.0 → 80.9 | 14.9 → 1.7 | 53 → 9 | (truth) 1.14 → 0.88 | −27.3 → 1.3 | .290 → .602 | 83 → 100 |
| gen groove | 0 → **56.8** | 0 → 5.5 | 52 → 19 | (truth) 7.50 → 6.32 | 48.5 → 18.5 | .383 → .731 | 86 → 100 |

What these numbers say:

- On every grid fixture, Midio is now on the floor about half the time in kick
  sections, against 0% before. The exception is four-120: its crescendo
  fixture has quiet opening bars with no launch, which lifts it to 68%. He
  lands on a kick on every jump, with 100% within one 8.33 ms step. His tricks
  fall from 22–50 to 3–6 a minute, and his offset moves to within 13 ms of the
  beat.
- On the fixtures the downbeat carries the strongest visual accent (ratio
  1.45–36 against about 1.0 before), because he lands on the 1.
- The generated songs show what the bar phase does. M1 found the analysis bar
  wrong by one beat on the anthem and three on the drop, with
  downbeatConfidence .22 and .19. There, "land on the analysis 1" means "land
  on the true 4 and 2", so the truth downbeat ratio drops below 1. The anthem
  chorus clip shows it: he takes off on the true 1 and 3 and lands on the
  backbeat. On the groove, where the analysis bar phase is right (44/44), he
  lands on the true 1 every time.
- **The drop is 81% grounded.** The analyser's drop kicks are sparse and
  scattered. It finds 56 of 64 kicks in the first drop. Their velocities run
  .2–1.0 although the generator plays them all at .95, and many land on the
  felt "and" (phase .5). Few candidate landings are on-grid strong beats, so
  Midio mostly stomps. This is analysis quality, not a grammar threshold. M4's
  offline drops force a launch on the drop kick.
- Companions: Broshi's echo hop answers Midio's landings, which now fall on
  the 1 and 3, so his downbeat ratio drops (four-120 1.48 at M1 → .59) while
  his BAS rises slightly (.163 → .183). Midasus is unchanged.
- **Broshi's take-off crouch** (`Broshi.js`, fired when Midio leaves the
  ground) now appears, as the plan predicted. On a 64 s four-on-the-floor
  fixture at 120 bpm it fires 63 times in groove and once in reactive, where
  Midio never touches down.
- `JumpController.anticipatingLaunch` and `pendingGhostKick` would now fire
  before stomp kicks too, but nothing in `src/` outside JumpController reads
  them (grep).

### Accent at the landing vs at the launch (measured before choosing)

Same code, with GrooveMap's `accentAt` switch. The scratch replay is not
committed; the `launch` variant is kept in GrooveMap for measurement and has a
unit test.

| song | landing-scored: downbeat ratio | launch-scored ("jump on the ONE") |
|---|---|---|
| four-90 | 1.46 | 0.52 |
| four-120 | 1.60 | 0.57 |
| four-174 | 1.60 | 0.57 |
| one-three-120 | 12.4 (after lookahead) | 0.53 |
| drift-112 | 1.48 | 0.57 |
| gen groove (truth) | 4.17 | 0.94 |
| gen anthem (truth, bar off by 1) | 0.61 | 1.29 |
| gen drop (truth, bar off by 3) | 0.88 | 1.32 |

The rows were measured before deviations 3 and 4 (song-relative velocity and
the bar-loudness floor). Grounded % and tricks are the same within a point
either way. The impact of a landing is the visual beat: TrioSyncScore's accent
and M5's tier-1 powder are both keyed on landings. Launching on the 1 puts the
impact on the 2 and the 4 whenever the bar phase is right. The plan's literal
reading only scores better when the analysis bar phase is wrong by an odd beat.

### Tests (`test/trioJumpGrammar.test.mjs`, 17 tests)

The plan's test list is covered as below. The independent review found that
several parts of M2 had no test that failed when they were removed (heat-pool
gating, the stomp pre-dip, the coil lean, the quantized-height wiring, the bar
floor, the off-grid penalty); the fix pass adds those tests (see "M2 fix
pass"). The legacy-landing bound is still untested.

- fixtures at 4/4 four-on-the-floor 90, 120 and 174 bpm, kicks on 1&3 at 120,
  a 3/4 waltz at 150, and free time
- grounded 30–65% on every grid fixture, with reactive at 0% except at
  174 bpm, where today's halftime ghosting already grounds half the steps
- every landing within one step of a kick, with fewer launches than kicks
- every take-off on a flagged kick, and every flagged kick takes off
- no ghosted take-off at 174 bpm while the kick EMA reads >170 bpm, with one
  kick flown over per jump
- tricks: at most 6/min and more than 0, at least 10 s apart, each landing on
  the 1; reactive four-120 is above 20/min
- downbeat ratio ≥ 1.3 on every grid fixture
- `hype.onKick` and `performer.onKick` counts equal the kick count, and the
  stomp count equals the STOMP count
- cold seek deep-equals continuous play at 20 random t: jump state, pose,
  stomp anchor, trick, cursors and context

Added beyond the plan:

- 1&3 takes off on the 3 and lands on the 1; four-on-the-floor lands on the 1
  and 3; the waltz lands on the 1
- the metric weights and the downbeat tempering
- the coil deepens monotonically into the take-off, and stomp depths match the
  formula
- reactive builds no map
- JumpController options, with defaults unchanged
- GrooveMap is not rebuilt by seek; the launch-scored variant takes off on the
  1 and 3
- a lead-note air jump never swallows a grammar take-off
- a grid that drops out (conf .9 → .04 → .9, at 120 and 174 bpm):
  - every kick in the gap is LEGACY and calls `onKick` with no options
  - every flagged take-off happens
  - grammar landings are on kicks
  - no NaN
  - cold seek equals continuous play across both transitions

  This test also passes on GrooveMap without the legacy-landing bound: on this
  fixture, today's jumps land on the next kick before any grammar take-off. The
  bound is defensive. It covers a retargeted legacy jump (landing up to 1320 ms
  on), which the fixture does not produce.

`test/trioGridAnchor.test.mjs` changed in one place. The off-beat echo
fixture keeps a closed hat on every beat. With all kicks on the "and" and no
on-beat pulse, the grammar rightly kept Midio on the floor, which left no
landing for Broshi to echo.

Proof that the tests fail without the change: each file was restored from
`9e9cc76` in turn with `git show 9e9cc76:src/sim/<file>`, the new test file
was run (at `67e5652`), and the file was restored with
`git checkout HEAD -- <file>`. No stash was used.

| file restored from `9e9cc76` | trioJumpGrammar result |
|---|---|
| `TrioPerformance.js` | 13 of 16 fail: no map, always airborne, tricks 30–50/min |
| `JumpController.js` | 5 of 16 fail: 174 bpm take-offs ghosted, landings on the next kick so the flagged schedule breaks, grounded and downbeat out of range, the options test |
| `MidioPerformer.js` | 13 of 16 fail (no `onStomp`) |

The air-jump guard was proven the same way. With the guard disabled, the
air-jump test fails: a flagged take-off is lost.

### Performance

- **GrooveMap construction**, on an 8-minute drifting song, 15 runs: median
  1.24 ms at 120 bpm (961 kicks) and 1.38 ms at 174 bpm (1,393 kicks). The
  first cold run is 5.4 ms. The budget is < 15 ms.
- **Per step**, with a map: two forward cursors plus, while grounded, at most
  two closed-form envelopes (coil, stomp) of one `exp` and one `cos` each.
  With no map, nothing.
- **Render**: no render code changed. Canvas ops are identical where the pose
  is unchanged (ds182: all stills). On grid-live songs they move by −49 to +29
  per still (groove 40 s: 1041 → 992, 80 s: 1213 → 1242; anthem 56 s:
  898 → 893). Pose-dependent effects (airborne vs grounded) draw a different
  number of strokes; there is no new draw path. Scene GL draws stay at 0.
- **Cold seek to 500 s** on the live-grid fixture, node wall time on this PC
  (not device FPS):

  | comparison | median | min | source |
  |---|---|---|---|
  | M1 `9e9cc76` → M2, interleaved 12 rounds | 394.9 → 399.6 ms (**+1.2%**) | 387.4 → 380.5 (−1.8%) | `.smoke/m2-sync/seek-base-m1-m2.txt` |
  | base → M2, same run | 380.0 → 399.6 (+5.2%) | 372.5 → 380.5 (+2.1%) | same |
  | base → M2, `m2-sync` | 421.0 → 443.0 (+5.2%) | 408.9 → 431.7 (+5.6%) | `.smoke/m2-sync/sync-table.md` |
  | base → M2, `m2-sync-final` | 428.3 → 457.5 (+6.8%) | 414.6 → 435.8 (+5.1%) | `.smoke/m2-sync-final/sync-table.md` (noisier: reactive +1.8%) |
  | ds182 (free time, no map), `m2-sync-final` | 396.3 → 406.8 (+2.6%) | | reactive +2.5% in the same run |

  M2 costs about 1% over M1, which is within run-to-run noise. Against the
  base, groove mode is now at or just over M1's ≤5% budget (M1 measured
  +3.3–4.7%). Most of that is M1's clock and pull, not the grammar.

### Production evidence

All runs use `--before V:/Development/touring-trio-base --before-touring`,
720p Classic+ Q0, seed 315, Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe`.

- **`.smoke/m2-jumpgrammar`**: the standard stills (8/64/180/340/500 s) and
  `--clip 64000:8000:30 --clip 180000:8000:30` on the default private song
  (ds182). The run started at `67e5652`. `5dfaca6` changed only GrooveMap,
  which ds182 never builds (free time).
  - Every before/target still and actor PNG is **byte-identical**, and so are
    all 480 clip frames.
  - Canvas ops are identical (1000/855/909/939/1099).
  - Both clips equal their cold-seek stills.
  - `target-64000.png` is byte-identical to `m1-gridlock`'s.

  This is the fallback proof. ds182 is free time, so "what you will see" does
  not appear on the review song.
- **`.smoke/m2-jumpgrammar-groove`**: the generated 120 bpm groove
  (`node tools/gen-test-wav.mjs <scratch>/groove120.wav 120 90`). Its grid is
  live and its analysis bar phase matches truth. Stills at 20/40/60/80 s, clips
  `20000:8000:30` and `60000:8000:30`, and the 16-bar clip `40000:32000:15`.
  Every clip frame differs before vs target, and every clip equals its
  cold-seek still.
  - `sheet-before-60000-f0-57.png` / `sheet-target-60000-f0-57.png`: every
    third frame of 60.0–61.9 s, cropped to the stage. Tile k is
    60000 + 100k ms; true beats fall on tiles 0/5/10/15, and 60.0 s is a
    downbeat. Before, Midio is in the air on every tile except the
    touch-and-go at 61.0 s. In the target he stands from the 1 to the 3,
    takes off at 61.0 s (the 3), flies through the 4 and comes down for the
    next 1.
  - **The muted 16-bar clip with a metronome tick**:
    `metronome-16bar-target.mp4`, `metronome-16bar-before.mp4` and
    `metronome-16bar-before-over-target.mp4` (before on top). It has no song
    audio. A click track is muxed on the true 120 bpm beat from 0 ms, with the
    bar's 1 accented (higher, louder). A box is drawn top-left for two frames
    on each beat: wide white on the 1, small yellow on the others. Built with
    the scratch script `m2overlay.mjs` (not committed).
    `sheet-metronome-target-f0-31.png` checks the first 32 frames: the white
    box at 40.0 s and 42.0 s, yellow at 40.5, 41.0 and 41.5 s. Midio takes off
    around 41.0 s and lands at the 42.0 s white box. **Tapping along with this
    clip is the owner's artistic judgement. It is not a check that passed.**
- **`.smoke/m2-jumpgrammar-anthem`**: the generated anthem, stills at
  24/56/100/140 s, clips `24000:8000:30` (verse) and `56000:8000:30`
  (chorus). Every clip frame differs, and every clip equals its cold-seek
  still.
  - `sheet-target-56000-f0-57.png` (beats on tiles 0/5/10/15; 56.0 s is a
    true downbeat): he takes off at the true 1, lands with a squash on the
    true 2 (56.5 s), stands, takes off on the 3 and lands on the 4. The
    analysis bar is one beat off here (M1, "Bar phase"), so **on the anthem he
    lands on the 2 and 4**, not the 1.
  - Before: `sheet-before-56000-f0-57.png` shows him airborne through almost
    every tile, touching down and relaunching on each kick.
- **`.smoke/m2-sync-final`**: the sync table above, the confidence
  distribution and seek timings, with the ds182 and generated-song analysis
  dumps from M1 and truth from `gen-song-wav` sidecars. `.smoke/m2-sync` is the
  first run, at `67e5652`, before the song-relative velocity change. It also
  holds the base/M1/M2 seek file.

Honest viewing:

- On grid-live songs the change is large and reads at a glance in the clips.
  Midio spends whole beats on the floor and jumps far less often, and tricks
  become rare.
- The coil (a 10% squash over the last 120 ms) and the stomp (a 4–17% squash
  on grounded kicks) are small at 720p. They read as a dip on the beat in the
  GIFs, not in single stills.
- Whether two jumps per bar reads as less energetic than before is the risk
  the plan already names. Judging it is left to the owner's A/B, with
  `trioGroove=reactive` still available.

### Deviations from the plan

1. **The accent is scored at the landing kick, not the launch kick.** Midio
   coils, takes off on the kick before a strong beat and lands on it, instead
   of "jumping on the ONE". The plan's own downbeat-ratio test (≥ 1.3) cannot
   pass with take-offs on the 1. Landings are the visual impact, which is what
   the instrument scores and what M5's tier-1 powder keys on. The measurement
   is in the table above. Read "What you will see" as "coil, fly, land on the
   1".
2. **When the grid is not live, today's `onKick` runs**, not the plan's
   "vel ≥ p70 and 450 ms since landing" fallback. The task's hard rule and
   M1's tests (free time and conf .05 bit-identical to reactive) require it.
   The free-time fixture is exempt from the grounded-share test, and ds182 is
   unchanged.
3. **Kick velocity is song-relative** (÷ p90, capped at 1) before the tiers.
   The generated groove's analysed kicks sit at .3–.5. With absolute tiers
   Midio was 80% grounded with 9 jumps a minute. Now he is 57% grounded and
   makes 28 jumps on the true 1. Fixtures are unchanged.
4. **A bar-loudness floor**: the accent velocity is at least .8 × the loudest
   kick within half a bar. Analysed velocities inside a constant-velocity drop
   scatter from .2 to 1.0.
5. **Landing rule and ground time.**
   - The landing is the first kick at least D_MIN ahead (JumpController
     `minLandGapMs`), so a full jump flies over a closer kick. The plan's
     "next kick 380–1200 ms away" would forbid every launch at 174 bpm.
   - Midio stands at least until the kick after his landing. Without it, kicks
     on 1&3 relaunch on every landing and he is 0% grounded.
   - One step of lookahead stops the greedy schedule locking onto the wrong
     parity (1&3 took off on the 1 and landed on the 3 forever, downbeat ratio
     .53).
6. **Tricks.**
   - No even-bar condition: launches every other bar can lock onto odd bars,
     and the waltz then never tricked.
   - A 10 s floor next to the 2-bar cooldown: pos 0 with a 2-bar cooldown
     allows 15/min at 120 bpm, against the plan's own ≤ 6.
   - The heat pools open in the first two bars of an 8-bar phrase, not only at
     `bar % 8 == 0`, for the same parity reason.

   Under the tactus fold, `numerator` counts grid beats, so on folded songs
   bar parity is approximate.
7. **A lead-note air jump is skipped** when a grammar take-off is due within
   1200 ms. It was not in the plan. Without it, an air jump can still be in
   the air at a flagged kick and the take-off is lost (test). The guard also
   applies to a lead in a non-live stretch that ends within 1200 ms of a
   grammar take-off. That is the one place where a non-live stretch differs
   from today's behaviour. A song that is never live keeps no map, so the
   guard is off there.
8. **The ">170 bpm, every other eligible position" rule is not built.** The
   tactus fold keeps the felt beat at or below 150 bpm, so it would never
   fire. A 174 bpm song already jumps once per two felt beats, flying over one
   kick. Grammar take-offs bypass JumpController's ghosting (`noHalftime`).
9. **The stomp pre-dip** is `min(.06, A)` instead of a flat 6%. A shallow stomp
   would otherwise pop up at the kick.
10. **The `pos` of a kick** comes from its nearest beat (`beatIndex + round(phase01)`),
    not `beatIndex mod numerator`. A slightly early kick on the 1 would
    otherwise count as the 4.
11. **The hot, slow 1-beat relaunch** is built but barely reachable. With
    `I_bar` forced to 1 at 90/100/120 bpm, grounded stays 50%, because weak
    beats rarely clear the threshold at weight .35. Fixture `I_bar` sits at
    .60–.68; generated songs reach .84.
12. **The M1 precondition is still open.** M1's review asked for one real,
    non-free-time recording before M2 keys behaviour on the grid. No such
    recording exists on this machine: the only real song is ds182, and
    `Music/The Studio/Dual Summits` is empty. The grammar was judged on
    fixtures and generated songs, with ground truth.

### Checks

All checks ran at `5dfaca6` unless the row says otherwise.

| check | result |
|---|---|
| `node --test test/trioJumpGrammar.test.mjs` | 17/17 pass (final code) |
| trio suites (trioJumpGrammar, trioGridAnchor, touringTrioPerformers, Art, Review, vibeEnsemble, touringGroundPresentation, midioVisibility, simulationLerpState) | 71/71 pass on the final code |
| other suites touching Simulation (15 files) | 118/118 pass at `67e5652` |
| new tests against the `9e9cc76` sim files | fail as listed above |
| reactive golden digests (M1) | unchanged (pass) |
| `npm test` (Node 24.22.2) on `1e11e16` | 5997 tests: 5977 pass, 0 fail, 20 skipped (`.smoke/m2-full-tests-final.log`) |
| `npm test` (Node 24.22.2) on `5dfaca6` | 5996 tests: 5975 pass, 1 fail, 20 skipped. The one failure is the known shot-planner 50 ms timing gate (619.6 ms under load); `test/shotPlanner.test.mjs` passed 28/28 on two reruns. Log: `.smoke/m2-full-tests.log` |
| `npm run lint` | clean |
| `npm run check:modules` (Node 24.22.2) | 506 modules parse and link |
| `npm --prefix ridgeview test` (Node 24.22.2) | 26/26 pass |
| `npm run stage:site` | staged `_site` with pins verified |
| shot-planner 50 ms flake | occurred once in `npm test` and passed on rerun; the gate was not changed |
| JOYING device | not run |
| independent review | not run: self-review only |

### M2 fix pass (independent review of `9e9cc76..8711c55`)

Commits `031b33d` (the fixes and their tests) and `12b33d1` (isolated kicks)
on `feat/groove-lock`. Every finding was reproduced before it was fixed,
with the reviewer's scratch scripts where they existed and replays of the
fixtures, the generated songs and lead-note fixtures otherwise.

| finding | verified | disposition |
|---|---|---|
| A lead air jump re-rolls a trick mid-flight, around the 10 s cooldown (medium) | confirmed: lead174 10 trick starts for 8 flagged, shortest gap 67 ms; leadwaltz 9 for 7, gap 8 ms | **fixed** two ways. The performer applies the grammar's `trickOk` / `heatOpen` only to the take-off that bears the current `launchSeq`; any later re-launch in the same grammar flight leaves the trick as it is (no re-roll, no cut, no `rand()` call). And no lead air jump fires inside a grammar flight (next row). Now lead174 8/8, shortest gap 11.0 s; leadwaltz 7/7, 12.0 s. Tests: lead notes at 174, 150 (3/4) and 120 bpm; a performer unit test for the re-launch. |
| Same bug, reported from the code path (low) | duplicate of the above | **fixed** with it |
| An air jump moves a grammar landing off its kick (low) | confirmed: leadwaltz air jump at 1125 ms moved the 1200 ms landing to 2283 ms (117 ms off a kick); 3 off-kick landings | **fixed**: lead air jumps are blocked while a grammar flight is airborne (`_grooveCtx.launchGrammar`). Air jumps still fire in non-live stretches (today's path, guarded as before against crossing a grammar take-off). Lead-note fixtures `lead-174` and `lead-waltz` join the sync fixture set; both land on a kick 100% of the time. Test: every grammar landing within one step of its scheduled `landIdx` kick, and no air jump in a grammar flight. |
| A loud downbeat 230 ms after a weak kick can never be a landing (high) | confirmed: drop gaps with no launch 98.4–112.5 s (E 1.0), 45.9–57.9 s; 80.9% grounded at 9 jumps/min | **fixed**: each candidate jump lands on the strongest live kick 380–1200 ms ahead (the earliest of equals), and JumpController lands on exactly that kick (`landAtMs`). The lookahead now waits only for a stronger jump that this one would make unreachable, and prefers an on-grid take-off over one on the "and" when the jumps are equal. Drop, 98–113 s: 4 grammar launches (2 at `8711c55`), and the longest gap there is 105.5–111.6 s. The reviewer's "loud downbeat" at 103.58 s is the true 2 once the bar is rotated, so it is now a take-off onto the true 3. The 45–58 s window is filled by the on-grid share fallback (12 of its 22 kicks are now today's kicks), not by this rule. Whole drop: 61.7% grounded at 20.9 jumps/min. The rule itself is proven by the test: kicks on 1, 2, 3 plus a soft off-grid kick 230 ms before each 1, where 100% of downbeats are landings (0 at `8711c55`). |
| A bar phase off by an odd beat lands on the true backbeat (high) | confirmed: landings by true beat 0/14/0/36 (anthem), 0/10/0/11 (drop); truth downbeat ratio .61 and .88 | **fixed** below downbeatConfidence .5: the felt position whose on-beat bass notes are loudest on average is taken as the 1, when that rotation scores the metric weights at least 5% above the analysis phase and every position has ≥ 4 bass notes. Bass, because on these songs the kick velocity peaks on the true 4 (anthem .46 on analysis pos 0 = true 4) while the bass peaks on the true 1 in all three songs (anthem pos 1 .61, drop pos 3 .61, groove pos 0 .79). Rotation found: anthem 1, drop 3, groove 0, real mix 0. Landings by true beat now 21/0/9/0 and 12/0/5/0; truth downbeat ratio 1.38 and 1.53. Tests: an analysis bar 1 or 3 beats off at dc .2 with accented bass lands only on the true 1 and 3; flat bass or dc .8 keeps the analysis bar. **Validated on generator patterns only**; a real song whose bass does not root on the 1 would keep (or pick) the wrong parity. |
| "Groove on the floor" barely happens on steady grids (medium) | confirmed: four-90 63/63/2, drift-112 95/95/2, one-three 47/47/2, waltz 32/32/0 (LAUNCH/LAND/STOMP) | **fixed where the plan's grounded band allows it, rejected at slow tempos.** Outside hot bars (I_bar ≤ .8) he stands one grounded kick or two felt beats between a landing and the next take-off, where one jump can span two felt beats (period ≤ D_MAX/2 = 600 ms, ≥ 100 bpm). four-120 and drift-112 now stomp on every bar (LAND 1, STOMP 2, take off on 3, fly over 4), 50–63% grounded. Hot bars keep the two-beat hop, so intensity sets the density (hot four-120: 2× the launches). four-90 and four-174 (felt 87 bpm) keep the hop cycle: D_MAX (1200 ms) is shorter than two beats there, so a stomp every bar would mean ~75% grounded, outside the plan's 30–65% band, and the band was kept. The waltz and 1&3 kicks already stand a full beat or more. The 1 is a landing, whose recoil (.19) is deeper than any stomp; a test checks the deepest squash of each bar falls on its 1 (≥ 90% of bars). **Cost:** while he flies over the 4, that beat has no visual accent, so Midio's BAS on four-120 and drift-112 falls from .986/.991 to .802/.755 (coverage .825/.771). The alternative, measured on a scratch mutant: take off on the 4 (one-beat jumps, stomps on 2 and 3) keeps BAS at .974/.957 but leaves him 81.3%/75.3% grounded, outside the plan's band. The band was kept; the owner can trade it back. |
| No real recording with a live grid; sheets carry no beat labels (medium) | confirmed | **partly fixed.** A bounded search found one produced song mix on this machine (`rev-pipeline`'s 230 s source mix, private, not committed). Its grid is live (confidence p50 .40, 91% of samples > .05, dc .30), but the analysis keeps only 23 kicks with vel ≥ .2 in 230 s, so the grammar has almost nothing to schedule: 21 of them are isolated (now today's kicks, next row), 1 stomps, 1 lands. Sync row: grounded 0 → 24.2%, but kick sections cover only 3.2 s of the song, so that share rests on those two grammar kicks; jumps 5.8 → 5.3/min, tricks 0, longest stretch with no grammar launch: the whole song. A step-by-step replay against M1 (`9e9cc76`) shows Midio's jump state diverging only at 30.9–32.7 s, around those two kicks. There is no tap truth for it. So it is a real-audio fallback check, **not** the steady-groove real song the M1 precondition asks for, which stays **open and blocks acceptance**. Contact sheets in this pass label each tile with the time, the true beat (generator truth) and Midio's state, with a marker over Midio. |
| Tricks not limited to phrase starts (low) | confirmed | **fixed**: a trick landing must fall in the first two bars of a 4-bar phrase (two, for the same odd-bar parity reason as the heat pools), on top of pos 0, floored vel ≥ .8 and max(2 bars, 10 s). Test: every trick landing's bar % 4 < 2 and heat pools exactly at bar % 8 < 2. |
| Zero launches when kicks sit a steady .13–.15 beat off the grid (medium) | confirmed: 0.15 beat → 0 launches, 100% grounded | **fixed**: the grid is re-centred on the song's median kick phase when it is within ±.25 beat (onGrid, pos and the pulseClarity window all move); and a live kick whose ±2-bar neighbourhood is less than 40% on-grid becomes today's kick (LEGACY). Sweep at 120 and 90 bpm: offsets 0–.25 beat all keep 23 (120) / 48 (90) launches; .3–.5 beat build no map (groove equals reactive). Test sweeps 0–.5 beat. |
| Cold seek over the 5% budget (low) | confirmed | **recorded as an open budget item** (below). The fix pass adds nothing per step. |
| Several parts of M2 had no failing test (low) | confirmed | **fixed** (tests below, each checked against a mutant). The coverage claim in "Tests" is softened. |
| Non-launch kicks do not advance the halftime parity (low) | confirmed in code | **fixed**: `noteKickTiming(tMs, countKick)` (opt-in; the default is unchanged) counts grammar non-launch kicks, so a later LEGACY stretch ghosts with today's parity. Test: `kickCount` equals the kick count after a grammar song. |
| "Zero render ops" in the plan vs −49 to +29 ops per still (low) | confirmed: pose-dependent | **wording fixed**: M2 adds no new draw path, canvas or readback; op counts move with the pose. |

One more change came out of the real mix. A kick with no kick within D_MAX
before it and none 380–1200 ms after it gives the grammar no landing, so it
only ever stomped: the real mix lost 10 of its 23 kick jumps, and a 3/4 bar
longer than 1200 ms with kicks on the 1 lost every jump. Such isolated kicks
are now LEGACY (today's jump). The last kick of a run keeps its stomp, so
every fixture is unchanged by this. The cost is on the generated drop: its
isolated kicks, like the kicks the on-grid share fallback hands back, jump
again and land where today's jump lands. Its land-on-kick share is 93% with
the share fallback alone and 79.6% with both (before M2: 83.1%; M2: 100%,
because those kicks only stomped).

#### Sync table after the fix pass (`.smoke/m2fix-sync`, Midio)

`node tools/trio-sync-review.mjs --out .smoke/m2fix-sync --before
V:/Development/touring-trio-base --analysis <anthem, drop, groove, real-mix
dumps> --truth anthem.form.json,drop.form.json,120`. Every
`target-reactive` row equals its `before` row.

| song | grounded % before → M2 → fix | jumps/min before → fix | tricks/min fix | downbeat ratio before → M2 → fix | land on kick % fix | BAS M2 → fix |
|---|---|---|---|---|---|---|
| four-90 | 0 → 50.0 → 50.0 | 90 → 44.6 | 5.8 | 1.06 → 1.50 → 1.50 | 100 | .981 → .981 |
| four-120 (crescendo) | 0 → 68.4 → 62.6 | 120 → 22.3 | 2.6 | 1.04 → 1.57 → 6.99 | 100 | .986 → .802 |
| four-174 | 49.4 → 49.5 → 49.5 | 88 → 43.9 | 5.6 | 1.04 → 1.45 → 1.45 | 100 | .991 → .991 |
| one-three-120 | 0 → 50.5 → 50.5 | 60 → 29.4 | 4.5 | 2.32 → 12.4 → 12.5 | 100 | .720 → .715 |
| waltz-150 | 0 → 49.4 → 49.4 | 50 → 24.9 | 4.0 | 15.1 → 36.1 → 36.1 | 100 | .574 → .574 |
| drift-112 | 0 → 50.1 → 50.7 | 112 → 27.4 | 4.2 | 0.97 → 1.48 → 4.86 | 100 | .991 → .755 |
| lead-174 (new) | 48.1 → – → 49.6 | 92 → 43.8 | 5.6 | 1.06 → – → 1.57 | 96 → 100 | – → .992 |
| lead-waltz (new) | 5.1 → – → 49.4 | 51 → 24.9 | 4.0 | 15.1 → – → 33.7 | 88 → 100 | – → .614 |
| gen anthem (truth) | 0 → 68.9 → 67.2 | 55 → 11.6 | 0.7 | 1.44 → 0.61 → **1.38** | 94 | .635 → .595 |
| gen drop (truth) | 8.0 → 80.9 → **61.7** | 53 → 20.9 | 4.3 | 1.14 → 0.88 → **1.53** | 80 | .602 → .515 |
| gen groove (truth) | 0 → 56.8 → 56.8 | 52 → 19.1 | 4.1 | 7.50 → 6.32 → 6.41 | 100 | .731 → .725 |
| real mix (dc .30; kick sections 3.2 s) | 0 → – → 24.2 | 5.8 → 5.3 | 0 | (unreliable) | 20 | – → .662 |

What changed, honestly:

- The generated anthem and drop now land on the true 1 and 3 (anthem 21/0/9/0,
  drop 12/0/5/0 by true beat), so their truth downbeat ratios are back above
  1.3. On the anthem that costs jumps: its true-1 kicks are analysed softer
  than its true-4 kicks, so fewer landings clear the threshold (18 → 11.6
  jumps/min, 0.7 tricks/min). The anthem's second verse (71–88 s, energy .70)
  still has no grammar launch; it had none at `8711c55` either.
- The drop's long silences at full energy are mostly gone. Its longest stretch
  with no launch is now the 75–93 s breakdown (energy .21).
- Four-on-the-floor at ≥ 100 bpm now reads LAND–STOMP–take off–fly, one jump a
  bar, with the jump from the 3 over the 4. BAS drops there (above).
- **Trick rate on the anthem (0.7/min) is below the plan's "about 3–6".** It
  follows from the anthem's few loud landings on the 1, not from a gate that
  could be loosened without letting tricks land off phrase starts.

#### Tests added (`test/trioJumpGrammar.test.mjs`, 28 tests)

Each new test fails on a mutant of the code it covers (scratch copies, never
the worktree): lead-note tricks and landings (fails with the air guard
removed, or with the heat pools always open); the re-launch unit test (fails
with the launchSeq keying removed); phrase and heat gating; the halftime
count; the 230 ms downbeat (fails with the first-candidate rule, or with
OFF_GRID_MUL = 1); the shifted bar (fails with the rotation off, or with the
ground rule off); density and the deepest squash on the 1 (fails with the
ground rule off); the off-grid sweep (fails without the re-centring, or
without the on-grid share fallback); the bar floor (fails with
BAR_VEL_FLOOR = 0); height, pre-dip and coil lean (fail with
`quantizeVel: false`, STOMP_PREDIP = 0 or COIL_LEAN_DEG = 0); isolated kicks
(fails without the isolated rule). Two existing tests changed: the coil test
starts its monotonic check at the first sample instead of 1 (calm breathing
lifts scaleY above 1 at that launch), and "take off on the 2 and 4" became
"land on the 1 and 3", since a two-beat jump now takes off on the 3.

#### Performance

- GrooveMap construction, 8.6-minute live grid (1,032 kicks), dc .2 so the
  bass estimate runs: median 2.27 ms, max 2.82 ms (budget < 15 ms).
- Per step: unchanged (the same two cursors). The trick keying is one integer
  compare per take-off; `landAtMs` is set on a reused options object.
- **Cold seek to 500 s, open budget item.** Interleaved, 8 rounds, Node
  25.9: base 369.7 ms median (min 365.6), M2 `8711c55` 395.9 (385.5), fix pass
  393.4 (383.8). Base → fix is **+6.4% median, +5.0% min**, over M1's ≤5%
  budget; M2 → fix is −0.6%. `m2fix-sync` (sequential, Node 24.22.2): base
  445.5 → 472.4 ms (+6.0%), reactive 457.2 (+2.6%). The reviewer measured the
  grammar itself at about +2.7% median; the rest is M1's clock and pull. This
  is recorded for the owner and must not compound in M3 and M4: M3 should win
  back 1–2% (M1's per-step `writeSnapshot` and pull path) before adding
  per-step work.
- Render: no file under `src/render` changed. M2 adds no new draw path,
  canvas or readback; Canvas op counts per still move with the pose.

#### Production evidence (fix pass)

All runs: `node tools/touring-trio-review.mjs --before
V:/Development/touring-trio-base --before-touring --audio <wav>`, 720p
Classic+ Q0, seed 315, Chrome, at `12b33d1`. Every clip has 240 frames
(groove 16-bar clip: 480), every frame differs before vs target, and every
clip equals its cold-seek still. ds182 was not recaptured: it is free time,
so it builds no map and its renders are unchanged by construction (M2
showed them byte-identical).

Contact sheets in this pass are labelled. Each tile shows the time, the true
beat from the generator's sidecar (yellow when within 50 ms of a beat), Midio's
ground/air state and the kick role at that time from a headless replay of the
same analysis, and a marker over Midio (the cyan crystal). The replay was
checked against the renders: Midio's x agrees within 11 px with the render's
`midioBounds` at every anthem and groove target still, the air/ground state agrees with
the rendered height there, and the AIR tiles were checked by eye. Scratch tools (not
committed): `poses.mjs`, `sheet.py`.

- **`.smoke/m2fix-anthem`** (generated anthem; stills 24/56/57/100 s, clips
  `56000:8000:30` chorus and `72000:8000:30` second verse). Canvas ops
  712/899/906/965 against 712/898/910/967 before.
  `sheet-target-56000-labelled.png`: he lands at 56.0 s on the **true 1**
  (kick LAND), stands through a stomp on the true 2 (56.5 s), takes off on the
  true 3 (57.0 s), flies through the 4 and comes down for the next 1 at 58.0
  s. At M2 the same chorus landed on the true 2 and 4.
  `sheet-before-56000-labelled.png`: before, he rides every kick. The second
  verse clip (72 s) still has no grammar launch (see above).
- **`.smoke/m2fix-drop`** (generated drop; stills 46/100/104/108 s, clip
  `100000:8000:30`). `sheet-target-103300-labelled.png`: a take-off on the
  true 2 at 103.6 s, airborne to 104.0 s, landing on the true 3 at 104.1 s,
  then grounded through the 4 and the 1. The reviewer's "loud downbeat" at
  103.58 s is the true 2 once the bar is rotated, so it is a take-off now, not
  a landing. The drop's analysed kicks are still sparse (14 kicks in 100–108
  s), so he stands through much of it: this window shows the improvement, not
  a drop that reads as dense jumping.
- **`.smoke/m2fix-real`** (the real mix; stills 30/130/160 s, clip
  `156000:8000:30`). The grammar does not engage here: every kick in the clip
  window is isolated and runs today's jump (`target-160000.png`: Midio in the
  air on a legacy jump). A step-by-step replay shows Midio's jump state over
  156–164 s identical to M1's (`9e9cc76`), so the frames differ from before
  because of M1 (ensemble lock and companions), not M2.
- **`.smoke/m2fix-groove`** (generated 120 bpm groove; stills 40/60 s,
  clips `60000:8000:30` and the 16-bar `40000:32000:15`). Recaptured because
  phrase gating moved the tricks (trick take-offs at 2.99/18.99/34.99/50.99/
  66.99/82.99 s against M2's 12 s spacing); the jump schedule itself is the
  same as M2's. Canvas ops 992/1015 against 1041/997 before.
  `sheet-target-60000-labelled.png`: lands on the true 1 at 60.0 s, stands
  through the 2, takes off on the true 3 at 61.0 s, airborne through the 4.
  `metronome-16bar-target.mp4` and `metronome-16bar-before.mp4`: the muted
  16-bar clip with a click on the true beat (accented 1), rebuilt with the
  M2 scratch script `m2overlay.mjs`. Tapping along is the owner's artistic
  judgement, not a passed check.
- **`.smoke/m2fix-sync`** and **`.smoke/m2fix-real-sync`**: the sync tables
  above (the second also holds the real mix's analysis dump and its own
  before/target rows). Every `target-reactive` row equals its `before` row
  in both, compared programmatically over every song, character and field.

Honest viewing: on the generated anthem the change from M2 reads clearly in
the labelled sheet (landing on the true 1 instead of the 2). On the drop and
the real mix the visible effect is small; their analyses give the grammar
few kicks to work with. The ground rule's stomp is a 4–17% squash and reads
in the clips, not in single stills.

#### Deviations added by the fix pass

13. **Landing on the strongest kick in reach** replaces "the first kick at
    least D_MIN ahead" (deviation 5's first bullet).
14. **Bar phase from the bass** below downbeatConfidence .5. Not in the plan,
    which only tempers the downbeat weight; that tempering cannot recover a
    bar off by an odd beat.
15. **The ground rule** (one grounded kick or two felt beats outside hot bars)
    applies only where one jump spans two felt beats (≥ 100 bpm felt). The
    plan's 30–65% grounded band wins over a stomp every bar at slower tempos.
16. **No lead air jumps inside a grammar flight.** Air jumps remain on
    today's path in non-live stretches.
17. **Grid re-centring and the on-grid share fallback**: a stretch whose
    kicks mostly miss the (re-centred) grid is today's kicks.
18. **Isolated kicks are today's kicks.**
19. **Trick velocity reads the floored velocity** (≥ .8, the bar-loudness
    floor), not the raw kick velocity, so a loud bar's soft-analysed 1 can
    still trick.

#### Checks (fix pass)

All checks ran on `12b33d1` (the code is final there; the doc commit
changes only this file), Node 24.22.2 unless the row says otherwise.

| check | result |
|---|---|
| `node --test test/trioJumpGrammar.test.mjs` | 28/28 pass |
| trio suites (trioJumpGrammar, trioGridAnchor, touringTrioPerformers, Art, Review, vibeEnsemble, touringGroundPresentation, midioVisibility, simulationLerpState) | 82/82 pass |
| new tests against mutants of the fixed code | each fails as listed under "Tests added" |
| the final test file against `8711c55` sources | 9 of the 11 new tests fail there (lead notes, phrase gating, halftime count, 230 ms downbeat, shifted bar, density, off-grid sweep, re-launch, isolated kicks); the bar-floor and height/pre-dip/coil tests pass there, since they pin M2 behaviour the review found untested; the 17 M2 tests pass on both |
| reactive golden digests (M1, in trioGridAnchor) | unchanged (pass) |
| `target-reactive` = `before`, every sync row | equal in `m2fix-sync` (13 songs) and `m2fix-real-sync` |
| `npm test` | 6008 tests: 5988 pass, 0 fail, 20 skipped (`.smoke/m2fix-full-tests-final.log`) |
| `npm run lint` | clean |
| `npm run check:modules` | 506 modules parse and link |
| shot-planner 50 ms flake | did not occur |
| `npm --prefix ridgeview test`, `npm run stage:site` | not run in this pass (no file they cover changed) |
| JOYING device | not run |
| independent review | M2 was reviewed independently; this fix pass is self-reviewed only |
