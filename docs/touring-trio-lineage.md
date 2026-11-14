# Touring Trio: source comparison and implementation

## Selection

Touring Trio combines separately developed procedural artwork with the current
Midio Pixel engine. It is a composed music landscape, not a geographic terrain
reconstruction. The default scene loads no elevation profiles or terrain packages.

Sources cloned on 2026-11-14:

- `aepler315/Midio-5`, head `9ee777f`: full history inspected for procedural art.
- `aepler315/midio-pixel`, head `34b3078`: engine and export foundation.
- Local Dual Summits authoring, `4937888`: framing reference only.

Midio-5 `6b8130efbc0bb99329196698bb796b004b1ac426` is the last
first-parent revision before any elevation scanner code. `18f6a05` introduces the
scanner; `e4e18cf` introduces DEM playback. These are distinct boundaries: a tool
appearing in the tree does not itself mean its data was used by the renderer.

## Layer choices

These are code/history-based selections. They identify the strongest candidates
for combination; they do not claim that every historical revision received a
matched artistic audition during this task.

| Layer | Selected lineage | What it contributes |
| --- | --- | --- |
| Ground | `2dad2c8`, through `6b8130e` | Continuous EQ-shaped ground, soil/strata/roots/ore, light-facing relief and contact footing; no vertical slice seams. |
| Ridges above ground and below the Dancing Ridge | `70729ae`, `6d849db` | Layer-specific musical travel, sharpened distant horns, varied nearer plateau silhouettes, gullies and landmarks. |
| Dancing Ridge | `6b8130e` | The actual moving L2 silhouette and its crest/volume, with ordered heard-kick timing and aligned overlays. The separate horizon EQ is not a substitute. |
| Spectrum massif | `86c0782`, `94038f3`, `63ab594` | Huge slow EQ landform, 4.5-second attack/9-second release, fine jaggedness and elliptical atmospheric veil. |
| Crystal space ridge | `1d29585`, through `6b8130e` | Orbital nodes/polyline and wireframe form, depth breathing, diffuse occlusion and musical kick. Retained separately from the spectrum massif. |
| Star art canvas | `239e610`, `89d0fb8`, `d5e1621` | Voyager/constellation distribution, dense one-pixel stars and independent performance rights for the weaver. |
| Three performers | Midio Pixel `1ed4783` (`3213006^`) | Last full TrioPerformance before removal, including role-driven original actor motion and drawing. |

The modern geographic path had stopped drawing the ground, returned before the
alpine spectrum massif, used an aurora instead of the crystal ridge and removed
Trio. Re-enabling named switches alone would therefore not restore the artwork.

## Engine choice and efficiency

Use current `34b3078` as the chassis rather than resetting the app to an old art
snapshot. It includes the earlier performance work and the current settings,
browser export and camera corrections. Restore visible art selectively.

Directly relevant retained improvements include:

- `5f3302b`: device-scale ridge surfaces and batched star painting.
- `07e2f01`: memoized ridge history rather than repeated reconstruction.
- `a5fbb0c`: deferred reel JPEG work, indexed analysis eviction and chunked base64.
- `63506cf`: adaptive CPU headroom.
- `328a167`: readback scratch isolation and bounds.
- `191b9a3`: one output sky and one blur per frame; bounded GL error work.
- Shared graphics admission, bounded strip caches, the heard clock and seek/export
  reconstruction remain part of the current engine.

Terrain-specific optimizations (GPU buffer growth, water masks, crest read guards,
cloud-density cache) stay available in the optional geographic mode. Their
presence does not establish a benefit for the default procedural scene.

The largest default-scene saving is architectural: no terrain preparation, no
terrain GPU context, no DEM meshes or forests, and no terrain mirror/depth/probe
passes. The performers use the original vector/canvas path instead of restoring
the later multi-pass geographic cast-lighting system.

## Water-level side scroller

Dual Summits fixes its eye at `[-5500, 2220.4, 13000]` over a lake whose
base is 2050 metres. It is an open-water composition with an eye about 170.4 m
above that particular lake, not literally a zero-height or scrolling camera.
Its changing aim and 18 → 32 → 40 degree lens are authored separately.

Touring Trio adopts the open-water feeling, not those geographic coordinates:
the 2D eye remains on the water, the horizon is fixed at 56% of stage height,
the support strip is at 91.5%, and the camera has no vertical beat bob, roll or
automatic zoom. Heard song time moves the world horizontally. Each ridge uses
its own depth ratio; cast, ground and scenery share one travel origin. The ground
is retained as a narrow stage for the three performers.

## Alternatives considered

1. **Entire old snapshot:** easiest historical fidelity, but discards later
   resource, analysis, settings and export fixes.
2. **Current DEM scene with cosmetic overlays:** retains geography but cannot
   recover the requested pre-elevation composition or its low rendering cost.
3. **Current engine plus selected procedural artwork:** selected implementation;
   restores the requested layers while retaining modern engine improvements.

The user authorized determining the approach and applying it, and confirmed
that the three performers belong in the result. Routine implementation proceeds
under that scope. Artistic peak selections and numeric 2D framing are engineering
judgment, not a claim of separate user approval.

## Verification

Use `npm test`, `npm run lint`, `npm run check:modules`, `npm run stage:site`
and `npm run review:touring -- --help`. Captures and measurement results belong
under `.smoke/`, not tracked Git history. Report actual song/times and rendering
environment. Fixed-clock render duration is not delivered live FPS or device
performance. Physical JOYING validation remains a separate hardware check.
