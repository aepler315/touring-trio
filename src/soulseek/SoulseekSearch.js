/**
 * Song search UI for Midio.
 *
 * Free music works with zero setup. Soulseek is optional (username/password).
 * Bundled slskd is auto-detected — API keys stay hidden.
 */

import { SoulseekTransport } from './SoulseekTransport.js';

const STORAGE_KEY = 'midio.soulseek.config';
const FETCH_TIMEOUT_MS = 10000;
const LOGIN_TIMEOUT_MS = 30000;
const STATUS_TIMEOUT_MS = 75000;
const SESSION_EXPIRED_MESSAGE = 'Your music search session expired. Retry to use free music, or reconnect Soulseek.';
// Longer than the bridge's whole-download deadline (tools/soulseek-bridge.mjs
// SLSKD_DOWNLOAD_DEADLINE_MS, 150 s) plus reading and sending the file, so
// the page never gives up on a download the server is still delivering.
const DOWNLOAD_TIMEOUT_MS = 180_000;

/** Return only non-secret preferences suitable for persistent browser storage. */
export function configForStorage(cfg = {}) {
  const mode = ['free', 'direct', 'slskd'].includes(cfg.mode) ? cfg.mode : 'free';
  const safe = { mode };
  if (cfg.slskdUrl) {
    try {
      const url = new URL(String(cfg.slskdUrl));
      if (!url.username && !url.password && !url.search && !url.hash) {
        safe.slskdUrl = url.toString().replace(/\/$/, '');
      }
    } catch {
      /* Do not preserve malformed or credential-bearing legacy URLs. */
    }
  }
  return safe;
}

export class SoulseekSearch {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.root
   * @param {(files: File[]) => void} opts.onFiles
   * @param {(msg: string) => void} [opts.onStatus]
   */
  constructor({ root, onFiles, onStatus, onSelect, apiBase = '', sessionAuth = false, bridgeToken = '' }) {
    this.root = root;
    this.onFiles = onFiles;
    this.onStatus = onStatus || (() => {});
    this.onSelect = onSelect || (() => undefined);
    this.transport = new SoulseekTransport({ apiBase, sessionAuth,
      onSessionExpired: () => this._expireSession(),
      bridgeToken: () => this.els?.bridgeToken?.value || bridgeToken });
    this.hosted = !!sessionAuth;
    this.status = { mode: 'free', connected: true, needsLogin: false, freeSearch: true };
    this.searchId = null;
    this.pollTimer = null;
    this.busy = false;
    this._pollPending = false;
    this._disposed = false;
    this._operation = 0;
    this._sessionExpired = false;
    // True once refreshStatus() has confirmed the local /api/soulseek/*
    // bridge doesn't exist at all (a 404/405) --
    // the signature of a static host like GitHub Pages, where tools/serve.js
    // never ran. Distinct from the bridge existing but returning an error:
    // that's a real status worth showing; a route that isn't there at all
    // means this whole panel should not be on the page, not announce
    // itself as broken (see _setUnavailable).
    this.unavailable = false;

    this.els = {
      form: root.querySelector('#slskSearchForm'),
      input: root.querySelector('#slskQuery'),
      submit: root.querySelector('#slskSearchBtn'),
      results: root.querySelector('#slskResults'),
      empty: root.querySelector('#slskEmpty'),
      badge: root.querySelector('#slskModeBadge'),
      statusLine: root.querySelector('#slskStatus'),
      settingsBtn: root.querySelector('#slskSettingsBtn'),
      settings: root.querySelector('#slskSettings'),
      modeSelect: root.querySelector('#slskModeSelect'),
      slskdFields: root.querySelector('#slskdFields'),
      slskdUrl: root.querySelector('#slskdUrl'),
      slskdKey: root.querySelector('#slskdKey'),
      slskUser: root.querySelector('#slskUser'),
      slskPass: root.querySelector('#slskPass'),
      saveCfg: root.querySelector('#slskSaveCfg'),
      clearCfg: root.querySelector('#slskClearCfg'),
      legal: root.querySelector('#slskLegal'),
      bridgeToken: root.querySelector('#slskBridgeToken'),
      retry: root.querySelector('#slskRetryBtn'),
      advanced: root.querySelector('#slskAdvanced'),
    };

    if (this.els.modeSelect) this.els.modeSelect.value = 'free';
    this._bind();
    this._restoreLocalConfig();
    if (this.hosted) {
      this.els.advanced?.classList.add('hidden');
      this.els.slskdFields?.classList.add('hidden');
      const daemonOption = [...(this.els.modeSelect?.options || [])].find(o => o.value === 'slskd');
      if (daemonOption) daemonOption.disabled = true;
      if (this.els.modeSelect?.value === 'slskd') this.els.modeSelect.value = 'free';
    }
    this._pageHide = () => {
      if (this.hosted) this._expireSession();
      else this.resetBusy();
      this.transport.closeSession();
    };
    this._pageShow = event => { if (event.persisted && !this._disposed) return this.refreshStatus(); };
    globalThis.addEventListener?.('pagehide', this._pageHide);
    globalThis.addEventListener?.('pageshow', this._pageShow);
    this._setStatusLine(this.hosted ? 'Starting music search…' : 'Checking music search…');
    this.ready = this.refreshStatus();
  }

