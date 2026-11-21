# Real Teton Range backdrop

The original Teton-only release described below is followed by
[song-selected real range variety](touring-trio-range-variety.md). The current
product retains one selected source and finite traversal per song.

Touring Trio now pans a real mountain skyline behind the performers. The trio,
physical foreground, support, camera and choreography retain the output-resolution
wireframe presentation. Midio Pixel remains separate and unchanged.

## Source and presentation

The source is the existing generated `src/world/terrain/ranges/tetons.js` asset:
Teton Range, Wyoming, USA. Its 1,455 skyline stations are spaced 30m apart across
43.62km. The source records Mapzen / AWS Terrain Tiles (Terrarium), a traced ridge
guide, WGS84 horizontal reference, source elevation units and source grid checksum
`410a076df6025bb165b14afa7983e962ddf46e681b82162041f01ec1bc83443c`.
The existing source asset and its provenance are unchanged. This is a baked
geographic skyline, not a photographic panorama or a new live DEM download.

`TouringRangeBackdrop.js` validates and normalizes the global angle span once.
Its 5,820-byte Float32 profile drives a direct Canvas painter inside the pixel
scenic pass. A fixed 38% window traverses the finite scan steadily over heard song
time. It clamps at both ends and never loops or re-fits each local window. Musical
energy does not deform the geographic crest. Interior spurs, coves, colors and relief
are artistic interpretation. Branching divides are anchored to measured crest
stations so they pan with the range; they do not claim surveyed depth. The previous synthetic spectrum massif is suppressed while the
real range is present. Stars and the musical sky remain background atmosphere.

The range appears in the **Backdrop details** disclosure, including the source
credit and the artistic interpretation. It does not introduce a landscape title
card over the performers. The recorded frames keep their musical title/choreography.

## Loading, ownership and failure

Song preparation dynamically imports only the 46,574-byte baked skyline module.
It retains the completed profile on the timeline for seeks, replay, analysis
updates and export. The envelope is marked `allLoaded` so offline export uses
the same preparation contract as other completed song scenery.

Failed, invalid or denied loading retains procedural scenery and no Teton credit.
If the live preparation deadline expires, that timeline commits the procedural
fallback: a late module cannot change its later seeks or export. Reloading the page can
retry a failed module download. Export-first preparation waits for the source to resolve.

The real backdrop bypasses procedural mountain strip prewarming and baking.
It allocates no offscreen panorama, DEM grid or terrain GPU scene. Geometry is
bounded to 513 crest/shore points per contour and a small source-anchored set
of branching spurs. Reduced quality omits one foothill layer. The separate
Dancing Ridge uses 161 samples and no baked strip. Reflections run before the
output-resolution bodies using eight self-blits (four at reduced quality),
without an extra canvas. See [the depth and visibility review](touring-trio-depth-water.md).
The inherited geographic comparison and procedural fallback keep their own paths.

## Verification evidence

- `.smoke/real-range-final`: actual production fixed-clock export, private Dual
  Summits audio, five checkpoints at 8/64/180/340/500s, 1280x720, Classic+.
  Real source identity observed on every frame; exactly the Teton skyline payload,
  no other terrain payloads, no procedural strip sets, no terrain GL draws or
  readbacks. Counted Canvas operations 1,522–1,878; peak accounted graphics
  residency 15.82 MiB. Repeated cold-seek pixels and state match.
- `.smoke/real-range-1080`: 1920x1080, Classic backdrop, quality 6, checkpoints
  64/340s. Full-resolution wireframe actors over coarse pixel scenery; repeated
  seek pixels/state match, no terrain GL work or strip sets. Peak accounted
  graphics residency 33.40 MiB; 1,317/1,375 counted Canvas operations. The isolated
  performer PNGs are byte-identical to the preceding wireframe release at both
  1080p checkpoints, confirming the cast presentation is unchanged.
- `.smoke/real-range-fallback`: real, blocked and 6.5s-delayed source requests in
  isolated Chromium. Verify correct range credit, trio rendering, no error banner
  and working production export. A late source leaves the committed fallback
  intact, including export after the source finishes.
- Unit/integration coverage includes bounded validation, finite pan endpoints,
  global relief, no strip allocation, source persistence on seek and the actual
  production export readiness guard. The initial render exposed the missing
  readiness flag; it was corrected before final captures.

These are operation counts and accounted graphics allocations under Chromium 156
with SwiftShader, not physical-device FPS or total browser memory measurements.

## Natural alpine presentation

