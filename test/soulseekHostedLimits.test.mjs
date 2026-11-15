import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const moduleUrl = new URL('../tools/free-music.mjs', import.meta.url).href;
function run(source, limit) {
  const env = { ...process.env };
  if (limit === undefined) delete env.SOULSEEK_MAX_DOWNLOAD_BYTES;
  else env.SOULSEEK_MAX_DOWNLOAD_BYTES = limit;
  return execFileSync(process.execPath, ['--input-type=module', '-e', source], { env, encoding: 'utf8', windowsHide: true });
}

test('hosted worker byte limit is smaller while local default remains 256 MiB', () => {
  const source = `const m=await import(${JSON.stringify(moduleUrl)}); process.stdout.write(String(m.MAX_DOWNLOAD_BYTES));`;
  assert.equal(run(source, '64'), '64');
  assert.equal(run(source), String(256 * 1024 * 1024));
  for (const value of ['0', '-1', 'nope', String(256 * 1024 * 1024 + 1)]) {
    const result = run(`try { await import(${JSON.stringify(moduleUrl)}); } catch(e) { process.stdout.write(e.message); }`, value);
    assert.match(result, /SOULSEEK_MAX_DOWNLOAD_BYTES/);
  }
});

test('unknown-length hosted fetch cancels at the worker cap before concatenating audio', () => {
  const result = run(`
    const { downloadFreeTrack, MAX_DOWNLOAD_BYTES } = await import(${JSON.stringify(moduleUrl)});
    let reads=0, cancelled=false, released=false, concatCalls=0;
    const original=Buffer.concat;
    Buffer.concat=(...args)=>{ concatCalls++; return original(...args); };
    globalThis.fetch=async()=>({ok:true,headers:{get:()=>null},body:{getReader:()=>({
      read:async()=>++reads>8?{done:true}:{done:false,value:new Uint8Array(17).fill(reads)},
      cancel:async()=>{cancelled=true;},releaseLock:()=>{released=true;}
    })}});
    let error='';
    try { await downloadFreeTrack({id:'fixture'},[{id:'fixture',url:'https://audio.example/fixture.mp3'}]); }
    catch(e) { error=e.message; }
    process.stdout.write(JSON.stringify({limit:MAX_DOWNLOAD_BYTES,reads,cancelled,released,concatCalls,error}));
  `, '64');
  const data = JSON.parse(result);
  assert.equal(data.limit, 64); assert.equal(data.reads, 4);
  assert.equal(data.cancelled, true); assert.equal(data.released, true); assert.equal(data.concatCalls, 0);
  assert.match(data.error, /exceeds the 64 byte limit/);
});

test('an unbounded arrayBuffer-only response is rejected before allocation', () => {
  const result = run(`
    const { readBoundedDownload }=await import(${JSON.stringify(moduleUrl)});
    let allocated=false,error='';
    try { await readBoundedDownload({headers:{get:()=>null},arrayBuffer:async()=>{allocated=true;return new ArrayBuffer(128);}}); }
    catch(e){error=e.message;}
    process.stdout.write(JSON.stringify({allocated,error}));
  `, '64');
  const data = JSON.parse(result); assert.equal(data.allocated, false); assert.match(data.error, /stream/i);
});
