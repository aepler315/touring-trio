# Dancing Ridge, needles and snow (2026-11-16)

Supersedes the facet, spur and ridge-band descriptions in
[depth and water](touring-trio-depth-water.md), [real range](touring-trio-real-range.md)
and [the full-resolution ridge](touring-trio-full-resolution-ridge.md) where they differ.

## What was wrong on `main` (8c85691)

- **Shards.** Merge `293a041` brought back #4's per-station summit-to-floor facet
  loop, which PR #3 had removed. The long lit and shaded diagonal slashes came from that loop.
- **Needles.** Relief grows to 0.46 of the stage height inside a 32–40% pan window,
  so one- or two-station summits became screen-tall spires. Sierra Nevada's
  0.17-unit spike at station 1253 was the worst case.
- **Dancing Ridge invisible.** The ridge was clamped flat under the far crest. Its
  0.45–0.55h band sat under opaque foothills, it used L2's ±2px dance, and its
  color matched the foothills.
- **Ghost ribbons.** Translucent spur wedges at 42% read as pale curved streaks
  over snow and over the ridge.

## Now

- `paintedRelief` (TouringRangeBackdrop.js) derives the painted crest once per
  profile: a binomial smooth, a source-space flank cap of about 60° at full growth,
  then renormalization to 0..1. `units` remains the untouched scan.
- Snowpack: one opaque lit body from the crest down to a ragged line keyed to
  source stations, limited to roughly the upper 70% of relief. One compound shade
  path covers the flanks facing away from the sun. It uses a smoothed slope with a
  dead band, and its strength fades to zero at noon. Quality 6 sheds the shade.
- Spurs are not painted; their geometry stays for pan/depth evidence.
- Dancing Ridge (TouringDancingRidge.js): relief 0.36–0.535h; `TOURING_RIDGE_DANCE`
  (L2 phase and wavelength, waveAmp 9, bounceAmp 7, 0.16 Hz); stronger kick and
  sustain sharpening; a soft knee (tanh) compression replaces the flat clamp under a
  low far crest; a darker, cooler body; snow caps that ride the crest and dim at night.
- The deferred output ridge layer repaints the far snowpack inside its cut window.
  Without it, a rock-colored rim showed above the ridge crest.

## Range direction

Each song's range route used to flip a seeded coin for traversal direction. On a
reverse route the source window slid backwards, so the far range (and its
foothills, whose parallax scales the same travel) scrolled right while the trio
walked right and the ground scrolled left. `touringRangeRoute` now always runs
forward, from `lo` to `hi`. Span and start framing are drawn from the same random
sequence as before, so forward songs keep their exact framing; songs that were
reverse now traverse their window the other way.

## Snowfall

`src/render/TouringSnowfall.js` paints falling snow at output resolution inside the
foreground fit. Each flake is a pure function of heard time, song seed and travel,
so a cold seek or an export reproduces the same pixels. Nothing integrates over dt,
unlike `WeatherDirector`.

- The far layer has 560 small, slow flakes. It draws after the lake reflection and
  before the stage and cast, so the mirror never shows flakes.
- The near layer has 120 larger, faster flakes and stronger travel parallax. It
  draws after the cast, still under the cast transform with its offset undone.
- Each layer is one batched rect fill: no bitmap, canvas or readback. Quality 4
  and up halves the flakes, and the particle budget scales them. At night the color
  shifts toward blue-grey.

## Evidence

Production fixed-clock captures, using the same audio and seed as earlier reviews:
`.smoke/main-before` (main) and `.smoke/fix7` (this change), plus a 150 ms burst at
120.0–121.05 s. Touring tests and the full suite results are recorded in the PR.
