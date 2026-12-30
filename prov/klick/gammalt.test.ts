import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Rad } from '@scout/innehall-rorelser/paket/format';
import { oppnaGammalt } from './gammalt.ts';

const avtryck = (text: string): string => createHash('sha256').update(text).digest('hex');
const tolv = (text: string): string => avtryck(text).slice(0, 12);

/** Filnamnen har ett ord som aldrig får synas i ett fel. */
const HEMLIGT = 'hemlig';

type Klipp = { film: string; filmen: string; spar: string; sparet: string; fran?: string; till?: string };

/** En egen gammal mapp med bara registret i. `filmen` och `sparet` är innehållet som registret säger att filerna har. */
function gammalMapp(t: TestContext, klippen: readonly Klipp[]) {
  const rot = mkdtempSync(join(tmpdir(), `${HEMLIGT}-gammal-`));
  t.after(() => rmSync(rot, { recursive: true }));
  const mapp = join(rot, 'games');
  const bas = join(mapp, 'material', 'bas');
  mkdirSync(bas, { recursive: true });
  const klipp = klippen.map(({ film, filmen, spar, sparet, fran = 'S1', till = 'S2' }) => ({
    niva: 1, id: HEMLIGT, film, sha256: avtryck(filmen), spar, sparSha256: avtryck(sparet), fps: 30, fran, till,
  }));
  writeFileSync(join(bas, 'grunddocka.json'), JSON.stringify({ filmer: [{ niva: 1, film: `bas/${HEMLIGT}.mp4` }], klipp }));
  return { rot, mapp, bas };
}
const ettKlipp = (byt: Partial<Klipp> = {}): Klipp => ({ film: 'bas/film.mp4', filmen: 'film', spar: 'bas/spar.json', sparet: 'spår', ...byt });

const rad = (fran: string, till: string): Rad => ({ avtryck: avtryck(fran + till), kategori: 'x', mapp: 'x', fran, till, rutor: 2, segment: [] });
const POSER = { a: { ankare: 'S1' }, b: { ankare: 'S2' } };
/** Letar efter en giv, så att klippets spår öppnas. */
const lasSparet = async (mapp: string): Promise<unknown> => (await oppnaGammalt(mapp, POSER)).giv('P2H1C1', rad('a', 'b'), [rad('a', 'b')]);

/** Nekas med meningen, och inget i felet säger var filen ligger. */
const nekas = (lofte: Promise<unknown>, mening: RegExp): Promise<void> =>
  assert.rejects(lofte, (fel: Error) => {
    assert.match(fel.message, mening);
    assert.ok(!fel.message.includes(HEMLIGT) && !/[\\/]/.test(fel.message), 'felet bär en sökväg');
    assert.equal(fel.cause, undefined, 'felet bär orsaken, som har sökvägen');
    return true;
  });

test('de tolv tecknen ger just den filmens byte, och bara en film i registret går att nå', async (t) => {
  const { mapp, bas } = gammalMapp(t, [ettKlipp(), ettKlipp({ film: 'bas/film-2.mp4', filmen: 'film 2' })]);
  writeFileSync(join(bas, 'film.mp4'), 'film');
  writeFileSync(join(bas, 'film-2.mp4'), 'film 2');
  writeFileSync(join(bas, 'spar.json'), 'spår');
  const { film } = await oppnaGammalt(mapp);
  for (const innehall of ['film', 'film 2']) assert.equal(Buffer.from((await film(tolv(innehall)))!).toString(), innehall);
  // Spåret står i registret, men det är ingen film.
  for (const tecken of ['', avtryck('film'), tolv('film').slice(1), tolv('okänd'), tolv('spår'), 'bas/film.mp4', '../grunddocka.json']) {
    assert.equal(await film(tecken), null, tecken);
  }
});

