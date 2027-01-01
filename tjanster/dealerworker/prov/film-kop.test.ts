// Filmtjänstens klient genom hela slingan och den riktiga köpspärren, i PGlite och mot en påhittad tjänst. Varje fall räknar
// beställningarna hos tjänsten: aldrig mer än en per köp, och ingen alls när personens gräns eller en fil säger nej.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Databaspool } from '@scout/grund-databas';
import { sparraNat } from '@scout/prov-fixtur';
import { FILMTJANSTEN, type Filmtider, skapaFilmtjanst } from '../leverantor/film.ts';
import { skickaTillLeverantor } from '../leverantor/skicka.ts';
import type { Leverantor } from '../leverantor/typer.ts';
import { lasUnderlag } from '../leverantor/underlag.ts';
import type { Jobbkod } from '../typer.ts';
import { jobbraden } from './hjalp.ts';
import { grinden, nyttId, provbild, varld } from './hjalp-leverantor.ts';
import { pahittadFilmtjanst } from './pahittad-filmtjanst.ts';

type Tjanst = ReturnType<typeof pahittadFilmtjanst>;
const TIDER: Filmtider = { bestallMs: 10_000, letaForsok: 3, vilaMs: 5 };
const GRANS = { timeout: 120_000 };
const ALDRIG = new AbortController().signal;
const imorgon = (): Date => new Date(Date.now() + 86_400_000);

const medFiler = (t: TestContext) => {
  sparraNat(t);
  return varld(t, { namn: FILMTJANSTEN, lager: true });
};
/** Klienten som en annan process hade haft den, utan minne av vad som är beställt. */
const nyKlient = (tjanst: Tjanst): Leverantor => skapaFilmtjanst({ ledning: tjanst.ledning, underlag: new Map(), tider: TIDER });

/** Jobbkoden som köper en film med filerna i payloaden. Ett jobb utan filer är ett vanligt jobb. fore får jobbets id strax före köpet. */
const kopFilm = (tjanst: Tjanst, { las = lasUnderlag, fore = () => {} }: { las?: typeof lasUnderlag; fore?: (jobb: string) => void } = {}): Jobbkod =>
  async (val) => {
    const { id, payload } = val.hamtat;
    if (payload.filer) {
      const underlag = await las(val, payload.filer as string[]);
      fore(id);
      await skickaTillLeverantor(val, { [FILMTJANSTEN]: skapaFilmtjanst({ ledning: tjanst.ledning, underlag, tider: TIDER }) });
    }
    return { lage: 'klart' };
  };

test('ett tappat svar: köpet är skickat med sitt nummer, jobbet är klart och tjänsten har en beställning', GRANS, async (t) => {
  const v = await medFiler(t);
  const tjanst = pahittadFilmtjanst();
  tjanst.styr('bestall', { satt: 'tappa' });
  const fil = await v.fil(301);
  const jobb = await v.jobb(101, {}, { filer: [fil], sekunder: 5 });
  void v.slinga(kopFilm(tjanst)).kor();
  await v.tills(jobb);
  const { lage, fel } = await jobbraden(v.admin, jobb);
  assert.deepEqual([lage, fel], ['succeeded', null]);
  assert.deepEqual(tjanst.bestallningar(), [{ uppgift: 'uppgift-1', referens: await v.kopId(jobb), recept: { sekunder: 5 }, filer: [fil] }]);
  assert.deepEqual(await v.kopet(jobb), { lage: 'submitted', uppgift: 'uppgift-1' });
});

/** Så reds ett oklart köp ut: numret och beloppet kommer av att fråga på köpets id, och inget beställs. */
async function redsUt(tjanst: Tjanst, kopId: string): Promise<void> {
  const klient = nyKlient(tjanst);
  assert.deepEqual(await klient.leta(kopId, ALDRIG), { lage: 'finns', uppgift: 'uppgift-1' });
  tjanst.slutfor('uppgift-1', { status: 'SUCCEEDED', krediter: 25 });
  assert.deepEqual(await klient.hamta('uppgift-1', ALDRIG), { lage: 'klart', krediter: 25 });
  assert.deepEqual([tjanst.fragor('bestall'), tjanst.bestallningar().map(({ referens }) => referens)], [1, [kopId]]);
}

