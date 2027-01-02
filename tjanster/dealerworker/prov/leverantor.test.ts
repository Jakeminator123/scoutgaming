// Köpet hos en påhittad leverantör, genom hela slingan i PGlite: ett stopp mitt i anropet, ett oklart svar och personens ja.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Leverantorssvar } from '@scout/grund-jobb';
import { JOBBKODER } from '../jobb/index.ts';
import { skickaTillLeverantor } from '../leverantor/skicka.ts';
import type { Leverantor } from '../leverantor/typer.ts';
import type { Jobbkod } from '../typer.ts';
import { jobbraden } from './hjalp.ts';
import { grinden, NAMN, varld } from './hjalp-leverantor.ts';

/** Bara skicka används här. anrop är payloaden i varje anrop. */
function pahittad(svara: (signal: AbortSignal) => Promise<Leverantorssvar>) {
  const anrop: unknown[] = [];
  const leverantor = {
    filer: () => [],
    skicka: (payload, signal) => (anrop.push(payload), svara(signal)),
    leta: async () => assert.fail('leta används inte här'),
    hamta: async () => assert.fail('hamta används inte här'),
    radera: async () => assert.fail('radera används inte här'),
  } satisfies Leverantor;
  return { anrop, leverantor };
}
/** Jobbkoden som köper när jobbet har ett köp. De andra jobben är vanliga. fore får jobbets id strax före köpet. */
const koper = (leverantor: Leverantor, medKop: ReadonlySet<string>, fore: (id: string) => void = () => {}): Jobbkod => async (val) => {
  const { id } = val.hamtat;
  if (medKop.has(id)) {
    fore(id);
    await skickaTillLeverantor(val, { [NAMN]: leverantor });
  }
  return { lage: 'klart' };
};

test('ett stopp mitt i anropet bryter det inte: numret sparas, jobbet är slut och inget skickas igen', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const id = await v.jobb(101, {});
  const [borjat, svar] = [Promise.withResolvers<AbortSignal>(), Promise.withResolvers<Leverantorssvar>()];
  const { anrop, leverantor } = pahittad((signal) => (borjat.resolve(signal), svar.promise));
  const kod = koper(leverantor, new Set([id]));
  const slinga = v.slinga(kod);
  const kor = slinga.kor();
  const signal = await borjat.promise;
  assert.deepEqual(await v.kopet(id), { lage: 'submitted', uppgift: null }, 'sparat före anropet');
  const stoppat = slinga.stoppa('stopp');
  await vanta(50);
  assert.equal(signal.aborted, false);
  svar.resolve({ svar: 'mottagen', uppgift: 'uppgift-1' });
  await stoppat;
  await kor;
  const { lage, fel } = await jobbraden(v.admin, id);
  assert.deepEqual([lage, fel], ['failed', 'stoppad']);
  assert.deepEqual(await v.kopet(id), { lage: 'submitted', uppgift: 'uppgift-1' });

  const nasta = await v.jobb(102);
  void v.slinga(kod).kor();
  await v.tills(nasta);
  assert.deepEqual([anrop, await v.kopet(id)], [[{}], { lage: 'submitted', uppgift: 'uppgift-1' }]);
});

test('ett stopp innan köpet är sparat skickar inget, också när det kommer medan köpet prövas, och jobbet är slut', { timeout: 120_000 }, async (t) => {
  for (const nar of ['före', 'medan']) {
    const v = await varld(t);
    const id = await v.jobb(101, {});
    const { anrop, leverantor } = pahittad(async () => ({ svar: 'mottagen', uppgift: 'uppgift-1' }));
    let stoppat: Promise<void> | undefined;
    const slinga = v.slinga(async (val) => {
      if (nar === 'före') stoppat = slinga.stoppa('stopp');
      // Leverantören slås upp i transaktionen som sparar köpet.
      await skickaTillLeverantor(val, {
        get [NAMN]() {
          stoppat ??= slinga.stoppa('stopp');
          return leverantor;
        },
      });
      return { lage: 'klart' };
    });
    await slinga.kor();
    await stoppat;
    const { lage, fel } = await jobbraden(v.admin, id);
    assert.deepEqual([lage, fel, anrop], ['failed', 'stoppad', []], nar);
    assert.deepEqual(await v.kopet(id), { lage: 'approved', uppgift: null }, nar);
  }
});

test('ett oklart svar ger ett enda anrop, också när slingan går vidare och startas om en dag senare', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const id = await v.jobb(101, {});
  const { anrop, leverantor } = pahittad(() => Promise.reject(new Error('anslutningen bröts')));
  const kod = koper(leverantor, new Set([id]));
  const slinga = v.slinga(kod);
  const kor = slinga.kor();
  await v.tills(id);
  await v.tills(await v.jobb(102));
  await slinga.stoppa('stopp');
  await kor;
  const nasta = await v.jobb(103);
  void v.slinga(kod, () => new Date(Date.now() + 86_400_000)).kor();
  await v.tills(nasta);
  const { lage, forsok, fel } = await jobbraden(v.admin, id);
  assert.deepEqual([lage, forsok, fel], ['failed', 1, 'leverantor']);
  assert.deepEqual([anrop, await v.kopet(id)], [[{}], { lage: 'unknown', uppgift: null }]);
  assert.doesNotMatch(JSON.stringify(v.rader), /anslutningen/);
});

