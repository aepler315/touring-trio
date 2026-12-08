import { Conductor } from '../core/Conductor.js';
import { Lane } from '../core/Casting.js';
import { Midio } from './Midio.js';
import { Broshi } from './Broshi.js';
import { Midasus } from './Midasus.js';
import { JumpController, D_MAX } from './JumpController.js';
import { MidioPerformer } from './MidioPerformer.js';
import { EnsembleDirector } from './EnsembleDirector.js';
import { CalmDirector } from './CalmDirector.js';
import { VibeDirector } from './VibeDirector.js';
import { ExcursionDirector } from './ExcursionDirector.js';
import { TouringGroundField } from '../world/TouringGroundField.js';
import { TrioWander, TrioGaze } from './TrioWander.js';
import { HypeDirector, slamAt } from './HypeDirector.js';
import { SongBeatTransport } from './SongBeatTransport.js';
import { GridAnchor, ANCHOR_MIN_CONFIDENCE } from './GridAnchor.js';
import { GrooveMap, KickRole } from './GrooveMap.js';

const STEP = 1000 / 120;
// Performer consumes this legacy scalar to choose its trick repertoire;
// there is no judge, points, streak, health or artificial perfect-tap feed.
const PERFORMANCE = Object.freeze({ displayM: 1 });
// The finale: every star Midasus wrote into her atlas goes supernova this
// long before the song ends, as the song shatters.
const ATLAS_DETONATE_LEAD_MS = 4000;
// The build-up swell rides the grid: it fades in over this much confidence
// above the live threshold. Segment confidence is piecewise-constant (one
// value per analysis tempo segment, ~20 s), so that gate alone would step at
// every segment boundary and drop to 0 in one tick when the grid stops being
// live. The gate the ensemble sees is slew-limited sim state instead (rebuilt
// from 0 by seek): it never moves more than SWELL_GATE_SLEW_PER_S per second.
const SWELL_CONFIDENCE_RAMP = 0.15;
const SWELL_GATE_SLEW_PER_S = 1;

