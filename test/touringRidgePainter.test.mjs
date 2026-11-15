import test from 'node:test';
import assert from 'node:assert/strict';
import { paintTouringRidge, paintTouringSnow } from '../src/world/TouringRidgePainter.js';
import { BiomeManager } from '../src/world/BiomeManager.js';

function recorder() {
  const calls = [], colors = [], composites = [];
  return new Proxy({ calls, colors, composites, globalAlpha: .8,
    createLinearGradient: () => ({ addColorStop: (at, color) => colors.push([at, color]) }),
  }, { get(t, k) { return k in t ? t[k] : (...args) => calls.push([k, ...args]); },
    set(t, k, v) { if (k === 'globalCompositeOperation') composites.push(v); t[k] = v; return true; } });
}
const geom = { pts: [{x:-5,y:90,stripX:0},{x:60,y:20,stripX:65},{x:130,y:85,stripX:135}],
  bottomY: 140, bakedCrestY: 20, crestY: 20 };
const profile = { name: 'CONIFER', silhouette: '#425646' };

test('touring fill uses the exact live crest without bitmap slices or multiply on transparent pixels', () => {
  const ctx = recorder();
  paintTouringRidge(ctx, {geom, profile, layerKey:'L3', night01:.3, airColor:'#73899d', quality:0});
  assert.equal(ctx.calls.some(([op]) => op === 'drawImage'), false);
  assert.deepEqual(ctx.composites, ['source-over']);
  assert.deepEqual(ctx.calls.filter(([op]) => op === 'lineTo').slice(0, 2),
    [['lineTo',60,20],['lineTo',130,85]]);
  assert.ok(ctx.calls.some(([op]) => op === 'clip'));
  assert.ok(ctx.colors.every(([,color]) => !/255,255,255/.test(color)), 'shade cannot paint opaque white into ridge gaps');
});

test('near and far layers retain distinct matte colors at night and low quality', () => {
  const far = recorder(), near = recorder();
  const options = {geom,profile,night01:.8,airColor:'#667f99',quality:6};
  const a = paintTouringRidge(far,{...options,layerKey:'L2'});
  const b = paintTouringRidge(near,{...options,layerKey:'L5'});
  assert.notEqual(a.base,b.base);
  assert.ok(far.calls.some(([op])=>op==='fill'));
  assert.ok(near.calls.some(([op])=>op==='fill'));
});

test('the active touring renderer bypasses both sliced bitmap fills and the historical volume pass', () => {
  const manager = Object.assign(Object.create(BiomeManager.prototype), {
    touringTrio:true, _crestPoints:()=>geom, _alpineSideProfile:profile,
    _night01:.3, _airColor:'#73899d', _perf:{level:6}, _pass:()=>true,
  });
  const ctx=recorder();
  manager._drawDancingStrip(ctx,{width:1280,height:720},{ridge:{}},0,0,'L3');
  assert.ok(ctx.calls.some(([op])=>op==='fill'));
  assert.equal(ctx.calls.some(([op])=>op==='drawImage'),false);
  const count=ctx.calls.length;
  manager._perf.phenomenaFull=false;
  manager._drawRidgeVolume(ctx,{},null,0,0,'L3',1);
  assert.equal(ctx.calls.length,count,'old multiply shading must not repaint the new body');
});

test('eligible snow caps retain their musical altitude and stay inside the same ridge body',()=>{
  const ctx=recorder();
  const options={geom,profile:{name:'ICEFIELD'},snowLine01:.8,airColor:'#667f99'};
  assert.equal(paintTouringSnow(ctx,options),true);
  assert.ok(ctx.calls.some(([op])=>op==='clip'));
  const rect=ctx.calls.find(([op])=>op==='fillRect');
  assert.ok(rect[2]+rect[4] <= 44.001,'snow is restricted to the top fifth of relief');
  assert.ok(ctx.composites.every(op=>op==='source-over'));
  assert.equal(paintTouringSnow(recorder(),{...options,snowLine01:1}),false);
  assert.equal(paintTouringSnow(recorder(),{...options,profile:{name:'DESERT'}}),false);
});
