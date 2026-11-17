import test from 'node:test';
import assert from 'node:assert/strict';
import { PlexLibraryPanel } from '../src/ui/PlexLibraryPanel.js';

// Exercise the actual panel's requests, rows and handlers without browser layout.
class Element {
  constructor(tagName) {
    this.tagName = tagName; this.children = []; this.dataset = {};
    this.listeners = new Map(); this.attributes = new Map(); this.open = false;
    this.hidden = false; this.disabled = false; this.value = '';
  }
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return (this.text || '') + this.children.map(child => child.textContent).join(''); }
  append(...nodes) { for (const node of nodes) { this.children.push(node); node.parentElement = this; } }
  replaceChildren(...nodes) { this.children = []; this.text = ''; this.append(...nodes); }
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  addEventListener(name, action) { const handlers = this.listeners.get(name) || []; handlers.push(action); this.listeners.set(name, handlers); }
  click() { if (!this.disabled) for (const action of this.listeners.get('click') || []) action({ target: this }); }
}

function fixture(t, source = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { createElement: tag => new Element(tag) };
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'document', previous); else delete globalThis.document; });
  const selected = [], root = new Element('dialog'); root.open = true;
  const panel = new PlexLibraryPanel({ root,
    source: { artworkUrl: () => null, ...source },
    onSelectTrack: (...args) => selected.push(args),
  });
  panel.libraryId = '2'; panel.kind = 'track';
  return { panel, selected };
}
const track = (key, extra = {}) => ({ id: `server:${key}`, ratingKey: String(key), type: 'track', title: `Song ${key}`, ...extra });
const buttons = panel => panel.list.children.flatMap(row => row.children).filter(node => node.tagName === 'button');
const row = (panel, key) => buttons(panel).find(button => String(button.dataset.ratingKey) === String(key));
const keys = items => { assert.ok(Array.isArray(items), 'the displayed view retains a playback queue'); return items.map(item => item.ratingKey); };

test('Plex browse selection carries the permitted displayed order, including appended pages', async t => {
  const pages = {
    0: { items: [track(2), track(1), track(3, { loadability: { allowed: false } })], nextOffset: 50 },
    50: { items: [track(1), track(4)], nextOffset: null },
  };
  const { panel, selected } = fixture(t, { listItems: async ({ offset }) => pages[offset] });
  await panel.browse();
  await panel.browse(50, true);
  assert.deepEqual(keys(panel.playbackTracks), ['2', '1', '4']);
  row(panel, 1).click();
  assert.equal(selected[0][0], '1');
  assert.deepEqual(keys(selected[0][1].tracks), ['2', '1', '4']);
  assert.notEqual(selected[0][1].tracks, panel.playbackTracks, 'selection owns its queue array');
  selected[0][1].tracks.pop();
  assert.deepEqual(keys(panel.playbackTracks), ['2', '1', '4']);
  row(panel, 3).click();
  assert.equal(selected.length, 1, 'unavailable rows never become selections');
});

test('search selection uses current result tracks instead of stale browse artists or albums', async t => {
  const { panel, selected } = fixture(t, {
    listItems: async () => ({ items: [{ id: 'artist:9', ratingKey: '9', type: 'artist', title: 'Artist' }], nextOffset: null }),
    search: async () => ({ artists: [{ id: 'artist:10', ratingKey: '10', title: 'Other Artist' }],
      albums: [{ id: 'album:11', ratingKey: '11', title: 'Album' }],
      tracks: [track(8), track(7, { loadability: { allowed: false } }), track(6)] }),
  });
  panel.kind = 'artist';
  await panel.browse();
  assert.deepEqual(panel.playbackTracks, []);
  await panel.search('song');
  row(panel, 6).click();
  assert.deepEqual(keys(selected[0][1].tracks), ['8', '6']);
  assert.deepEqual(keys(panel.playbackTracks), ['8', '6']);
  assert.equal(panel.items[0].type, 'artist', 'search does not repurpose browse pagination state');
  assert.equal(panel.more.hidden, true);
});

test('browse and search queues normalize stable string identities and deduplicate recordings', async t => {
  const repeated = [track(5, { id: 50, ratingKey: 5 }), track(5, { id: 'duplicate:5' }),
    track(4, { id: undefined }), track(3, { ratingKey: '' })];
  const { panel, selected } = fixture(t, {
    listItems: async () => ({ items: repeated, nextOffset: null }),
    search: async () => ({ tracks: repeated }),
  });
  await panel.browse();
  keys(panel.playbackTracks);
  assert.deepEqual(panel.playbackTracks.map(({ id, ratingKey }) => ({ id, ratingKey })),
    [{ id: '50', ratingKey: '5' }, { id: '4', ratingKey: '4' }]);
  row(panel, 5).click();
  assert.equal(selected[0][0], '5');
  await panel.search('recording');
  assert.deepEqual(keys(panel.playbackTracks), ['5', '4']);
});

test('the queue bound follows displayed browse retention and caps search track rows', async t => {
  const tracks = Array.from({ length: 550 }, (_, i) => track(i + 1));
  const { panel } = fixture(t, {
    listItems: async () => ({ items: tracks, nextOffset: null }),
    search: async () => ({ tracks }),
  });
  await panel.browse();
  keys(panel.playbackTracks);
  assert.equal(panel.playbackTracks.length, 500);
  assert.equal(panel.playbackTracks[0].ratingKey, '51');
  assert.equal(panel.playbackTracks.at(-1).ratingKey, '550');
  await panel.search('large search');
  assert.equal(panel.playbackTracks.length, 500);
  assert.equal(buttons(panel).length, 500);
  assert.deepEqual(keys(panel.playbackTracks), buttons(panel).map(button => button.dataset.ratingKey));
});

test('a superseded search cannot replace the latest displayed playback order', async t => {
  let resolveOld;
  const { panel } = fixture(t, { search: ({ query }) => query === 'old'
    ? new Promise(resolve => { resolveOld = resolve; }) : Promise.resolve({ tracks: [track(9), track(8)] }) });
  const old = panel.search('old');
  await panel.search('new');
  resolveOld({ tracks: [track(1), track(2)] }); await old;
  assert.deepEqual(keys(panel.playbackTracks), ['9', '8']);
  assert.deepEqual(buttons(panel).map(button => button.dataset.ratingKey), ['9', '8']);
});