export class TrioPerformance {
  constructor({ timeline = [], durationMs = 0, bpm = 120, barGrid = [], beatMetadata = null,
    energyCurves = null, paramBus, seed = 315, stageW = 1280, stageH = 720,
    particleMul = 1, ground = null, groundY = stageH * 625 / 720, sections = [], dropCues = [],
    songBeat = null, analyzedThroughMs = null, trioGroove = 'groove', broshiAccent = 'apex' } = {}) {
    this.song = { timeline, durationMs, bpm, barGrid, ...beatMetadata };
    // One song clock: Simulation hands over its own transport; standalone
    // use builds the identical one (same expression as Simulation.js).
    this.songBeat = songBeat ?? new SongBeatTransport({ barGrid, ...beatMetadata, bpm: beatMetadata?.bpm ?? bpm });
    this.analyzedThroughMs = Number.isFinite(analyzedThroughMs) ? analyzedThroughMs : null;
    // 'reactive' is the pre-grid trio, kept bit-identical for the owner A/B:
    // it never reads the grid. 'groove' locks the ensemble to it while it is
    // live and takes the reactive path whenever it is not (free time,
    // confidence at or below ANCHOR_MIN_CONFIDENCE, the end of an opening).
    this.trioGroove = trioGroove === 'reactive' ? 'reactive' : 'groove';
    // Immutable per-song data: never rebuilt by _reset or seek.
    // A free-time song never has a live grid (its confidence is 0 for the
    // whole song), so it builds no anchor and pays nothing per step.
    this.grid = this.trioGroove === 'groove' && !this.songBeat.freeTime ? new GridAnchor(this.songBeat, { analyzedThroughMs: this.analyzedThroughMs }) : null;
    this.energyCurves = energyCurves;
    this.paramBus = paramBus;
    this.seed = seed; this.w = stageW; this.h = stageH;
    this.groundY = groundY;
    this.sections = sections.map(s => ({ startMs: s.startMs, kind: s.kind, lyricText: s.lyricText,
      lyricSymbol: s.lyricSymbol ?? s.symbol ?? null })).sort((a, b) => a.startMs - b.startMs);
    this.dropCues = dropCues.filter(c => Number.isFinite(c.tMs)).map(c => ({ tMs: c.tMs, value: c.value }))
      .sort((a, b) => a.tMs - b.tMs);
    // The world's fixed screen origin: the ground is drawn from here, and
    // each of the cast stands on the ground at their own screen x, so a
    // stroll moves them over the ground rather than the ground with them.
    this.originX = stageW * .34;
    this.kicks = timeline.filter(e => e.role === 'RHYTHM' && e.kick && e.vel >= .2);
    this.leads = timeline.filter(e => e.lane === Lane.MIDIO && e.vel >= .65 && (e.pitchConfidence == null || e.pitchConfidence >= .5));
    this.motionEvents = [...this.kicks.map((event, index) => ({ kind: 'kick', event, index })), ...this.leads.map(event => ({ kind: 'lead', event }))]
      .sort((a, b) => a.event.tMs - b.event.tMs || (a.kind === 'kick' ? -1 : 1));
    // Midio's metrical jump grammar (M2): what his body does on each kick,
    // decided once from the analysis. Only where the grid is live; a song
    // whose grid never goes live keeps no map and runs today's kicks.
    const groove = this.grid ? new GrooveMap({ kicks: this.kicks, timeline, transport: this.songBeat,
      analyzedThroughMs: this.analyzedThroughMs, energyCurves, downbeatConfidence: beatMetadata?.downbeatConfidence,
      durationMs }) : null;
    this.groove = groove && groove.grammarKicks > 0 ? groove : null;
    // The kit and the bar (M3, GrooveMap part 2): kept whenever the grid
    // exists, grammar kicks or not. Its terms only run on steps where the
    // grid is live; otherwise every body takes today's expression.
    this.kit = groove ? groove.kit : null;
    if (this.grid && this.kit) this.grid.setClarity(this.kit.beatClarity, this.kit.beatK0);
    this._bar = { phase01: 0, barPhase01: 0, pos: 0, posNear: 0, numerator: 4, intensity: 0, swing: .5,
      downbeatConfidence: groove ? groove.downbeatConfidence : .5 };
    this._kitCtx = { bar: this._bar, kit: this.kit, hatIdx: 0, nodIdx: 0 };
    // Broshi's hop accent (settingsRegistry broshiAccent): 'apex' puts the
    // top of his hop on the note (today), 'touchdown' his landing. Only in
    // groove mode, and only while the grid is live (Broshi._startHop).
    this.broshiAccent = this.grid && broshiAccent === 'touchdown' ? 'touchdown' : 'apex';
    // A grammar take-off (GrooveMap LAUNCH): the grammar already chose this
    // kick (no halftime ghosting), the jump lands on exactly the kick
    // GrooveMap scheduled (landAtMs, set per take-off on this reused object),
    // and its height takes the velocity tier.
    this._launchOpts = { noHalftime: true, quantizeVel: true, landAtMs: 0 };
    // launchSeq counts grammar take-offs dispatched since the song's origin:
    // the performer applies trickOk / heatOpen to the take-off that bears
    // that number only, never to a later re-launch inside the same flight.
    this._grooveCtx = { launchGrammar: false, trickOk: false, heatOpen: false, launchSeq: 0,
      nextLaunchMs: Infinity, coilMs: 0, nextStompMs: Infinity, nextStompAmp: 0 };
    this.particleMul = particleMul;
    // The ground the world draws. Sharing it is what keeps the cast standing
    // on the drawn surface instead of a private copy beside it.
    this.sharedGround = ground;
    this._lookB = { x: 0, y: 0 }; this._lookF = { x: 0, y: 0 };
    this.voyageEvents = { launched: false, landed: false };
    this.disposed = false;
    // Where they potter between the beats: a pure function of seed and
    // heard time (TrioWander), so it needs no rebuilding on a seek.
    this.wander = new TrioWander(seed, { stageW, stageH, energyCurves });
    this.gaze = new TrioGaze();
    this.seek(0);
  }

