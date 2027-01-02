// Kortet Rörelserna så som servern ritar det, ur samma frågor till databasen som sidan ställer, och frågan bakom knapparna. Rutten och
// frågorna mot en riktig databas prövas i prov/klick/startat/studion/uppladdningen.test.ts, och det som händer i webbläsaren i
// dealern.test.ts. Orden står utskrivna här, för klickprovet söker på dem.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad, Tx } from '@scout/grund-databas';
import type { Jobb } from '@scout/grund-jobb/typer';
import { oppnaSida } from '../../../../prov/rita.ts';
import { rorelserna as ord } from '../../../../texter/rorelserna.ts';
import { ettITaget } from '../../1-input/personforsok.ts';
import { gorKlara, mataren, type Rorelselaget } from '../rorelselaget.ts';

const id = (nr: number, serie = '8000'): string => `00000000-0000-4000-${serie}-${String(nr).padStart(12, '0')}`;
const [DOCKA, LATT, JOBB, PERSON] = [1, 2, 3, 4].map((nr) => id(nr)) as [string, string, string, string];

type Databas = {
  alla?: number;
  klara?: number;
  kanGoras?: boolean;
  version?: number | null;
  jobb?: Pick<Jobb, 'lage'> & Partial<Pick<Jobb, 'fel' | 'framsteg' | 'avbrottBegart'>>;
};

/** Databasen med en docka, en lista och de första rörelserna gjorda. fragor får det sidan frågade efter dockan, i ordning. */
function databasen({ alla = 74, klara = 0, kanGoras = true, version = 1, jobb }: Databas, fragor: string[] = []): Tx {
  const rorelser = Array.from({ length: alla }, (_, nr) => ({ id: id(nr, 'a000'), version: 1 }));
  const jobbet = jobb && {
    id: JOBB, typ: 'baka-rorelser', mal: `dealer/${DOCKA}/version/1`, bestallningId: null, personId: PERSON, forsok: 1, hogstForsok: 3, framsteg: null, fel: null,
    avbrottBegart: null, skapadAv: id(9), skapad: new Date(0), tidigast: new Date(0), startad: null, slut: null, ...jobb,
  } satisfies Jobb;
  const SVAR: Readonly<Record<string, [RegExp, readonly object[]]>> = {
    dockorna: [/^SELECT d\.id, d\.label AS namn, .* WHERE d\.kind = 'docka'/, [{ id: DOCKA, namn: 'Provdocka A', medPerson: true, version, telefon: version && LATT, fil: null }]],
    // Granskningen prövas i sidan.test.ts. Här har dockan ingen, så sidan frågar inte mer om den.
    granskningen: [/^SELECT FROM studio\.dealers d /, []],
    bilderna: [/ WHERE kind = 'tvatta-bild'/, []],
    listan: [/ FROM studio\.motion_schedule_items WHERE schedule_id = \$1 /, rorelser.map((en) => ({ ...en, paketets: false }))],
    laget: [/ AS "kanGoras", j\.id AS jobb, /, [{ kanGoras, jobb: jobbet?.id ?? null, gar: jobbet ? ['queued', 'running'].includes(jobbet.lage) : null, raderade: [] }]],
    bakningen: [/^SELECT k\.bake_version AS bakning, /, rorelser.slice(0, klara).map((en) => ({ ...en, bakning: 1, filId: LATT, borta: false }))],
    jobbet: [/ FROM studio\.jobs j WHERE j\.id = \$1 /, jobbet ? [jobbet] : []],
  };
  return {
    lage: 'las',
    async query<R extends Rad>(sql: string) {
      const enkel = sql.replaceAll(/\s+/g, ' ').trim();
      const [namn, svar] = Object.entries(SVAR).find(([, [monster]]) => monster.test(enkel)) ?? [];
      assert.ok(namn && svar, `okänd fråga: ${enkel}`);
      if (!['dockorna', 'granskningen', 'bilderna'].includes(namn)) fragor.push(namn);
      return { rows: svar[1] as unknown as R[], rowCount: svar[1].length, command: 'SELECT' };
    },
  } as Tx;
}

