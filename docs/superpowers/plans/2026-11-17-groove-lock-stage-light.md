# Touring Trio: next-level build plan, "Groove Lock + Stage Light"

**What this is built from.** The base is Proposal 1, Groove Lock, which scored highest: judge totals 6.5 + 8 + 9 = 23.5. Proposals 3 and 4 scored 19 each and Proposal 2 scored 17. Three grafts come from the others:
- From Proposal 2: the contact-shadow fix, the lit stage pools and the contact ring.
- From Proposal 3: precomputed drops fed into `hype.cueDrop`, and the drop count-in gaze.
- From Proposal 4: tiering contact effects by downbeat and structure, and (optional) Midasus lake rings.

**What was dropped.**
- Proposal 4's Dancing Ridge rewrite. The owner defended that look, and the ops budget it claimed does not hold.
- Proposal 3's leader spotlight and section tableaux. Detecting a "leader" from brightness-assigned lanes is fragile.
- Every trigger keyed on `transition==='cut'`. `src/world/BiomeManager.js:1494` forces `'cut'` on every repeated label, so it fires on most repeated choruses.

**Order.** Musical motion comes first (M1–M4), then light (M5). Two judges flagged that floor effects become constant shimmer while Midio lands on every kick. M2 fixes that, so the stage effects have to come after it.

---

## Facts checked against the worktree

| Claim | Evidence |
|---|---|
| The trio gets no anchor and no buildUp | `src/sim/TrioPerformance.js:161` calls `this.ensemble.update(nowMs, dt, this.vibe, this.jump.beatPeriodMs)`. `EnsembleDirector.update(nowMs, dtSec, vibe, beatPeriodMs = 500, anchor = null, buildUp = 0)` is at `src/sim/EnsembleDirector.js:193`. |
| The live-anchor branch still mixes in the kick EMA | `EnsembleDirector.js` (update body): `effectivePeriodMs = anchorLive ? lerp(beatPeriodMs, anchor.periodMs, anchorConf) : beatPeriodMs`. At conf .7, 30% of the 1&3 kick doubling still leaks through. |
| Constants | `DETUNES=[0.5,-0.72,0.9]` (:21), `ANCHOR_OFFSET=[0,.55,-.42]` (:51), `ANCHOR_PULL_RATE=8` (:56), `ANCHOR_MIN_CONFIDENCE=.05` (:57) |
| EnsembleDirector is constructed only by the trio | `TrioPerformance.js:68` is the only `new EnsembleDirector` in `src`. A separate `gridLock` scoping flag is not needed: the `trioGroove` setting is the only branch. |
| `songBeat` exists in Simulation but is not passed to the trio | It is created at `src/sim/Simulation.js:108`. The trio is constructed at `:208-212`. |
| `snapshotAt` allocates | `src/sim/SongBeatTransport.js:42-53` returns a new `Object.freeze({...})` and does three binary searches: segments twice (once inside `_beatAt`) and meters once. |
| Real-audio tempo confidence exists per segment | `src/audio/AudioAdapter.js:338` maps localTempo to `{tMs, beatPeriodMs, confidence, firstBeatMs, phaseConfidence}`. Confidence comes from `OnsetDetector.js:536`. The transport's seed segment `{tMs:0}` has no confidence and falls back to the top-level `confidence` (`OnsetDetector.js:486`). The actual values on ds182 have not been measured; M1 measures them before any threshold is fixed. |
| Every kick calls `jump.onKick` | `TrioPerformance.js:133-138`. The same branch also calls `hype.onKick`, `performer.onKick` and `voyage.onKick`, and those must keep firing on every kick. |
| Halftime ghosting counts `onKick` calls | `src/sim/JumpController.js:322-326` uses `kickCount++` and `bpm > HIGH_BPM_HALFTIME (170) && kickCount % 2 === 0`. |
| `noteKickTiming` updates only the EMA | `JumpController.js:333-335` |
| The kick cursor is a forward scan | `_advanceKickCursor` (`JumpController.js:300-302`) is a `while` loop over `_kickTimes`, and `setKickTimes` gets all kicks (`TrioPerformance.js:65`). Skipping `onKick` on some kicks still lands on the next audible kick. M2 adds a test for this. |
| `quantizeJumpVel` exists and nothing calls it | `JumpController.js:207-214`. Height is `H = hBase*(0.6+0.8*evt.vel)*...` at `:419`. |
| Trick gate | `src/sim/MidioPerformer.js:161`: `lastLaunchVel > TRICK_VEL_THRESHOLD (0.8) \|\| displayM >= TRICK_COMBO_THRESHOLD (2.0)`. `PERFORMANCE.displayM = 1` (`TrioPerformance.js:19`), so only the velocity arm ever fires. |
| The grounded strut and stomp read `ensemble.phase(0)` | `MidioPerformer.js:254-269`. The recoil is at `:273-281`. Both are gated on `!jump.airborne`. |
| Broshi's bar period is stuck | `src/sim/Broshi.js:175` sets `this._lastBarPeriodMs = 500`. `:420` sets surge length. `:519` puts the echo at `nowMs + max(120, 500/8)`, which is a 120 ms flam. |
| Broshi's clocks are not on the beat | `TAIL_BASE_HZ=1.3` (`Broshi.js:84`, used at `:674`). Roll is `sin(worldX/30)` (`:698`). Trot is `|sin(worldX/38)|` (`:776`). The head-bob is reactive `conductor.on(Role.MELODY)` (`:344`). Hops use `subscribeAhead` (`:332`). `_startHop` is at `:912`. |
| Midasus pulse and bank | `src/sim/Midasus.js:247` sets `this.pulse = 1.7 + 0.5*n.vel`. `:487` adds `0.08*Math.sin(this._ens.phase)`. |
| SNARE and HAT have no trio consumer | `src/audio/OnsetDetector.js:296-300` types onsets as KICK 36, HAT 42, or SNARE 38 as the fallback. The learned GrooveFingerprint arm can only output KICK or HAT. |
| Shadow flag bug | `src/render/TrioCastRenderer.js:57` reads `perf.contactShadowsEnabled`. `src/render/PerfGovernor.js` defines `particleMul` (:635) and `rimLightEnabled` (:641) but no shadow getter. Only the fake perf object in `test/touringGroundPresentation.test.mjs:62` provides it. |
| The shadow is a multiply onto a near-black slab | `TrioCastRenderer.js:93-112` against `src/render/TouringForeground.js:89-91` (`rgba(6,18,30,.92)`→`#040a15`) |
| Section fields are stripped | `TrioPerformance.js:33-34` keeps only startMs, kind, lyricText and lyricSymbol. |
| `analyzedThroughMs` does not reach the trio | `Simulation.js:67` takes it and `:137` computes `partialAnalysis`. It is not in the `:208` call. `main.js:1990` builds a new Simulation per load; whether adopting a finished analysis rebuilds it still has to be checked (grep near `main.js:1998`). |
| Review tool limits | `tools/touring-trio-review.mjs:18-41`: `--times` takes at most 20 distinct stills, and there is no clip mode. |
| Tests in this worktree | `test/touringTrioPerformers.test.mjs`, `test/touringTrioReview.test.mjs`, `test/touringTrioArt.test.mjs`, `test/vibeEnsemble.test.js`, `test/touringGroundPresentation.test.mjs`. `test/jumpScheduling.test.js` does not exist here, so it is not cited below. |
| JumpPlanner and NoteChart are absent from `src/sim` | The arc and D scheduling stay unchanged, so no mirror update is needed. |