  _reset(startMs) {
    this.broshi?.dispose();
    this.conductor = new Conductor(); this.conductor.load(this.song);
    this.conductor.seekTo(startMs, { primeAhead: true });
    this.midio = new Midio(); this.midio.screenX = this.w * .34;
    this.midio.groundY = this.groundY;
    this.jump = new JumpController(this.paramBus);
    this.jump.setKickTimes(this.kicks.map(e => e.tMs));
    this.performer = new MidioPerformer(this.seed);
    this.ensemble = new EnsembleDirector(this.seed, { stageW: this.w, stageH: this.h, grooveLock: !!this.grid });
    this.ensemble._t = startMs / 1000;
    this.calm = new CalmDirector();
    this.vibe = new VibeDirector(this.song.timeline);
    this.hype = new HypeDirector();
    this._swellGate = 0;
    this._launchCursor = 0; this._stompCursor = 0;
    this._hatCursor = 0; this._nodCursor = 0;
    const g = this._grooveCtx;
    g.launchGrammar = g.trickOk = g.heatOpen = false; g.launchSeq = 0;
    g.nextLaunchMs = g.nextStompMs = Infinity; g.coilMs = g.nextStompAmp = 0;
    this._sectionCursor = 0; this._dropCursor = 0;
    this.ground = this.sharedGround || new TouringGroundField(this.midio.groundY, { conductor: this.conductor, durationMs: this.song.durationMs, songSeed: this.seed });
    // Midasus's journeys and their persistent atlas are reconstructed from
    // the song's origin, including the excursion budget and cooldowns.
    this.excursions = new ExcursionDirector(this.song.durationMs || 0);
    this._atlasDetonated = false;
    const bassLane = this.song.timeline.some(e => e.lane === Lane.BROSHI);
    const melodyLane = this.song.timeline.some(e => e.lane === Lane.MIDASUS);
    this.broshi = new Broshi(this.conductor, this.paramBus, { seed: this.seed + 1,
      hopFilter: e => bassLane ? e.lane === Lane.BROSHI : e.role === 'BASS',
      groove: !!this.grid, accent: this.broshiAccent });
    this.midasus = new Midasus(this.song.timeline, this.midio, { seed: this.seed + 2,
      stageW: this.w, stageH: this.h, groundY: this.midio.groundY, ceilingY: 70,
      noteFilter: e => Number.isFinite(e.tMs) && Number.isFinite(e.pitch) && Number.isFinite(e.vel)
        && (melodyLane ? e.lane === Lane.MIDASUS : e.role === 'MELODY')
        && (e.pitchConfidence == null || e.pitchConfidence >= .45 || e.src === 'midi') });
    while (this.midasus.i < this.midasus.q.length && this.midasus.q[this.midasus.i].tMs < startMs - 250) this.midasus.i++;
    this.eventCursor = 0; this.lastAirJumpMs = -Infinity; this.lastFlourishMs = -Infinity;
    this._advanceNotes(startMs - .0001, false);
    this.jump.update(startMs);
    this.energySlow = this.energyCurves?.globalEnergyNorm?.(startMs) || 0;
    this.clockMs = startMs;
    this._fixedTick = 0;
    this.worldX = startMs * .22;
    this.midioWorldX = this.worldX + this.midio.screenX - this.originX;
  }

  /** Rebuild the complete performance history. A local warm-up window cannot
   * recover a voyage's phase, completed atlas, random state or excursion budget. */
  seek(timeMs) {
    if (this.disposed) return;
    const t = Math.max(0, Number(timeMs) || 0);
    const start = 0;
    this._reset(start);
    this._step(start, 0);
    this._advanceTo(t);
    this.clockMs = t;
  }

  _advanceTo(timeMs) {
    // Integer song ticks keep the nonlinear voyage and random decisions on
    // the same lattice for live frames, direct seeks and export redraws.
    while ((this._fixedTick + 1) * STEP <= timeMs + 1e-6) {
      this._fixedTick++;
      this._step(this._fixedTick * STEP, STEP / 1000);
    }
  }

  /** Particle admission may change live; musical decisions read the copied
   * song schedules and the same fixed-tick detector during seeks and play. */
  update(timeMs, { particleMul = 1 } = {}) {
    if (this.disposed) return;
    this.particleMul = particleMul;
    this.voyageEvents.launched = this.voyageEvents.landed = false;
    const t = Math.max(0, Number(timeMs) || 0);
    if (t < this.clockMs || t - this.clockMs > 1500) { this.seek(t); return; }
    this._advanceTo(t);
    this.clockMs = t;
  }

