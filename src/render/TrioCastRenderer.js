// Original musical cast, restored from Midio Pixel 1ed4783 and isolated
// from the modern scenery compositor. All poses use the shared heard clock.
import { contactShadow } from '../world/ContactShadow.js';
import { MIDIO_BODY, MIDIO_EYE, MIDIO_EYE_CY, MIDIO_EYE_SOCKET_R, midioEyeMesh,
  MIDIO_APOTHEOSIS_FOLDED, MIDIO_APOTHEOSIS_UNFOLDED } from './meshes.js';
import { computeRestLengths, drawMeshPart, displaceMeshRadial, meltMesh, lerpMesh,
  applyTransform, drawGlowHalo } from './MeshDrawer.js';
import { midioMotion } from './MidioMotion.js';
import { easeHueDeg } from './stellar.js';
import { MIDIO_IDENTITY_HUE, REWARD_HUE } from './ColorLaw.js';
import { clamp01 } from '../utils/math.js';
import { fillCastLights, groundGlowLights, characterGlowLight } from './LightField.js';
import { styleDials } from './VisualStyle.js';
import { VoyagePhase } from '../sim/SkyVoyage.js';

const MIDIO_DRAW_SCALE = 2.5; // Hero scale: bodies carry the composition, scenery sits behind.
const MIDIO_CORE_LIFT_PX = 30 * MIDIO_DRAW_SCALE;

export class TrioCastRenderer {
  constructor() {
    this._midioBodyRest = computeRestLengths(MIDIO_BODY);
    this._midioEyeRest = computeRestLengths(MIDIO_EYE);
    this._apoBodyRest = computeRestLengths(MIDIO_APOTHEOSIS_FOLDED);
    this.drawCount = 0;
    this.lastDraw = null;
  }

  draw(ctx, sim, particleMul = 1, presentation = null) {
    if (!sim.trio) return false;
    const trio = sim.trio, m = trio.midio, b = trio.broshi, f = trio.midasus;
    const pose = trio.pose();
    const projected = sim.touringTrio && Number.isFinite(presentation?.worldX);
    const wireHue = sim.touringTrio && Number.isFinite(presentation?.hue) ? presentation.hue : null;
    if (projected) pose.worldX = presentation.worldX;
    const supportAt = x => trio.ground.heightAt(pose.worldX + x - trio.originX);
    const riders = projected ? trio.valleyRiders?.(pose.worldX, sim.heardTimeMs) : null;
    const midioDx = riders ? riders.midio.x - m.screenX : 0;
    const broshiDx = riders ? riders.broshi.x - b.renderX : 0;
    const midioShift = riders ? riders.midio.y - riders.midio.lift - pose.midioY
      : projected ? supportAt(m.screenX) - m.groundY : 0;
    const broshiShift = riders ? riders.broshi.y - riders.broshi.lift - (b.groundY - b.hopY)
      : projected ? supportAt(b.renderX) - b.groundY : 0;
    const perf = sim.perf || null;
    const biomes = sim.biomes || null;
    const light = (biomes && (biomes._groundLight || biomes.light)) || null;
    let midioLights = null, broshiLights = null, midasusLights = null;
    if (wireHue === null && (!perf || perf.rimLightEnabled)) {
      const base = fillCastLights(this._castBaseLights || (this._castBaseLights = []), light, null);
      const glows = sim.groundField?.activeGlowScreenLights?.(pose.worldX, pose.originX);
      if (glows && glows.length) {
        const halo = biomes?.currentHaloColor ? biomes.currentHaloColor() : '#ffffff';
        for (const glow of groundGlowLights(glows, halo)) base.push(glow);
      }
      const midasusGlow = f.voyage?.depth > 0 ? null : characterGlowLight(f.p.x, f.p.y, f.hue, 0.5 * f.pulse);
      const midioGlow = characterGlowLight(m.screenX, m.groundY - m.y - MIDIO_CORE_LIFT_PX, MIDIO_IDENTITY_HUE,
        0.5 * (trio.performer?.beatFlash || 0));
      midioLights = fillCastLights(this._castMidioLights || (this._castMidioLights = []), null, base);
      midasusLights = fillCastLights(this._castMidasusLights || (this._castMidasusLights = []), null, base);
      broshiLights = fillCastLights(this._castBroshiLights || (this._castBroshiLights = []), null, base);
      if (midasusGlow) { midioLights.push(midasusGlow); broshiLights.push(midasusGlow); }
      if (midioGlow) { midasusLights.push(midioGlow); broshiLights.push(midioGlow); }
    }
    const shadows = !perf || perf.contactShadowsEnabled;
    const shadowStrength = light ? light.intensity : 1;
    // Reproject each grounded body onto the same support the foreground
    // samples between fixed ticks. The simulation pose remains untouched;
    // a render-only ground interpolation must never leave a body floating.
    ctx.save();
    try {
      if (shadows && b.burrow.depth <= 0.02) {
        this._drawContactShadow(ctx, contactShadow(b.renderX + broshiDx, riders?.broshi.y ?? b.groundY + broshiShift,
          riders?.broshi.lift ?? b.hopY, b.shadowWidthPx, light, shadowStrength));
      }
      if (broshiDx || broshiShift) ctx.translate(broshiDx, broshiShift);
      b.draw(ctx, pose, broshiLights, 1, wireHue === null ? null : wireHue - 6);
    } finally { ctx.restore(); }
    const beat = sim.songBeat.snapshotAt(sim.heardTimeMs);
    // trio.gaze: what his wandering has him looking at (TrioWander).
    ctx.save();
    try {
      if (shadows) this._drawContactShadow(ctx, contactShadow(m.screenX + midioDx, riders?.midio.y ?? m.groundY + midioShift,
        riders?.midio.lift ?? m.y, m.halfWidth * 2, light, shadowStrength));
      if (midioDx || midioShift) ctx.translate(midioDx, midioShift);
      this._drawMidio(ctx, pose, trio.performer, trio.clockMs / 1000, 0, null, wireHue ?? MIDIO_IDENTITY_HUE,
        trio.ensemble, midioLights, 1, trio.gaze, beat.freeTime ? null : beat.phase01, wireHue !== null);
    } finally { ctx.restore(); }
    // Away on a voyage she is drawn by the deep sky, not here.
    if (shadows && f.voyage.depth <= 0) {
      const floor = projected ? supportAt(f.p.x) : f.yFloor;
      this._drawContactShadow(ctx, contactShadow(f.p.x, floor, floor - f.p.y, f.shadowWidthPx, light, shadowStrength));
    }
    f.draw(ctx, particleMul, midasusLights, wireHue === null ? null : wireHue + 6);
    this.drawCount++;
    this.lastDraw = { timeMs: trio.clockMs, midio: 1, broshi: 1,
      midasus: f.voyage.phase === VoyagePhase.DEEP_SPACE ? 0 : 1, voyageActive: f.voyage.active };
    return true;
  }