test('tjänsten tiger: köpet är oklart, en omstart en dag senare beställer inget, och köpets id ger nummer och belopp', GRANS, async (t) => {
  const v = await medFiler(t);
  const tjanst = pahittadFilmtjanst();
  tjanst.styr('bestall', { satt: 'tappa' });
  tjanst.styr('leta', ...Array.from({ length: TIDER.letaForsok }, () => ({ satt: 'bryt' }) as const));
  const jobb = await v.jobb(101, {}, { filer: [await v.fil(301)] });
  const kod = kopFilm(tjanst);
  const slinga = v.slinga(kod);
  const kor = slinga.kor();
  await v.tills(jobb);
  await v.tills(await v.jobb(102));
  await slinga.stoppa('stopp');
  await kor;
  const nasta = await v.jobb(103);
  void v.slinga(kod, imorgon).kor();
  await v.tills(nasta);
  const { lage, forsok, fel } = await jobbraden(v.admin, jobb);
  assert.deepEqual([lage, forsok, fel], ['failed', 1, 'leverantor']);
  assert.deepEqual(await v.kopet(jobb), { lage: 'unknown', uppgift: null });
  await redsUt(tjanst, await v.kopId(jobb));
});

/** Databasen som en process når den. Efter do når den inget mer, som när processen är borta. */
function dodlig(pool: Databaspool): { db: Databaspool; do(): void } {
  let dod = false;
  const krav = (): void => {
    if (dod) throw new Error('processen är borta');
  };
  const db: Databaspool = {
    query: async (sql, varden) => (krav(), pool.query(sql, varden)),
    async connect() {
      krav();
      const klient = await pool.connect();
      return { query: async (sql, varden) => (krav(), klient.query(sql, varden)), release: (kasta) => klient.release(kasta) };
    },
    end: () => pool.end(),
  };
  return { db, do: () => void (dod = true) };
}

test('processen försvinner mitt i anropet: nästa process beställer inget, köpet är oklart, och köpets id ger nummer och belopp', GRANS, async (t) => {
  const v = await medFiler(t);
  const tjanst = pahittadFilmtjanst();
  const svaret = Promise.withResolvers<void>();
  tjanst.styr('bestall', { satt: 'hall', tills: svaret.promise, mottagen: 'fore' });
  const jobb = await v.jobb(101, {}, { filer: [await v.fil(301)] });
  const kod = kopFilm(tjanst);
  const forsta = dodlig(v.worker);
  const gammal = v.slinga(kod, undefined, forsta.db);
  void gammal.kor();
  while (tjanst.bestallningar().length === 0) await vanta(5);
  forsta.do();
  assert.deepEqual(await v.kopet(jobb), { lage: 'submitted', uppgift: null }, 'sparat före anropet');

  const nasta = await v.jobb(102);
  void v.slinga(kod, imorgon).kor();
  await v.tills(nasta);
  const { lage, forsok, fel } = await jobbraden(v.admin, jobb);
  assert.deepEqual([lage, forsok, fel], ['failed', 1, 'forlorad']);
  // Svaret kommer när ingen är kvar som kan spara det.
  svaret.resolve();
  await gammal.stoppa('stopp');
  assert.deepEqual(await v.kopet(jobb), { lage: 'unknown', uppgift: null });
  await redsUt(tjanst, await v.kopId(jobb));
});

