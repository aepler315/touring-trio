import { hashSeed, mulberry32 } from '../utils/math.js';

// Metadata is eager; each small, already-baked profile remains behind its own
// import. Source-grid pins and names are chosen before any data is loaded.
export const TOURING_RANGES = Object.freeze([
  { id: 'tetons', name: 'Teton Range', region: 'Wyoming, USA',
    sourceChecksum: '410a076df6025bb165b14afa7983e962ddf46e681b82162041f01ec1bc83443c',
    moduleBytes: 46574, stations: 1455, load: () => import('./terrain/ranges/tetons.js') },
  { id: 'north-cascades', name: 'North Cascades', region: 'Washington, USA',
    sourceChecksum: '27c8130eaa79bae85706f8c416eb12634682a000c68f3b2a64e7df97be0196e0',
    moduleBytes: 46563, stations: 1449, load: () => import('./terrain/ranges/north-cascades.js') },
  { id: 'sawtooth', name: 'Sawtooth Range', region: 'Idaho, USA',
    sourceChecksum: '9b444bf84eaf61c35a9d75906e4c2be24faed76765c2bbc710210dee4383ee2f',
    moduleBytes: 51742, stations: 1629, load: () => import('./terrain/ranges/sawtooth.js') },
  { id: 'sierra-whitney', name: 'Sierra Nevada', region: 'California, USA',
    sourceChecksum: 'aba327c8a8f7bb3b6e9b8c9a01f2cdc0f71e0db7f6d30bfdcbcb11925e93296c',
    moduleBytes: 68716, stations: 2187, load: () => import('./terrain/ranges/sierra-whitney.js') },
  { id: 'alaska-range', name: 'Alaska Range', region: 'Alaska, USA',
    sourceChecksum: '7580d2eae64da2fe458b82cddce967a736ef58844be31ea405793e473ba4114c',
    moduleBytes: 70932, stations: 2189, load: () => import('./terrain/ranges/alaska-range.js') },
  { id: 'olympic-mountains', name: 'Olympic Mountains', region: 'Washington, USA',
    sourceChecksum: 'c6909ee55e162ec3a1e98f47bc17859730a92e9b63b34f1087bfac19059db518',
    moduleBytes: 67319, stations: 2155, load: () => import('./terrain/ranges/olympic-mountains.js') },
].map(item => Object.freeze({ ...item, source: 'AWS Terrain Tiles (terrarium)' })));

export function selectTouringRange(seed = 0) {
  const rand = mulberry32(hashSeed(`touring-range-choice:v1:${seed >>> 0}`));
  return TOURING_RANGES[Math.floor(rand() * TOURING_RANGES.length)];
}

export function touringRangeRoute(seed = 0) {
  const rand = mulberry32(hashSeed(`touring-range-route:v1:${seed >>> 0}`));
  const spanFrac = .32 + .08 * rand();
  const lo = .15 * rand(), hi = .85 + .15 * rand();
  // Always forward: the trio walks right and the near ground scrolls left, so
  // the far range must drift left too. A reverse pan moved the mountains
  // against the walk. Songs vary by range, window and start framing instead.
  return Object.freeze({ spanFrac, fromFrac: lo, toFrac: hi, direction: 'forward' });
}

// ---------------------------------------------------------------------------
// Songprint-driven choice (src/audio/songprint/backdropPrint.js).
//
// The seeded choice above hashes the song's identity, so another recording of
// the same song (live, demo, remaster) lands on an unrelated range and route.
// Here the choice is read off the song's Songprint outline instead: no hash,
// no random number, a fixed rule for every song.
//
// The range follows the harmony's FOCUS, ordered by how rugged each range's
// painted crest is (mean |slope| per station: Alaska 2.7, Olympic 3.1, Sierra
// 4.4, North Cascades 7.4, Sawtooth 10.0, Tetons 10.6 per thousand). A song
// that sits firmly on its tonal centre gets a broad massif; harmony that
// wanders gets jagged peaks. The outline's three-fold cosine balance (EVEN)
// splits each pair. The cuts are the library's focus tertiles and even median,
// so the six ranges are reached about equally often.
//
// A pick out of six is still a choice, and a song near a cut can land either
// side of it. Measured on the 51 songs with more than one recording: 68% of
// same-song pairs share a range (different songs 17%, chance 17%; the old
// hashed pick 16%); with the cuts refit on held-out folds of songs, 68-74%.
// The route is continuous, so it has no such edge.
export const RUGGED_ORDER = Object.freeze(['alaska-range', 'olympic-mountains', 'sierra-whitney',
  'north-cascades', 'sawtooth', 'tetons']);
export const PRINT_CUTS = Object.freeze({ focus: Object.freeze([-0.20, 0.44]), even: 0.02 });

export function selectTouringRangeForPrint(print) {
  const focus = print.focus < PRINT_CUTS.focus[0] ? 2 : print.focus < PRINT_CUTS.focus[1] ? 1 : 0;
  const id = RUGGED_ORDER[2 * focus + (print.even >= PRINT_CUTS.even ? 1 : 0)];
  return TOURING_RANGES.find(range => range.id === id);
}

// Standardised trait -> 0..1, smooth and monotone; the library spans most of it.
const unit = z => .5 + .5 * Math.tanh((Number.isFinite(z) ? z : 0) / 1.2);

/** The pan route, continuous in the print: a near-identical recording gets a
 *  near-identical framing. Same bounds and forward-only rule as the seeded route. */
export function touringRangeRouteForPrint(print) {
  return Object.freeze({
    spanFrac: .32 + .08 * unit(print.motion),
    fromFrac: .15 * unit(print.odd),
    toFrac: .85 + .15 * unit(print.even),
    direction: 'forward',
  });
}
