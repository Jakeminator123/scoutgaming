// Dealer Factorys RunPod-bakning (dealer-factory/dealer_factory/runpod_bake.py, `cli.py speech-runpod`): Pythonproven
// i test/python kör anroparen mot workerns riktiga kontrakt (services/moving-gpu-worker/bake.py) utan GPU, nät eller
// nycklar, och deklarationen som anroparen skriver provas här mot repots recordedSpeech-kontrakt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeRecordedSpeech } from '../../../packages/presentation/contracts/recorded-speech.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function findPython() {
  for (const command of ['python3', 'python']) {
    const probe = spawnSync(command, ['-c', 'import sys; print(sys.version_info >= (3, 11))'], { encoding: 'utf8' });
    if (probe.status === 0 && probe.stdout.trim() === 'True') return command;
  }
  return null;
}
const python = findPython();
const skip = python ? false : 'Python 3.11 eller senare saknas';

test('the bake caller and the worker agree on job, bank, plan and result (Python suite)', { skip }, () => {
  const run = spawnSync(python, ['-B', '-m', 'unittest', 'discover', '-s', 'services/studio-worker/test/python'],
    { cwd: root, encoding: 'utf8', timeout: 180_000 });
  assert.equal(run.status, 0, run.stderr.slice(-4000));
  assert.match(run.stderr, /\nOK/);
});

test('the written declaration is an embedded MP4 take pending source check and review', { skip }, () => {
  const run = spawnSync(python, ['-B', 'services/studio-worker/test/python/declaration_sample.py'],
    { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(run.status, 0, run.stderr);
  const declaration = JSON.parse(run.stdout);
  const normalized = normalizeRecordedSpeech(declaration, { dealerId: 'vera-v1', lineId: 'placebets', videoSha256: 'b'.repeat(64) });
  assert.equal(normalized.sourceKind, 'embedded-mp4-av');
  assert.deepEqual([normalized.source.status, normalized.review.status], ['pending', 'pending']);
  assert.deepEqual([normalized.videoTrackId, normalized.audioTrackId, normalized.entryPose, normalized.exitPose], [1, 2, 'VILA', 'VILA']);
  assert.equal(normalized.exactText, 'Lägg era insatser, tack.');
});

// Admins Mät speltid nekade workerns MP4 6 nov (ljudspårets tkhd en tick längre än edit-listan). Anroparen skriver om
// behållaren; den omskrivna filen ska passera Admins egen mätning med samma rutor och spår.
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
test('the written take passes Admin speech timing (Mät speltid)', { skip: skip || (!ffmpeg && 'ffmpeg saknas') }, async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { inspectMp4Timing } = await import('../../../apps/studio/lib/mp4-media-timing.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'normalize-'));
  try {
    const run = spawnSync(python, ['-B', 'services/studio-worker/test/python/normalize_sample.py', dir],
      { cwd: root, encoding: 'utf8', timeout: 120_000 });
    assert.equal(run.status, 0, run.stderr);
    const bytes = readFileSync(run.stdout.trim());
    const timing = inspectMp4Timing((start, end) => bytes.subarray(start, end), bytes.length);
    assert.deepEqual([timing.video.trackId, timing.video.frameCount, timing.video.fps], [1, 49, 24]);
    assert.deepEqual(timing.audio.map((track) => track.trackId), [2]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