Touring's scenery now has its own bounded blue day/night sky and lake colors,
neutral rock, bright snow and sparse soft clouds (`TouringAtmosphere.js`). Song
profiles, performer hues, choreography and the output-resolution wireframe stage
are unchanged. Night remains deliberately readable; this is cinematic pixel
art, not a photometric simulation or a photographic mountain panorama.

The Touring path no longer compounds those colors with the inherited full-frame
film/space grade or foreground darkening veil. Decorative sky ridges, planets,
constellations and fog are quieter; the performers' voyage and atlas remain.
The procedural distant shore and mirage no longer compete with a loaded real
skyline. Denied or unavailable source loading retains the procedural fallback.

Rock faces and broken snow patches follow source stations, with continuously
varying directional light. Snow and surface aspect are artwork, not additional
measured terrain data. Low quality omits facets rather than bridging neighboring
summits with enlarged snow bands. The shared sliced-water pass mirrors the
completed scenery, including these materials and the Dancing Ridge, without a
panorama buffer, readback or terrain GPU allocation. This supersedes the earlier
standalone inverted mountain repaint, keeping one reflection pass.
The geographic comparison retains its separate presentation and grading.

### Natural-alpine verification

- `.smoke/natural-alpine-reviewed`: production fixed-clock export at
  8/64/180/340/500s, 1280x720, Classic+, quality 0. Every checkpoint retains the
  Teton source and all performers, with zero terrain GL draws/readbacks, no strip
  sets and no additional terrain payloads. Cold-seek pixels and state repeat.
- `.smoke/natural-alpine-1080-reviewed`: 1920x1080, Classic, quality 6, at
  64/340s. The cast stays output-resolution while small scenic facets shed.
  Both cold-seek checks pass.
- Matched against `.smoke/natural-alpine-before-chrome` using the same audio,
  browser (Chrome 157.0.8103.52), seed, quality, dimensions and grid:

  | Heard time | Before Canvas operations | After |
  |---|---:|---:|
  | 8s | 1,522 | 930 |
  | 64s | 1,775 | 1,185 |
  | 340s | 1,878 | 1,297 |

  Peak accounted graphics residency stays 15.82 MiB at 720p and 33.40 MiB at
  1080p. Isolated performer PNGs are byte-identical at all three matched 720p
  checkpoints. These are operation/allocation results under SwiftShader, not
  live FPS, hardware GPU timing or total browser memory.
- `.smoke/natural-alpine-compatibility`: the inherited geographic comparison
  has identical before/after pixels at 8/64s. Denying the skyline module still
  produces a procedural trio scene through production export at both times.
  Late-load deadline behavior retains the existing unit coverage; it was not
  separately rerun in this correction's browser probe.
- 53 focused Touring tests and the separate 26-case ridgeview suite pass;
  ESLint, the 491-module graph and production staging pass. New tests cover
  readable physical palettes, grade bypass, presentation opacity, material
  shedding, reflection/state ownership and continuous noon lighting.
- The final full application suite passes: 5,773 cases, 5,753 passed, 20
  skipped, zero failures (`.smoke/natural-alpine-full-tests-final.log`).
  The host ran Node 25.9.0; the repository's pinned Node 24 was not separately
  exercised in this local correction.
- Independent code review found a noon lighting discontinuity, fixed before
  the reviewed captures. Re-review passed all 53 focused tests and found no
  remaining P1/P2. Image inspection is author self-review, not user artistic
  approval. Consecutive-motion/audio review and physical JOYING performance
  remain unmeasured.


## Songprint picks the range, framing and light

The backdrop draws from six baked real ranges (`TouringRangeCatalog.js`). The
range and its pan route used to be picked with a hash of the song's identity
seed, and that seed hashes the analysed timeline. A live take, a demo or a
remaster got an unrelated range and route: same-song recordings shared a range
only 16% of the time, which is chance for six.

They are now read off the song's **Songprint**, the hash-free fingerprint from
the standalone Songprint project (`src/audio/songprint/`, ported unchanged). Its
rule is that nothing is hashed or seeded: every output is a continuous function
of the samples. Shape comes from the composition, colour from the recording.

- **Measured** over the whole decoded recording, in a worker
  (`songprintWorker.js`), while the analysis runs. It costs about 0.2 s per
  minute of audio. Because it covers the whole file from the start, an
  opening's provisional look already has the song's final backdrop, and the
  whole-song hand-off does not change it. It is stored in the analysis bundle
  (`BUNDLE_VERSION` 6), Float32-exact, so a cached song selects exactly what a
  fresh one does.
