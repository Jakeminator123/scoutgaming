// Steg 2 som sidan ritas av servern, med en påhittad databas som bara kan de frågor som sidan ställer. Frågorna mot en riktig databas
// prövas i prov/klick/startat/studion/uppladdningen.test.ts, och det som händer i webbläsaren i dealern.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad, Tx } from '@scout/grund-databas';
import type { Jobb, Jobblage } from '@scout/grund-jobb/typer';
import { type Dockdel, RORELSEPROVET } from '@scout/innehall-dockor/format';
import { oppnaSida } from '../../../../prov/rita.ts';
import { lasDockfraga } from '../../../api/dockor/indata.ts';
import { dockan as ord } from '../../../../texter/docka.ts';
import { dockbesked, namnBort } from '../../../../texter/dockbesked.ts';
import { granska } from '../../../../texter/granska.ts';
import { jobb as jobbord } from '../../../../texter/jobb.ts';
import type { Dockval } from '../dockan.tsx';

const id = (nr: number): string => `00000000-0000-4000-8000-00000000000${nr}`;
const [DOCKA, ANNAN, FIL, LATT, PERSON, BILD] = [1, 2, 3, 4, 5, 6].map(id) as [string, string, string, string, string, string];
/** En docka som har en version. Databasen ger då ingen fil, och länken i listan bär bara dealern. */
const KLAR = { id: DOCKA, namn: 'Provdocka A', medPerson: true, version: 1, telefon: LATT, fil: null };

/** Kontot bakom bockarna och besluten. Det får aldrig nå webbläsaren. */
const KONTO = id(8);
const NAR = new Date('2027-01-01T12:00:00Z');
/**
 * Det som står i databasen om dockans version. bakad är falskt när provets rörelser saknas, och version när ingen docka finns än.
 * stel: ögonen eller munnen rör sig inte.
 */
type Granskat = { version?: boolean; bakad?: boolean; stel?: boolean; review?: 'pending' | 'approved' | 'rejected'; bockar?: readonly Dockdel[] };
const PROVET = RORELSEPROVET.map((rorelse, nr) => ({ ...rorelse, fil: `00000000-0000-4000-a000-00000000000${nr}` }));

const KLAR_VALD = {
  id: DOCKA, namn: KLAR.namn, telefon: LATT, kontroll: null, granskning: { version: 1, lage: 'vantar', nar: null, rorelser: PROVET, bockar: [] },
  stel: false,
};

let skapade = 0;
const jobb = (typ: string, mal: string, lage: Jobblage, steg: string | null = null): Jobb => ({
  id: `00000000-0000-4000-9000-${String(++skapade).padStart(12, '0')}`, typ, mal, lage, bestallningId: null, personId: PERSON, forsok: 1, hogstForsok: 3,
  framsteg: steg === null ? null : { steg, tal: {} }, fel: null, avbrottBegart: null, skapadAv: id(9), skapad: new Date(1_800_000_000_000 + skapade),
  tidigast: new Date(0), startad: null, slut: null,
}) as Jobb;
const kontrollen = (fil = FIL, lage: Jobblage = 'succeeded', steg: string | null = 'klar'): Jobb => jobb('ta-emot-docka', `dealer/${DOCKA}/fil/${fil}`, lage, steg);
const bilden = (lage: Jobblage, steg: string | null = null): Jobb => jobb('tvatta-bild', `person/${PERSON}/fil/${BILD}`, lage, steg);
const filen = ({ mal }: Jobb): string => mal!.split('/')[3]!;

type Lagrat = { kvar?: boolean; granskat?: Granskat };

