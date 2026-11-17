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
