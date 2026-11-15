import { markAsUntransferable } from 'node:worker_threads';
const tracks = [
  { id: 'pooled', filename: 'pooled.wav', source: 'free', size: 3 },
  { id: 'marked', filename: 'marked.wav', source: 'free', size: 3 },
];
export const setConfig = async () => {};
export const getStatus = async () => ({ mode: 'free', connected: true, user: null });
export const listDemoCatalog = () => tracks;
export async function downloadResult(item) {
  const buffer = item.id === 'pooled' ? Buffer.from('abc') : Buffer.alloc(3, 'x');
  if (item.id === 'marked') markAsUntransferable(buffer.buffer);
  return { buffer, filename: item.filename, contentType: 'audio/wav' };
}
