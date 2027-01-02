// Ett nytt klipp ur en tagning i steg 4. Handen: samma kort, utfall och frågor till servern vad som än händer med det nya klippets
// film. Sidan: ett ogranskat eller underkänt klipp syns aldrig, och de godkända är desamma som före. Att databasen svarar så står i
// innehall/filmklipp/prov/kartfilmer.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad, Tx } from '@scout/grund-databas';
import type { AktorFor } from '@scout/grund-konton';
import type { Kortspar } from '@scout/innehall-filmklipp/format';
import type { Dealerklipp } from '@scout/innehall-filmklipp/lagring';
import { provhand, PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import type { Bordsbild, Filmhuvud, Uppspelare } from '@scout/visning-scen3d';
import * as scen3d from '@scout/visning-scen3d';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime.js';
import { createElement, type ReactNode } from 'react';
import type { Dealerkarta } from '../../../../klippvalsrutter.ts';
import { rita } from '../../../../prov/rita.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { skapaFilmhanden } from '../filmhanden.ts';
import { skapaHanden } from '../handen.ts';
import { handrader } from '../handrader.ts';
import type { Handlage } from '../handtyper.ts';

const FILER = '/lokala-filer/publikt';

// Handen ------------------------------------------------------------------------------------------------------------------

/** Dealern före det nya klippet: en film till allt som dockan har en rörelse till. */
const GAMLA = handrader(kartunderlag().rutor).map(({ handling, mal, fran, till, rutor }, nr): Dealerklipp => ({
  dealer: 'dealern', handling, plats: (mal.plats ?? null) as Dealerklipp['plats'], hand: (mal.hand ?? null) as Dealerklipp['hand'], kort: mal.kort ?? null,
  riktning: mal.riktning ?? null, fran, till, rutor, bilderPerSekund: 30, bild: { bredd: 16, hojd: 9 }, utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 },
  genomskinlighet: 'mask', handbyte: null, slappruta: null, film: `filmklipp/gammal-${nr}/film.webm`, spar: `filmklipp/gammal-${nr}/spar.json`,
}));
const arNy = (vag: string): boolean => vag.startsWith('filmklipp/ny-');
/** Det nya klippet, sex rutor längre, i stället för det gamla på kortet. Här på varje kort 1, så att alla händer får ett. */
const MED_NYTT = GAMLA.map((klipp, nr): Dealerklipp =>
  (klipp.handling === 'ge-kort' && klipp.kort === 1
    ? { ...klipp, rutor: klipp.rutor + 6, slappruta: klipp.rutor - 5, film: `filmklipp/ny-${nr}/film.webm`, spar: `filmklipp/ny-${nr}/spar.json` } : klipp));

const sparet = ({ rutor }: Dealerklipp): Kortspar => ({
  form: 1, bilderPerSekund: 30, drag: [{ nr: 1, rutor: Array.from({ length: rutor }, (_, r) => (r < 2 ? null : [[r, 0, 0], [r, 0, 0], [r, 0, 0], [r, 0, 0]])) }],
});

type Tillstand = {
  /** Serverns svar på det nya klippets film, så många ms efter frågan. Ett svar som aldrig kommer är null. */
  readonly film?: { readonly efter: number; readonly svar: () => Response } | null;
  /** Filmen kom, men scenen får aldrig en ruta ur den. */
  readonly star?: true;
};
const NYTT: Readonly<Record<string, Tillstand>> = {
  finns: {},
  saknas: { film: { efter: 0, svar: () => new Response('nej', { status: 404 }) } },
  'är trasig': { film: { efter: 0, svar: () => new Response('') } },
  hänger: { film: null },
  // Handen väntar 4 sekunder på en film. Den här kommer när korten redan läggs.
  'kommer efter vakten': { film: { efter: 4500, svar: () => new Response('sen film') } },
  'fastnar i scenen': { star: true },
};

