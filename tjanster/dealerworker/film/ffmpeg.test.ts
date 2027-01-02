// Proven av det som inte behöver FFmpeg: node verktyg/prov.ts tjanster/dealerworker/film
// Proven som startar FFmpeg ligger i prov/klick/startat/film.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { antalTradar } from '../steg.ts';
import { arJamn, tradar } from './ffmpeg.ts';
import { kapstorlek } from './kapa.ts';

test('utan fast antal får programmet lika många trådar som förut, och ett fast antal gäller på varje dator', () => {
  const datorns = antalTradar();
  assert.deepEqual(tradar('-threads'), datorns === null ? [] : ['-threads', String(datorns)]);
  assert.deepEqual(tradar('-threads', 1), ['-threads', '1']);
});

test('klippet är högst 1280 brett, förstoras aldrig, har jämna mått och ryms i en telefon med masken under', () => {
  for (const [bredd, hojd, vantat] of [
    [1280, 720, [1280, 720]], [1920, 1080, [1280, 720]], [3840, 2160, [1280, 720]], [1728, 972, [1280, 720]],
    [160, 90, [160, 90]], [161, 91, [160, 90]], [1279, 719, [1278, 718]],
    // Höga bilder kommer över taket vid full bredd.
    [1280, 960, [1216, 912]], [1080, 1920, [776, 1378]],
  ] as const) {
    const bild = kapstorlek({ bredd, hojd });
    assert.deepEqual([bild.bredd, bild.hojd], vantat, `${bredd} x ${hojd}`);
  }
});

test('tider som står still är ingen jämn takt', () => {
  assert.equal(arJamn([0, 0, 0, 0, 0]), false);
  assert.equal(arJamn([512, 512]), false);
});

test('tider som går bakåt är ingen jämn takt', () => {
  assert.equal(arJamn([160, 120, 80, 40, 0]), false);
  // Första och sista tiden ser rätt ut, men två rutor har bytt plats.
  assert.equal(arJamn([0, 80, 40, 120, 160]), false);
  // Den sista rutan är tillbaka där den första var.
  assert.equal(arJamn([0, 40, 80, 40, 0]), false);
});

test('två rutor på samma tid mitt i en jämn film är ingen jämn takt', () => {
  assert.equal(arJamn([0, 40, 40, 120, 160]), false);
  // Så grov tidsenhet att ett steg fel är en hel ruta: då är det ingen avrundning.
  assert.equal(arJamn([0, 1, 1, 3, 4]), false);
});

test('en enda ruta är jämn, var den än ligger', () => {
  assert.equal(arJamn([0]), true);
  assert.equal(arJamn([512]), true);
});

test('jämna filmer med avrundade tider är jämna, också när de inte börjar på noll', () => {
  for (const takt of [24, 25, 30, 60, 30_000 / 1001]) {
    // 1 000 är tidsenheten i MKV, 90 000 är vanlig i MP4.
    for (const enhet of [1_000, 90_000]) {
      for (const start of [0, 67]) {
        const tider = Array.from({ length: 600 }, (_, i) => start + Math.round((i * enhet) / takt));
        assert.equal(arJamn(tider), true, `${takt} rutor per sekund, tidsenhet ${enhet}, start ${start}`);
      }
    }
  }
});