  _advanceNotes(throughMs, notify) {
    while (this.eventCursor < this.motionEvents.length && this.motionEvents[this.eventCursor].event.tMs <= throughMs) {
      const { kind, event, index } = this.motionEvents[this.eventCursor++];
      if (kind === 'kick') {
        const role = this.groove ? this.groove.role[index] : KickRole.LEGACY;
        if (role === KickRole.LEGACY) {
          this.jump.onKick(event);
          this._grooveCtx.launchGrammar = false;
        } else if (role === KickRole.LAUNCH) {
          this._launchOpts.landAtMs = this.groove.times[this.groove.landIdx[index]];
          this.jump.onKick(event, this._launchOpts);
          const g = this._grooveCtx;
          g.launchGrammar = true; g.trickOk = this.groove.trickOk[index] === 1; g.heatOpen = this.groove.heatOpen[index] === 1;
          g.launchSeq++;
        } else {
          // Grounded (STOMP), landing (LAND) or flown over (AIR): the beat
          // period still learns from every kick, and the landing itself was
          // scheduled onto this kick at take-off. The kick is counted, so a
          // later LEGACY stretch ghosts with today's halftime parity.
          this.jump.noteKickTiming(event.tMs, true);
          if (role === KickRole.STOMP && notify) this.performer.onStomp(event.tMs, this.groove.stompAmp[index]);
        }
        this.hype.onKick(event.vel);
        if (notify) { this.performer.onKick(event.tMs); this.midasus.voyage.onKick(event.vel); }
      } else {
        this.jump.update(event.tMs);
        // No air jump inside a grammar flight: it would move the landing off
        // the strong-beat kick GrooveMap scheduled.
        if (this.jump.airborne && this.jump.y < 220 && event.tMs - this.lastAirJumpMs > 8000
          && !(this.groove && this._grooveCtx.launchGrammar)
          && !this._airJumpMayCrossLaunch(event.tMs)
          && this.jump.airJump(event, .4)) this.lastAirJumpMs = event.tMs;
      }
    }
  }