**Settings plumbing.** Settings come from `settings.get(...)` in `src/main.js` (examples at :312, :418). Both new settings follow the `touringScene` definition (`src/config/settingsRegistry.js:294-298`): section, group `'Touring Trio'`, `tier:'developer'` until owner A/B, `storage: unified('<id>')`, and `lifecycle:'reload'`, because the trio is built once inside the Simulation constructor. Each value is passed through the `new Simulation(conductor, paramBus, {...})` options at `main.js:1990`, then into the TrioPerformance constructor. Nothing is parsed from `location.search` and no localStorage keys are added.

**Determinism rules for every milestone.**
- New per-song data is built once in the TrioPerformance constructor and stored next to `this.wander` (`TrioPerformance.js:58`). It is never rebuilt in `_reset`.
- Stateful motion only advances inside `_step` on the 120 Hz lattice (`STEP=1000/120`, :16). `seek()` rebuilds from 0.
- Envelopes are closed-form in `(t − anchored tMs)`.
- Render-time variation uses stateless `hash01`.
- No BeatAnchor or tap input is read at runtime.
- Nothing is persisted, so there is no `BUNDLE_VERSION` or `ANALYSIS_REVISION` bump.
- Caveat that predates this plan: `OnsetDetector.js:291-297` lets a warm GrooveFingerprint retype KICK/HAT at analysis time. That is baked into the timeline before playback, so seek and export stay pure for a given analysis.

---

## M1: One song clock, plus the instrument to measure it

**Commit:** `trio: lock ensemble to SongBeatTransport; add TrioSyncScore + review clip mode`

