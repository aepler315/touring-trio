import { resolveLandscapePalette, landscapePolicy, landscapeBudget, landscapeSnowAllowed } from './alpine/LandscapePolicy.js';
import { drawRidgeSurface } from './alpine/RidgeSurfaceDraw.js';
import { shiftLightness } from '../render/VisualStyle.js';
import { hexLerp } from '../utils/color.js';

// One live outline owns the opaque body, its clip and all material features.
// The old sheared bitmap and smoothed shading could disagree by whole slopes.
// A multiply pass over those transparent gaps painted white polygons.
export function paintTouringRidge(ctx, {
  geom, surface = null, profile, layerKey, night01 = 0, airColor, quality = 0,
  light = null, drawFaces = true, drawCover = true, sharedHandoff = false,
}) {
  if (!geom?.pts?.length) return null;
  const palette = resolveLandscapePalette({ profile, night01, airColor });
  const source = palette.layers[layerKey] || palette.layers.L3;
  const depth = {L2:0, L3:-.025, L4:-.065, L5:-.11}[layerKey] || 0;
  const tones = {...source};
  for (const key of ['base','faceLight','faceShade','cover','gully']) tones[key] = shiftLightness(source[key], depth);
  tones.gully = hexLerp(tones.base, tones.gully, .28);
  const {pts, bottomY} = geom;
  const top = Math.min(geom.bakedCrestY ?? geom.crestY ?? 0, bottomY - 1);
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.lineTo(pts.at(-1).x, bottomY);
  ctx.lineTo(pts[0].x, bottomY);
  ctx.closePath();
  ctx.fillStyle = tones.base;
  ctx.fill();
  ctx.clip();
  if (surface) drawRidgeSurface(ctx, {
    surface, geom, terrain: false, policy: landscapePolicy(palette.biomeKey),
    budget: landscapeBudget(quality), light, palette: tones, coverColor: tones.cover,
    sharedHandoff, drawFaces, drawCover,
  });
  // A translucent neutral shadow cannot create white matter, even on a
  // transparent transition surface. Keep it screen-space and foot-anchored.
  const shade = ctx.createLinearGradient(0, top, 0, bottomY);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(.45, 'rgba(0,0,0,0.015)');
  shade.addColorStop(1, 'rgba(3,10,15,0.27)');
  ctx.fillStyle = shade;
  ctx.fillRect(pts[0].x, top - 16, pts.at(-1).x - pts[0].x, bottomY - top + 32);
  ctx.restore();
  return tones;
}

export function paintTouringSnow(ctx,{geom,profile,snowLine01=1,airColor='#718c9c',alpha=1}) {
  const key=profile?.landmarkKey || profile?.name || 'CUSTOM';
  if(!geom?.pts?.length || !(snowLine01>=0 && snowLine01<1) || !landscapeSnowAllowed(key,snowLine01)) return false;
  const {pts,bottomY}=geom;
  const top=Number.isFinite(geom.bakedCrestY)?geom.bakedCrestY:geom.crestY;
  const altitude=bottomY-snowLine01*(bottomY-top);
  if(!Number.isFinite(top) || !pts.some(p=>p.y<altitude)) return false;
  ctx.save();
  ctx.globalCompositeOperation='source-over';
  ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y);
  for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x,pts[i].y);
  ctx.lineTo(pts.at(-1).x,bottomY); ctx.lineTo(pts[0].x,bottomY); ctx.closePath(); ctx.clip();
  const color=hexLerp('#c3d4db',airColor,.3);
  const snow=ctx.createLinearGradient(0,top,0,altitude);
  snow.addColorStop(0,color+'80'); snow.addColorStop(1,color+'00');
  ctx.globalAlpha*=alpha;
  ctx.fillStyle=snow;
  ctx.fillRect(pts[0].x,Math.min(top,geom.crestY)-8,pts.at(-1).x-pts[0].x,altitude-Math.min(top,geom.crestY)+8);
  ctx.restore();
  return true;
}
