// Hela vägen med den lokala filklienten: begär, ta bort, markera. De sex första fallen är omskrivna ur den gamla dealerns livscykel.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { skapaPrivatLager } from '../lager.ts';
import { skapaLokalKlient } from '../lokal.ts';
import { lasFilerForPekare } from '../pekare.ts';
import { skapaPubliktLager } from '../publikt.ts';
import { begarRadering, foraldralosa, kvarAttRadera, markeraRaderad, skrivGravsten } from '../radering.ts';
import { registreraFil } from '../register.ts';
import type { BlobKlient, Fil, Tillstandsrad } from '../typer.ts';
import { avtryck, bestall, efter, laggInUnderlag, medKod, MINUT, nyFil, nyttId, slutanrop } from './hjalp-register.ts';
import { lagen } from './hjalp-radering.ts';

const KVART = 15 * MINUT;
const SENT = efter(NU, KVART);

async function rigg(t: TestContext) {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const rot = await mkdtemp(join(tmpdir(), 'scout-radering-'));
  t.after(() => rm(rot, { recursive: true, force: true }));
  const lokal = skapaLokalKlient(join(rot, 'filer'));
  /** Sökvägarna som leverantören har fått ta bort, och det som ett prov vill göra just då. */
  const borttagna: string[] = [];
  let viaDel: (path: string) => Promise<void> = async () => {};
  const klient: BlobKlient = {
    ...lokal,
    async del(path, val) {
      borttagna.push(path);
      await viaDel(path);
      await lokal.del(path, val);
    },
  };
  const lager = skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp: join(rot, 'cache') });
  // En egen mapp, som i molnet: det ena lagret hittar aldrig det andras filer.
  const publikKlient = skapaLokalKlient(join(rot, 'publika'));
  const publikt = skapaPubliktLager({ klient: async () => publikKlient, nyckel: () => 'lokal' });

  /** Beställer och lägger upp filen hos leverantören, men avslutar inte. */
  const laggUpp = async (innehall: string): Promise<Tillstandsrad> => {
    const rad = await bestall(studio, innehall, NU);
    await lokal.put(rad.path, Buffer.from(innehall), { access: 'private', nyckel: 'lokal', contentType: 'image/webp', abortSignal: AbortSignal.timeout(30_000) });
    return rad;
  };
  const fil = async (innehall: string): Promise<Fil> => slutanrop(studio, lager, (await laggUpp(innehall)).id, NU);
  /** En docka i det publika lagret och i registret. */
  const docka = async (nr: number): Promise<Fil> => {
    const rad = nyFil({ id: nyttId(nr), slag: 'dockor', store: 'public', sha256: avtryck('docka'), bytes: 5, contentType: 'model/gltf-binary' });
    await publikt.spara(rad, Buffer.from('docka'));
    return transaktion(studio, (tx) => registreraFil(tx, rad));
  };
  const finnsHos = (klient: BlobKlient) => async (path: string): Promise<boolean> =>
    (await klient.head(path, { nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) })) !== null;
  const [finns, finnsPublikt] = [finnsHos(lokal), finnsHos(publikKlient)];
  const begar = (...filer: Fil[]): Promise<void> => transaktion(studio, (tx) => begarRadering(tx, { ids: filer.map(({ id }) => id) }));
  /** Det som städningen gör: tar det vars tillstånd har gått ut. Svaret är hur många rader den själv markerade. */
  const stada = async (
    nu: Date,
    markera = (id: string): Promise<boolean> => transaktion(worker, (tx) => markeraRaderad(tx, id, nu)),
    lagerFor = ({ store }: Fil) => (store === 'public' ? publikt : lager),
  ): Promise<number> => {
    let antal = 0;
    for (const fil of await kvarAttRadera(worker)) {
      if (fil.vantarTill && fil.vantarTill.getTime() > nu.getTime()) continue;
      await lagerFor(fil).taBort(fil);
      if (await markera(fil.id)) antal += 1;
    }
    return antal;
  };
  const lage = async (id: string) => (await lagen(pool)).get(id);
  return { studio, worker, lager, laggUpp, fil, docka, finns, finnsPublikt, begar, stada, lage, borttagna, vidDel: (gor: typeof viaDel) => (viaDel = gor) };
}

/** Grannen ligger kvar hos leverantören, i registret och går att peka på. */
async function kvar(studio: Databaspool, finns: (path: string) => Promise<boolean>, granne: Fil): Promise<void> {
  assert.equal(await finns(granne.path), true);
  assert.deepEqual(await transaktion(studio, (tx) => lasFilerForPekare(tx, [granne])), [granne]);
}

test('tillståndet håller filen i 15 minuter, men begäran gäller genast', async (t) => {
  const { studio, fil, finns, begar, stada, lage, borttagna } = await rigg(t);
  const [bild, granne] = [await fil('bild'), await fil('granne')];
  await begar(bild);
  await assert.rejects(transaktion(studio, (tx) => lasFilerForPekare(tx, [bild])), medKod('saknas'));

  assert.equal(await stada(efter(SENT, -1)), 0);
  assert.deepEqual(borttagna, []);
  assert.equal(await finns(bild.path), true);

  assert.equal(await stada(SENT), 1);
  assert.deepEqual(borttagna, [bild.path]);
  assert.equal(await finns(bild.path), false);
  assert.deepEqual((await lage(bild.id))?.borta, SENT);
  await kvar(studio, finns, granne);
});