**Files**
- `src/sim/SongBeatTransport.js`: add `writeSnapshot(tMs, out)`, which fills a caller-owned object with no allocation. `snapshotAt` becomes `Object.freeze(this.writeSnapshot(t, {}))`, so its output is unchanged.
- `src/sim/GridAnchor.js` (new): an allocation-free adapter updated once per `_step`.
- `src/sim/TrioPerformance.js`, constructor (:25-58): new arguments `songBeat`, `analyzedThroughMs` and `groove`. Default `songBeat ?? new SongBeatTransport({...beatMetadata, bpm})`.
- `src/sim/TrioPerformance.js:161`: pass the anchor and `hype.buildUp`.
- `src/sim/TrioPerformance.js:178-185`: add `swell` and `beat` to `common`.
- `src/sim/Simulation.js:208-212`: pass `songBeat: this.songBeat`, `analyzedThroughMs: partialAnalysis ? analyzedThroughMs : null` and `groove`.
- `src/sim/EnsembleDirector.js` (update body, about :193-249): in groove mode with a live anchor, `effectivePeriodMs = anchor.periodMs`, with no lerp.
- `src/sim/Broshi.js`:
  - Each step, set `_lastBarPeriodMs` from `common.beat.periodMs * common.beat.numerator` (fixes the stuck value used at :420).
  - Echo hop (:519): `nowMs + periodMs/2`.
- `src/config/settingsRegistry.js`: add `trioGroove`, enum `'groove'|'reactive'`, default `'groove'`.
- `src/eval/TrioSyncScore.js` (new): a headless 120 Hz replay.
- `tools/trio-sync-review.mjs` (new): wraps it with `--before CHECKOUT`.
- `tools/touring-trio-review.mjs`: add `--clip START:DURMS:FPS`, rendered with fixed-clock frames into `clip/NNNN.png` plus a GIF.

**Signals and formulas**
- Snapshot: `s = songBeat.writeSnapshot(nowMs, this._snap)`.
- Phase: `phaseRad(t) = 2π·frac((t − s.anchorMs)/s.periodMs)`. Use the cached segment while `t` stays inside it; it must not allocate, because the pull loop calls it.
- `partialTaper = analyzedThroughMs == null ? 1 : clamp01((analyzedThroughMs − t)/2000)`.
- Confidence: `confidence = s.freeTime ? 0 : s.confidence · partialTaper`. M3 adds a per-bar pulseClarity factor.
- Ensemble phase update in groove mode: `θ_i += (ω0 + DETUNES[i]·(1−conf) + w_i·K·R·sin(ψ−θ_i))·dt`.
- Anchor pull rate: `ANCHOR_PULL_RATE_GROOVE = 14` (`reactive` keeps 8). Steady-state error is about `detune·(1−conf)/(14·conf)`, under 3° at conf .7.
- Keep `ANCHOR_OFFSET` as each character's pocket.
- At `conf ≤ .05` or in freeTime, the code takes today's path.
- **Before fixing the .05 and .7 thresholds**, M1 prints the distribution of `snapshotAt(t).confidence` for ds182 and for every fixture, and records it in the commit report. If real-audio segments sit below .05, the anchor would never be live, and the threshold or the pulseClarity weighting must be set from the measured values.
- `TrioSyncScore` reports, per character:
  - BAS: the mean over grid beats of `exp(−d²/(2·50²))`, where visual beats are local maxima of `−d|v|/dt` plus scaleY minima.
  - Signed mean offset, with a target of −40 to +20 ms.
  - Coverage within 70 ms.
  - Phase lock `R = |mean e^{i(θ_char − 2πφ_song)}|`.
  - Grounded % in kick sections.
  - Tricks per minute.
  - Downbeat accent ratio.
- **This commit records the baseline on today's code.** Probe expectation: R about .5, 0% grounded, about 80 tricks per minute.

**Determinism.** The transport is a pure binary search over immutable arrays. Kuramoto stays inside the fixed step. Clip frame t must equal the cold-seek still at t; the review asserts this.

**Perf budget.** One `writeSnapshot` per step: three binary searches and no allocation. Seek-rebuild time at 500 s, measured in node, must rise by ≤5%. Zero render ops change.

**Unit tests:** `test/trioGridAnchor.test.mjs`
- `writeSnapshot` deep-equals `snapshotAt` at 500 random t on 4/4, 3/4, drifting-localTempo and freeTime fixtures.
- Simulation's transport and the trio's transport give identical values.
- On 120 bpm 4/4 with conf > .7: after 4 bars, R(θ_0 − 2πφ_song) > .95. Today it is about .5.
- With kicks on 1 and 3, ω0 stays on the grid period, not 1000 ms.
- `trioGroove='reactive'` matches the old code bit for bit. In freeTime, `groove` equals `reactive` bit for bit.
- A partial analysis cut at 40% produces no NaN and confidence reaching 0 at `analyzedThroughMs`.
- Broshi's echo hop anchors at landing + period/2 ± 1 step.
- Cold `seek(t)` deep-equals continuous play for theta, swell and Broshi state at 20 random t.
- `--clip` parse cases go into `test/touringTrioReview.test.mjs`.