  _bind() {
    const e = this.els;
    e.form?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      this.search(e.input?.value || '');
    });
    e.settingsBtn?.addEventListener('click', () => this.toggleSettings());
    e.saveCfg?.addEventListener('click', () => this.saveConfig());
    e.clearCfg?.addEventListener('click', () => this.clearConfig());
    e.retry?.addEventListener('click', () => this.refreshStatus());
    for (const el of [e.input, e.slskdUrl, e.slskdKey, e.slskUser, e.slskPass, e.bridgeToken]) {
      el?.addEventListener('keydown', (ev) => ev.stopPropagation());
    }
  }

  toggleSettings(force) {
    if (!this.els.settings) return;
    const currentlyHidden = this.els.settings.classList.contains('hidden');
    const open = force ?? currentlyHidden;
    this.els.settings.classList.toggle('hidden', !open);
  }

  _restoreLocalConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const cfg = JSON.parse(raw);
      // Migrate old defaults: demo/direct-without-creds → free
      if (!cfg.mode || cfg.mode === 'demo' || (cfg.mode === 'direct' && !cfg.slskUser)) {
        cfg.mode = 'free';
      }
      if (this.els.modeSelect) this.els.modeSelect.value = cfg.mode || 'free';
      if (this.els.slskdUrl && cfg.slskdUrl) this.els.slskdUrl.value = cfg.slskdUrl;
      // Deliberately do not restore passwords, API keys, or account names.
      // Rewrite old localStorage values immediately so an upgrade removes them.
      localStorage.setItem(STORAGE_KEY, JSON.stringify(configForStorage(cfg)));
    } catch {
      /* ignore */
    }
  }

  async _pushConfig(cfg) {
    const res = await this.transport.request('/api/soulseek/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
      timeoutMs: LOGIN_TIMEOUT_MS,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Config failed (${res.status})`);
    return data;
  }

  _persistConfig(cfg) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(configForStorage(cfg))); }
    catch { /* Storage is optional; the live connection remains usable. */ }
  }

  async saveConfig() {
    if (this._configBusy || this._disposed) return;
    const user = this.els.slskUser?.value?.trim() || '';
    const pass = this.els.slskPass?.value || '';
    const advancedMode = this.els.modeSelect?.value || 'free';

    let cfg;
    if (advancedMode === 'slskd' && !this.hosted) {
      cfg = {
        mode: 'slskd',
        slskdUrl: this.els.slskdUrl?.value?.trim() || 'http://127.0.0.1:5030',
        // blank key → server uses the loopback-only no-key configuration
        slskdKey: this.els.slskdKey?.value?.trim() || '',
      };
    } else if (user && pass) {
      cfg = { mode: 'direct', slskUser: user, slskPass: pass };
    } else if (advancedMode === 'direct' && (!user || !pass)) {
      this._setStatusLine('Enter your Soulseek username and password.');
      this.els.slskUser?.focus();
      return;
    } else {
      cfg = { mode: 'free' };
    }

    this._statusGeneration = (this._statusGeneration || 0) + 1;
    this.resetBusy();
    this._configBusy = true;
    if (this.els.saveCfg) this.els.saveCfg.disabled = true;
    try {
      this._setStatusLine(cfg.mode === 'free' ? 'Switching to free music…' : 'Connecting…');
      const data = await this._pushConfig(cfg);
      this._persistConfig(cfg);
      this.status = data;
      this._sessionExpired = false;
      if (this.els.modeSelect && [...this.els.modeSelect.options].some(o => o.value === data.mode && !o.disabled)) this.els.modeSelect.value = data.mode;
      this._renderBadge();
      if (this.els.settingsBtn) this.els.settingsBtn.textContent = data.connected && ['direct', 'slskd'].includes(data.mode) ? 'Soulseek ✓' : 'Soulseek';
      this._setStatusLine(data.note || 'Connected.');
      if (data.connected) this.toggleSettings(false);
    } catch (err) {
      this._setStatusLine(err.message || 'Could not save config');
    } finally {
      this._configBusy = false;
      if (this.els.saveCfg) this.els.saveCfg.disabled = false;
      if (this.els.slskPass) this.els.slskPass.value = '';
      if (this.els.slskdKey) this.els.slskdKey.value = '';
    }
  }

  async clearConfig() {
    if (this._configBusy || this._disposed) return;
    this._statusGeneration = (this._statusGeneration || 0) + 1;
    this.resetBusy();
    this._configBusy = true;
    try {
      this.status = await this._pushConfig({ mode: 'free' });
      this._sessionExpired = false;
    } catch (error) {
      this._setStatusLine(error.message || 'Could not switch to free music. Try again.');
      return;
    } finally {
      this._configBusy = false;
    }
    this._persistConfig({ mode: 'free' });
    if (this.els.modeSelect) this.els.modeSelect.value = 'free';
    if (this.els.slskUser) this.els.slskUser.value = '';
    if (this.els.slskPass) this.els.slskPass.value = '';
    if (this.els.slskdKey) this.els.slskdKey.value = '';
    await this.refreshStatus();
    this.toggleSettings(false);
    this._setStatusLine('Free music ready — search anything.');
  }

  async refreshStatus() {
    if (this._disposed) return false;
    const generation = this._statusGeneration = (this._statusGeneration || 0) + 1;
    try {
      const res = await this.transport.request('/api/soulseek/status', { timeoutMs: STATUS_TIMEOUT_MS });
      if (this._disposed || generation !== this._statusGeneration) return false;
      if (!this.hosted && (res.status === 404 || res.status === 405)) {
        this._setUnavailable();
        return false;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const error = new Error(data?.error || (res.status === 401
          ? 'Bridge authentication required. Enter your bridge access token.' : `Music search is unavailable (${res.status}). Try again.`));
        error.status = res.status; throw error;
      }
      if (!data || typeof data.mode !== 'string' || typeof data.connected !== 'boolean') throw new Error('Music search returned an invalid response. Try again.');
      this.status = data;
      this._sessionExpired = false;
      this.unavailable = false;
      this.root?.classList.remove('hidden');
      this.root?.parentElement?.querySelector('.slskDivider')?.classList.remove('hidden');
      this.els.retry?.classList.add('hidden');
    } catch (error) {
      if (this._disposed || generation !== this._statusGeneration) return false;
      const message = error.name === 'TimeoutError' || error.name === 'AbortError'
        ? 'Music search is taking longer than expected. Try again.'
        : error instanceof TypeError ? 'Could not reach music search. Try again.' : error.message || 'Music search is unavailable. Try again.';
      this.status = { ...this.status, connected: false, note: message };
      this.unavailable = false;
      this.root?.classList.remove('hidden');
      this.root?.parentElement?.querySelector('.slskDivider')?.classList.remove('hidden');
      this.els.retry?.classList.remove('hidden');
      this._renderBadge();
      if (this.els.settingsBtn) this.els.settingsBtn.textContent = 'Soulseek';
      this._setStatusLine(message);
      if (error.status === 401 && !this.hosted) this.toggleSettings(true);
      return false;
    }
    if (this.els.modeSelect && this.status.mode && this.status.mode !== 'offline') {
      const m = this.status.mode === 'demo' ? 'free' : this.status.mode;
      if ([...this.els.modeSelect.options].some(o => o.value === m && !o.disabled)) this.els.modeSelect.value = m;
    }
    this._renderBadge();
    if (this.els.settingsBtn) {
      const soulseekOn = (this.status.mode === 'direct' || this.status.mode === 'slskd') && this.status.connected;
      this.els.settingsBtn.textContent = soulseekOn ? 'Soulseek ✓' : 'Soulseek';
    }
    if (this.els.legal) this.els.legal.textContent =
      this.status.mode === 'free' || this.status.mode === 'demo'
        ? 'Free results are open / demo audio. Optional Soulseek: only download files you have the right to use.'
        : 'Only download files you have the right to use. Duplicates collapsed — remixes & instrumentals kept once each.';
    if (!this.busy) this._setStatusLine(/docker compose/.test(this.status.note || '')
      ? 'Free music is ready. Connect Soulseek to search the network.' : this.status.note || 'Music search is ready.');
    return true;
  }

  /** The bridge doesn't exist at this origin -- hide the whole panel
   *  (and the "or load your own file" divider above the dropzone) rather
   *  than rendering an "offline"/"unreachable" message a non-technical
   *  visitor has no way to act on. The dropzone and demo button, which
   *  actually work with zero setup, become the top of the card. */
  _setUnavailable() {
    this.unavailable = true;
    this.status = { mode: 'offline', connected: false, needsLogin: false, note: '' };
    this.root?.classList.add('hidden');
    this.root?.parentElement?.querySelector('.slskDivider')?.classList.add('hidden');
  }

  _renderBadge() {
    const b = this.els.badge;
    if (!b) return;
    let mode = this.status.mode || 'free';
    if (mode === 'demo') mode = 'free';
    b.dataset.mode = mode;
    b.textContent =
      mode === 'slskd'
        ? this.status.slskdLoggedIn
          ? 'Soulseek'
          : 'slskd'
        : mode === 'direct'
          ? 'Soulseek'
          : mode === 'offline'
            ? 'offline'
            : 'free music';
    b.title = this.status.note || '';
  }

  _setStatusLine(msg) {
    if (this.els.statusLine) this.els.statusLine.textContent = msg || '';
    this.onStatus(msg || '');
  }

  _expireSession() {
    this._sessionExpired = true;
    this.resetBusy();
    this.status = { mode: 'offline', connected: false, needsLogin: true, note: SESSION_EXPIRED_MESSAGE };
    this._renderBadge();
    if (this.els.settingsBtn) this.els.settingsBtn.textContent = 'Soulseek';
    this.els.retry?.classList.remove('hidden');
    this._setStatusLine(SESSION_EXPIRED_MESSAGE);
  }

  _needsSessionRecovery() {
    if (!this.hosted || !this._sessionExpired) return false;
    this._setStatusLine(SESSION_EXPIRED_MESSAGE);
    this.els.retry?.classList.remove('hidden');
    this.toggleSettings(true);
    return true;
  }

  _stopPoll() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async search(query) {
    if (this._needsSessionRecovery()) return;
    if (this.unavailable) return; // no bridge at this origin -- see _setUnavailable
    const q = String(query || '').trim();
    if (!q) {
      this._setStatusLine('Type a song, artist, or album.');
      return;
    }
    // Free search always allowed — no login wall
    if (this.busy) return;
    const operation = ++this._operation;
    this.busy = true;
    this._stopPoll();
    this._renderResults([]);
    const mode = this.status.mode || 'free';
    this._setStatusLine(
      mode === 'direct' || mode === 'slskd'
        ? `Searching Soulseek for “${q}”…`
        : `Searching free music for “${q}”…`,
    );
    if (this.els.submit) this.els.submit.disabled = true;

    try {
      const res = await this.transport.request('/api/soulseek/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
        timeoutMs: FETCH_TIMEOUT_MS,
      });
      const data = await res.json().catch(() => ({}));
      if (this._disposed || operation !== this._operation) return;
      if (!res.ok) throw new Error(data.error || `Search failed (${res.status})`);
      if (typeof data.id !== 'string' || !data.id) throw new Error('Music search returned an invalid search. Try again.');
      this.searchId = data.id;
      await this._pollOnce();
      if (this.busy && !this._disposed && this.searchId === data.id) this.pollTimer = setInterval(() => this._pollOnce(), 900);
    } catch (err) {
      if (this._disposed || operation !== this._operation) return;
      this._setStatusLine(err.message || 'Search failed');
      this.busy = false;
      if (this.els.submit) this.els.submit.disabled = false;
    }
  }

  async _pollOnce() {
    if (!this.searchId || this._pollPending || this._disposed) return;
    const searchId = this.searchId;
    this._pollPending = true;
    try {
      const res = await this.transport.request(`/api/soulseek/search/${encodeURIComponent(searchId)}`, {
        timeoutMs: FETCH_TIMEOUT_MS,
      });
      const data = await res.json().catch(() => ({}));
      if (this._disposed || this.searchId !== searchId) return;
      if (!res.ok) throw new Error(data.error || 'Poll failed');
      this._renderResults(data.results || []);
      if (data.status === 'completed') {
        this._stopPoll();
        this.busy = false;
        if (this.els.submit) this.els.submit.disabled = false;
        const n = data.resultCount ?? (data.results || []).length;
        const src =
          data.mode === 'free' || data.mode === 'demo'
            ? 'free music'
            : data.mode === 'slskd' || data.mode === 'direct'
              ? 'Soulseek'
              : data.mode || 'search';
        this._setStatusLine(
          n ? `${n} unique version${n === 1 ? '' : 's'} · ${src}` : 'No matches — try another query.',
        );
      } else if (data.status === 'error') {
        this._stopPoll();
        this.busy = false;
        if (this.els.submit) this.els.submit.disabled = false;
        this._setStatusLine(data.error || 'Search error');
      } else {
        const n = (data.results || []).length;
        this._setStatusLine(n ? `Listening… ${n} unique so far` : 'Searching…');
      }
    } catch (err) {
      if (this._disposed || this.searchId !== searchId) return;
      this._stopPoll();
      this.busy = false;
      if (this.els.submit) this.els.submit.disabled = false;
      this._setStatusLine(err.message || 'Search failed');
    } finally {
      this._pollPending = false;
    }
  }

  _renderResults(results) {
    const list = this.els.results;
    if (!list) return;
    list.innerHTML = '';
    if (this.els.empty) {
      this.els.empty.classList.toggle('hidden', results.length > 0);
    }
    for (const item of results) {
      list.appendChild(this._resultRow(item));
    }
  }

  _resultRow(item) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'slskResult';
    row.title = item.filename || '';

    const title = item.title || basename(item.filename) || 'Untitled';
    const artist = item.artist || 'Unknown artist';
    const album = item.album || '—';
    const length =
      item.lengthLabel || (item.lengthSec ? formatLength(item.lengthSec) : '—');

    row.innerHTML = `
      <span class="slskResultIcon" aria-hidden="true">${item.ext === 'mid' || item.ext === 'midi' ? '🎹' : '♪'}</span>
      <span class="slskResultBody">
        <span class="slskResultTitle"></span>
        <span class="slskResultFields">
          <span class="slskFieldLine"><span class="slskFieldLabel">Artist</span><span class="slskFieldValue slskArtist"></span></span>
          <span class="slskFieldLine"><span class="slskFieldLabel">Album</span><span class="slskFieldValue slskAlbum"></span></span>
          <span class="slskFieldLine"><span class="slskFieldLabel">Length</span><span class="slskFieldValue slskLength"></span></span>
        </span>
        <span class="slskResultMeta"></span>
      </span>
      <span class="slskResultPlay">Play</span>
    `;
    row.querySelector('.slskResultTitle').textContent = title;
    row.querySelector('.slskArtist').textContent = artist;
    row.querySelector('.slskAlbum').textContent = album;
    row.querySelector('.slskLength').textContent = length;

    const bits = [];
    if (item.source === 'archive') bits.push('Archive.org');
    else if (item.source === 'free' || item.source === 'demo') bits.push('free');
    else if (item.user) bits.push(item.user);
    if (item.bitrate) bits.push(`${item.bitrate} kbps`);
    if (item.ext) bits.push(String(item.ext).toUpperCase());
    if (item.sizeLabel) bits.push(item.sizeLabel);
    row.querySelector('.slskResultMeta').textContent = bits.join(' · ');

    row.addEventListener('click', () => this.play(item, row));
    return row;
  }

  async play(item, rowEl) {
    if (this._needsSessionRecovery()) return;
    if (this.busy) return;
    this.busy = true;
    const operation = ++this._operation;
    if (rowEl) rowEl.classList.add('loading');
    this._setStatusLine(`Loading “${item.title || item.filename}”…`);
    try {
      const ticket = this.onSelect();
      const res = await this.transport.request('/api/soulseek/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item }),
        timeoutMs: DOWNLOAD_TIMEOUT_MS,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Download failed (${res.status})`);
      }
      const buf = await res.arrayBuffer();
      if (this._disposed || operation !== this._operation) return;
      const name =
        decodeURIComponent(res.headers.get('X-Filename') || '') ||
        basename(item.filename) ||
        'track.mp3';
      const type = res.headers.get('Content-Type') || 'audio/mpeg';
      const file = new File([buf], name, { type });
      this._setStatusLine(`Loaded ${name}`);
      if (!this._disposed) await this.onFiles([file], ticket);
    } catch (err) {
      if (!this._disposed && operation === this._operation) this._setStatusLine(err.message || 'Download failed');
    } finally {
      if (operation === this._operation) {
        this.busy = false;
        if (this.els.submit) this.els.submit.disabled = false;
      }
      if (rowEl) rowEl.classList.remove('loading');
    }
  }

  resetBusy() {
    this._operation++;
    this._stopPoll();
    this.searchId = null;
    this.busy = false;
    if (this.els.submit) this.els.submit.disabled = false;
  }

  dispose() {
    this._disposed = true;
    this.resetBusy();
    globalThis.removeEventListener?.('pagehide', this._pageHide);
    globalThis.removeEventListener?.('pageshow', this._pageShow);
    return this.transport.closeSession();
  }
}

function basename(p) {
  if (!p) return '';
  const s = String(p).replace(/\\/g, '/');
  const i = s.lastIndexOf('/');
  return i >= 0 ? s.slice(i + 1) : s;
}

function formatLength(sec) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '—';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