/** Det som står på kortet, del för del, och knapparna för sig. null utan kort. bock är den gröna. ruta är den som läses upp, utan det som står i. */
async function kortet(val: Databas, fragor?: string[]) {
  const { html, data } = await (await oppnaSida<{ rorelser: Rorelselaget | null }>(new URL('../page.tsx', import.meta.url), databasen(val, fragor)))(`dealer=${DOCKA}`);
  const del = html.split('<section').find((en) => en.includes(`aria-label="${ord.rubrik}"`))?.split('</section>')[0];
  if (del === undefined) return { text: null, knappar: [], bock: false, ruta: undefined, data };
  const delar = (en: string): string[] => en.split(/<[^>]*>/).map((text) => text.trim()).filter(Boolean);
  const text = delar(del.slice(del.indexOf('>') + 1));
  assert.equal(text.shift(), 'Rörelserna', 'rubriken');
  const knappar = [...del.matchAll(/<button.*?<\/button>/gs)].flatMap(([en]) => delar(en));
  return {
    text: text.filter((en) => !knappar.includes(en)), knappar, data, bock: /<svg[^>]*text-godkant/.test(del), ruta: /<div aria-live="polite"[^>]*>(?:<\/div>)?/.exec(del)?.[0],
  };
}

const framsteg = (klara: number, alla = 74) => ({ steg: 'bakar', tal: { klara, alla } });
const klar = (klara: number, gickInte: number) => ({ steg: 'klar', tal: { klara, alla: 74, gickInte } });
const GORS = 'Rörelserna görs klara';
const OM = 'Det som saknas eller har ändrats räknas ut igen.';
const OM_ALLA = 'Bara det som har ändrats räknas ut igen. Har inget ändrats blir allt som förut.';
const GAR_INTE = 'Rörelserna går inte att göra om för den här dockan.';

