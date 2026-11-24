import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
process.env.ELEVENLABS_VIDEO_KEY = 'test-key'; process.env.DRAGGE_RUNPOD_API_KEY = 'test-key';
const { draggeSay, voiceSettings } = await import('../server/dragge-voice.mjs');

// Records the ElevenLabs request; RunPod answers at once with an empty clip.
function fakeFetch(seen) {
  return async (url, opts) => {
    if (url.includes('elevenlabs')) { seen.push({ url, body: JSON.parse(opts.body) }); return { ok: true, arrayBuffer: async () => new ArrayBuffer(4800) }; }
    return { json: async () => ({ status: 'COMPLETED', output: { mp4_b64: '', frames: 1 } }) };
  };
}

test('Paow speaks with her own voice and the reads Kevin picked (sv eleven_v3, en looser v2)', async () => {
  const dir = path.join(os.tmpdir(), 'dealer-voice-test');
  for (const [dealer, language] of [['paow', 'en'], ['paow', 'sv']]) {
    const seen = [];
    await draggeSay('Place your bets.', language, dir, { fetchImpl: fakeFetch(seen), dealer });
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0].body.voice_settings, voiceSettings(dealer, language));
    assert.equal(seen[0].body.model_id, dealer === 'paow' && language === 'sv' ? 'eleven_v3' : 'eleven_multilingual_v2');
  }
  assert.deepEqual(voiceSettings('paow', 'en'), { stability: 0.38, similarity_boost: 0.8, style: 0.3, use_speaker_boost: true });
});

test("Astrid 2.0 speaks in Astrid's own Cartesia voice (never ElevenLabs) and has no rest-image lip sync: only the moving one draws her mouth", async () => {
  const seen = [], said = [];
  const { useCartesia, draggeVoice, draggeVoiceReady } = await import('../server/dragge-voice.mjs');
  useCartesia(async (text, language) => { said.push([text, language]); return Buffer.alloc(4800); });
  assert.equal(draggeVoiceReady('astrid2'), true);
  const pcm = await draggeVoice('Congratulations, Kevin!', 'en', { fetchImpl: fakeFetch(seen), dealer: 'astrid2' });
  assert.equal(pcm.length, 4800);
  assert.deepEqual(said, [['Congratulations, Kevin!', 'en']]);
  await assert.rejects(draggeSay('Place your bets.', 'en', path.join(os.tmpdir(), 'dealer-voice-test'), { fetchImpl: fakeFetch(seen), dealer: 'astrid2' }), /no rest-image lip sync/);
  assert.equal(seen.length, 0, 'no ElevenLabs call');
});

// Kevin 24 Nov: Skorpion Live (the voice Kevin gave him) and the Betsson girl (a voice chosen until Kevin picks one), both in
// the game's own ElevenLabs account; Adebayor's stays in Impactwin's (keyEnv).
test("Skorpion Live and the Betsson girl speak with their own ElevenLabs voices, from the game's own key, in Swedish and English", async () => {
  const { draggeVoice, draggeVoiceReady, hasVoice } = await import('../server/dragge-voice.mjs');
  const saved = process.env.ELEVENLABS_IMPACTWIN_KEY; process.env.ELEVENLABS_IMPACTWIN_KEY = 'impactwin-key';
  try {
    const voices = {}, keys = {};
    for (const [dealer, language] of [['skorpionlive', 'en'], ['skorpionlive', 'sv'], ['betssondam', 'en'], ['betssondam', 'sv'], ['adebayor', 'en'], ['paow', 'sv'], ['paow', 'en']]) {
      const seen = [];
      const fetchImpl = async (url, opts) => { seen.push({ url, key: opts.headers['xi-api-key'], body: JSON.parse(opts.body) }); return { ok: true, arrayBuffer: async () => new ArrayBuffer(4800) }; };
      assert.ok(hasVoice(dealer) && draggeVoiceReady(dealer), dealer);
      assert.ok((await draggeVoice('Welcome to the table.', language, { fetchImpl, dealer })).length > 0, `${dealer} ${language}: a voice`);
      assert.equal(seen.length, 1);
      (voices[dealer] ??= new Set()).add(/text-to-speech\/([A-Za-z0-9]+)\?/.exec(seen[0].url)[1]); keys[dealer] = seen[0].key;
      if (dealer === 'paow') continue;
      assert.equal(seen[0].body.model_id, 'eleven_multilingual_v2', dealer);
      assert.equal(seen[0].body.language_code, language, `${dealer}: the table's language`);
      assert.deepEqual(seen[0].body.voice_settings, voiceSettings(dealer, language));
    }
    assert.deepEqual([...voices.skorpionlive], ['fpeUuNZbcfZX5VywXrB1'], 'the voice Kevin gave him');
    assert.deepEqual([...voices.betssondam], ['qajvyMifhFNuvViU0iRl']);
    assert.equal(keys.skorpionlive, 'test-key'); assert.equal(keys.betssondam, 'test-key'); assert.equal(keys.adebayor, 'impactwin-key');
    const owner = new Map();   // no dealer speaks with another dealer's voice
    for (const [dealer, set] of Object.entries(voices)) for (const v of set) { assert.ok((owner.get(v) ?? dealer) === dealer, `${v}: ${owner.get(v)} and ${dealer}`); owner.set(v, dealer); }
  } finally { if (saved === undefined) delete process.env.ELEVENLABS_IMPACTWIN_KEY; else process.env.ELEVENLABS_IMPACTWIN_KEY = saved; }
});

test('a dealer drawn by the moving lip sync only buys no voice for a rest-image clip that cannot be made', async () => {
  for (const dealer of ['skorpionlive', 'betssondam', 'adebayor']) {
    const seen = [];
    await assert.rejects(draggeSay('Place your bets.', 'en', path.join(os.tmpdir(), 'dealer-voice-test'), { fetchImpl: fakeFetch(seen), dealer }), /no rest-image lip sync/);
    assert.equal(seen.length, 0, `${dealer}: no ElevenLabs call`);
  }
});
