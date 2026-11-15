import { isLoopbackHost } from '../net/UrlAudioSource.js';
import { SoulseekSearch } from './SoulseekSearch.js';

export function soulseekOptions(location, config = {}) {
  if (isLoopbackHost(location.hostname)) return { apiBase: '', sessionAuth: false };
  try {
    const url = new URL(config.bridgeUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error();
    return { apiBase: url.origin, sessionAuth: true };
  } catch { throw Error('Music search is not configured for this site. Local files and URL playback still work.'); }
}

export async function mountSoulseekSearch({ root, onFiles, onSelect, location = window.location }) {
  if (!root) return null;
  try {
    let config = {};
    if (isLoopbackHost(location.hostname)) {
      // A plain static preview has no bridge. Detect the local Node server
      // without causing a missing-API request on static/export test hosts.
      try {
        const response = await fetch(location.href || '/', { method: 'HEAD', signal: AbortSignal.timeout(5000) });
        if (response.ok && response.headers.get('X-Midio-Music-Bridge') !== '1') {
          root.classList.add('hidden');
          root.parentElement?.querySelector('.slskDivider')?.classList.add('hidden');
          return null;
        }
      } catch { /* The client provides connection retry when a server is down. */ }
    } else {
      const response = await fetch(new URL('../config/soulseek.json', import.meta.url), { credentials: 'omit', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error('Music search configuration could not load. Reload to try again.');
      config = await response.json();
    }
    return new SoulseekSearch({ root, onFiles, onSelect, ...soulseekOptions(location, config) });
  } catch (error) {
    const status = root.querySelector('#slskStatus');
    if (status) status.textContent = error.message;
    return null;
  }
}