/** kvar är falskt när varje inlämnad fil är begärd bort. */
function databasen(jobben: readonly Jobb[], { kvar = true, granskat = {} }: Lagrat = {}): Tx {
  const { version = true, bakad = true, stel = false, review = 'pending', bockar = [] } = granskat;
  const svarat = review === 'pending' ? { av: null, nar: null } : { av: KONTO, nar: NAR };
  const SVAR: [RegExp, (varden: readonly unknown[]) => readonly object[]][] = [
    [/^SELECT d\.id, d\.label AS namn, .* WHERE d\.kind = 'docka'/, () => [version ? { ...KLAR, review } : { ...KLAR, version: null, review: null, telefon: null, fil: FIL }]],
    // lasGranskning: att dockan får visas, den senaste versionen, provets rörelser och bockarna.
    [/^SELECT FROM studio\.dealers d /, ([dealer]) => (dealer === DOCKA ? [{}] : [])],
    [/^SELECT v\.version, v\.review, .* AS stel FROM studio\.dealer_versions v /, () => (version ? [{ version: 1, review, ...svarat, stel }] : [])],
    [/^SELECT DISTINCT ON \(p\.nr\) p\.nr, k\.asset_id AS fil /, () => (bakad ? PROVET.map(({ fil }, nr) => ({ nr, fil })) : [])],
    [/^SELECT d\.del, .* JOIN studio\.dealer_version_checks c /, () => bockar.map((del) => ({ del, av: KONTO, nar: NAR }))],
    [/^SELECT DISTINCT ON \(target_key\) .* WHERE kind = 'tvatta-bild'/, ([dealer]) =>
      (dealer === DOCKA ? jobben.filter(({ typ }) => typ === 'tvatta-bild').map((ett) => ({ fil: filen(ett), jobb: ett.id })) : [])],
    // Det senaste jobbet för varje fil, i filernas ordning och inte i tidens.
    [/^SELECT DISTINCT ON \(j\.target_key\) a\.id AS fil, j\.id AS jobb, /, () => [...new Map(
      jobben.filter(({ typ }) => kvar && typ === 'ta-emot-docka').map((ett) => [ett.mal, { fil: filen(ett), jobb: ett.id, lage: 'utanfor' }]),
    ).values()].toSorted((ett, annat) => ett.fil.localeCompare(annat.fil))],
    // Kortet Rörelserna prövas i rorelserna.test.ts. Här är listan inte inlagd, och då får sidan inte fråga mer om dem.
    [/ FROM studio\.motion_schedule_items WHERE schedule_id = \$1 /, () => []],
    [/ FROM studio\.jobs j WHERE j\.id = \$1 /, ([ett]) => jobben.filter((en) => en.id === ett)],
    [/ FROM studio\.jobs j WHERE j\.kind = \$1 AND j\.target_key = \$2 /, ([typ, mal]) => jobben.filter((en) => en.typ === typ && en.mal === mal)],
  ];
  return {
    lage: 'las',
    async query<R extends Rad>(sql: string, varden: readonly unknown[] = []) {
      const enkel = sql.replaceAll(/\s+/g, ' ').trim();
      const svara = SVAR.find(([monster]) => monster.test(enkel))?.[1];
      assert.ok(svara, `okänd fråga: ${enkel}`);
      const rows = svara(varden) as unknown as R[];
      return { rows, rowCount: rows.length, command: 'SELECT' };
    },
  } as Tx;
}
type Data = { vald: Dockval | 'saknas' | null };
const sidan = (jobben: readonly Jobb[], val?: Lagrat) => oppnaSida<Data>(new URL('../page.tsx', import.meta.url), databasen(jobben, val));
const antal = (html: string, vad: string): number => html.split(vad).length - 1;
const IGEN = `>${jobbord.igen}</button>`;

test('bildens jobb och dess Försök igen syns också när en färdig docka öppnas ur listan', async () => {
  for (const [lage, knappar] of [['queued', 0], ['running', 0], ['failed', 1], ['cancelled', 1]] as const) {
    const oppna = await sidan([kontrollen(), bilden(lage)]);
    const lanken = /href="\/studio\/2-docka\?([^"]*)"/.exec((await oppna('')).html)?.[1];
    assert.equal(lanken, `dealer=${DOCKA}`, 'länken i listan bär bara dealern');
    const { html } = await oppna(lanken);
    assert.deepEqual([antal(html, ord.bilderna), antal(html, `>${jobbord.lagen[lage]}<`), antal(html, IGEN)], [1, 1, knappar], lage);
    assert.deepEqual([antal(html, ord.kontrollen), antal(html, 'data-kontroll')], [0, 0], 'länken säger inget om kontrollen');

    // Med filen i länken står de båda, som när dockan nyss togs emot.
    const med = (await oppna(`${lanken}&fil=${FIL}`)).html;
    assert.deepEqual([ord.kontrollen, ord.klar, ord.bilderna, IGEN, 'data-kontroll="slut"'].map((vad) => antal(med, vad)), [1, 1, 1, knappar, 1], lage);
  }
});