/** Händerna i tur och ordning hos en dealer, i en scen där ingen riktig tid går. Svaret är det som en spelare hade sett. */
async function spelaAlla(klippen: readonly Dealerklipp[], { film: svaret, star }: Tillstand = {}) {
  let nu = 0;
  const ko = new Set<{ vid: number; gor: () => void }>();
  const efter = (ms: number, gor: () => void): (() => void) => {
    const min = { vid: nu + ms, gor };
    ko.add(min);
    return () => void ko.delete(min);
  };
  const tills = async (framme: () => boolean): Promise<void> => {
    for (let varv = 0; varv < 200_000; varv++) {
      await new Promise(setImmediate);
      if (framme()) return;
      const nasta = [...ko].reduce<{ vid: number; gor: () => void } | null>((a, b) => (!a || b.vid < a.vid ? b : a), null);
      assert.ok(nasta, 'handen står still, och inget väntar på klockan');
      ko.delete(nasta);
      nu = Math.max(nu, nasta.vid);
      nasta.gor();
    }
    assert.fail('handen blev aldrig klar');
  };

  let bord: Bordsbild = { kort: [] };
  const lagg = (bild: Bordsbild): void => {
    assert.equal(new Set(bild.kort.map(({ id }) => id)).size, bild.kort.length, 'samma kort ligger två gånger');
    bord = bild;
  };
  /** Filmens kö i kort form. Står filmen still säger den aldrig något, och då tar vakten i filmdealern över. */
  const film: Uppspelare['film'] = (val) => {
    let av = (): void => {};
    const ga = (led: number, ruta: number): void => {
      const ett = val.led[led];
      if (!ett) return val.klar?.();
      if (star && arNy(ett.klipp.adress)) return;
      lagg(val.kort(led, ruta));
      av = efter(200, () => (ruta < ett.sista ? ga(led, Math.min(ruta + 6, ett.sista)) : ga(led + 1, 1)));
    };
    return {
      redo: Promise.resolve(), spela: () => ga(0, 0), stang: () => av(),
      async stall(led, ruta) {
        av();
        lagg(val.kort(led, ruta));
      },
    };
  };
  const hamtat: string[] = [];
  const filmen = skapaFilmhanden({ film, lagg }, { klipp: klippen, filer: FILER }, {
    efter,
    hamta: (async (adress: string) => {
      hamtat.push(adress);
      const vag = adress.slice(FILER.length + 1);
      if (!vag.endsWith('.json')) {
        if (!arNy(vag) || svaret === undefined) return new Response(vag);
        // Svaret bryr sig inte om att frågan är avbruten: det kommer ändå, för sent.
        return new Promise<Response>((klart) => svaret && efter(svaret.efter, () => klart(svaret.svar())));
      }
      return Response.json(sparet(klippen.find(({ spar }) => spar === vag)!));
    }) as typeof fetch,
    ladda: async () => ({ ...scen3d, videohuvud: () => ({}) as Filmhuvud }),
  });
  let lage: Handlage | null = null;
  const fragor: string[] = [];
  const filmer = new Set<string>();
  const svar: Record<string, unknown> = {};
  const hand = skapaHanden({
    docka: filmen.dealer, rorelse: filmen.rorelse, rader: filmen.rader, lagg, efter,
    async steg({ hand: id, steg }) {
      fragor.push(`${id} ${steg}`);
      return provhand({ id, steg, startAt: 1_000_000 });
    },
    ljud: { kort() {}, vand() {}, stang() {} },
    vidLage(nytt) {
      if (nytt.steg > 0 && nytt.steg !== lage?.steg) korten.push(bord.kort.map(({ id, motiv }) => `${id} ${motiv ? motiv.r + motiv.s : 'baksidan'}`).sort().join(', '));
      for (const { fil } of nytt.led) if (fil) filmer.add(fil);
      lage = nytt;
    },
  });
  let korten: string[] = [];
  for (const provet of PROVHANDER) {
    [korten, fragor.length] = [[], 0];
    lage = null;
    hand.spela(provet, { stega: false, halvFart: false, ljud: false, bort: new Set() });
    const klar = (): boolean => (lage as Handlage | null)?.slag === 'klar';
    await tills(klar);
    svar[provet.id] = { korten, utfall: (lage as unknown as Handlage).utfall, fragor: [...fragor] };
  }
  return { svar, filmer, hamtat, tid: nu };
}

test('samma hand och nummer ger samma kort, platser, utfall och frågor till servern, vad som än händer med det nya klippets film', async () => {
  const fore = await spelaAlla(GAMLA);
  for (const { id, antalSteg } of PROVHANDER) {
    const { korten, utfall, fragor } = fore.svar[id] as { korten: string[]; utfall: unknown[]; fragor: string[] };
    assert.deepEqual([korten.length, utfall.length > 0, fragor], [antalSteg, true, Array.from({ length: antalSteg }, (_, i) => `${id} ${i + 1}`)], id);
  }
  for (const [namn, tillstand] of Object.entries(NYTT)) {
    const efter = await spelaAlla(MED_NYTT, tillstand);
    assert.deepEqual(efter.svar, fore.svar, `filmen ${namn}`);
    // Och ingen hand står och väntar: i snitt högst tio sekunder mer var, också när varje ny film hänger.
    assert.ok(efter.tid - fore.tid < PROVHANDER.length * 10_000, `filmen ${namn}: ${efter.tid - fore.tid} ms längre`);
    // Filmen var med på riktigt: den spelas när den finns, och annars frågades det efter den.
    assert.equal([...efter.filmer].some(arNy), namn === 'finns' || namn === 'fastnar i scenen', namn);
    assert.ok(efter.hamtat.some((adress) => arNy(adress.slice(FILER.length + 1))), namn);
  }
});

// Sidan -------------------------------------------------------------------------------------------------------------------