test('bara en öppen grind, personens ja till leverantören, leverantören som köpet gäller och ett köp som ryms i taket ger ett anrop', { timeout: 120_000 }, async (t) => {
  const oppna = grinden(t);
  const v = await varld(t);
  const [bara, bada] = [await v.person(201, ['bygga-och-visa']), await v.person(202, ['bygga-och-visa', 'leverantor'])];
  const stangd = await v.jobb(107, { personId: bada });
  const fall = [
    [stangd, 'failed', 'leverantor'],
    [await v.jobb(101, { personId: bara }), 'failed', 'samtycke'],
    [await v.jobb(105, { senare: bada }), 'failed', 'samtycke'],
    [await v.jobb(102, { leverantor: 'leverantor-2' }), 'failed', 'leverantor'],
    [await v.jobb(103, { leverantor: 'constructor' }), 'failed', 'leverantor'],
    [await v.jobb(106, { hogst: 31 }), 'failed', 'leverantor'],
    [await v.jobb(104, { personId: bada }), 'succeeded', null],
  ] as const;
  const { anrop, leverantor } = pahittad(async () => ({ svar: 'mottagen', uppgift: 'uppgift-1' }));
  void v.slinga(koper(leverantor, new Set(fall.map(([id]) => id)), (id) => oppna(id !== stangd))).kor();
  for (const [id, ...vantat] of fall) {
    await v.tills(id);
    const { lage, fel } = await jobbraden(v.admin, id);
    assert.deepEqual([lage, fel], vantat);
    const kopet = await v.kopet(id);
    assert.equal(kopet?.uppgift, lage === 'succeeded' ? 'uppgift-1' : null);
    // Städningen kan redan ha stängt det som aldrig skickades.
    assert.ok((lage === 'succeeded' ? ['submitted'] : ['approved', 'failed']).includes(String(kopet?.lage)), String(kopet?.lage));
  }
  assert.equal(anrop.length, 1);
});

test('ingen riktig leverantör finns: mappen har sex filer, ingen når nätet, två betalda typer har en kod men ingen koppling, och bara skicka.ts når köpet', async () => {
  const rot = join(import.meta.dirname, '..');
  // En ny fil här är en leverantör eller en väg till en. LAS-MIG.md i grund/jobb säger vad som ska vara klart innan köpen öppnas.
  const mappen = (await readdir(join(rot, 'leverantor'))).toSorted();
  assert.deepEqual(mappen, ['film.ts', 'klient.ts', 'modell.ts', 'skicka.ts', 'typer.ts', 'underlag.ts']);
  // Klienterna får sin ledning som argument, och köpen sin koppling. Med något av det här hade de haft en egen.
  for (const fil of [...mappen.map((namn) => `leverantor/${namn}`), 'jobb/modellkop.ts', 'jobb/vyer.ts', 'jobb/yta.ts']) {
    assert.doesNotMatch(await readFile(join(rot, fil), 'utf8'), /\bfetch\b|\bWebSocket\b|node:(?:https?|http2|net|tls)\b|\b[a-z]+:\/\//i, fil);
  }
  // De kostnadsfria typerna. En betald typ får inte stå här, och en ny betald typ är ett köp till: den kräver ägarens ja.
  const FRIA = ['radera-person', 'ta-emot-docka', 'tvatta-bild', 'latta-varianter', 'baka-rorelser', 'filma-docka', 'red-ut-kop', 'las-tagning', 'kapa-tagning', 'rakna-kort', 'bygg-docka'];
  assert.deepEqual(Object.keys(JOBBKODER).filter((typ) => !FRIA.includes(typ)), ['kopa-vyer', 'kopa-yta']);
  const filer = (await readdir(rot, { recursive: true })).filter((fil) => fil.endsWith('.ts') && !fil.startsWith('prov')).map((fil) => fil.replaceAll('\\', '/'));
  const texter = new Map<string, string>();
  for (const fil of filer) texter.set(fil, await readFile(join(rot, fil), 'utf8'));
  const medText = (monster: RegExp): string[] => [...texter].filter(([, text]) => monster.test(text)).map(([fil]) => fil).sort();
  assert.deepEqual(medText(/\bskickaKop\b/), ['leverantor/skicka.ts']);
  assert.deepEqual(medText(/['"][^'"\n]*\bfilm\.ts['"]/), [], 'bara proven använder filmklienten');
  // Utan koppling tar jobbet slut innan något läses, se modell-kop.test.ts. Koderna görs därför utan argument, och på ett enda ställe.
  assert.deepEqual(medText(/\bskapaModelltjanst\b/), ['jobb/modellkop.ts', 'leverantor/modell.ts']);
  assert.deepEqual(medText(/\bskapaModellkop\b/), ['jobb/modellkop.ts', 'jobb/vyer.ts', 'jobb/yta.ts']);
  assert.deepEqual(medText(/\bskapaKopa\w+\(|\bkoppling\s*:\s*\(/), ['jobb/index.ts'], 'bara proven ger en koppling');
  assert.deepEqual(texter.get('jobb/index.ts')!.match(/\bskapaKopa\w+\(.*$/gm), ['skapaKopaVyer(),', 'skapaKopaYta(),']);
});
