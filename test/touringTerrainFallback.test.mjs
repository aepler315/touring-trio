import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('geographic comparison retains its bundled fallback without making it an eager touring import', () => {
  const url = relative => new URL(relative, import.meta.url).href;
  const script = `
    const { configureSettings } = await import(${JSON.stringify(url('../src/config/appSettings.js'))});
    configureSettings({search:'?touringScene=0'});
    const {Simulation} = await import(${JSON.stringify(url('../src/sim/Simulation.js'))});
    const {Conductor} = await import(${JSON.stringify(url('../src/core/Conductor.js'))});
    const {ParamBus} = await import(${JSON.stringify(url('../src/core/ParamBus.js'))});
    const c = new Conductor(); c.load({timeline:[],durationMs:10000,bpm:120});
    const s = new Simulation(c, new ParamBus(), {touringScene:false,worldId:'alpine'});
    console.log(JSON.stringify({layers:Object.keys(s.biomes.terrainProfiles || {})}));
    s.dispose();
  `;
  const lines = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }).trim().split('\n');
  assert.ok(JSON.parse(lines.at(-1)).layers.includes('L2'), 'denied or late optional geography keeps its bundled range');
});
