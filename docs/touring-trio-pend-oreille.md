# Pend Oreille River valley

The first route follows the west bank of Box Canyon Reservoir on the Pend
Oreille River in northeastern Washington. The performers travel south to
north, from the bank at 48.320° N below Cusick to 48.767° N above Ione. The
74,018 m distance follows the mapped shoreline, including its bends and bays.
The skyline faces west from a ridge on the opposite side of the valley at
48.57140° N, 117.18695° W, with an eye elevation of 1,463.7 m. The stage keeps
its fixed water-level side view while the backdrop scrolls through bearings
from that single point.

## Geographic sources

- The U.S. Geological Survey [3D Elevation Program](https://www.usgs.gov/3d-elevation-program/)
  supplies the public-domain bare-earth [1 arc-second elevation tile](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/historical/n49w118/USGS_1_n49w118_20240918.tif),
  `USGS_1_n49w118_20240918.tif`. The source elevations use NAVD 88 metres. The
  bake tool verifies the full GeoTIFF against the SHA-256 printed in the baked
  module.
- U.S. Geological Survey [National Hydrography Dataset](https://www.usgs.gov/national-hydrography/national-hydrography-dataset)
  area `141467468` supplies the river polygon. The shoreline section connects
  its westernmost intersections at the two route latitudes. The tool locates
  five named crossings where NHD tributary flowlines meet that polygon.
  [NHDPlus High Resolution](https://www.usgs.gov/national-hydrography/access-national-hydrography-products)
  supplies their drainage areas. The tool pins the source queries and bytes
  for all three inputs, including the older NHDPlus segment used for Ruby Creek.
- Widths are estimates from the Western Cordillera regional bankfull equation
  `widthFt = 9.40 × drainageAreaMi²^0.42` from
  [Castro and Jackson, 2001](https://doi.org/10.1111/j.1752-1688.2001.tb03636.x)
  as reproduced in the [NOAA technical report, Table 2](https://repository.library.noaa.gov/view/noaa/49944/noaa_49944_DS1.pdf).
  The crossings represent the mapped creek mouths. Their estimates express
  regional channel scale and can differ from reservoir-inundated widths.

| Mouth | Bank distance from start | Estimated bankfull width |
| --- | ---: | ---: |
| Calispell Creek | 2.75 km | 22.9 m |
| Tacoma Creek | 13.88 km | 16.2 m |
| Ruby Creek | 39.78 km | 12.1 m |
| Big Muddy Creek | 69.15 km | 11.5 m |
| Cedar Creek | 70.10 km | 9.5 m |

## From survey to side scroller

The bake turns uniform shoreline stations into bearings from the fixed
observer, smoothing small bank folds and adding 150 samples of context at both
ends. Along each bearing, terrain is sampled every 40 m to 56 km. The near crest
selects the highest apparent angle in the first 11 km past the far bank and
the distant crest uses the terrain beyond it. Angles include Earth curvature.
The renderer uses one angle domain for both layers, compresses the far layer's
relief, and gives it a slower pan. A tighter horizontal panorama window keeps
the track station registered to the trio's stage origin. The waterline and
physical stage keep their fixed side-view framing.

The sky, ridges, and stage draw glowing wireframe geometry directly onto the
output canvas. Stars span the stage behind the translucent geographic ridges and
water. The Dancing Ridge spans the width above the geographic skyline. Its
accordion folds hang from the moving crest and squeeze and swing with the music.
Reflections reuse the ridge paths under the shoreline. The palette angle comes
from Songprint's measured spectral tilt and curve, with cyan while the print is
unavailable. The procedural fallback uses the same mesh and palette. See [the wireframe decision](decisions/0002-songprint-wireframe.md).

The five foreground spurs come from prominence peaks in the elevation profile
sampled 700, 1,200 and 1,700 m inland of the route. This represents the relief
in the west-bank ridge feet. The runtime turns prominent rises into walkable
climbs and adds forest and local obstacles at side-scroller scale.

The route follows heard song time. Land distances are compressed to a stage
34,000 pixels long at the nominal 1,280-pixel width. Crossing centers shift
three quarters of the way toward equal spacing. The stage uses 100 pixels per
metre of estimated channel width at nominal size, capped by the space between
neighbors. The five geographic estimates total 72.2 m over 74.0 km of bank.
The rendered mouths are five times wider than in the original route and occupy
about 21.2% of the stage, with the same centers and relative widths. Calispell and
Tacoma use houseboats and the three smaller mouths use timber rafts.

## Rebuild

Install Pillow, NumPy, SciPy and Shapely 2 in a Python environment. From the repo
root, run `python tools/terrain/bake-pend-oreille.py`. The command fetches the
pinned source files into `.terrain-cache/pend-oreille` and generates
`src/world/terrain/pendOreilleValley.js`. A second run uses the verified cached
files. Use `--cache` to point at an existing dataset and `--out` to write a
comparison file. The app stages and imports the small JavaScript asset directly.

`node --test test/pendOreilleValley.test.mjs` checks the horizon and route
contracts. Render and motion checks cover the artistic fit separately.