test('varje läge har sina ord och sina knappar', async () => {
  const fall: [string, Databas, string[], string[]][] = [
    ['inte gjorda', {}, ['0 av 74 rörelser är klara.'], ['Gör klara rörelserna']],
    ['några från början', { klara: 5 }, ['5 av 74 rörelser är klara.'], ['Gör klara rörelserna']],
    ['i kön', { jobb: { lage: 'queued' } }, [GORS, 'Väntar', 'Det börjar strax.'], ['Avbryt']],
    ['pågår', { klara: 12, jobb: { lage: 'running', framsteg: framsteg(12) } }, [GORS, 'Pågår', '12 av 74'], ['Avbryt']],
    ['pågår, över hälften', { klara: 12, jobb: { lage: 'running', framsteg: framsteg(40) } }, [GORS, 'Pågår', '40 av 74', 'Hälften är klart.'], ['Avbryt']],
    ['avbryts', { klara: 12, jobb: { lage: 'running', framsteg: framsteg(12), avbrottBegart: new Date(0) } }, [GORS, 'Avbryts', '12 av 74'], []],
    ['klart', { klara: 74, jobb: { lage: 'succeeded' } }, ['Alla 74 rörelser är klara.', OM_ALLA], ['Gör om']],
    ['klart, men två gick inte', { klara: 72, jobb: { lage: 'succeeded' } }, ['72 av 74 rörelser är klara. 2 saknas.', OM], ['Gör om']],
    ['avbrutet', { klara: 12, jobb: { lage: 'cancelled', fel: 'avbruten' } }, ['12 av 74 rörelser är klara.', GORS, 'Avbrutet'], ['Försök igen']],
    ['misslyckat', { klara: 12, jobb: { lage: 'failed', fel: 'lagring' } },
      ['12 av 74 rörelser är klara.', GORS, 'Gick inte', 'Filerna gick inte att nå. Vänta en stund och försök igen.'], ['Försök igen']],
    ['misslyckat på underlaget', { jobb: { lage: 'failed', fel: 'underlag' } },
      ['0 av 74 rörelser är klara.', GORS, 'Gick inte', 'Ingen rörelse gick att göra. Dockans fil eller filerna till rörelserna saknas eller duger inte.'], ['Försök igen']],
    ['misslyckat på dem som saknas', { klara: 72, jobb: { lage: 'failed', fel: 'underlag' } },
      ['72 av 74 rörelser är klara.', GORS, 'Gick inte', 'De som saknas gick inte att göra. Filerna till dem saknas eller duger inte.'], ['Försök igen']],
    ['några gick inte att göra om', { klara: 74, jobb: { lage: 'succeeded', framsteg: klar(71, 3) } },
      ['Alla 74 rörelser är klara. 3 gick inte att göra om, så de gamla finns kvar.', OM_ALLA], ['Gör om']],
    ['en saknas och en gick inte att göra om', { klara: 73, jobb: { lage: 'succeeded', framsteg: klar(72, 2) } },
      ['73 av 74 rörelser är klara. 1 saknas. 1 gick inte att göra om, så den gamla finns kvar.', OM], ['Gör om']],
    ['Gör om avbrutet när inget saknas', { klara: 74, jobb: { lage: 'cancelled', fel: 'avbruten' } }, ['Alla 74 rörelser är klara.', OM_ALLA], ['Gör om']],
    ['Gör om misslyckat när inget saknas', { klara: 74, jobb: { lage: 'failed', fel: 'underlag' } },
      ['Alla 74 rörelser är klara. Det gick inte att göra om alla.', GORS, 'Gick inte', 'Filerna till rörelserna saknas eller duger inte. De gamla rörelserna finns kvar.'], ['Försök igen']],
    ['går inte att göra', { klara: 74, kanGoras: false }, ['Alla 74 rörelser är klara.', GAR_INTE], []],
    ['går inte att göra efter ett fel', { klara: 12, kanGoras: false, jobb: { lage: 'cancelled' } }, ['12 av 74 rörelser är klara.', GORS, 'Avbrutet', GAR_INTE], []],
    ['ingen lista', { alla: 0 }, ['Rörelserna går inte att göra klara här än.'], []],
  ];
  for (const [vad, val, text, knappar] of fall) {
    const kort = await kortet(val);
    assert.deepEqual({ text: kort.text, knappar: kort.knappar }, { text, knappar }, vad);
  }

  // Innan dockan har en version finns inget att säga, och utan lista inget mer att fråga om.
  const [utanVersion, utanLista]: [string[], string[]] = [[], []];
  assert.equal((await kortet({ version: null }, utanVersion)).text, null);
  await kortet({ alla: 0 }, utanLista);
  assert.deepEqual([utanVersion, utanLista], [[], ['listan']]);
  // Jobbets person, mål och konto följer aldrig med till webbläsaren.
  const { data: { rorelser } } = await kortet({ klara: 12, jobb: { lage: 'running', framsteg: framsteg(12) } });
  assert.deepEqual(Object.keys(rorelser!.jobb!).toSorted(), ['avbryts', 'fel', 'framsteg', 'id', 'lage', 'skapad', 'slut', 'typ']);
});

test('bara de sparade raderna säger att alla är klara, och ett får rätt böjning', async () => {
  // Jobbet säger själv att allt gick, men en rad saknas.
  for (const klara of [0, 1, 73]) {
    const { text } = await kortet({ klara, jobb: { lage: 'succeeded', framsteg: klar(74, 0) } });
    assert.match(text![0]!, new RegExp(`^${klara} av 74 rörelser är klara?\\. ${74 - klara} saknas\\.$`));
    assert.ok(text!.every((en) => !/\balla\b/iu.test(en)), String(klara));
  }
  assert.deepEqual([[1, 3], [2, 3], [0, 1]].map(([klara, alla]) => ord.nagra(klara!, alla!)), ['1 av 3 rörelser är klar.', '2 av 3 rörelser är klara.', '0 av 1 rörelse är klar.']);
  assert.deepEqual([ord.allaKlara(1), ord.allaKlara(2)], ['Rörelsen är klar.', 'Alla 2 rörelser är klara.']);

  assert.deepEqual(mataren(framsteg(12)), { klara: 12, alla: 74, rad: '12 av 74' });
  for (const okant of [{ steg: 'bakar', tal: {} }, framsteg(0, 0), { ...framsteg(1), steg: 'laddar' }]) assert.equal(mataren(okant), null, JSON.stringify(okant));
});

