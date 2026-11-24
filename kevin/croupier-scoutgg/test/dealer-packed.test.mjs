import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Kevin 24 Nov ("im rather use opensource tools that are made for these situations ... really a opensource tool made for
// this"): a local live dealer's build may carry its clips keyed by CorridorKey (Corridor Digital's open-source green-screen
// keyer, script/ck_key.py) in ck/: every clip and the rest still PACKED, colour premultiplied by the matte above, the matte
// below. The page plays them unkeyed (dealer-layer.js pkOn); ?ck=0 goes back to the green clips.

const layer = readFileSync(new URL('../public/dealer-layer.js', import.meta.url), 'utf8');
const FRAG_AT = layer.indexOf('const FRAG = `'), shader = layer.slice(FRAG_AT, layer.indexOf('}`;', FRAG_AT) + 1);   // the fragment shader's source

test('the keyer\'s shader uses no word GLSL ES keeps for itself (24 Nov: a uniform called "packed" broke every dealer)', () => {
  assert.ok(shader.includes('void main(){') && shader.length > 2000, 'the shader source is found');
  const RESERVED = ['asm', 'class', 'union', 'enum', 'typedef', 'template', 'this', 'packed', 'goto', 'switch', 'default', 'inline', 'noinline',
    'volatile', 'public', 'static', 'extern', 'external', 'interface', 'flat', 'long', 'short', 'double', 'half', 'fixed', 'unsigned', 'superp',
    'input', 'output', 'hvec2', 'hvec3', 'hvec4', 'dvec2', 'dvec3', 'dvec4', 'fvec2', 'fvec3', 'fvec4', 'sampler1D', 'sampler3D', 'sampler1DShadow',
    'sampler2DShadow', 'sampler2DRect', 'sampler3DRect', 'sampler2DRectShadow', 'sizeof', 'cast', 'namespace', 'using'];
  const code = shader.replace(/\/\/[^\n]*/g, '');   // comments may say anything
  for (const w of RESERVED) assert.doesNotMatch(code, new RegExp(`\\b${w}\\b`), `"${w}" is reserved in GLSL ES 1.00`);
});

test('a packed clip: the colour from the upper half, the matte from the lower, and none of the green key', () => {
  assert.match(shader, /uniform float pkOn;/);
  assert.match(shader, /float a = texture2D\(tex, vec2\(t\.x, \.5 \+ max\(t\.y, 1\. \/ 1920\.\) \* \.5\)\)\.r;/);
  assert.match(shader, /vec3 c = texture2D\(tex, vec2\(t\.x, min\(t\.y, 1\. - 1\. \/ 1920\.\) \* \.5\)\)\.rgb;/);
  assert.match(shader, /float a = pkOn > \.5 \? P\.a : \.4 \* solid\(suv\)/);
  assert.match(shader, /if \(finished < \.5 && pkOn < \.5\) \{/, 'no spill or rim clean-up on CorridorKey\'s colour');
  assert.match(shader, /if \(shade\.w > 0\. && px\.y > shade\.x && pkOn < \.5\)/, 'his shadow is in the packed matte already');
  assert.match(layer, /gl\.uniform1f\(gl\.getUniformLocation\(prog, 'pkOn'\), packed \? 1 : 0\)/);
  assert.match(layer, /if \(packed\) \{[\s\S]*?g\.drawImage\(src, 0, half, sw, half, 0, 0, W, H\);/, 'the 2D layer reads the matte below');
});

function build(dir, { ck = null, clips = ['in', 'pos1', 'andas', 'fingrar'], ckClips = clips, vila = true, drop } = {}) {
  mkdirSync(join(dir, 'live-1', 'ck'), { recursive: true });
  writeFileSync(join(dir, 'current.json'), JSON.stringify({ dir: 'live-1', v: 9, chosen: ['in'] }));
  writeFileSync(join(dir, 'live-1', 'meta.json'), JSON.stringify({ in: 33, land: { 1: 24 }, ...(drop ? { drop } : {}) }));
  for (const c of clips) writeFileSync(join(dir, 'live-1', c + '.mp4'), 'x');
  for (const c of ckClips) writeFileSync(join(dir, 'live-1', 'ck', c + '.mp4'), 'x');
  if (vila) writeFileSync(join(dir, 'live-1', 'ck', 'vila.png'), 'x');
  if (ck) writeFileSync(join(dir, 'live-1', 'ck', 'ready.json'), JSON.stringify(ck));
}

test('the server plays the CorridorKey build only when it is CorridorKey\'s and holds every clip and the still', async () => {
  const pub = mkdtempSync(join(tmpdir(), 'ck-')), before = process.env.CK_ALLOW_FAKE;
  try {
    const at = id => join(pub, 'media', 'dealers', id);
    build(at('full'), { ck: { source: 'corridorkey' } });
    build(at('missing'), { ck: { source: 'corridorkey' }, ckClips: ['in', 'pos1'] });
    build(at('nostill'), { ck: { source: 'corridorkey' }, vila: false });
    build(at('notready'), {});
    build(at('fake'), { ck: { source: 'fake' } });
    build(at('drops'), { drop: ['andas'] });
    const { liveDealers } = await import('../server/local-dealers.mjs');
    delete process.env.CK_ALLOW_FAKE;
    let live = liveDealers(['full', 'missing', 'nostill', 'notready', 'fake', 'drops'], pub);
    assert.equal(live.full.ck, true);
    for (const id of ['missing', 'nostill', 'notready', 'fake', 'drops']) assert.equal(live[id].ck, undefined, id);
    assert.deepEqual(live.full.idles, ['andas', 'fingrar']);
    assert.deepEqual(live.drops.idles, ['fingrar'], 'meta drop: the take stays in the build but does not play');
    process.env.CK_ALLOW_FAKE = '1';
    live = liveDealers(['fake'], pub);
    assert.equal(live.fake.ck, true, 'a test server may play the numpy stand-in');
  } finally { if (before === undefined) delete process.env.CK_ALLOW_FAKE; else process.env.CK_ALLOW_FAKE = before; rmSync(pub, { recursive: true, force: true }); }
});

test('with ck the page takes every clip, idle and the rest still from ck/ and plays them packed; ?ck=0 does not', async () => {
  const before = { d: globalThis.LOCAL_DEALERS, l: globalThis.LOCAL_LIVE, loc: globalThis.location };
  const live = { dir: 'live-9', v: 42, land: { 1: 24 }, tracks: null, plate: true, in: 33, restStart: [], restEnd: [], idles: ['fingrar', 'handflator'],
    sets: { vanta: [['vantastilla1', 22]], lugn: [['lugn1', 22]], huvud: [] }, ck: true };
  try {
    globalThis.LOCAL_DEALERS = ['skorpionlive']; globalThis.LOCAL_LIVE = { skorpionlive: live };
    globalThis.location = { search: '?dealer=skorpionlive' };
    let { DEALERS } = await import('../public/dealers.js?packed-1');
    let d = DEALERS.skorpionlive;
    assert.equal(d.clips, '/media/dealers/skorpionlive/live-9/ck/');
    assert.equal(d.keyed.packed, true);
    assert.equal(d.keyed.still, '/media/dealers/skorpionlive/live-9/ck/vila.png?v=42');
    for (const i of d.idles) assert.match(i.url, /\/live-9\/ck\/[a-z0-9]+\.mp4/, i.id);
    assert.ok(d.idles.some(i => i.id === 'vantastilla1') && d.idles.some(i => i.id === 'fingrar') && d.idles.some(i => i.id === 'handflator'));
    globalThis.location = { search: '?dealer=skorpionlive&ck=0' };
    ({ DEALERS } = await import('../public/dealers.js?packed-2'));
    d = DEALERS.skorpionlive;
    assert.equal(d.clips, '/media/dealers/skorpionlive/live-9/');
    assert.equal(d.keyed.packed, undefined);
    assert.equal(d.keyed.still, '/media/dealers/skorpionlive/live-9/vila.png');
    for (const i of d.idles) assert.doesNotMatch(i.url, /\/ck\//, i.id);
  } finally { globalThis.LOCAL_DEALERS = before.d; globalThis.LOCAL_LIVE = before.l; globalThis.location = before.loc; }
});

test('the server lays its idle chain under a keyed dealer\'s talk too (24 Nov: he froze on a still while he spoke)', () => {
  const server = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  const src = /const idleTakes=id=>[^\n]*?new RegExp\(`([^`]+)`\)/.exec(server)?.[1];
  assert.ok(src, 'idleTakes found');
  const re = new RegExp(src.replace('${id}', 'skorpionlive').replace(/\\\\/g, '\\'));
  assert.equal(re.exec('/media/dealers/skorpionlive/live-20261124-083200/ck/lugn1.mp4')?.[2], 'lugn1');
  assert.equal(re.exec('/media/dealers/skorpionlive/live-20261124-083200/lugn1.mp4')?.[2], 'lugn1');
  assert.equal(re.exec('/media/dealers/skorpionlive/live-20261124-083200/ck/deep/lugn1.mp4'), null);
});