**Production evidence**
- `node tools/touring-trio-review.mjs --out .smoke/m1-gridlock --before <main checkout> --before-touring` at 720p Classic+ Q0 (8/64/180/340/500 s) and at `--width 1920 --height 1080 --quality 6 --grid classic --times 64000,340000`.
- `--clip 64000:8000:30` and `--clip 180000:8000:30`, before and after.
- `tools/trio-sync-review.mjs` table: baseline vs M1.

**What you will see.** Not much yet, and the honest reason is that Midio is airborne 100% of the time during drums, so the strut never shows. Visible changes:
- Broshi's echo hop now answers on the "and" instead of a flam 120 ms after Midio.
- Broshi's surges last one real bar.
- The build-up swell (`swell()`, previously always 1) visibly breathes into drops.

M1 lays the clock and the instrument that M2–M5 build on.

---

## M2: Metrical jump grammar for Midio (fixes "never grounded" and the trick propeller)

**Commit:** `trio: launch on strong beats, groove on the floor between`

**Files**
- `src/sim/GrooveMap.js` (new, part 1): per-kick launch flags and per-bar intensity.
- `src/sim/TrioPerformance.js:133-138`: call `jump.onKick(e, {noHalftime:true})` only when `launch[i]`. Otherwise call `jump.noteKickTiming(e.tMs)` and `performer.onStomp(e)`. `hype.onKick`, `performer.onKick` and `voyage.onKick` keep firing on **every** kick, so the drop detector, beat flash and sparkles are unchanged.
- `src/sim/JumpController.js:309-326`: add an `opts.noHalftime` bypass of the ghosting (GrooveMap does the halftime selection itself). At `:419`, use `quantizeJumpVel(evt.vel)` for H in groove mode.
- `src/sim/MidioPerformer.js`:
  - `onStomp`.
  - Closed-form coil and stomp, placed next to :266-281.
  - Trick gate at :161, using a `grooveTrickOk` flag passed in through `comboSystem` or a new argument.
  - Do not rely on `displayM`, which is 1.

**Formulas**
- Snapshot at kick `tMs` gives `pos = beatIndex mod numerator` and `onGrid = |phase01 − round(phase01)| < .12`.
- Metric weights: 4/4 `[1,.35,.7,.35]`, 3/4 `[1,.4,.4]`, 6/8 `[1,.3,.3,.7,.3,.3]`.
- Downbeat weights are tempered by downbeat confidence: `w' = lerp(.7, w, beatMetadata.downbeatConfidence ?? .5)` for pos 0 vs pos 2. This softens a downbeat placed on the wrong beat.
- `accent = quantizeJumpVel(vel)·w'[pos]·(onGrid ? 1 : .6)`.
- `I_bar = clamp01(.6·barMean(globalEnergyNorm) + .4·pulseClarity)`. Until M3, pulseClarity = fraction of beats with any RHYTHM onset within 70 ms.
- Launch when all of these hold:
  - `accent ≥ lerp(.65, .3, I_bar)`
  - the previous launch is at least 2 beats back (1 beat if `I>.8 && bpm<110`)
  - the next kick is between 380 and 1200 ms away
- Above 170 bpm, only every other eligible position launches.
- Fallback when the grid is not live (freeTime or conf ≤ .05): launch when `vel ≥ p70(kick vel)` and at least 450 ms have passed since the previous landing.
- Coil: from the next launch-flagged kick tL, `C = min(120, .25·period)`, `u = (tL−t)/C ∈ [0,1]`. Apply `scaleY *= 1 − .10(1−u)²`, `scaleX *= 1 + .06(1−u)²`, lean −4°. It peaks at takeoff. The kick list is known ahead, so a cursor is enough.
- Stomp on non-launch kicks:
  - A pre-dip of 6% over the 40 ms before tMs.
  - Then the existing recoil `−A·e^{−3.2u}·cos(1.4πu)` over 200 ms.
  - `A = .12·quantizeJumpVel(vel)·(pos===0 ? 1.4 : 1)`.
- Tricks:
  - Only on a launch at pos 0 of an even bar, with `lastLaunchVel > .8`.
  - Cooldown of at least 2 bars.
  - Heat pools above BASE (`TRICKS_HOT`/`FIRE`, `MidioPerformer.js:20-21`) open only at `bar % 8 == 0`. M4 also opens them at drops.

