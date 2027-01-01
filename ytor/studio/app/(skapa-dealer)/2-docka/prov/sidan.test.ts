// Steg 2 som sidan ritas av servern, med en påhittad databas som bara kan de frågor som sidan ställer. Frågorna mot en riktig databas
// prövas i prov/klick/startat/studion/uppladdningen.test.ts, och det som händer i webbläsaren i gra-studion.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad, Tx } from '@scout/grund-databas';
import type { Jobb, Jobblage } from '@scout/grund-jobb/typer';
import { oppnaSida } from '../../../../prov/rita.ts';
import { lasDockfraga } from '../../../api/dockor/indata.ts';
import { dockan as ord } from '../../../../texter/docka.ts';
import { jobb as jobbord } from '../../../../texter/jobb.ts';
import type { Dockval } from '../dockan.tsx';

const id = (nr: number): string => `00000000-0000-4000-8000-00000000000${nr}`;
const [DOCKA, ANNAN, FIL, LATT, PERSON, BILD] = [1, 2, 3, 4, 5, 6].map(id) as [string, string, string, string, string, string];
/** En docka som har en version. Databasen ger då ingen fil, och länken i listan bär bara dealern. */
const KLAR = { id: DOCKA, namn: 'Provdocka A', medPerson: true, version: 1, telefon: LATT, fil: null };

const KLAR_VALD = { id: DOCKA, namn: KLAR.namn, telefon: LATT, kontroll: null };

let skapade = 0;
const jobb = (typ: string, mal: string, lage: Jobblage, steg: string | null = null): Jobb => ({
  id: `00000000-0000-4000-9000-${String(++skapade).padStart(12, '0')}`, typ, mal, lage, bestallningId: null, personId: PERSON, forsok: 1, hogstForsok: 3,
  framsteg: steg === null ? null : { steg, tal: {} }, fel: null, avbrottBegart: null, skapadAv: id(9), skapad: new Date(1_800_000_000_000 + skapade),
  tidigast: new Date(0), startad: null, slut: null,
}) as Jobb;
const kontrollen = (fil = FIL, lage: Jobblage = 'succeeded', steg: string | null = 'klar'): Jobb => jobb('ta-emot-docka', `dealer/${DOCKA}/fil/${fil}`, lage, steg);
const bilden = (lage: Jobblage, steg: string | null = null): Jobb => jobb('tvatta-bild', `person/${PERSON}/fil/${BILD}`, lage, steg);
const filen = ({ mal }: Jobb): string => mal!.split('/')[3]!;

/** kvar är falskt när varje inlämnad fil är begärd bort. */
function databasen(jobben: readonly Jobb[], { kvar = true } = {}): Tx {
  const SVAR: [RegExp, (varden: readonly unknown[]) => readonly object[]][] = [
    [/^SELECT d\.id, d\.label AS namn, .* WHERE d\.kind = 'docka'/, () => [KLAR]],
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
const sidan = (jobben: readonly Jobb[], val?: { kvar: boolean }) => oppnaSida<Data>(new URL('../page.tsx', import.meta.url), databasen(jobben, val));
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
