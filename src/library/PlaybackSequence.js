import { sortTracks } from './TrackIndex.js';

/** A library sequence keyed by durable track identity, independent of UI order. */
export class PlaybackSequence {
  constructor({ random = Math.random } = {}) {
    this.random = typeof random === 'function' ? random : Math.random;
    this.reset();
  }

  reset() {
    this.mode = null;
    this.known = new Set();
    this.remaining = new Set();
    this.lastId = null;
    this.history = [];
    this.historyIndex = -1;
  }

  /** Commit only after playback has successfully selected/prepared this track.
   * A transport direction distinguishes repeat identities and history entries
   * skipped because a scan removed their files. */
  played(trackId, { direction = null } = {}) {
    if (trackId == null) return;
    this.lastId = trackId;
    this.remaining.delete(trackId);
    if (this.history[this.historyIndex] === trackId) return;
    const step = direction === 'previous' ? -1 : direction === 'next' ? 1 : 0;
    if (step) {
      for (let i = this.historyIndex + step; i >= 0 && i < this.history.length; i += step) {
        if (this.history[i] === trackId) { this.historyIndex = i; return; }
      }
    } else {
      for (const i of [this.historyIndex - 1, this.historyIndex + 1]) {
        if (i >= 0 && this.history[i] === trackId) { this.historyIndex = i; return; }
      }
    }
    this.history.splice(this.historyIndex + 1);
    this.history.push(trackId);
    if (this.history.length > 64) this.history.splice(0, this.history.length - 64);
    this.historyIndex = this.history.length - 1;
  }

  /** A candidate only: failed/cancelled loads cannot move committed history. */
  previous(tracks, { shuffle = true, previousId = null, excludedIds = new Set() } = {}) {
    const byId = new Map();
    for (const track of tracks || []) if (track?.key != null && !byId.has(track.key)) byId.set(track.key, track);
    const previous = previousId ?? this.history[this.historyIndex] ?? this.lastId;
    const historyCurrent = this.history[this.historyIndex] === previous;
    if ((this.mode === null || this.mode === !!shuffle) && historyCurrent) {
      for (let i = this.historyIndex - 1; i >= 0; i--) {
        const track = byId.get(this.history[i]);
        if (track && !excludedIds.has(track.key)) return track;
      }
    }
    if (shuffle) return null;
    const ordered = sortTracks([...byId.values()], 'title');
    const start = ordered.findIndex(track => track.key === previous);
    for (let offset = 1; offset <= ordered.length; offset++) {
      const index = start < 0 ? ordered.length - offset : (start - offset + ordered.length) % ordered.length;
      const track = ordered[index];
      if (!excludedIds.has(track.key)) return track;
    }
    return null;
  }

  next(tracks, { shuffle = true, previousId = null, excludedIds = new Set() } = {}) {
    const mode = !!shuffle;
    if (this.mode !== mode) {
      // played() can commit the initial manual song before next() first runs.
      // Preserve that history while initializing the first bag; a genuine
      // preference change still resets both history and shuffle consumption.
      if (this.mode !== null) this.reset();
      this.mode = mode;
    }
    const byId = new Map();
    for (const track of tracks || []) {
      if (track?.key != null && !byId.has(track.key)) byId.set(track.key, track);
    }
    const previous = previousId ?? this.lastId;
    const allowed = [...byId.values()].filter(track => !excludedIds.has(track.key));
    if (this.history[this.historyIndex] === previous) {
      for (let i = this.historyIndex + 1; i < this.history.length; i++) {
        const track = byId.get(this.history[i]);
        if (track && !excludedIds.has(track.key)) { this.lastId = track.key; return track; }
      }
    }
    if (!mode) {
      const ordered = sortTracks([...byId.values()], 'title');
      const start = ordered.findIndex(track => track.key === previous);
      for (let offset = 1; offset <= ordered.length; offset++) {
        const track = ordered[(start + offset) % ordered.length];
        if (!excludedIds.has(track.key)) { this.lastId = track.key; return track; }
      }
      return null;
    }

    // Scans may add or remove tracks between selections. Preserve consumption
    // for surviving identities and let newly discovered tracks join this cycle.
    for (const id of this.remaining) if (!byId.has(id)) this.remaining.delete(id);
    for (const id of byId.keys()) if (!this.known.has(id)) this.remaining.add(id);
    this.known = new Set(byId.keys());
    // A manual selection is consumed too, so the next song cannot repeat it.
    this.remaining.delete(previous);
    if (!allowed.length) return null;
    let pool = allowed.filter(track => this.remaining.has(track.key));
    if (!pool.length) {
      this.remaining = new Set(byId.keys());
      pool = allowed;
    }
    // Keep the last song in a fresh cycle, but do not draw it first when
    // another eligible identity exists. A singleton can loop continuously.
    const alternatives = pool.filter(track => track.key !== previous);
    if (alternatives.length) pool = alternatives;
    const draw = this.random();
    const index = Math.min(pool.length - 1, Math.max(0, Math.floor((Number.isFinite(draw) ? draw : 0) * pool.length)));
    const selected = pool[index];
    this.remaining.delete(selected.key);
    this.lastId = selected.key;
    return selected;
  }
}