**Determinism.** Flags are precomputed per kick from immutable data. Coil and stomp are closed-form. Jump state integrates on the lattice. Landings still use `nextLandingKickMs` over all kicks.

**Perf budget.** GrooveMap construction under 15 ms for an 8-minute song, run once. Per step: one cursor plus two exp/cos evaluations. Zero render ops.

**Unit tests:** `test/trioJumpGrammar.test.mjs`
- Fixtures: 4/4 four-on-the-floor at 90, 120 and 174 bpm; kicks on 1 and 3; a 3/4 waltz; freeTime.
- Grounded share is 30–65% of steps in kick sections, vs 0.0% today.
- Every landing is within one 8.33 ms step of an audible kick, which proves the forward kick cursor works across skipped kicks.
- Every launch is on a flagged kick.
- At 174 bpm, no flagged launch is ghosted.
- Tricks ≤ 6 per minute.
- Downbeat accent ratio ≥ 1.3.
- The counts of `hype.onKick` and `performer.onKick` calls equal the total kick count.
- Cold seek equals continuous play for jump state.
- The existing `test/touringTrioPerformers.test.mjs` stays green.

**Production evidence**
- The standard stills into `.smoke/m2-jumpgrammar`.
- Clips at 64 s and 180 s, before vs after.
- A muted 16-bar clip with a metronome-tick overlay. The owner's tap-along is labelled as artistic judgement, not as a passed check.
- Sync table: grounded %, tricks per minute, downbeat ratio and Midio's signed offset.

**What you will see.** The headline change. Midio:
- coils for a beat, jumps on the ONE, and lands on the next kick
- then struts on the floor, with a squash on each kick that is visibly deeper on the 1
- spins only at phrase starts, about 3–6 times a minute instead of about 80

Broshi's takeoff crouch (`Broshi.js:506`) appears for the first time, because Midio now goes from ground to air.

---

## M3: Kit-to-body mapping, swing, and the Broshi touchdown A/B

**Commit:** `trio: snare torso, hat extremities, bar sway, swung subdivisions`

**Files**
- `src/sim/GrooveMap.js`, part 2: per-bar pulseClarity, per-8-bar swing ratio, snare and hat onset arrays.
- `GridAnchor` confidence gains `× pulseClarity(bar)`.
- `src/sim/MidioPerformer.js:254-269`: bar sway, backbeat nod, swung skip.
- `src/sim/TrioWander.js:355-392`: squint through TrioGaze openness.
- `src/sim/Broshi.js`:
  - Tail (:674-679): bar-phase sway plus hat flick.
  - Roll (:698) and trot (:776): phase-based.
  - Head-bob (:344): move to `subscribeAhead`, with the envelope **anchored to `evt.tMs`** so it does not fire 220 ms early.
  - Rabid jaw: 2× the beat rate when the grid is live.
  - `_startHop` (:912): touchdown mode.
- `src/sim/Midasus.js`: bank at :487; hat twinkle at draw time near :451-513.
- `src/sim/TrioPerformance.js:178-185`: `common.bar`, plus snare and hat cursors.
- `src/config/settingsRegistry.js`: `broshiAccent`, `'apex'|'touchdown'`, developer tier, default `'apex'` until the A/B is decided.

**Formulas**
- `barPhase01 = (beatInBar + phase01)/numerator`.
- Swing ratio:
  - Take hat and snare onset phases in [.5,.8) per 8-bar window.
  - `r = median` if n ≥ 12 and IQR < .08; otherwise `.5`.
  - Clamp to `[.5,.70]` and to `r ≤ 1 − 100/period` (Friberg & Sundström off-beat floor).
  - Swung phase: `swingPhase(φ) = φ<r ? .5φ/r : .5+.5(φ−r)/(1−r)`.
  - This only reshapes timing; it never invents offsets.
- Midio:
  - Sway: `leanDeg += (2+7I)°·sin(2π·barPhase01·(numerator===3 ? 1 : 2))`, two beats per sway in 4/4.
  - Backbeat nod on SNARE with vel ≥ .3 at pos ∈ {1,3} (4/4) or {1,2} (3/4): +6°·vel lean, 30 ms attack, `exp(−t/90)` decay.
  - Stomp-dip weight becomes `max(0,cos θ)³·w[pos]`.
  - Skip uses `sin(2·2π·swingPhase(phase01) + .6)`.