test('en docka vars bilder är klara visar inget jobb, men säger till om en bild som inte gick att använda', async () => {
  for (const [steg, rader] of [['klar', 0], ['olaslig', 1]] as const) {
    const { html, data } = await (await sidan([kontrollen(), bilden('succeeded', steg)]))(`dealer=${DOCKA}`);
    assert.deepEqual([antal(html, `>${ord.bilderna}<`), antal(html, IGEN), antal(html, ord.olasligaBilder(1))], [0, 0, rader], steg);
    assert.deepEqual(data.vald, { ...KLAR_VALD, bilder: { olasliga: rader, kvar: null }, fraga: null });
  }
});

test('omförsöket bär filen vars kontroll har svarat, så att bara bilden görs om, och utan en fil finns ingen knapp', async () => {
  const fraga = { id: DOCKA, namn: KLAR.namn, fil: FIL, person: PERSON, bilder: [] };
  const fragan = async (jobben: readonly Jobb[]) => {
    const { vald } = (await (await sidan([...jobben, bilden('failed')]))(`dealer=${DOCKA}`)).data;
    assert.ok(vald !== null && vald !== 'saknas');
    assert.equal(vald.bilder.kvar?.fil, BILD);
    return vald.fraga;
  };
  // Databasen ger filerna i id-ordning, och ANNAN står först. Det är tiden som avgör.
  assert.deepEqual(await fragan([kontrollen()]), fraga);
  assert.deepEqual(await fragan([kontrollen(), kontrollen(ANNAN, 'failed', null)]), fraga);
  assert.deepEqual(await fragan([kontrollen(ANNAN), kontrollen()]), fraga);
  assert.deepEqual(await fragan([kontrollen(), kontrollen(ANNAN)]), { ...fraga, fil: ANNAN });
  assert.deepEqual(await fragan([kontrollen(ANNAN, 'failed', null), kontrollen(FIL, 'succeeded', null)]), fraga);
  const kropp = { ...fraga, bilder: [BILD], handprofil: null };
  assert.deepEqual(lasDockfraga(kropp), kropp, 'rutten tar emot den');

  const { html } = await (await sidan([kontrollen(), bilden('failed')], { kvar: false }))(`dealer=${DOCKA}`);
  assert.deepEqual([antal(html, ord.bilderna), antal(html, IGEN)], [1, 0]);
});

// Granskningen -----------------------------------------------------------------------------------------------------------

/** Dockan i länken, så som servern ritar den: dess kryssrutor, och knapparna med sina attribut. Inget konto får följa med. */
async function granskad(granskat: Granskat, { jobben = [kontrollen()], sok = `dealer=${DOCKA}` }: { jobben?: readonly Jobb[]; sok?: string } = {}) {
  const { html, data } = await (await sidan(jobben, { granskat }))(sok);
  assert.ok(!`${html}${JSON.stringify(data)}`.includes(KONTO), 'kontots id når webbläsaren');
  const knapp = (namn: string): string | undefined => html.split('<button').slice(1).map((en) => en.slice(0, en.indexOf('</button>'))).find((en) => en.endsWith(`>${namn}`));
  const har = (...ord: string[]): boolean[] => ord.map((ett) => html.includes(ett));
  return {
    html, har,
    rutor: (html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? []).map((ruta) => ({ satt: ruta.includes(' checked=""'), last: ruta.includes(' aria-disabled="true"') })),
    godkann: knapp(granska.godkann)?.includes(' disabled=""') === false ? 'gar' : knapp(granska.godkann) === undefined ? 'saknas' : 'last',
    inte: knapp(granska.inte) !== undefined,
  };
}
const [LEDIG, SATT] = [{ satt: false, last: true }, { satt: true, last: true }];
const UTAN_RUTOR = { rutor: [], godkann: 'saknas' };
const valen = ({ rutor, godkann }: Awaited<ReturnType<typeof granskad>>) => ({ rutor, godkann });

