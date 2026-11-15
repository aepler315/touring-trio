# Music search and Soulseek

**Find a song** is available on the title screen. Search free music immediately,
or choose **Soulseek**, enter your username and password, and select **Connect
Soulseek**. Choose a result's **Play** button to download and play it through the
same audio analysis and trio performance as a dropped recording.

Free results combine the demo catalog and Internet Archive open audio. Only
choose recordings you have permission to use. A Soulseek account is required
for network search; free search does not imply a Soulseek connection.

## Local app

Use Node 24, then run `npm ci` and `npm start`. Open
[the local app](http://127.0.0.1:8080). The Node server provides the same-origin
`/api/soulseek/*` bridge. A plain static preview has no local search bridge.

Direct account login needs no Docker. For an existing local slskd daemon, use
**Soulseek → Local bridge settings**, choose **Local slskd**, and enter its
loopback URL and optional operator API key. The bundled daemon can be started
with `npm run slskd`. The app confirms the selected daemon is reachable and
logged in; an unavailable or unsigned-in explicit source produces an actionable
error rather than silently returning free results.

If the operator set `MIDIO_BRIDGE_TOKEN`, enter it in **Local bridge settings**.
Daemon keys, bridge tokens and passwords are never saved to browser storage.
`SLSK_USER` / `SLSK_PASS` or `SLSKD_URL` / `SLSKD_API_KEY` can also be supplied as
process environment variables. Docker Compose reads its `.env`; `npm start`
does not automatically load a `.env` file.

The local server remains loopback-only unless an operator explicitly configures
its existing protected LAN mode. Loopback URLs, host/origin checks and download
path restrictions remain in force.

## Hosted app

The static Render site uses the HTTPS API origin in `src/config/soulseek.json`.
The deployed bridge runs `npm run start:soulseek` in a separate Node web service.
The public configuration contains no credentials. `SOULSEEK_ALLOWED_ORIGINS`
allowlists the frontend origin; `PUBLIC_ORIGIN` can add the service's own origin.
`SOULSEEK_TRUST_PROXY=1` uses the Render proxy's client address for admission limits.

Each browser gets an opaque token held only in memory. Its worker owns separate
account credentials, search IDs, results and peer connections. Closing the page,
idle expiry or a service restart ends the session; reconnect in the app when
asked. The hosted bridge never inherits an operator's Soulseek account or local
daemon configuration. It supports free music and direct login; local slskd
settings remain in the local app.

Hosted downloads are limited to 64 MiB, with one active transfer at a time. Only
canonical catalog records and results returned to that session can be downloaded.
The upstream readers enforce the hosted bound before buffering. Local transfers
retain the existing 256 MiB limit. Sessions and temporary downloads are cleaned
up; there is no persistent account database or recording library on the bridge.

Render's free service can take about a minute to wake after idle; the client
allows a longer initial connection window and offers retry. See
[Render's free service behavior](https://render.com/docs/free#spinning-down-on-idle).
Hosted Soulseek uses outbound peer connections. Some peers require an incoming
connection and may be unreachable from the hosted bridge; the local app supports
normal incoming peer connectivity when its network permits it.

## API

Local routes preserve their existing protection. Hosted routes first require
`POST /api/soulseek/session` with an allowed Origin; the returned token is sent
as `Authorization: Bearer …` on subsequent requests. `DELETE` on that session
route releases it. The token is not an account password and is not persisted.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/healthz` | Hosted process health |
| GET | `/api/soulseek/status` | Selected source's actual readiness |
| POST / DELETE | `/api/soulseek/config` | Connect or clear this account |
| POST | `/api/soulseek/search` | Start a query |
| GET | `/api/soulseek/search/:id` | Poll this session's results |
| POST | `/api/soulseek/download` | Load an authorized result |
| GET | `/api/soulseek/demo` | Demo catalog |

## Validation

Focused tests cover daemon readiness, direct login lifecycle, raw passwords,
secret storage, session isolation, CORS, download provenance and limits, retries,
polling completion, stale downloads, browser navigation and local server access.
`tools/soulseek-smoke.mjs` checks the actual browser search → Play handoff with
permitted SoundHelix demo audio. Captures and private test data stay in `.smoke/`.

A successful real Soulseek-account login and peer transfer require the user's
account in the UI; no credentials are stored in this repository or test fixtures.


### Repair evidence

The local browser completed six checks with real permitted SoundHelix audio:
13 search results, account form access, a real download, normal performance
startup and advancing audio, with no browser errors or stored account secrets.
Mobile search, account form and the original file picker remain reachable.
Captures: `.smoke/soulseek-local-browser`; independent review found no remaining
P1/P2 after the capacity, streaming limit, navigation and direct-adapter fixes.
Lint, the 492-module graph and production staging passed.

Full Node run: 5,831 cases, 5,810 passed, 20 skipped, one failure in the existing
50ms geographic shot-planning timing assertion. This unrelated planner/test is
byte-identical to the parent checkout and the same threshold sensitivity is
already recorded in `touring-trio-validation.md`. This run measured55.3ms fresh;
an isolated retry measured51.1ms; a control on the original checkout measured
49.5ms and passed. No threshold or planner code was changed. All Soulseek-specific
checks passed; the optional geographic planner is not used by music search.