- Broshi:
  - Tail: `tailDeg·sin(2π·barPhase01·numerator/2 + φ_t)`, plus a hat flick `+9°·vel·e^{−t/70}` at most once per 100 ms.
  - Trot: `|sin(2π·swingPhase(phase01))|·1.5`, a bounce on each eighth.
  - Roll: `.02·sin(π·phase01)`.
- Midasus:
  - Bank: `.06·sin(θ_2) + .10·I·sin(2π·barPhase01)`.
  - Hat twinkle at draw time: `alpha .6·vel·e^{−age/80}`, at most 3 strokes, × particleMul, off at q ≥ 4.
- Touchdown mode: `anchorMs = tNote − riseMs`, with `riseMs = min(80/√liftMul, 105)` so that `2·rise ≤ 220 = CHOREO_LEAD_MS`. Without the clamp this needs liftMul ≥ .53.
- When the grid is not live, every term falls back to today's expression.

**Determinism.** All terms are closed-form over immutable onset arrays, read by forward cursors in `_step`, and use only events within 5 decay constants. The twinkle uses a stateless hash at draw time, the pattern at `Broshi.js:160-163`.

**Perf budget.** Per step: two cursors plus about 6 sin/exp evaluations per character. Render: at most 3 extra strokes at q < 4.

**Unit tests:** `test/trioGrooveMap.test.mjs`
- Shuffle fixture with hats at .66 gives r = .66 ± .02. Straight eighths give exactly .5. No hats gives .5.
- Waltz: Midio's sway period equals one bar.
- SNARE at pos 0 or 2 produces no nod.
- freeTime output is bit-identical to `reactive`.
- Touchdown mode: |touchdown − note| ≤ 9 ms. Apex mode is unchanged.
- Cold seek equals continuous play.

**Production evidence**
- Standard stills into `.smoke/m3-kitbody`.
- Clips at 64 s and 180 s.
- `trio-sync-review` reports Broshi's signed offset and BAS for apex vs touchdown. The default for `broshiAccent` is decided from that data plus the owner's viewing, not asserted.

**What you will see.** The trio grooves in time with the song between hits:
- Broshi's tail and trot ride the beat and swing when the song swings.
- Midio nods forward on the 2 and 4 and sways once every two beats.
- Midasus's tips twinkle on the hats.
- A waltz moves down-up-up.

---

## M4: Phrase dynamics: build, freeze, drop, sustains, count-in

**Commit:** `trio: precomputed builds and drops, half-beat freeze, held notes`

**Files**
- `src/sim/GrooveMap.js`, part 3: offline drops and `build01`.
- `src/sim/TrioPerformance.js`:
  - `:33-34`: keep `relEnergy01`, `provenance`, `confidence` and `label`.
  - Append the offline drops to `this.dropCues` so the existing `hype.cueDrop` loop (:150-153) consumes them.
  - `:162-168`: suppress the causal flourish within ±1 bar of an offline drop.
  - `:139-142`: lead-note hold.
- `src/sim/EnsembleDirector.js`: K += `2·build01`.
- `src/sim/TrioWander.js:118-143`: a closed-form walk-speed multiplier `(1 − .4·build01)`.
- `src/sim/Midasus.js:20,205-255`: glide and soft pulse.
- `src/sim/Broshi.js:716-745,912-922`: pounce coil on the last bar; long-bass slide; pitchConfidence gate .35 (also `TrioPerformance.js:81-82`).
- `src/sim/MidioPerformer.js`: pass `holdState` into the existing hold-glow (`TrioCastRenderer.js:271-281`).
- Count-in gaze override after `wander.update` (`TrioPerformance.js:170`), using `Look.MIDIO` in the plan and `TrioGaze.aim`.

**Formulas**
- Drop at bar b when all of these hold. `transition` is deliberately ignored because of `BiomeManager.js:1494`.
  - `mean(G, bars b..b+1) − mean(G, bars b−2..b−1) > .28`
  - b is on a 4-bar phrase boundary, or within 1 bar of a section start with `provenance==='detected' && confidence ≥ .5`
  - b is before `analyzedThroughMs`
  - drops are at least 30 s apart (about one per 45 s on average)
- Build: `build01 = smoothstep(dropMs − 4 bars, dropMs, t)`.
- Freeze, over `[drop − period/2, drop)`:
  - Midio is held at the bottom of the coil.
  - Broshi's tail and trot amplitude go to 0.
  - Midasus's PD gain drops to 30%.
  - This is hitstop in pose time.
- Drop:
  - Force the launch flag on the drop kick and open the trick heat.
  - `ensemble.maybeDisc(dropMs,'cue',1)`.
  - Broshi surges for one real bar.