const id = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const DEALERN = id(1);
type Ettklipp = { nr: number; review: 'pending' | 'approved' | 'rejected'; iVersionen: boolean; kort: number };
const GAMMALT: Ettklipp = { nr: 11, review: 'approved', iVersionen: true, kort: 1 };
const NYA: readonly Ettklipp[] = [{ nr: 21, review: 'pending', iVersionen: false, kort: 1 }, { nr: 22, review: 'rejected', iVersionen: false, kort: 2 }];
const vagen = (nr: number, fil: string): string => `filmklipp/klipp-${nr}/${fil}`;
const raden = ({ nr, review, iVersionen, kort }: Ettklipp) => ({
  id: id(nr), dealer_id: DEALERN, action: 'ge-kort', seat: 2, hand: 1, card: kort, direction: null, start_anchor: 'A2.3', start_anchor_version: 'v1', end_anchor: 'A2.3',
  end_anchor_version: 'v1', frames: 48, fps: 24, camera: 'kamera-1', table_shape: 'halvcirkel', rights: 'cleared', review, sha256: 'ab'.repeat(32),
  choice: iVersionen ? 'forval' : null, granskat: review === 'approved', first_frame: 100, last_frame: 147, motion_id: null, motion_version: null,
  motion_first_frame: null, motion_last_frame: null, handover_frame: 12, method: 'filmad-person', quality: null, derived_clip_id: null, derived_by: null, release_frame: 30,
  crop: { bild: { bredd: 1152, hojd: 960 }, utsnitt: { x: 288, y: 0, bredd: 1152, hojd: 960 } }, transparency: 'mask', generation: 'prov-1', film_asset_id: id(nr + 100),
  track_asset_id: id(nr + 200), person: null, film: vagen(nr, 'film.webm'), spar: vagen(nr, 'spar.json'), take_id: id(nr + 300), cut_version: 1,
});

/** En databas som kan de frågor som sidan ställer, och den som bara kartan i steg 3 får ställa: den svarar med allt. */
function databasen(klippen: readonly Ettklipp[]): Tx {
  const SVAR: readonly (readonly [RegExp, () => readonly object[]])[] = [
    [/^SELECT max\(version\) AS version FROM studio\.motion_schedules/, () => [{ version: null }]],
    [/^SELECT id, label AS namn FROM studio\.dealers WHERE kind = 'film'/, () => [{ id: DEALERN, namn: 'Provdealer 1' }]],
    [/^SELECT d\.id, d\.label AS namn FROM studio\.dealers d LEFT JOIN studio\.persons/, () => [{ id: DEALERN, namn: 'Provdealer 1' }]],
    [/^SELECT version, review, camera, .* FROM studio\.film_dealer_versions/, () =>
      [{ version: 1, review: 'approved', camera: 'kamera-1', table_shape: 'halvcirkel', schedule_id: id(5), schedule_version: 1 }]],
    [/ FROM studio\.clip_cards /, () => []],
    [/ FROM studio\.clip_choices WHERE dealer_id/, () => []],
    [/ CROSS JOIN LATERAL .* g\.review = 'approved' .*k\.choice = 'forval'/, () => klippen.filter(({ iVersionen }) => iVersionen).map(raden)],
    [/ FROM studio\.film_clips c /, () => klippen.map(raden)],
  ];
  return {
    lage: 'las',
    async query<R extends Rad>(sql: string) {
      const enkel = sql.replaceAll(/\s+/g, ' ').trim();
      const svara = SVAR.find(([monster]) => monster.test(enkel))?.[1];
      assert.ok(svara, `okänd fråga: ${enkel}`);
      const rows = svara() as unknown as R[];
      return { rows, rowCount: rows.length, command: 'SELECT' };
    },
  } as Tx;
}

test('ett ogranskat och ett underkänt klipp ger steg 4 ingen adress, och de godkända är desamma som innan de kom', async (t) => {
  process.env.FILMFILER = FILER;
  t.after(() => void delete process.env.FILMFILER);
  type Data = { klipp: readonly Dealerklipp[]; kartor: readonly Dealerkarta[] };
  // .tsx går att läsa först när rita.ts är laddad. Sidan läser sina val ur adressen, som här är tom.
  const { default: steg4 } = (await import(new URL('../page.tsx', import.meta.url).href)) as {
    default: { las(tx: Tx): Promise<Data>; rita(val: { aktor: AktorFor<'scout'>; data: Data }): ReactNode };
  };
  const aktor = { slag: 'scout', namn: 'Prov', roll: 'developer', vy: 'utvecklare' } as unknown as AktorFor<'scout'>;
  const sidan = async (klippen: readonly Ettklipp[]) => {
    const data = await steg4.las(databasen(klippen));
    return { data, html: rita(createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, steg4.rita({ aktor, data }))) };
  };
  const [fore, efter] = [await sidan([GAMMALT]), await sidan([GAMMALT, ...NYA])];
  assert.deepEqual(fore.data.klipp.map(({ film }) => film), [vagen(GAMMALT.nr, 'film.webm')]);
  assert.deepEqual(efter.data.klipp, fore.data.klipp);
  // Klippen står på kartan med sin granskning, men utan film.
  const [karta] = efter.data.kartor;
  assert.deepEqual(karta!.rader.map(({ granskning, film }) => [granskning, film ?? null]), [['godkand', null], ['ny', null], ['underkand', null]]);
  const skickat = JSON.stringify(efter.data) + efter.html;
  for (const { nr } of NYA) assert.ok(!skickat.includes(`klipp-${nr}/`), `klipp ${nr} har sin adress i steg 4`);
});
