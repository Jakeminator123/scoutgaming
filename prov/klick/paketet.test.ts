import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { oppnaPaket } from './paketet.ts';

const avtryck = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Filnamnen har ett ord som aldrig får synas i ett fel. */
const HEMLIGT = 'hemlig';

/** Ett eget paket i en egen mapp. `filmer` är manifestets sökväg och innehållet som manifestet och listan säger att filen har. */
function paketmapp(t: TestContext, filmer: Readonly<Record<string, string>>) {
  const rot = mkdtempSync(join(tmpdir(), `${HEMLIGT}-paket-`));
  t.after(() => rmSync(rot, { recursive: true }));
  const mapp = join(rot, 'paket');
  mkdirSync(join(mapp, 'L1'), { recursive: true });
  const manifest = JSON.stringify({ filmer: Object.entries(filmer).map(([fil, innehall]) => ({ fil, sha256: avtryck(innehall) })) });
  writeFileSync(join(mapp, 'manifest.json'), manifest);
  const lista = { rader: Object.values(filmer).map((innehall) => ({ avtryck: avtryck(innehall) })) };
  return { rot, mapp, lista, oppna: () => oppnaPaket(mapp, lista, { paket: avtryck(manifest) }) };
}

/** Nekas med meningen, och inget i felet säger var filen ligger. */
const nekas = (lofte: Promise<unknown>, mening: RegExp): Promise<void> =>
  assert.rejects(lofte, (fel: Error) => {
    assert.match(fel.message, mening);
    assert.ok(!fel.message.includes(HEMLIGT) && !/[\\/]/.test(fel.message), 'felet bär en sökväg');
    assert.equal(fel.cause, undefined, 'felet bär orsaken, som har sökvägen');
    return true;
  });

test('de tolv tecknen ger just den filmens byte', async (t) => {
  const { mapp, oppna } = paketmapp(t, { [`L1/${HEMLIGT}-1.mp4`]: 'ett', [`L1/${HEMLIGT}-2.mp4`]: 'två' });
  writeFileSync(join(mapp, 'L1', `${HEMLIGT}-1.mp4`), 'ett');
  writeFileSync(join(mapp, 'L1', `${HEMLIGT}-2.mp4`), 'två');
  const film = await oppna();
  for (const innehall of ['ett', 'två']) assert.equal(String(await film(avtryck(innehall).slice(0, 12))), innehall);
});

test('bara en film i listan går att nå, också när den står i manifestet', async (t) => {
  const { mapp, lista, oppna } = paketmapp(t, { [`L1/${HEMLIGT}.mp4`]: 'ett' });
  writeFileSync(join(mapp, 'L1', `${HEMLIGT}.mp4`), 'ett');
  const helt = avtryck('ett');
  const film = await oppna();
  for (const tecken of ['', helt, helt.slice(0, 11), helt.slice(0, 12).toUpperCase(), avtryck('två').slice(0, 12), `L1/${HEMLIGT}.mp4`, '../manifest.json']) {
    assert.equal(await film(tecken), null, tecken);
  }
  assert.ok(await film(helt.slice(0, 12)));
  lista.rader.length = 0;
  assert.equal(await (await oppna())(helt.slice(0, 12)), null);
});

test('.. och en absolut sökväg i manifestet leder aldrig ut ur mappen', async (t) => {
  const utanfor = mkdtempSync(join(tmpdir(), `${HEMLIGT}-`));
  t.after(() => rmSync(utanfor, { recursive: true }));
  const absolut = join(utanfor, 'absolut.mp4');
  writeFileSync(absolut, 'absolut');
  const { rot, oppna } = paketmapp(t, { [`../${HEMLIGT}.mp4`]: 'uppåt', [absolut]: 'absolut' });
  writeFileSync(join(rot, `${HEMLIGT}.mp4`), 'uppåt');
  const film = await oppna();
  for (const innehall of ['uppåt', 'absolut']) await nekas(film(avtryck(innehall).slice(0, 12)), /^Filmen [0-9a-f]{12} finns inte i paketets mapp\.$/);
});

test('en länk ut ur mappen nekas, också till en mapp som börjar med samma namn', async (t) => {
  const { rot, mapp, oppna } = paketmapp(t, { [`lank/${HEMLIGT}.mp4`]: 'ute' });
  mkdirSync(join(rot, 'paket-2'));
  writeFileSync(join(rot, 'paket-2', `${HEMLIGT}.mp4`), 'ute');
  // En junction kräver inga särskilda rättigheter på Windows, och är en vanlig länk på andra system.
  symlinkSync(join(rot, 'paket-2'), join(mapp, 'lank'), 'junction');
  await nekas((await oppna())(avtryck('ute').slice(0, 12)), /finns inte i paketets mapp/);
});

test('en film som saknas, är en mapp eller har andra byte nekas', async (t) => {
  const { mapp, oppna } = paketmapp(t, { [`L1/${HEMLIGT}-1.mp4`]: 'borta', [`L1/${HEMLIGT}-2.mp4`]: 'mapp', [`L1/${HEMLIGT}-3.mp4`]: 'rätt' });
  mkdirSync(join(mapp, 'L1', `${HEMLIGT}-2.mp4`));
  writeFileSync(join(mapp, 'L1', `${HEMLIGT}-3.mp4`), 'fel');
  const film = await oppna();
  await nekas(film(avtryck('borta').slice(0, 12)), /finns inte i paketets mapp/);
  await nekas(film(avtryck('mapp').slice(0, 12)), /går inte att läsa/);
  await nekas(film(avtryck('rätt').slice(0, 12)), /har ändrats sedan listan gjordes/);
});

test('ett annat paket än listans nekas, och en mapp som inte är ett paket', async (t) => {
  const { rot, mapp, lista } = paketmapp(t, {});
  await nekas(oppnaPaket(mapp, lista, { paket: avtryck('ett annat') }), /ett annat paket än det som listan är gjord ur/);
  // Utan egna värden gäller repots lista och kvitto.
  await nekas(oppnaPaket(mapp), /ett annat paket än det som listan är gjord ur/);
  await nekas(oppnaPaket(rot), /inget uppackat paket/);
  await nekas(oppnaPaket(join(rot, 'finns-inte')), /inget uppackat paket/);
});