  /** With the jump grammar, a lead's air jump (which lasts at most D_MAX)
   * must not still be in the air at the next grammar take-off, or that
   * take-off would be lost. Without a grammar it never blocks. */
  _airJumpMayCrossLaunch(tMs) {
    const times = this.groove?.launchTimes;
    if (!times) return false;
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid] <= tMs) lo = mid + 1; else hi = mid; }
    return lo < times.length && times[lo] - tMs <= D_MAX;
  }

  _step(nowMs, dt) {
    this.clockMs = nowMs;
    this.worldX = nowMs * .22 * (this.paramBus.live.scrollSpeed || 1);
    this.jump.clearFrameFlags(); this.performer.clearFrameFlags();
    this.conductor.dispatchUpTo(nowMs);
    this._advanceNotes(nowMs, true);
    while (this._dropCursor < this.dropCues.length && this.dropCues[this._dropCursor].tMs <= nowMs) {
      const cue = this.dropCues[this._dropCursor++];
      this.hype.cueDrop(cue.tMs, typeof cue.value === 'number' ? cue.value : 1);
    }
    this.hype.update(nowMs, dt, this.energyCurves);
    this.jump.update(nowMs);
    this.calm.update(nowMs, dt, this.energyCurves);
    this.vibe.update(nowMs, dt, this.energyCurves);
    // The grid is read once per fixed step. Not live: no anchor, so the
    // ensemble runs its reactive frequency path; the swell gate slews down to
    // 0 and from then on the call is exactly the reactive one (swell(i) = 1).
    const grid = this.grid ? this.grid.update(nowMs) : null;
    const gridLive = !!grid && grid.live;
    if (grid) {
      const target = gridLive ? Math.min(1, (grid.confidence - ANCHOR_MIN_CONFIDENCE) / SWELL_CONFIDENCE_RAMP) : 0;
      const maxStep = SWELL_GATE_SLEW_PER_S * dt;
      this._swellGate += Math.max(-maxStep, Math.min(maxStep, target - this._swellGate));
    }
    // The kit and the bar for this step (M3), null unless the grid is live.
    const kitCtx = this.kit ? this._updateKit(nowMs, gridLive ? grid.beat : null) : null;
    if (gridLive) this.ensemble.update(nowMs, dt, this.vibe, this.jump.beatPeriodMs, grid, this.hype.buildUp * this._swellGate);
    else if (this._swellGate > 0) this.ensemble.update(nowMs, dt, this.vibe, this.jump.beatPeriodMs, null, this.hype.buildUp * this._swellGate);
    else this.ensemble.update(nowMs, dt, this.vibe, this.jump.beatPeriodMs);
    const energy = this.energyCurves?.globalEnergyNorm?.(nowMs) ?? this.energyCurves?.globalEnergy?.(nowMs) ?? 0;
    const oldEnergy = this.energySlow;
    this.energySlow += (energy - this.energySlow) * (1 - Math.exp(-dt / 3));
    if (energy - oldEnergy > .25 && nowMs - this.lastFlourishMs > 16000) {
      this.ensemble.maybeDisc(nowMs, 'drop', Math.max(.6, this.vibe.epic));
      this.lastFlourishMs = nowMs;
    }
    if (!this.sharedGround) this.ground.update(nowMs, dt, this.worldX, this.energyCurves, this.calm.level, nowMs);
    const plan = this.wander.update(nowMs);
    this.midio.screenX = plan.midio.x;
    this.midio.groundY = this.groundAt(this.midio.screenX);
    this.midio.y = this.jump.y;
    // The performer only adds to this: tricks and strut ride on his stroll.
    this.midio.leanDeg = plan.midio.leanDeg; this.midio.scaleX = this.midio.scaleY = 1;
    if (this.jump.pendingLanding) this.performer.onLanding(nowMs, false, 1, this.jump.lastLaunchVel);
    if (this.groove) {
      // The next take-off (for the coil) and the next stomp (for its dip):
      // forward cursors over the grammar's immutable schedule.
      const gm = this.groove, g = this._grooveCtx;
      while (this._launchCursor < gm.launchTimes.length && gm.launchTimes[this._launchCursor] <= nowMs) this._launchCursor++;
      while (this._stompCursor < gm.stompTimes.length && gm.stompTimes[this._stompCursor] <= nowMs) this._stompCursor++;
      g.nextLaunchMs = this._launchCursor < gm.launchTimes.length ? gm.launchTimes[this._launchCursor] : Infinity;
      g.coilMs = this._launchCursor < gm.coilMs.length ? gm.coilMs[this._launchCursor] : 0;
      g.nextStompMs = this._stompCursor < gm.stompTimes.length ? gm.stompTimes[this._stompCursor] : Infinity;
      g.nextStompAmp = this._stompCursor < gm.stompAmps.length ? gm.stompAmps[this._stompCursor] : 0;
      this.performer.update(nowMs, dt, this.midio, this.jump, PERFORMANCE, this.calm.level, this.ensemble, null, g, kitCtx);
    } else if (kitCtx) this.performer.update(nowMs, dt, this.midio, this.jump, PERFORMANCE, this.calm.level, this.ensemble, null, null, kitCtx);
    else this.performer.update(nowMs, dt, this.midio, this.jump, PERFORMANCE, this.calm.level, this.ensemble);
    const common = { justClean: false, justLanded: !!this.jump.pendingLanding, midioAirborne: this.jump.airborne,
      discCue: this.ensemble.discCue, phase: this.ensemble.phase(1), melt: 0,
      // free: they roam their own plan rather than holding formation
      // offsets around Midio (Broshi.js, Midasus.js).
      free: true, trailX: plan.broshi.x, broshiVx: plan.broshi.vx, broshiSide: plan.broshi.side,
      broshiFacing: plan.broshi.facing, broshiLook: plan.broshi.look, midioVx: plan.midio.vx,
      midasusX: plan.midasus.x, midasusY: plan.midasus.y, tilt: plan.midasus.tilt,
      stageW: this.w, worldSpeed: 220, epic: this.vibe.epic, midioY: this.midio.y,
      // Shared build-up swell (1 unless the grid is live and building) and
      // the felt beat, null when the grid is not live (Broshi.js).
      swell: this.ensemble.swell(1), beat: gridLive ? grid.beat : null,
      // M3: the bar (rotated, re-centred) and the kit's onsets, null unless
      // the grid is live (Broshi.js, Midasus.js).
      bar: kitCtx ? kitCtx.bar : null, kit: kitCtx ? this.kit : null, hatIdx: kitCtx ? kitCtx.hatIdx : 0 };
    // Midio's own place on the world's ground: Broshi's spring (and a
    // burrow's hole) are measured from it, and Simulation lands the kick
    // glow and ground pulses there, under him rather than at the origin.
    const midioWorldX = this.midioWorldX = this.worldX + this.midio.screenX - this.originX;
    // Decided before either companion updates, so a launch animates this step.
    while (this._sectionCursor + 1 < this.sections.length && this.sections[this._sectionCursor + 1].startMs <= nowMs) this._sectionCursor++;
    const section = this.sections[this._sectionCursor];
    this.excursions.update(nowMs, dt, { vibe: this.vibe, calm: this.calm, hype: this.hype,
      energyCurves: this.energyCurves, conductor: this.conductor, midasus: this.midasus, broshi: this.broshi,
      worldX: midioWorldX, chorusText: section?.kind === 'chorus' ? section.lyricText : null,
      lyricSymbol: section?.lyricSymbol ?? null });
    this.broshi.update(nowMs, dt, this.midio, this.energyCurves, midioWorldX,
      this.groundY, this.calm.level, common, this.ground, this.particleMul ?? 1);
    this.broshi.groundY = this.groundAt(this.broshi.renderX);
    this.midasus.update(nowMs, dt, this.calm.level, { ...common, phase: this.ensemble.phase(2), swell: this.ensemble.swell(2),
      x: common.midasusX, y: common.midasusY, broshiX: this.broshi.renderX, broshiY: this.broshi.groundY - this.broshi.hopY }, this.particleMul ?? 1);
    const voyage = this.midasus.voyage;
    const b = this.broshi, f = this.midasus;
    this._lookB.x = b.renderX; this._lookB.y = b.groundY - b.hopY - 30;
    this._lookF.x = f.p.x; this._lookF.y = voyage.active ? -200 : f.p.y;
    this.gaze.aim(plan, nowMs, this.midio.screenX, this.midio.groundY - this.midio.y - 40,
      b.burrow.depth > .02 ? null : this._lookB, this._lookF, kitCtx ? this.performer.squint : 0);
    // While she is away the ensemble feels the hole she leaves.
    this.ensemble.setPresence(2, voyage.active ? 0 : 1);
    // The atlas glints on the kicks as they are HEARD: this step's own
    // heard time, not the hype director's dispatch-clock slam.
    voyage.atlasPulse = slamAt(this.kicks, nowMs);
    if (voyage.justLaunched) this.voyageEvents.launched = true;
    if (voyage.justLanded) this.voyageEvents.landed = true;
    const end = this.song.durationMs || 0;
    if (!this._atlasDetonated && end > 0 && nowMs >= end - ATLAS_DETONATE_LEAD_MS && voyage.atlas.length > 0) {
      this._atlasDetonated = true;
      voyage.detonateAtlas(nowMs);
    }
  }

  /** The kit cursors (always advanced, so they are right when the grid
   * returns) and, while the grid is live, this step's bar. Returns the kit
   * context, or null when the grid is not live or the kit has no live beat
   * here. */
  _updateKit(nowMs, beat) {
    const kit = this.kit, ctx = this._kitCtx;
    while (this._hatCursor < kit.hatTimes.length && kit.hatTimes[this._hatCursor] <= nowMs) this._hatCursor++;
    while (this._nodCursor < kit.nodTimes.length && kit.nodTimes[this._nodCursor] <= nowMs) this._nodCursor++;
    ctx.hatIdx = this._hatCursor; ctx.nodIdx = this._nodCursor;
    if (!beat) return null;
    const x = beat.beatIndex + beat.phase01 - kit.phaseShift;
    const k = Math.floor(x), idx = kit.index(k);
    if (idx < 0) return null;
    const pos = kit.beatPos[idx];
    if (pos < 0) return null;
    const bar = this._bar, num = kit.beatNum[idx], ph = x - k;
    bar.phase01 = ph; bar.numerator = num; bar.pos = pos;
    bar.barPhase01 = (pos + ph) / num;
    const near = kit.beatPos[kit.index(Math.round(x))];
    bar.posNear = near >= 0 ? near : (pos + (ph >= .5 ? 1 : 0)) % num;
    bar.intensity = kit.beatIntensity[idx]; bar.swing = kit.beatSwing[idx];
    return ctx;
  }

  /** Ground height under screen x, on the ground the world draws. */
  groundAt(screenX) {
    return this.ground.heightAt(this.worldX + screenX - this.originX);
  }

  pose() {
    const m = this.midio;
    return { midioDrawX: m.screenX, midioY: m.groundY - m.y,
      scaleX: m.scaleX, scaleY: m.scaleY, leanDeg: m.leanDeg,
      worldX: this.worldX, midioX: m.screenX, originX: this.originX };
  }

  dispose() {
    if (this.disposed) return;
    this.broshi?.dispose(); this.disposed = true;
  }
}
