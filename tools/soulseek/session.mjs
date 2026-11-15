export class SoulseekApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// This adapter and its bridge are created inside one dedicated worker. The
// browser receives copies of records; downloads always use our canonical copy.
export function createSoulseekSession(bridge, { maxDownloadBytes = 64 * 1024 * 1024 } = {}) {
  const searches = new Set(), items = new Map();
  const remember = records => {
    for (const item of records || []) {
      if (typeof item?.id !== 'string' || item.id.length > 4096) continue;
      items.set(item.id, structuredClone(item));
      while (items.size > 512) items.delete(items.keys().next().value);
    }
  };
  remember(bridge.listDemoCatalog());
  const status = async () => {
    const state = await bridge.getStatus();
    return { ...state, ...(state.mode === 'free' ? { note: 'Free music ready. Connect Soulseek to search the network.' } : {}),
      hosted: true, supportsSlskd: false, maxDownloadBytes };
  };
  return {
    async call(action, payload = {}) {
      if (action === 'status') return status();
      if (action === 'config') {
        const mode = payload.mode === 'demo' ? 'free' : payload.mode;
        if (!['free', 'direct'].includes(mode)) throw new SoulseekApiError(400, 'Hosted search supports free music or a direct Soulseek login. Local slskd is available in the local app.');
        const config = { mode };
        if (mode === 'direct') {
          const user = String(payload.slskUser || '').trim(), pass = String(payload.slskPass || '');
          if (!user || !pass || user.length > 128 || pass.length > 256) throw new SoulseekApiError(400, 'Enter a Soulseek username and password.');
          config.slskUser = user; config.slskPass = pass;
        }
        searches.clear(); items.clear(); remember(bridge.listDemoCatalog());
        await bridge.setConfig(config);
        return status();
      }
      if (action === 'demo') { const tracks = bridge.listDemoCatalog(); remember(tracks); return { tracks }; }
      if (action === 'search') {
        const query = String(payload.query || '').trim();
        if (!query || query.length > 200) throw new SoulseekApiError(400, 'Enter a search of 1–200 characters.');
        const result = await bridge.startSearch(query);
        searches.add(result.id);
        while (searches.size > 32) searches.delete(searches.values().next().value);
        return result;
      }
      if (action === 'poll') {
        if (!searches.has(payload.id)) throw new SoulseekApiError(404, 'Search not found in this session.');
        const result = bridge.getSearch(payload.id);
        if (!result) throw new SoulseekApiError(404, 'Search expired. Search again.');
        remember(result.results); return result;
      }
      if (action === 'download') {
        const item = items.get(payload.item?.id);
        if (!item) throw new SoulseekApiError(403, 'Choose a result from this session before downloading.');
        if (Number(item.size) > maxDownloadBytes) throw new SoulseekApiError(413, 'This recording exceeds the hosted 64 MiB download limit.');
        const result = await bridge.downloadResult(item);
        if (!(result?.buffer instanceof Uint8Array) || result.buffer.byteLength > maxDownloadBytes) throw new SoulseekApiError(413, 'This recording exceeds the hosted 64 MiB download limit.');
        return result;
      }
      throw new SoulseekApiError(404, 'Not found');
    },
  };
}