  /** One contact-shadow ellipse. 'multiply' darkens whatever terrain color
   *  sits underneath instead of flattening it to a fixed gray. */
  _drawContactShadow(ctx, s) {
    if (s.alpha <= 0.002 || s.rx <= 0.5) return;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    if (ctx.createRadialGradient) {
      const g = ctx.createRadialGradient(s.cx, s.cy, Math.max(0.5, Math.min(s.rx, s.ry) * 0.2), s.cx, s.cy, Math.max(s.rx, s.ry));
      g.addColorStop(0, `rgba(10,10,18,${s.alpha.toFixed(3)})`);
      g.addColorStop(0.55, `rgba(10,10,18,${(s.alpha * 0.42).toFixed(3)})`);
      g.addColorStop(1, 'rgba(10,10,18,0)');
      ctx.fillStyle = g;
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = '#0a0a12';
    }
    ctx.beginPath();
    ctx.ellipse(s.cx, s.cy, s.rx, s.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawMidio(ctx, pose, performer, tSec = 0, melt = 0, apotheosis = null, baseHue = MIDIO_IDENTITY_HUE, ensemble = null, lights = null, focusMul = 1, gaze = null, beatPhase01 = null, emissive = false) {
    const flash = performer ? performer.goldFlash : 0;
    const blink = performer ? performer.blinkScale : 1;
    const apoProgress = apotheosis ? apotheosis.progress : 0;
    // A slow ambient breath plus a quick kick-synced swell -- the same
    // "always slightly alive" pulse that makes Midasus's core read as an
    // instrument rather than a static glyph.
    const breatheBeatFlash = performer ? performer.beatFlash : 0;
    // Shared build-up swell (EnsembleDirector.swell): during a crescendo,
    // beat-phased with the same Kuramoto clock Broshi/Midasus read too, so
    // the trio visibly swells together rather than each pulsing in
    // isolation. 1 (no-op) outside a build-up.
    const swell = ensemble ? ensemble.swell(0) : 1;
    const breathe = (1 + 0.025 * Math.sin(tSec * 2.4) + 0.05 * breatheBeatFlash) * swell;
    // Always-on motion (MidioMotion.js): he hovers and precesses whether or
    // not anything is happening, which is what makes him a sibling of
    // Midasus and Broshi rather than the one standing still between events.
    // Applied HERE, in the draw transform only -- pose.midioY stays the true
    // physical position, so the jump reads unchanged and his contact shadow
    // stays anchored to the ground instead of bobbing with the float (which
    // is what actually sells the hover).
    // beatPhase01 comes from BeatAnchor at the call site -- the same grid
    // every kick-quantized thing in the show already hangs off, so the pulse
    // stays in step through tempo changes without its own tracking. Null when
    // there is no usable grid yet, and midioMotion then returns a pulse of
    // exactly 1: a pulse off the beat is worse than no pulse.
    const motion = midioMotion(tSec, clamp01(melt / 8), beatPhase01);
    const pulse = motion.pulseScale;
    const transform = {
      tx: pose.midioDrawX, ty: pose.midioY + motion.hoverPx,
      rot: ((pose.leanDeg + motion.precessDeg) * Math.PI) / 180,
      scaleX: pose.scaleX * MIDIO_DRAW_SCALE * breathe * pulse * (1 + 0.25 * apoProgress),
      scaleY: pose.scaleY * MIDIO_DRAW_SCALE * breathe * pulse * (1 + 0.25 * apoProgress),
      // Rare shared transition tumble (see EnsembleDirector.maybeTumble) --
      // 0 outside of a move, so this is a no-op almost all the time.
      rotX: ensemble ? ensemble.rotX(0) : 0,
      rotY: ensemble ? ensemble.rotY(0) : 0,
    };
    // In Touring, the reward adds light to the song hue. The legacy cast
    // still lets the reward shift Midio's identity hue toward gold.
    const hue = !emissive && flash > 0 ? easeHueDeg(baseHue, REWARD_HUE, flash) : baseHue;
    const dials = this._styleDials || styleDials('classic');
    const options = {
      satBase: 32 + flash * 40 + 18 * apoProgress,
      lightBase: (emissive ? 68 : 72) + flash * 12 + 8 * apoProgress,
      glowBoost: emissive ? 10 : 34,
      widthBase: emissive ? 1.8 : dials.widthBase,
      widthGlow: dials.widthGlow,
      rimAmount: dials.rimAmount,
      emissive,
      // Movement VII: the celestial (and, per LightField's secondary
      // sources, a nearby kick-glow pulse or Midasus's own core) actually
      // lights him now instead of this array only ever being computed.
      lights,
    };
    const outlineOpts = { widthAdd: dials.outlineWidthAdd };

    // Modal vibration: rim vertices ride the performer's ring-down field.
    // Rest lengths stay the undisplaced ones, so the wobble reads as edge
    // deformation and lights up the glow automatically. Below the morph
    // threshold this stays on the original 9-rim MIDIO_BODY untouched;
    // the Apotheosis swaps in the 18-rim folded/unfolded blend, whose own
    // lengthening edges (relative to the FOLDED rest lengths) add the
    // unfolding glow on top of the modal one.
    const hub = MIDIO_BODY.vertices[0];
    const bodyBase = apoProgress > 0.001 ? lerpMesh(MIDIO_APOTHEOSIS_FOLDED, MIDIO_APOTHEOSIS_UNFOLDED, apoProgress) : MIDIO_BODY;
    const bodyRest = apoProgress > 0.001 ? this._apoBodyRest : this._midioBodyRest;
    const bodyMesh = meltMesh(
      displaceMeshRadial(bodyBase, hub.x, hub.y, performer ? performer.modal : null),
      hub.x, hub.y, tSec, melt, 1,
    );

    // The large glyph's tip stays above its actual support, including the
    // ambient hover, modal deformation and transition tumble.
    let bottom = pose.midioY - 3;
    for (const v of bodyMesh.vertices) bottom = Math.max(bottom, applyTransform(v, transform).y);
    transform.ty -= Math.max(0, bottom - (pose.midioY - 3));

    // Stellar under-glow (Midasus's own trick): a blurred, larger, additive
    // copy of the body drawn first so he reads like an instrument catching
    // light, not a flat outline -- brighter on fever and right on the beat.
    const excitement = clamp01(melt / 8); // vibe/fever/apotheosis "melt" doubles as how hard he's glowing
    const glowAlpha = ((emissive ? 0.08 : 0.14) + 0.22 * excitement + 0.28 * breatheBeatFlash) * dials.glowHaloMul * focusMul;
    if (glowAlpha > 0.02) {
      const glowCenter = applyTransform(hub, transform);
      drawGlowHalo(
        ctx, glowCenter.x, glowCenter.y,
        24 * transform.scaleX, 30 * transform.scaleY,
        hue, glowAlpha, { sat: emissive ? 90 : 38, light: emissive ? 53 : 74 },
      );
    }
    // The crisp pass carries an ink contour underneath so his silhouette
    // stays razor-edged against his own under-glow (and soft sculpted fill).
    drawMeshPart(ctx, bodyMesh, bodyRest, transform, hue, { ...options, outline: outlineOpts });

    // The iris leans toward whatever Gaze picked this step (the incoming
    // obstacle, Midasus, or the celestial), scaled by blink * openness --
    // the same offset-from-hub scale blink alone used to own, generalized
    // so a closing eye also neutralizes gaze (nothing to look at while
    // shut) and an anticipation/flinch pulse widens the socket a little.
    // The moved iris's own edge naturally reads a touch brighter too (its
    // length now differs from MIDIO_EYE's neutral rest length) -- a free
    // "caught the light" cue that needed no extra code.
    const gazeOpen = gaze ? gaze.openness : 1;
    const eyeScale = blink * gazeOpen;
    const iris = gaze ? gaze.irisOffset(MIDIO_EYE_SOCKET_R) : { x: 0, y: 0 };
    if (eyeScale < 0.999 || iris.x !== 0 || iris.y !== 0) {
      const liveEye = midioEyeMesh(iris.x * eyeScale, iris.y * eyeScale);
      drawMeshPart(ctx, liveEye, this._midioEyeRest, transform, hue, { ...options, outline: outlineOpts });
    } else {
      drawMeshPart(ctx, MIDIO_EYE, this._midioEyeRest, transform, hue, { ...options, outline: outlineOpts });
    }

    // The gyre: three motes orbiting his core, turning continuously and
    // AGAINST the body's precession. This is the term that reads as
    // "powered" rather than merely "adrift" -- the same job Midasus's
    // orbiting baby stars do for her, in the same visual vocabulary, and
    // the reason it lives out here instead of on the eye is that the eye
    // carries Gaze: a spinning pupil would be pointing at nothing.
    // Three short arcs, so it costs a rounding error next to the body's
    // own glow passes.
    const spin = (motion.coreSpinDeg * Math.PI) / 180;
    const rBase = MIDIO_EYE_SOCKET_R * 2.9;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = -spin + (i * Math.PI * 2) / 3;
      // Elliptical, so the ring reads as a tilted orbit rather than a
      // flat circle stuck to the screen.
      const ox = Math.cos(a) * rBase;
      const oy = Math.sin(a) * rBase * 0.42 + MIDIO_EYE_CY;
      const p = applyTransform({ x: ox, y: oy }, transform);
      const depth = 0.55 + 0.45 * Math.sin(a); // far side dims
      ctx.globalAlpha = 0.5 * depth * focusMul;
      ctx.strokeStyle = `hsl(${hue} 70% 82%)`;
      ctx.lineWidth = 1.6 * depth;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a + Math.PI / 2) * 3.4, p.y + Math.sin(a + Math.PI / 2) * 1.6);
      ctx.stroke();
    }
    ctx.restore();

    // Kick ignition: the sigil flashes additively right on the beat.
    const beatFlash = performer ? performer.beatFlash : 0;
    if (beatFlash > 0.03) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawMeshPart(ctx, bodyMesh, this._midioBodyRest, transform, hue, {
        alpha: 0.65 * beatFlash, satBase: 70, lightBase: 74, widthBase: 2.4,
      });
      ctx.restore();
    }

    // Hold-slide charge: beatFlash's additive shape, but sustained — it
    // lights when a hold arms and brightens with every paid tick.
    const holdGlow = performer ? performer.holdGlow : 0;
    if (holdGlow > 0.03) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawMeshPart(ctx, bodyMesh, this._midioBodyRest, transform, hue, {
        alpha: 0.5 * holdGlow, satBase: 80, lightBase: 70, widthBase: 2.0,
      });
      ctx.restore();
    }
  }

}
