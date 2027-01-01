// De påhittade spåren till rörelseprovet och startprogrammets inläggning av dem, mot en egen databas och en egen filmapp. Att
// dealerworkern bakar dem prövas i tjanster/dealerworker/jobb. Fallen går i ordning och delar databasen.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { type Databaspool, skapaPool } from '@scout/grund-databas';
import { skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { kortplats } from '@scout/innehall-bord/platser';
import { delUr, franSkon, medNyckel } from '@scout/innehall-dockor/prova-docka';
import { lasBakning } from '@scout/innehall-rigg/bakfil';
import type { Rorelse, Ruta } from '@scout/innehall-rorelser/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { lasSparUrLagret } from '@scout/innehall-rorelser/paket/lagret';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { PROVETS_RADER } from '@scout/tjanster-dealerworker/jobb/dockan';
import { laggInProvlistan } from './startat/studion/provlistan.ts';
import { startaDatabas } from './startprogram/databasen.ts';
import { skrivDockmapp } from './startprogram/dockmapp.ts';
import { laggInRorelseprovet } from './startprogram/rorelseprovet.ts';
import type { Databas } from './startprogram/typer.ts';

let databas: Databas;
let worker: Databaspool;
let admin: Databaspool;
let mapp: string;

before(async () => {
  databas = await startaDatabas();
  const { ca } = databas;
  worker = skapaPool({ adress: databas.dealerworker, ca, max: 1, namn: 'provpaket' });
  admin = skapaPool({ adress: databas.migrator, ca, max: 1, namn: 'provpaket' });
  // Den verkliga sökvägen: lagrets cache tar ingen mapp med en länk i sig.
  mapp = await realpath(await mkdtemp(join(tmpdir(), 'scout-provpaket-')));
});
after(async () => {
  await Promise.allSettled([worker?.end(), admin?.end()]);
  await databas?.stang();
  if (mapp) await rm(mapp, { recursive: true, force: true, maxRetries: 5 });
});

const filmapp = (): string => join(mapp, 'filer');
/** Allt som inläggningen kan ha sparat: filerna i lagret, och raderna om filer och rörelser. */
async function sparat(): Promise<{ filer: string[]; rader: string[]; rorelser: { handling: string; handbyte: number | null }[] }> {
  const filer = (await readdir(filmapp(), { recursive: true, withFileTypes: true })).filter((post) => post.isFile()).map(({ name }) => name).sort();
  const { rows: rader } = await admin.query<{ id: string }>("SELECT id FROM studio.assets WHERE kind = 'rorelser' ORDER BY id");
  const { rows: rorelser } = await admin.query<{ handling: string; handbyte: number | null }>(
    'SELECT m.action AS handling, v.handover_frame AS handbyte FROM studio.motions m JOIN studio.motion_versions v ON v.motion_id = m.id ORDER BY m.action, m.id');
  return { filer, rader: rader.map(({ id }) => id), rorelser };
}

test('spåren läses ur lagret som rollen dealerworker, och blir provets fem rörelser som hänger ihop', async () => {
  await laggInRorelseprovet(databas, { filmapp: filmapp(), medRader: false });
  assert.deepEqual((await sparat()).rorelser, [], 'med --med-spel läggs inga rader in här');

  const lager = skapaPrivatLager({ klient: async () => skapaLokalKlient(filmapp()), nyckel: () => 'lokal', cacheMapp: join(mapp, 'cache') });
  const rorelser: Rorelse[] = [];
  for (const rad of PROVETS_RADER) {
    const kedjan = [...new Set(rad.kedja.map(({ avtryck }) => avtryck))];
    const spar = await lasSparUrLagret({ db: worker, lager }, LISTA, KVITTO, { klipp: kedjan });
    // Samma räkning och samma nej som `provenUr` i dealerworkern, som saknar en dörr hit.
    const film = LISTA.rader.find(({ avtryck, handling }) => kedjan.includes(avtryck) && handling === rad.handling)!;
    const { rorelse } = medNyckel(rad.handling === 'ge-kort'
      ? { vad: 'given', avtryck: film.avtryck, rorelse: franSkon(spar.helGiv(kedjan, { id: 'giv', version: 1, namn: 'given' })) }
      : delUr(LISTA, spar.klipp(film.avtryck), film, rad.handling));
    assert.deepEqual([rorelse.fran, rorelse.till, rorelse.spar.frames.length], [rad.fran, rad.till, rad.rutor], rorelse.id);
    rorelser.push(rorelse);
  }

  const given = rorelser.find(({ handling }) => handling === 'ge-kort')!;
  const { frames, leavesShoe } = given.spar;
  assert.equal(given.handbyte, PROVETS_RADER.find(({ handling }) => handling === 'ge-kort')!.kedja[0]!.rutor - 1, 'dragets sista ruta');
  assert.ok(leavesShoe! < given.handbyte! && given.handbyte! < given.landning!);
  const { mitt } = kortplats('P4H1C1');
  assert.ok(Math.hypot(...frames[given.landning!]!.card!.c.map((x, i) => x - mitt[i]!)) < 1e-5, 'kortet ligger på sin plats');

  // Dockan hoppar varken i en skarv eller mellan två rutor.
  const handleder = ({ R, L }: Ruta): number[] => [...R.w, ...L.w];
  const storst = (a: Ruta, b: Ruta): number => Math.max(...handleder(a).map((x, i) => Math.abs(x - handleder(b)[i]!)));
  for (const [nr, rorelse] of rorelser.entries()) {
    const nasta = rorelser[(nr + 1) % rorelser.length]!;
    assert.equal(storst(rorelse.spar.frames.at(-1)!, nasta.spar.frames[0]!), 0, `${rorelse.id} slutar där nästa börjar`);
    for (const [n, ruta] of rorelse.spar.frames.entries()) if (n > 0) assert.ok(storst(rorelse.spar.frames[n - 1]!, ruta) < 0.04, `${rorelse.id}, ruta ${n}`);
  }
});

test('inläggningen går att köra om utan nya rader eller filer, och provdockans rörelser och provlistan går att lägga in efteråt', async () => {
  const lagg = async () => {
    await laggInRorelseprovet(databas, { filmapp: filmapp(), medRader: true });
    return sparat();
  };
  const forsta = await lagg();
  // Spåren från fallet före är desamma. Raden till är listan i repot, som rörelserna pekar på.
  assert.deepEqual([forsta.filer.length, forsta.rader.length, forsta.rorelser.length], [6, 7, PROVETS_RADER.length]);
  assert.deepEqual(await lagg(), forsta);

  // Klickproven lägger in provdockans mapp i samma databas, och samma rad med ett annat handbyte nekas.
  const dockmapp = await mkdtemp(join(mapp, 'docka-'));
  await skrivDockmapp(dockmapp);
  for (const rad of PROVETS_RADER) {
    const { huvud } = await lasBakning(await readFile(join(dockmapp, `prov-${FORSTA_RADERNA.indexOf(rad)}.bakad`)));
    assert.equal(huvud.handling, rad.handling);
    for (const { handbyte } of forsta.rorelser.filter(({ handling }) => handling === rad.handling)) assert.equal(handbyte, huvud.handbyte, rad.handling);
  }

  // Och provlistan, två gånger: den pekar på samma fil som startprogrammets rader.
  for (const _gang of [1, 2]) assert.equal((await laggInProvlistan(admin)).length, 3);
  assert.deepEqual((await sparat()).rader, forsta.rader);
});
