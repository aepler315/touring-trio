# Touring Trio Implementation Plan

> **For agentic workers:** Use the scoped parallel assignments in this plan.

**Goal:** Combine the best procedural art layers and original three performers
with the current Midio Pixel engine in a new private repository.

**Architecture:** Keep the current ES-module engine, governor, settings and
export. Add a default procedural touring scene that bypasses geographic asset
preparation and uses a fixed water-level camera with horizontal parallax.

**Tech Stack:** Browser Canvas 2D, native ES modules, Node 24, Playwright.

**Spec:** `docs/touring-trio-lineage.md`.

## Global constraints

- Preserve source licenses/attribution and leave both source repos untouched.
- Keep inherited geographic mode available when `touringScene=off`.
- Shared heard time owns travel, animation, replay and export.
- Retain modern resource admission, caches and automatic performance controls.
- Do not publish private source or private audio publicly.

## Review focus

- Seek backwards and repeated export frames retain cast/scene consistency.
- Resizing and export retain the fixed waterline and shared ground support.
- No default DEM payload requests, terrain profiles or terrain GPU owner.
- Low quality retains identity layers and all three performers.
- Restored modules link correctly and do not regress optional geographic mode.

## Task 1: Touring scene policy and app integration (root)

- [x] Write and run failing `test/touringScene.test.mjs`.
- [x] Add `TouringScene.js` with camera, mode and preparation policy.
- [x] Add visible registry setting and bypass default terrain preparation.
- [x] Rename the product and package; remove inherited custom domain.
- [x] Run settings tests, lint, module linking and site staging.

## Task 2: Restore selected artwork (visual_history)

- [x] Add focused failing art tests.
- [x] Restore ground, procedural ridge vocabulary, massif and crystal ridge.
- [x] Restore star art with output-resolution sky and bounded drawing work.
- [x] Preserve modern caches and verify focused tests.

## Task 3: Restore the original Trio (camera_reference)

- [x] Add focused failing actor tests.
- [x] Restore original actor/choreography dependency closure.
- [x] Integrate TrioPerformance into current Simulation and an isolated painter.
- [x] Connect fixed camera and common support, keeping geographic mode optional.
- [x] Verify actor behavior and module linking.

## Task 4: Evidence, review and new repo (engine_audit + root)

- [x] Add headless real-audio review harness and its contract tests.
- [x] Capture canonical ds182 at 8, 64, 180, 340 and 500 seconds.
- [x] Record requests, frame costs and graphics ownership honestly.
- [x] Review rendered images, run full tests, investigate failures and get a
  fresh whole-change review.
- [x] Commit, create private `aepler315/touring-trio`, push and verify remote.