test('begäran är sparad före anropet till leverantören, och raden markeras efteråt', async (t) => {
  const { studio, worker, fil, begar, stada, lage, vidDel } = await rigg(t);
  const bild = await fil('bild');
  await begar(bild);
  const sedda: unknown[] = [];
  vidDel(async () => {
    // Ny fråga utanför varje transaktion: bara det som är sparat syns.
    const { rows } = await worker.query('SELECT delete_requested_at IS NOT NULL AS begard, deleted_at FROM studio.assets WHERE id = $1', [bild.id]);
    sedda.push(...rows);
    await assert.rejects(transaktion(studio, (tx) => lasFilerForPekare(tx, [bild])), medKod('saknas'));
  });
  assert.equal(await stada(SENT), 1);
  assert.deepEqual(sedda, [{ begard: true, deleted_at: null }]);
  assert.ok((await lage(bild.id))?.borta);
});

test('leverantörens fel lämnar begäran kvar, och nästa försök tar samma fil', async (t) => {
  const { studio, fil, finns, begar, stada, lage, borttagna, vidDel } = await rigg(t);
  const [bild, granne] = [await fil('bild'), await fil('granne')];
  await begar(bild);
  vidDel(async () => {
    throw new Error('svar från leverantören');
  });
  await assert.rejects(stada(SENT), medKod('lagring'));
  assert.equal((await lage(bild.id))?.borta, null);
  assert.equal(await finns(bild.path), true);

  vidDel(async () => {});
  assert.equal(await stada(efter(SENT, MINUT)), 1);
  assert.deepEqual([...new Set(borttagna)], [bild.path]);
  assert.equal(await finns(bild.path), false);
  await kvar(studio, finns, granne);
});

test('faller databasen efter att filen är borta går det att göra om', async (t) => {
  const { fil, finns, begar, stada, lage } = await rigg(t);
  const bild = await fil('bild');
  await begar(bild);
  await assert.rejects(stada(SENT, () => Promise.reject(new Error('databasen svarar inte'))), { message: 'databasen svarar inte' });
  assert.equal(await finns(bild.path), false);
  assert.equal((await lage(bild.id))?.borta, null, 'raden är fortfarande kvar att radera');
  assert.equal(await stada(efter(SENT, MINUT)), 1);
  assert.equal(await stada(efter(SENT, 2 * MINUT)), 0);
});

test('en publik fil markeras aldrig som borta efter ett anrop till det privata lagret', async (t) => {
  const { studio, lager, fil, docka, finns, finnsPublikt, begar, stada, lage } = await rigg(t);
  const [bort, granne, privat] = [await docka(921), await docka(922), await fil('granne')];
  await begar(bort);
  await assert.rejects(stada(SENT, undefined, () => lager), medKod('ogiltigt'));
  assert.equal(await finnsPublikt(bort.path), true);
  assert.equal((await lage(bort.id))?.borta, null, 'raden är fortfarande kvar att radera');

  assert.equal(await stada(SENT), 1);
  assert.equal(await finnsPublikt(bort.path), false);
  assert.ok((await lage(bort.id))?.borta);
  await kvar(studio, finnsPublikt, granne);
  await kvar(studio, finns, privat);
});

test('ett gammalt tillstånd väcker inget, varken före eller efter att filen är borta', async (t) => {
  const { studio, lager, fil, begar, stada, lage } = await rigg(t);
  const bild = await fil('bild');
  await begar(bild);
  // Efter raderingen finns ingen fil att läsa, så då nekar redan lagret. Registret prövas därför för sig.
  for (const vad of ['begärd', 'borta']) {
    if (vad === 'borta') assert.equal(await stada(SENT), 1);
    const fore = await lage(bild.id);
    await assert.rejects(slutanrop(studio, lager, bild.id, NU), medKod('saknas'), vad);
    await assert.rejects(transaktion(studio, (tx) => registreraFil(tx, bild)), medKod('saknas'), vad);
    await begar(bild);
    assert.deepEqual(await lage(bild.id), fore, vad);
  }
});

test('två raderingar samtidigt ger en: filen är borta och raden markeras en gång', async (t) => {
  const { studio, fil, finns, begar, stada } = await rigg(t);
  const [bild, granne] = [await fil('bild'), await fil('granne')];
  await Promise.all([begar(bild), begar(bild)]);
  const antal = await Promise.all([stada(SENT), stada(SENT)]);
  assert.deepEqual(antal.sort(), [0, 1]);
  assert.equal(await finns(bild.path), false);
  await kvar(studio, finns, granne);
});

test('en avbruten uppladdning blir en föräldralös fil, får en gravsten och försvinner', async (t) => {
  const { studio, worker, laggUpp, fil, finns, stada, lage, borttagna } = await rigg(t);
  const [avbruten, granne] = [await laggUpp('avbruten'), await fil('granne')];
  const stadaForaldralosa = async (nu: Date): Promise<string[]> => {
    const hittade = await foraldralosa(worker, { fore: nu });
    for (const { tillstandId } of hittade) await transaktion(worker, (tx) => skrivGravsten(tx, { tillstandId, nu }));
    return hittade.map(({ path }) => path);
  };
  assert.deepEqual(await stadaForaldralosa(SENT), []);
  assert.equal(await stada(SENT), 0);
  assert.equal(await finns(avbruten.path), true);

  const dygnet = efter(SENT, 24 * 60 * MINUT);
  assert.deepEqual(await stadaForaldralosa(dygnet), [avbruten.path]);
  assert.equal(await stada(dygnet), 1);
  assert.equal(await finns(avbruten.path), false);
  assert.deepEqual(borttagna, [avbruten.path]);
  assert.deepEqual(await lage(avbruten.id), { begard: dygnet, borta: dygnet });
  assert.deepEqual(await stadaForaldralosa(efter(dygnet, MINUT)), [], 'listas inte igen');
  await kvar(studio, finns, granne);
});