test('den gröna bocken står bara när inget saknas och inget gick fel', async () => {
  const fall: [Databas, boolean][] = [
    [{ klara: 74 }, true], [{ klara: 74, jobb: { lage: 'succeeded', framsteg: klar(74, 0) } }, true], [{ klara: 74, jobb: { lage: 'cancelled' } }, true],
    [{ klara: 74, jobb: { lage: 'succeeded', framsteg: klar(71, 3) } }, false], [{ klara: 74, jobb: { lage: 'failed', fel: 'lagring' } }, false],
    [{ klara: 73, jobb: { lage: 'succeeded', framsteg: klar(73, 1) } }, false], [{ klara: 73 }, false],
  ];
  for (const [val, bock] of fall) assert.equal((await kortet(val)).bock, bock, JSON.stringify(val));
});

test('rutan som läses upp finns också medan jobbet går, tom och inte dold', async () => {
  for (const jobb of [{ lage: 'queued' }, { lage: 'running', framsteg: framsteg(12) }] as const) {
    const { ruta } = await kortet({ klara: 12, jobb });
    assert.match(ruta ?? '', /><\/div>$/, jobb.lage);
    assert.doesNotMatch(ruta!, /hidden|display:\s*none/, jobb.lage);
  }
});

/** En påhittad server som svarar likadant varje gång, och räknar frågorna. */
function servern(svara: () => Response | Promise<Response>) {
  const fragor: string[] = [];
  const hamta: typeof fetch = async (vag, val) => {
    fragor.push(`${val?.method} ${String(vag)} ${String(val?.body)}`);
    return svara();
  };
  return { fragor, hamta };
}

test('två tryck ger en fråga, och den bär bara dealerns id', async () => {
  const grind = Promise.withResolvers<Response>();
  const { fragor, hamta } = servern(() => grind.promise.then((svar) => svar.clone()));
  const skicka = ettITaget((dealer: string) => gorKlara(dealer, hamta));
  const bada = [skicka(DOCKA), skicka(DOCKA)];
  grind.resolve(Response.json({ jobb: { id: JOBB } }));
  assert.deepEqual(await Promise.all(bada), [{ lage: 'klar' }, { lage: 'pagar' }]);
  assert.deepEqual(fragor, [`POST /studio/api/dealrar/${DOCKA}/gor-klara {}`]);
  // När svaret har kommit går det att trycka igen.
  assert.deepEqual([await skicka(DOCKA), fragor.length], [{ lage: 'klar' }, 2]);
});

test('ett tappat svar är aldrig ett ja, och varje felkod får sin mening', async () => {
  const utfallet = (svara: () => Response | Promise<Response>) => gorKlara(DOCKA, servern(svara).hamta);
  const tappade: (() => Response | Promise<Response>)[] = [
    () => Promise.reject(new TypeError('nätet bröts')), () => Response.json({ kod: 'databas' }, { status: 503 }), () => new Response('<html>'),
    () => Response.json({}), () => Response.json({ jobb: {} }), () => Response.json({ jobb: { id: 7 } }),
  ];
  for (const svara of tappade) assert.deepEqual(await utfallet(svara), { lage: 'fel', fel: 'oklart' }, String(svara));

  const koder = {
    ej_inloggad: 'utloggad', nekad: 'nekad', samtycke_saknas: 'samtycke', person_raderas: 'samtycke', raderad: 'samtycke', pagar_redan: 'pagar_redan',
    avbryts: 'avbryts', inaktuell: 'inaktuell', saknas: 'inaktuell', ogiltigt: 'gick_inte', toString: 'gick_inte',
  } as const;
  for (const [kod, fel] of Object.entries(koder)) assert.deepEqual(await utfallet(() => Response.json({ kod }, { status: 409 })), { lage: 'fel', fel }, kod);

  const meningar = Object.values(ord.fel);
  assert.deepEqual(Object.keys(ord.fel).toSorted(), [...new Set<string>([...Object.values(koder), 'oklart'])].toSorted());
  assert.equal(new Set(meningar).size, meningar.length);
  for (const mening of meningar) assert.match(mening, /^\p{Lu}.+\.$/u);
});