- **Range** comes from the outline's *focus*: how firmly the harmony sits on
  its tonal centre (the outline's first harmonic plus key strength). The
  outline's three-fold cosine balance splits each pair. Ranges are ordered by
  the measured ruggedness of their painted crest:
  - Alaska and Olympic: broad massifs, for firm harmony;
  - Sierra Nevada and North Cascades: in between;
  - Sawtooth and Tetons: jagged, for harmony that wanders.

  The cuts are the library's focus tertiles and its even-balance median.
- **Route** (window width, start and end) comes from harmonic motion and the
  outline's sine and cosine balance through a smooth, monotone squash. It is
  continuous, so a near-identical recording gets a near-identical framing. It
  keeps the forward-only rule.
- **Light** comes from the recording's tone, Songprint's colour half. A dark,
  bass-heavy take warms the sky, rock and water slightly; a bright one cools
  them. A scooped take leans rose, a mid-forward one green. Tone is
  standardised by the library's own centre and spread (`TONE_LIBRARY`), so a
  typical recording lands near the smallest visible step (0.02 in OKLab). The
  warm/cool axis is capped at 0.03 and the whole cast at 0.038, and snow takes
  half of it. It stays inside the natural alpine palette.
- **Fallback:** silence, a failed worker, or a live start whose print is still
  measuring after `PRINT_WAIT_MS` (2 s) uses the old seeded pick. An export
  always waits for the print.
- The credit under **Backdrop details** says the range, framing and light were
  read from the song's Songprint.

Measured over 181 library recordings (four artists; 51 songs with more than one
recording) through the shipped code:

| | before (hashed seed) | after (Songprint) |
|---|---:|---:|
| same-song recordings sharing a range | 15.6% | 67.8% |
| different songs sharing a range | 16.5% | 16.6% |
| route distance, same vs different song (AUC) | 0.55 | 0.94 |
| route distance median, same / different song | 0.63 / 0.69 | 0.18 / 0.65 |

The "before" column models the old pick with one seed per recording, which is
what `identitySeed` gives. The six app captures below used the app's real seeds.
Refitting the cuts on five held-out partitions of the songs gives 68–74%
same-song range agreement (mean 71%), so fitting the cuts did not overfit. The
grid scheme itself was still chosen on this library: it scored 70% in-sample,
the best of twelve tried.

Six real recordings, loaded through the app in headless Chrome:
- *Sail Away To Avalon* studio and semi-acoustic: both Sierra Nevada (old pick:
  Tetons and Sawtooth).
- *Blackest Eyes* studio and demo: both Olympic (old pick: Olympic and Alaska).
- *Kayla* studio and live: Sierra Nevada and North Cascades.

With the cast on and off (about 150 ms apart), the mean sky colour moves:
- *Sail Away* studio: from (101,143,176) to (116,142,164), warmer;
- *Kayla* studio: from (93,139,174) to (65,140,189), cooler.

- **Re-encodes:** 24 re-encodes of three tracks (MP3 320k/128k, AAC, Opus,
  resampled, gain and mono FLAC) all keep their range. Route drift is at most
  0.013 and cast drift at most 0.006, below the visible step.
- **Light cast:** median 0.019, maximum 0.038. Same-song recordings differ by a
  median 0.016, different songs by 0.025.
- **Limit:** a pick out of six is still a choice. A song whose focus sits near
  a cut can land either side of it. *Kayla* studio and live, for example, get
  Sierra Nevada and North Cascades. The route and light have no such edge.

`test/songprintBackdrop.test.mjs` checks these properties on synthesised songs
with exact ground truth:
- the same recording gives a byte-identical print;
- volume, sample rate and lead-in do not move the range, route or light;
- another instrument tone keeps the range and flips the light;
- transposition keeps the range;
- different harmony changes it.

It also covers the bundle round trip, the fallbacks and the worker client.

## PR validation

The clean full Node run passed: 5,766 cases, 5,746 passed, 20 skipped and zero
failures (`.smoke/real-range-full-tests-final.log`). The 141 focused release checks,
ESLint, 490-module graph and production staging also passed. Independent review
found no remaining P1/P2 after the export-readiness fix.

Opening the PR exposed an inherited Range v2 capture setup that had not selected
`touringScene=0`. Its evaluation entry URL now explicitly selects the geographic
comparison; this does not change product defaults. The subsequent 51 capture/review
tests and a real production Range v2 capture passed (`.smoke/real-range-ci-capture`).
GitHub Actions artifact uploads hit the account's storage quota; existing artifacts
were not modified. The PR retains this external CI limitation in its checks.
