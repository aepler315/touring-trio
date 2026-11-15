# Real range backdrop implementation plan

> Execute inline with the executing-plans skill. Keep the trio-first contract.

**Goal:** Pan a real Teton Range skyline as pixel art behind the unchanged
output-resolution wireframe trio and physical foreground.

**Design:** Load only the existing 46KB baked Teton skyline module during song
preparation. Preserve its source metadata and global angle scale. Traverse a
finite window steadily over heard song time, with no looping, camera orbit,
musical shape deformation or per-window relief fitting. A small direct Canvas
painter runs inside the existing pixel scenic pass, avoiding large terrain strip
bitmaps and GPU terrain preparation. The current procedural scenery is the safe
fallback when preparation fails or times out. Freeze the selected backdrop with
the timeline so seeks, replay, analysis updates and exports keep the same source.

**Constraints:** Keep all physical bodies and support in the existing output
foreground pass. Keep performer scale, camera, water level and choreography.
No edits to Midio Pixel. The range credit is a details disclosure, not a title
card that competes with the trio. Artistic shading must not claim measured faces.

- [x] Add failing tests for real source identity/validation, heard-time window
  travel, global relief, endpoint clamping and malformed/denied asset fallback.
- [x] Implement the bounded profile loader and pixel backdrop painter; thread
  prepared backdrop through main → Simulation → BiomeManager, preserving reloads.
- [x] Bypass unused procedural strip allocation only while the real backdrop is
  present; retain the existing procedural failure path and geographic comparison.
- [x] Add honest source details without painting another on-screen landscape
  caption. Extend review evidence to distinguish skyline data from DEM packages.
- [ ] Inspect real-audio captures, seek/replay/export at coarse detail and 1080p,
  independently review, run checks, and open a PR for review.

The user requested a PR before integration. Publish the feature branch and PR;
leave Render following main until this change is integrated.