- Count-in, during the last bar: Broshi and Midasus look at Midio, Midio looks out (openness 1.16), and all three nod once per beat with `exp(−6u)·sin(πu)`. The gaze override eases in over the first beat.
- Sustains:
  - Midasus: a melody note with `durMs ≥ 1.5·period` sets KP 90→40 over `[tMs, tMs+durMs]`. Her pulse becomes 30 ms attack, a 1.25× hold, and 150 ms release, replacing the 1.7–2.2× strobe at :247.
  - Midio: a `Lane.MIDIO` note with vel ≥ .5, conf ≥ .5 and `durMs ≥ 1 beat` sets holdState and a slight upward gaze.
  - Broshi: a BASS note with `durMs ≥ 2 beats` makes him slide instead of hop.

**Determinism.** Drops and builds come from immutable curves. Windows are closed-form. Anticipating a precomputed drop is allowed, the same way `subscribeAhead` already looks ahead. Nothing is fabricated past `analyzedThroughMs`.

**Perf budget.** A few window tests per step. No new draws (hold-glow already exists).

**Unit tests:** `test/trioPhrase.test.mjs`
- An energy step gives a drop on the bar downbeat, with the build starting 4 bars earlier.
- A repeated label with no energy rise gives no drop.
- Decorative or inferred sections only give a drop on the phrase-boundary path.
- Nothing past a 40% truncation.
- The causal flourish and the cue never both fire within ±1 bar.
- The freeze holds the pose for period/2 ± 1 step.
- A sustained note keeps Midasus's pulse ≤ 1.25 and gives no strobe.
- Cold seek equals continuous play, including `dropCues` and the hype state.

**Production evidence**
- Stills into `.smoke/m4-phrase`, plus `--times` at the first offline drop: t0−2 bars, −1 beat, −period/2, +0, +80, +320 ms.
- `--clip <drop−4 bars>:<8 bars>:30`.
- Sync table: drops per minute and anticipation (the build starts at least 1 bar early).

**What you will see.**
- Before a drop, the three draw together and lock tighter.
- In the last bar Broshi and Midasus turn to watch Midio, and all three nod once per beat.
- They freeze for half a beat, then hit the downbeat together: Midio jumps and spins, Midasus spins a disc, Broshi surges.
- Long melody notes become carved glides instead of strobes.
- Midio "sings" his own held lead notes with a glow.

---

## M5: Stage Light: shadows, lit floor, tiered contact effects

**Commit:** `touring: contact shadows, glow pools on the lattice, tiered touchdown fx`

**Files**
- `src/render/PerfGovernor.js:641`: add `get contactShadowsEnabled() { return this.level < 5; }`. Add the same key to `src/eval/WorldQuality.js:19-20`.
- `src/render/TrioCastRenderer.js:57-112`:
  - Shadow pass changes from multiply to source-over `rgba(1,4,9,a)`, drawn over the pool.
  - Add an umbra lobe `{rx·.5, ry·.5, alpha .62·vis}` directly under the contact point, fading out by 40 px of height.
  - Draw order per character: pool, then shadow, then body.
- `src/world/ContactShadow.js:51-80`: return the umbra.
- `src/render/TouringForeground.js:75-104` (`paintStage`): glow pools and the lit lattice, all sampled from `touringStageContour`.
- `src/sim/TrioImpacts.js` (new): a preallocated 24-slot ring in typed arrays (tMs, worldX, amp, who, hue, tier), written only in `_step`, plus `forEachLive`.
- `src/render/TouringContactFx.js` (new): powder, lattice ripple and drop shockwave.
- `src/render/TouringSnowfall.js:51-86`: optional glints.
- Optional: `src/render/TouringImpactWater.js`, Midasus lake rings drawn after `drawTouringWaterReflection` with no self-blits.
- `src/config/settingsRegistry.js`: `touringStageLight`, boolean, default true.
- `tools/touring-trio-review.mjs`: report counts of shadows, pools, contacts and powder in `report.json`.

**Formulas**
- Pool per body:
  - `i = glow·(1 − smoothstep(0,160,height))`.
  - Midio `.35+.65·beatFlash`, Broshi `.25+.6·beatFlash`, Midasus `.3·pulse` while `voyage.depth ≤ 0`.
  - Additive ellipse `rx = 120(.7+.3i)`, `ry = .22rx`, alpha `.28i`.
  - Re-stroke the lattice clipped to the ellipse at `hsla(hue,70%,68%,.55i)`.
  - Night gain is capped at 1.15, and needs owner sign-off against the low-contrast night palette.
- Contacts:
  - Midio when `jump.pendingLanding` is set.
  - Broshi when a hop **resolves** (`vNow > anchorMs + riseMs`), with `amp = h/42`. Cancelled hops record nothing.
