// Provtagningens figur, utan FFmpeg. Hela vägen från filmen till kartan provas i startat/film och startat/studion.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FIGUREN, provfoljden, SVANGEN } from './filmdealern.ts';

/** Filmens storlek. Formen är kamerans, annars blir filmen aldrig klipp. */
const BILD = { bredd: 640, hojd: 360 };

test('figuren täcker aldrig ett kort som delas ut i provtagningen, för det är kortet som ägaren ska se', () => {
  const lagda = provfoljden().foljd.flatMap((avtryck) => LISTA.rader.find((rad) => rad.avtryck === avtryck)!.kort ?? []).flatMap(({ lagger }) => lagger ?? []);
  assert.ok(lagda.length > 0, 'provtagningen delar inget kort');
  const { kropp, huvud, hand } = FIGUREN;
  const ytor = [kropp, huvud, { x: hand.x - SVANGEN.x, y: hand.y - SVANGEN.y, bredd: hand.bredd + 2 * SVANGEN.x, hojd: hand.hojd + 2 * SVANGEN.y }];
  for (const kort of lagda) {
    const horn = kortHorn(kortplats(kort)).map((punkt) => tillBild(punkt, MATT.kamera)!);
    const [x, y] = [horn.map((en) => (en.x * BILD.bredd) / MATT.kamera.bild.bredd), horn.map((en) => (en.y * BILD.hojd) / MATT.kamera.bild.hojd)];
    for (const yta of ytor) {
      const bredvid = Math.min(...x) >= yta.x + yta.bredd || Math.max(...x) <= yta.x || Math.min(...y) >= yta.y + yta.hojd || Math.max(...y) <= yta.y;
      assert.ok(bredvid, `${kort}: ${JSON.stringify(yta)}`);
    }
  }
  for (const { x, y, bredd, hojd } of ytor) assert.ok(x >= 0 && y >= 0 && x + bredd <= BILD.bredd && y + hojd <= BILD.hojd, 'figuren ryms i bilden');
});