test('personens gräns: utan öppen grind, båda ja:en och bara personens egna filer får tjänsten ingenting', GRANS, async (t) => {
  const oppna = grinden(t);
  const v = await medFiler(t);
  const tjanst = pahittadFilmtjanst();
  const [a, b, bara] = [
    await v.person(201, ['bygga-och-visa', 'leverantor']), await v.person(202, ['bygga-och-visa', 'leverantor']), await v.person(203, ['bygga-och-visa']),
  ];
  const [as, bs, baras] = [await v.fil(301, { personId: a }), await v.fil(302, { personId: b }), await v.fil(303, { personId: bara })];
  const [fri, publik, pavag, omarkt] = [await v.fil(304), await v.fil(305, { store: 'public' }), await v.fil(306), await v.fil(307)];
  await v.admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [pavag]);
  // Raderingen av personen tar också den här filen, fast den inte bär något märke.
  await v.admin.query("INSERT INTO studio.person_inputs (person_id, kind, asset_id) VALUES ($1, 'image', $2)", [a, omarkt]);

  const [OPPEN, STANGD] = [true, false];
  const tabell: readonly (readonly [vad: string, personId: string | undefined, filer: string[], grind: boolean, fel: string | null])[] = [
    ['stängd grind', a, [as], STANGD, 'leverantor'],
    ['stängd grind, också utan personens filer', a, [fri], STANGD, 'leverantor'],
    ['bara det första ja:et', bara, [baras], OPPEN, 'samtycke'],
    ['en annan persons fil', a, [as, bs], OPPEN, 'samtycke'],
    ['beviset för personens ja, som är en bild med personens märke', a, [as, nyttId(251)], OPPEN, 'samtycke'],
    ['en omärkt fil som hör till personen', a, [omarkt], OPPEN, 'samtycke'],
    ['en omärkt fil som hör till någon, på en dealer utan person', undefined, [omarkt], OPPEN, 'samtycke'],
    ['en persons fil på en dealer utan person', undefined, [fri, as], OPPEN, 'samtycke'],
    ['en publik fil', a, [publik], OPPEN, 'underlag'],
    ['en fil på väg bort', a, [as, pavag], OPPEN, 'underlag'],
    ['en fil som inte finns', undefined, [nyttId(399)], STANGD, 'underlag'],
    ['allt på plats', a, [as, fri], OPPEN, null],
    ['en dealer utan person', undefined, [fri], STANGD, null],
  ];
  // Alla jobben köas innan slingan börjar: köpets rad skrivs efter jobbets.
  const jobben: string[] = [];
  for (const [nr, [, personId, filer]] of tabell.entries()) jobben.push(await v.jobb(110 + nr, { ...(personId && { personId }) }, { filer }));
  void v.slinga(kopFilm(tjanst, {
    fore: (jobb) => oppna(tabell[jobben.indexOf(jobb)]![3]),
    // En jobbkod som inte prövar något själv, så att nej:et kommer ur transaktionen som sparar köpet.
    las: async (_val, filer) => new Map(filer.map((id) => [id, { id, typ: 'image/png', innehall: Buffer.from('prov') }])),
  })).kor();
  const uppgifter = new Map<string, readonly string[]>();
  for (const [nr, [vad, , filer, , vantat]] of tabell.entries()) {
    const jobb = jobben[nr]!;
    await v.tills(jobb);
    const { lage, fel } = await jobbraden(v.admin, jobb);
    assert.deepEqual([lage, fel], [vantat === null ? 'succeeded' : 'failed', vantat], vad);
    const { uppgift } = (await v.kopet(jobb))!;
    assert.equal(uppgift !== null, vantat === null, vad);
    if (uppgift !== null) uppgifter.set(uppgift, filer);
  }
  assert.deepEqual(new Map(tjanst.bestallningar().map(({ uppgift, filer }) => [uppgift, filer])), uppgifter);
  assert.deepEqual([tjanst.fragor('bestall'), tjanst.fragor('leta')], [2, 0]);
  assert.doesNotMatch(JSON.stringify(v.rader), /Provperson/);
});

test('en trasig, saknad, för stor eller fel sorts fil stoppar före köpet', GRANS, async (t) => {
  const v = await medFiler(t);
  const tjanst = pahittadFilmtjanst();
  const [halften, bild] = [26 * 1024 * 1024, await provbild('A')];
  const fall: readonly (readonly [vad: string, filer: string[]])[] = [
    ['ett annat innehåll i lagret', [await v.fil(301, { innehall: bild, lagrat: await provbild('B') })]],
    ['ingen fil i lagret', [await v.fil(302), await v.fil(303, { lagrat: null })]],
    ['för stora tillsammans', [await v.fil(304, { innehall: Buffer.concat([bild, Buffer.alloc(halften)]) }), await v.fil(305, { typ: 'video/mp4', innehall: Buffer.alloc(halften, 2) })]],
    ['fel sort', [await v.fil(306, { typ: 'application/json' })]],
    ['inte en bild, fast registret säger det', [await v.fil(307, { innehall: Buffer.from('prov') })]],
  ];
  const jobben: string[] = [];
  for (const [nr, [, filer]] of fall.entries()) jobben.push(await v.jobb(101 + nr, {}, { filer }));
  void v.slinga(kopFilm(tjanst)).kor();
  for (const [nr, [vad]] of fall.entries()) {
    const jobb = jobben[nr]!;
    await v.tills(jobb);
    const { lage, fel } = await jobbraden(v.admin, jobb);
    assert.deepEqual([lage, fel], ['failed', 'underlag'], vad);
    const kopet = await v.kopet(jobb);
    assert.ok(kopet?.uppgift === null && ['approved', 'failed'].includes(kopet.lage), vad);
  }
  assert.deepEqual([tjanst.fragor('bestall'), tjanst.bestallningar()], [0, []]);
});