- Tiers, from P4:
  - tier 0 is a local ripple only
  - tier 1 means `beatIndex % numerator == 0` with `downbeatConfidence ≥ .4` (in freeTime, `amp ≥ .85` with a 2 s floor), and adds powder
  - tier 2 means an M4 offline drop, and adds the stage-wide shockwave
- Powder:
  - `n = round(14·amp·particleMul)`.
  - Position `x = x0 + (v0x/k)(1−e^{−ka})`, `y = y0 + ((v0y + g/k)/k)(1−e^{−ka}) − (g/k)a`, with k = 3.2 and g = 260.
  - Life 1.2 s. Drawn as one rect path.
- Ripple: `rx = 30 + 520a`, `ry = .18rx`, life .55 s, at most 6 live.
- Shockwave: lattice clipped to the annulus `r = 1100·a ± 30`, `'lighter'` at `.8(1−a/.9)`, at most one per drop.

**Determinism.**
- The ring is written only in the fixed step and rebuilt by seek.
- Effects are closed-form in `(heardMs − tMs, hash(seed,tMs,who))`.
- No dt integration, no new canvases, no readbacks (`TouringForeground.js:4-5`).

**Perf budget**
- Measured target: +≤40 Canvas ops per frame at Q0 and +≤12 at 1080p Q6.
- Residency unchanged at 15.82 MiB (Q0) and 33.40 MiB (1080p Q6), with 0 GL draws.
- Shed order:
  - powder halves at q ≥ 4
  - the lit lattice drops at q ≥ 4
  - shockwave and glint drop at q ≥ 3
  - pools drop at q ≥ 5, and shadows drop at the same level

**Unit tests:** `test/touringStageLight.test.mjs`
- A real `PerfGovernor` at each level 0–6 exposes the shadow getter.
- A recording ctx with `sim.perf = new PerfGovernor()` emits shadow ellipses. This is the regression the fake perf at `test/touringGroundPresentation.test.mjs:62` hid.
- The contact ring after continuous play to 30 s deep-equals the ring after `seek(30000)`.
- Broshi's touchdown tMs equals `anchorMs + riseMs`.
- Powder rects are byte-identical across calls and never below the support.
- At most 6 ripples.
- Only tier-2 events produce a shockwave.
- Snowfall with no glints is byte-identical to before.
- No canvas allocations.
- `touringStageLight=false` reproduces the pre-series foreground op list.

**Production evidence**
- `.smoke/m5-stagelight` at both standard configurations, with and without `--before-touring`.
- Noon and night isolated actor PNGs.
- A 2 s, 30 fps clip across consecutive Midio landings.
- `--times` at the first drop: +0, +80, +160, +320, +640 ms.
- Canvas op deltas and residency.
- Cold-seek pixels plus a hash of the contact ring.

**What you will see.**
- Each performer stands in a pool of its own light on the cyan lattice, with a crisp shadow, so you can see where a body meets the floor.
- Landings on the 1 kick up powder.
- On a real drop, one bright wavefront sweeps the whole stage.

---

## Checks after every milestone

- Run separately and report pass, fail, skipped or not run: `npm test`, `npm run lint`, `npm run check:modules`, `npm run stage:site`, `npm --prefix ridgeview test` (26 cases).
- Report the shot-planner 50 ms flake as-is, and never weaken it.
- Use Node 24 via fnm, with `PLAYWRIGHT_CHROMIUM_PATH` or `--browser` set.
- Captures go only into new `.smoke/` directories, and baselines are never replaced.
- No FPS claims from SwiftShader timings. JOYING is reported as "not run".
- Get a fresh independent reviewer, and label any self-review. Owner artistic approval stays separate.
- Nothing is merged or deployed without authorization.
- The private review audio (`tools/touring-trio-review.mjs:16`) is never committed.

## Open risks

- **Grid confidence on real audio is unmeasured.** M1 measures it first, and every grid-dependent behaviour falls back to today's.
- **A downbeat placed on the wrong beat** turns "jump on the ONE" into a jump on the 3. The .7 weight on beat 3 and the downbeatConfidence lerp soften this.
- **SNARE is the fallback class**, so the nod depends on the beat-position gate and the velocity floor.
- **Fewer jumps may read as less energy.** Intensity lowers the launch threshold, and `trioGroove='reactive'` stays available for the owner A/B before the default is final.
- **One private song plus synthetic fixtures is a thin corpus** for judging taste across genres.
- **Rebuild on analysis adoption is unconfirmed.** If adopting a finished analysis does not construct a new Simulation, GrooveMap and the drops go stale past the old `analyzedThroughMs`. Verify near `main.js:1998` in M1.
