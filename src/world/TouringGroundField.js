import { GroundField } from './GroundField.js';

// Touring's physical wire stage passes through the live spring samples rather
// than treating their 90px cells as steps. Rendering uses these exact same
// linear spans: smoothing only the picture would leave the bodies off the floor.
// The legacy landscape ground keeps its original bar-shaped physics.
export class TouringGroundField extends GroundField {
  constructor(baseGroundY, options = {}) {
    super(baseGroundY, options);
    this.valleyRoute = options.valleyRoute ?? null;
  }

  valleyFeatures(left, right) { return this.valleyRoute?.features(left, right) ?? null; }

  heightAt(worldX) {
    if (this.valleyRoute) return this.valleyRoute.heightAt(worldX);
    const samples = this.slices;
    if (!samples.length) return this.baseGroundY;
    const half = this.sliceWidth / 2;
    for (let i = samples.length - 1; i >= 0; i--) {
      const a = samples[i], start = a.worldXStart + half;
      if (worldX < start) continue;
      const b = samples[i + 1];
      if (!b) return this.baseGroundY + a.offset;
      const u = (worldX - start) / (b.worldXStart - a.worldXStart);
      return this.baseGroundY + a.offset + (b.offset - a.offset) * u;
    }
    return this.baseGroundY + samples[0].offset;
  }

  /** Exact world-space polyline shared with output-resolution stage drawing. */
  supportPoints(left, right) {
    if (this.valleyRoute) return this.valleyRoute.supportPoints(left, right);
    const points = [{ x: left, y: this.heightAt(left) }];
    for (const slice of this.slices) {
      const x = slice.worldXStart + this.sliceWidth / 2;
      if (x > left && x < right) points.push({ x, y: this.baseGroundY + slice.offset });
    }
    points.push({ x: right, y: this.heightAt(right) });
    return points;
  }
}
