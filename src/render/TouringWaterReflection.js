// The Midio Pixel lake's mirror/sliced-ripple treatment, applied to the
// completed scenery. No second scene render, readback or offscreen allocation.
// The physical stage and cast are painted AFTER this pass, so a performer can
// never leak into a later frame's scenery reflection.
export function drawTouringWaterReflection(ctx, fit, options = {}) {
  const refused = { drawn: false, slices: 0, extraCanvasBytes: 0 };
  if (!ctx?.canvas || ![fit?.x, fit?.y, fit?.width, fit?.height].every(Number.isFinite)
    || fit.width <= 0 || fit.height <= 0) return refused;
  const viewport = options.viewport || { width: fit.width, height: fit.height };
  const stage = options.stage || viewport;
  if (!(stage.width > 0 && stage.height > 0 && viewport.width > 0 && viewport.height > 0)) return refused;
  // Scenery includes the camera's reserve border; the output fit does not.
  // Preserve the actual scenic mirror axis when exporting to another size.
  const cropX = (viewport.width - stage.width) / 2;
  const cropY = (viewport.height - stage.height) / 2;
  const xAt = x => fit.x + (x - cropX) / stage.width * fit.width;
  const yAt = y => fit.y + (y - cropY) / stage.height * fit.height;
  const waterY = yAt(Number.isFinite(options.waterY) ? options.waterY : viewport.height * .56);
  const scaleY = .82;
  const depth = Math.min(fit.y + fit.height - waterY, (waterY - fit.y) * scaleY);
  if (!(depth > 0)) return refused;
  const time = Number.isFinite(options.timeMs) ? options.timeMs / 1000 : 0;
  // Keep the original lake's eight-row budget. Canvas self-blits may snapshot
  // the whole backing store, so dozens of tiny ripples cost far more than
  // their painted area suggests, particularly on CPU-backed canvases.
  const slices = options.quality >= 4 ? 4 : 8;
  const step = depth / slices;
  const shore = Array.isArray(options.shoreline) ? options.shoreline : null;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath(); ctx.rect(fit.x, fit.y, fit.width, fit.height); ctx.clip();
    // The same headland contour that owns the mountain fill owns the water
    // mask. A level mirror plane must not erase the land jutting toward us.
    ctx.beginPath();
    if (shore?.length >= 2) {
      ctx.moveTo(xAt(shore[0].x), Math.max(waterY, yAt(shore[0].y)));
      for (let i = 1; i < shore.length; i++) ctx.lineTo(xAt(shore[i].x), Math.max(waterY, yAt(shore[i].y)));
      ctx.lineTo(fit.x + fit.width, fit.y + fit.height);
      ctx.lineTo(fit.x, fit.y + fit.height); ctx.closePath();
    } else ctx.rect(fit.x, waterY, fit.width, depth);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(0, 2 * waterY); ctx.scale(1, -1);
    for (let i = 0; i < slices; i++) {
      const row = i * step, dh = Math.min(step, depth - row);
      const fraction = (row + dh / 2) / depth;
      // Heard time alone controls the water: pause, seek and frame export
      // reconstruct exactly. Gentle interference replaces ruled blue lines.
      const offset = (Math.sin(i * .73 + time * .7) + .45 * Math.sin(i * 1.91 - time * .43))
        * (.6 + 2.7 * fraction * fraction) * fit.height / 720;
      ctx.globalAlpha = .74 * (1 - .38 * fraction);
      // All source rectangles stay above the axis. The reflected destination
      // is below it, so self-blits cannot read a previous ripple or frame.
      ctx.drawImage(ctx.canvas,
        fit.x, waterY - (row + dh) / scaleY, fit.width, dh / scaleY,
        fit.x + offset, waterY - row - dh, fit.width, dh);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    const fade = ctx.createLinearGradient(0, waterY, 0, waterY + depth);
    fade.addColorStop(0, 'rgba(6,18,29,.05)');
    fade.addColorStop(.65, 'rgba(6,18,29,.16)');
    fade.addColorStop(1, 'rgba(6,18,29,.46)');
    ctx.fillStyle = fade; ctx.fillRect(fit.x, waterY, fit.width, depth);
  } finally { ctx.restore(); }
  return { drawn: true, slices, waterY, extraCanvasBytes: 0 };
}