test('inte bakat: sidan säger det med jobbets rad, och Godkänn inte finns ändå', async () => {
  const iLanken = `dealer=${DOCKA}&fil=${FIL}`;
  // Ingen version än: kontrollen pågår, och det finns inget att svara om.
  const fore = await granskad({ version: false }, { jobben: [kontrollen(FIL, 'running', null)], sok: iLanken });
  assert.deepEqual({ ...valen(fore), inte: fore.inte }, { ...UTAN_RUTOR, inte: false });
  assert.deepEqual(fore.har(granska.provetSen, ord.kontrollen, `>${jobbord.lagen.running}<`), [true, true, true]);

  // En version utan prov, med och utan filen i länken.
  for (const sok of [`dealer=${DOCKA}`, iLanken]) {
    const utan = await granskad({ bakad: false }, { sok });
    assert.deepEqual({ ...valen(utan), inte: utan.inte }, { ...UTAN_RUTOR, inte: true }, sok);
    assert.deepEqual(utan.har(granska.ingetProv, granska.provetSaknas, dockbesked['ogon-mun'], granska.inteRad, ord.kontrollen), [true, true, false, true, true], sok);
  }
  const igen = await granskad({ bakad: false }, { jobben: [kontrollen(ANNAN), kontrollen(FIL, 'running', null)] });
  assert.deepEqual(igen.har(granska.provetSen, granska.provetSaknas), [true, false], 'den senaste kontrollen gäller');
  assert.deepEqual((await granskad({ bakad: false }, { jobben: [] })).har(granska.ingetProv, granska.provetSaknas, ord.kontrollen), [true, true, false]);
});

test('ögon eller mun som inte rör sig: sidan säger det en gång, i stället för att provet saknas, och dockan går aldrig att godkänna', async () => {
  const klar = (fil: string, tal: Record<string, number>): Jobb => ({ ...kontrollen(fil), framsteg: { steg: 'klar', tal } });
  const bristen = klar(FIL, { version: 1, ogonMun: 1 });
  const MENING = dockbesked['ogon-mun'];
  const [iListan, iLanken, medAnnan] = [`dealer=${DOCKA}`, `dealer=${DOCKA}&fil=${FIL}`, `dealer=${DOCKA}&fil=${ANNAN}`];
  // Rörelserna är bakade, men provet visas ändå inte. En senare fil som nekas eller kontrolleras ändrar inget för versionen.
  const fall: [string, readonly Jobb[], string, string | null][] = [
    ['ur listan', [bristen], iListan, null], ['med filen', [bristen], iLanken, null],
    ['en senare nekad', [bristen, kontrollen(ANNAN, 'succeeded', 'olaslig')], iListan, dockbesked.olaslig],
    ['den nekade i länken', [bristen, kontrollen(ANNAN, 'succeeded', 'olaslig')], medAnnan, dockbesked.olaslig],
    ['en senare pågår', [bristen, kontrollen(ANNAN, 'running', null)], medAnnan, `>${jobbord.lagen.running}<`],
  ];
  for (const [vad, jobben, sok, medan] of fall) {
    const sida = await granskad({ stel: true }, { jobben, sok });
    assert.deepEqual({ ...valen(sida), inte: sida.inte }, { ...UTAN_RUTOR, inte: true }, vad);
    assert.deepEqual([antal(sida.html, MENING), ...sida.har(granska.ingetProv, ord.kontrollen, granska.provetSaknas, granska.provetSen, ord.klar)], [1, true, true, false, false, false], vad);
    if (medan !== null) assert.equal(antal(sida.html, medan), 1, vad);
  }
  // Ett namn som togs bort sägs ändå, och efter Godkänn inte säger kontrollen bristen.
  const namnet = await granskad({ stel: true }, { jobben: [klar(FIL, { version: 1, ogonMun: 1, namnBort: 1 })] });
  assert.deepEqual([antal(namnet.html, MENING), antal(namnet.html, namnBort)], [1, 1]);
  assert.equal(antal((await granskad({ stel: true, review: 'rejected' }, { jobben: [bristen] })).html, MENING), 1);
  // Bristen hos en annan version säger inget om den här.
  const annans = await granskad({ bakad: false }, { jobben: [klar(ANNAN, { version: 2, ogonMun: 1 }), klar(FIL, { version: 1, ogonMun: 0 })] });
  assert.deepEqual(annans.har(MENING, granska.provetSaknas), [false, true]);
});

