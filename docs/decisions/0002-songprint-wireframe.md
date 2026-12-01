# Songprint wireframe stage

Accepted 2026-12-01.

The Pend Oreille pilot framed its two surveyed skylines low in the scene, with a
full-width Dancing Ridge near the top. Pixel grids also limited backdrop detail
while the performers already used the output canvas. Touring Trio now draws the
scene in one Canvas 2D wireframe pass at the live or export resolution.

The horizontal window narrows from about 23% to 20% of the baked panorama at the
nominal 16:9 stage and cast anchor. Both measured skylines keep their own
samples and share an angle domain. The far layer gets shallower relief, finer
lines and a slower pan. The Dancing Ridge uses a shorter, tapered mesh above
the geographic crest. Heard time still drives travel, water and ridge motion.
The foreground uses the existing support curve, creek openings and boat decks.

Songprint's recording tone, expressed as tilt and curve against the existing
library calibration, supplies one base hue for the scene. The palette stays
readable through differences in line weight, brightness and small hue offsets.
Late live analysis can update the hue, including on procedural scenery. Each
fixed-clock export uses the print available when that export starts.

The output pass uses layered strokes for the glow and reflects transformed
geometry. A pixel post-process would retain the old raster steps and require a
separate scene surface. Direct paths also keep the scenery available when
geographic data is missing. The old raster and geographic comparison paths
remain as engineering references.