test('.. och en absolut sökväg i registret leder aldrig ut ur mappen, varken för film eller spår', async (t) => {
  const utanfor = mkdtempSync(join(tmpdir(), `${HEMLIGT}-`));
  t.after(() => rmSync(utanfor, { recursive: true }));
  const absolut = join(utanfor, `${HEMLIGT}.x`);
  writeFileSync(absolut, 'ute');
  // `..` når en fil bredvid materialet, i den utpekade mappen men utanför registrets.
  for (const vag of [`../${HEMLIGT}.x`, `../../${HEMLIGT}.x`, absolut]) {
    const { rot, mapp, bas } = gammalMapp(t, [ettKlipp(), ettKlipp({ film: vag, filmen: 'ute', spar: vag, sparet: 'ute', fran: 'S2' })]);
    writeFileSync(join(bas, 'film.mp4'), 'film');
    for (const mal of [mapp, rot]) writeFileSync(join(mal, `${HEMLIGT}.x`), 'ute');
    await nekas((await oppnaGammalt(mapp)).film(tolv('ute')), /^Filmen [0-9a-f]{12} finns inte i den gamla mappen\.$/);
    const { giv } = await oppnaGammalt(mapp, { ...POSER, c: { ankare: 'S2' } });
    await nekas(giv('P2H1C1', rad('a', 'b'), [rad('c', 'b')]), /^Spåret [0-9a-f]{12} finns inte i den gamla mappen\.$/);
  }
});

test('en länk ut ur mappen nekas, för film och spår', async (t) => {
  const { rot, mapp, bas } = gammalMapp(t, [
    ettKlipp({ spar: `bas/lank/${HEMLIGT}.json` }),
    ettKlipp({ film: `bas/lank/${HEMLIGT}.mp4`, filmen: 'ute' }),
  ]);
  writeFileSync(join(bas, 'film.mp4'), 'film');
  mkdirSync(join(rot, 'games-2'));
  writeFileSync(join(rot, 'games-2', `${HEMLIGT}.mp4`), 'ute');
  writeFileSync(join(rot, 'games-2', `${HEMLIGT}.json`), 'spår');
  // En junction kräver inga särskilda rättigheter på Windows, och är en vanlig länk på andra system.
  symlinkSync(join(rot, 'games-2'), join(bas, 'lank'), 'junction');
  await nekas((await oppnaGammalt(mapp)).film(tolv('ute')), /^Filmen .* finns inte i den gamla mappen/);
  await nekas(lasSparet(mapp), /^Spåret .* finns inte i den gamla mappen/);
});

test('en film eller ett spår med andra byte än registrets nekas', async (t) => {
  const { mapp, bas } = gammalMapp(t, [ettKlipp()]);
  writeFileSync(join(bas, 'film.mp4'), 'fel');
  writeFileSync(join(bas, 'spar.json'), 'fel');
  await nekas((await oppnaGammalt(mapp)).film(tolv('film')), /^Filmen [0-9a-f]{12} har ändrats sedan registret skrevs\.$/);
  await nekas(lasSparet(mapp), /^Spåret [0-9a-f]{12} har ändrats sedan registret skrevs\.$/);
});

test('en film eller ett spår som är en mapp går inte att läsa', async (t) => {
  const { mapp, bas } = gammalMapp(t, [ettKlipp()]);
  mkdirSync(join(bas, 'film.mp4'));
  mkdirSync(join(bas, 'spar.json'));
  await nekas((await oppnaGammalt(mapp)).film(tolv('film')), /^Filmen [0-9a-f]{12} går inte att läsa\.$/);
  await nekas(lasSparet(mapp), /^Spåret [0-9a-f]{12} går inte att läsa\.$/);
});

test('en mapp utan register, med ett trasigt register eller utan färdiga filmer nekas', async (t) => {
  const { rot, mapp, bas } = gammalMapp(t, [ettKlipp({ film: `bas/${HEMLIGT}.mp4` })]);
  await nekas(oppnaGammalt(mapp), /inga färdiga filmer/);
  await nekas(oppnaGammalt(rot), /inget register/);
  await nekas(oppnaGammalt(join(rot, 'finns-inte')), /inget register/);
  // Felet från JSON.parse citerar filen.
  for (const trasigt of [`${HEMLIGT} {`, 'null', '{}']) {
    writeFileSync(join(bas, 'grunddocka.json'), trasigt);
    await nekas(oppnaGammalt(mapp), /inget register/);
  }
});