test('inga bockar: provet ersätter den stilla bilden, bockarna är låsta tills dockan syns, och Godkänn dealern är låst', async () => {
  const sida = await granskad({});
  assert.deepEqual({ ...valen(sida), inte: sida.inte }, { rutor: [LEDIG, LEDIG, LEDIG], godkann: 'last', inte: true });
  assert.equal(antal(sida.html, granska.vantaPaDockan), 3);
  assert.deepEqual(sida.har(granska.lagen.vantar, granska.bockarna(0, 3), granska.sparasDirekt, granska.kraver, ord.bilden(KLAR.namn)), [true, true, true, true, false]);
});

test('två bockar: de två är satta och går inte att ta bort, och Godkänn dealern är fortfarande låst', async () => {
  const sida = await granskad({ bockar: ['ansikte', 'hander'] });
  assert.deepEqual(valen(sida), { rutor: [SATT, LEDIG, SATT], godkann: 'last' });
  assert.deepEqual([antal(sida.html, `>${granska.satt}<`), ...sida.har(granska.bockarna(2, 3), granska.kraver)], [2, true, true]);
});

test('tre bockar: Godkänn dealern går att trycka', async () => {
  const sida = await granskad({ bockar: ['ansikte', 'ogon', 'hander'] });
  assert.deepEqual({ ...valen(sida), inte: sida.inte }, { rutor: [SATT, SATT, SATT], godkann: 'gar', inte: true });
  assert.deepEqual(sida.har(granska.bockarna(3, 3), granska.kraver, granska.upplast), [true, false, false]);
});

test('godkänd: dealern är upplåst med en länk till steg 3, dagen står där, och inget går att trycka en gång till', async () => {
  const sida = await granskad({ review: 'approved', bockar: ['ansikte', 'ogon', 'hander'] });
  assert.deepEqual({ ...valen(sida), inte: sida.inte }, { ...UTAN_RUTOR, inte: false });
  assert.deepEqual(sida.har(granska.lagen.godkand, granska.upplast, granska.upplastRad, 'Svaret gavs den 1 januari 2027.', 'href="/studio/3-rorelser"'), [true, true, true, true, true]);
  // Provet och bockarna står kvar att titta på.
  for (const text of Object.values(granska.bocka)) assert.equal(antal(sida.html, text), 1, text);
});

test('listan säger läget för den senaste versionen, utan att dockan öppnas', async () => {
  const fall: [Granskat, string | null][] = [
    [{ version: false }, null], [{}, granska.lagen.vantar], [{ review: 'approved' }, granska.lagen.godkand], [{ review: 'rejected' }, granska.lagen.underkand],
  ];
  for (const [granskat, laget] of fall) {
    const { html } = await granskad(granskat, { sok: '' });
    assert.deepEqual(Object.values(granska.lagen).filter((ett) => html.includes(`>${ett}</span>`)), laget === null ? [] : [laget], JSON.stringify(granskat));
    assert.equal(html.includes(ord.ejKlar), laget === null);
  }
});

test('inte godkänd: dockan går inte att använda, och steg 1 tar emot en ny fil', async () => {
  const sida = await granskad({ review: 'rejected', bockar: ['ogon'] });
  assert.deepEqual({ ...valen(sida), inte: sida.inte }, { ...UTAN_RUTOR, inte: false });
  assert.deepEqual(sida.har(granska.lagen.underkand, granska.nekad, granska.nekadRad, granska.upplast, 'href="/studio/1-input"'), [true, true, true, false, true]);
});
