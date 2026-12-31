// Proven av den rena kontrollen av tider: node verktyg/prov.ts tjanster/dealerworker/film
// Proven som startar FFmpeg ligger i prov/klick/startat/film.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arJamn } from './ffmpeg.ts';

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
