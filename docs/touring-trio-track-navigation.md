# Tap controls and track navigation

Previous and Next sit beside Pause in the existing tap-to-wake HUD. Each
transport button has a 44 × 44 CSS-pixel target and a screen-reader label.
The group stays together when the HUD wraps on a narrow screen. The first tap
on a sleeping stage reveals the HUD without changing the track or seeking.

Previous restarts the current recording after three seconds. Near its start,
Previous follows successful local-library history or the preceding track in
the selected Plex list. Without a preceding track it restarts. Local Next
respects shuffle/order and replays forward history after going back. Plex Next
follows the displayed list captured when the track was selected; its last track
has no Next. A standalone recording supports restart, with Next disabled.
Dropped multi-file stems remain one song.

Local history retains at most 64 track IDs. A Plex selection captures at most
500 permitted, deduplicated track identities from the displayed list. Browsing
another list cannot replace a playing queue. Preparation, capture/export and a
pending navigation disable both buttons. Successful current selections commit
track identity; failed or superseded selections do not. A Plex navigation error
also appears outside its closed picker. Existing selection cancellation and
audio-loading paths are reused.

## Verification, 2026-11-15

Node 24.22.2 on Windows; isolated headless muted Chromium 156.0.8078.4. Checks:

- `npm test`: **5,941 total; 5,921 passed, 20 skipped, zero failed**.
  Log: `.smoke/track-navigation-full-tests.log`. The unchanged shot-planner
  timing gate passed (fresh minimum 47.6 ms); no threshold was changed.
- The focused production-wiring, sequence, continuous-playback, HUD and Plex
  queue suite passed **43** tests. Broader Plex client/source/panel checks
  passed **40**. History tests covered repeated IDs, removed tracks, shuffle,
  ordering, bounded retention and failed-selection behavior.
- Separate ridgeview suite: **26 passed**. ESLint, the **500-module** graph,
  production staging and `git diff --check` passed.
- Browser review: **17 checks passed** across desktop 1280 × 720, phone
  390 × 844 and a local-library desktop context, with no uncaught page errors.
  Plex A → B → restart B → A → B verified exact identities, one request while
  busy, last-track disabling, HUD fade/tap and 44-pixel targets without overflow.
  The real folder-input/FileList import and LibraryPanel row selection then
  verified local A → Next B → Previous A → forward-history Next B, preserving
  library identity and making zero Plex requests.

Browser reproduction, with a new output directory:

```sh
node tools/track-navigation-review.mjs --out .smoke/NEW_NAVIGATION --browser CHROMIUM_PATH
```

Final report, gallery and screenshots are in
`.smoke/track-navigation-live-final/`. Runtime snapshot digest:
`027cc49e28a0b9193363931913058f1b1b17ef1fdfe723fb63b20480b7dc6fb9`.
The tool generates original 12-second WAVs and mocks public-shaped Plex
endpoints. External requests are blocked; optional lyrics requests were denied.
It exercises live playback, rather than an export clock. Source stayed frozen
through capture. Root and a fresh independent reviewer inspected the desktop,
phone and local screenshots; the independent review found no blocking issue.
These are technical checks, not owner approval of the scenery or drawings.

The first probe (`.smoke/track-navigation-live-v1`) failed because it expected
the HUD to fade while paused. Existing playback intentionally holds it open
then. The corrected probe checks fading while playing; no production behavior
or verification threshold was changed to make it pass. The intermediate v2
desktop/phone probe passed; the final report adds the actual local-library case.

## Scope and limits

No renderer, drawing repertoire, body, support curve or geography changed in
this revision. The screenshot's suggestive silhouette resembles anatomy, but
the catalog contains mathematical curves and conventional symbols, without an
authored anatomy glyph. Overlap and mountain occlusion can create that reading;
the exact recipe cannot be recovered from the crop alone.

Navigation adds event-time queue/history work and no decoded-audio cache,
canvas or graphics allocation. Rendering benchmarks, GPU timings and physical
JOYING/touch-device tests were **not run** for these UI changes. The browser
phone viewport is layout evidence, not physical-device performance evidence.
Authenticated Plex, browser download-failure recovery and persistent directory
permission/regrant were **not browser-tested**; a production-body Node test
verifies the Plex failure banner and unchanged selected identity.

Midio Pixel remains separate and unchanged. This work updates PR #3; it does
not merge or deploy it.
