const PREFIX = '/api/soulseek/';
const SESSION_TIMEOUT_MS = 75000;

function endpoint(input) {
  if (!input) return '';
  const url = new URL(input);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('Music search bridge must be an HTTPS origin or local HTTP origin.');
  }
  return url.origin;
}

/** Each hosted page owns one opaque session token in memory. Browser storage
 * never holds account credentials, daemon keys or bridge access tokens. */
export class SoulseekTransport {
  constructor({ apiBase = '', sessionAuth = false, bridgeToken = '', onSessionExpired = () => {}, fetchImpl = (...args) => fetch(...args) } = {}) {
    this.apiBase = endpoint(apiBase);
    this.sessionAuth = !!sessionAuth;
    this.bridgeToken = bridgeToken;
    this.fetchImpl = fetchImpl;
    this.onSessionExpired = onSessionExpired;
    this.sessionToken = null;
    this.sessionPending = null;
    this.sessionEpoch = 0;
  }

  async _session() {
    if (this.sessionToken) return this.sessionToken;
    if (!this.sessionPending) {
      this.sessionPending = (async () => {
        const epoch = this.sessionEpoch;
        const response = await this.fetchImpl(this.apiBase + PREFIX + 'session', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
          signal: AbortSignal.timeout(SESSION_TIMEOUT_MS), credentials: 'omit',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || typeof data.token !== 'string' || !data.token) {
          const error = new Error(data.error || 'Music search is unavailable. Try again shortly.');
          error.status = response.status; throw error;
        }
        if (epoch !== this.sessionEpoch) {
          this._release(data.token);
          throw new Error('Music search session ended. Try again.');
        }
        this.sessionToken = data.token;
        return data.token;
      })();
    }
    try { return await this.sessionPending; }
    finally { this.sessionPending = null; }
  }

  request(path, options = {}) {
    if (!path.startsWith(PREFIX) || /[?#]|\.\./.test(path)) throw new Error('Invalid music search request path.');
    return this._request(path, options, true);
  }

  async _request(path, options, retryRead) {
    const { timeoutMs = 10000, ...requestOptions } = options;
    const headers = new Headers(requestOptions.headers);
    const sessionToken = this.sessionAuth ? await this._session() : null;
    if (this.sessionAuth) headers.set('Authorization', `Bearer ${sessionToken}`);
    else {
      const token = typeof this.bridgeToken === 'function' ? this.bridgeToken() : this.bridgeToken;
      if (token) headers.set('X-Midio-Bridge-Token', token);
    }
    const response = await this.fetchImpl(this.apiBase + path, { ...requestOptions, headers, credentials: 'omit',
      signal: requestOptions.signal || AbortSignal.timeout(timeoutMs) });
    if (this.sessionAuth && (response.status === 401 || response.status === 410)) {
      // A late reply from an older token cannot disconnect a newer session.
      if (this.sessionToken === sessionToken) {
        this.sessionToken = null;
        this.onSessionExpired();
      }
      if (retryRead && (!options.method || options.method === 'GET')) return this._request(path, options, false);
    }
    return response;
  }

  _release(token) {
    return this.fetchImpl(this.apiBase + PREFIX + 'session', { method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }, credentials: 'omit', keepalive: true,
      signal: AbortSignal.timeout(5000) }).catch(() => {});
  }

  closeSession() {
    const token = this.sessionToken;
    this.sessionToken = null; this.sessionEpoch++;
    return token && this.sessionAuth ? this._release(token) : Promise.resolve();
  }
}
