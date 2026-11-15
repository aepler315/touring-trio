# Tap HUD track navigation

**Goal:** Add accessible Previous/Pause/Next controls to the existing tap-to-wake
HUD, with working track navigation for the local library and selected Plex list.

Previous restarts after three seconds; near the beginning it follows committed
local shuffle history or the preceding Plex result. With no preceding recording,
it restarts the current song. Next respects the local shuffle/order setting or
the Plex queue captured at selection; unavailable Next is disabled. Keep dropped
multi-file stems as one song. Retain only IDs/metadata, never a decoded-audio
history. Guard capture/preparation and duplicate clicks; stale/failed loads
cannot commit track identity. Existing HUD fade/tap behavior remains.

- [x] Extend bounded local sequence history and Plex displayed-result context,
  with meaningful failing-then-passing queue/history checks.
- [x] Add the 44px Previous/Pause/Next touch group and source-aware main wiring,
  including busy/failure handling and successful-selection commits.
- [x] Verify actual tap UI, next/previous/restart, source isolation, busy/error
  states and narrow layout in an isolated browser; run relevant/full tests,
  lint, staging and module graph, obtain review, commit and update PR #3.

The screenshot's suggestive silhouette is an accidental overlap of abstract
curves and terrain occlusion. No anatomy glyph is authored; the exact recipe
cannot be determined from the crop. The user's question does not authorize an
art-repertoire redesign, so no drawing, scenery or performer changes are made.
