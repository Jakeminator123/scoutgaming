// Valet av bakgrund och bord: bara det som står i listan gäller, och inget byte når handen, knapparna eller det som skickas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord } from '@scout/innehall-bord/format';
import type { Uppspelare } from '@scout/visning-scen3d';
import { skapaScenspelare } from '../scenspelaren.ts';
import { attValja, bytUtseende, FORVALET, type Lagring, lasSparat, NYCKEL, skapaUtseendeval, type Sparat, type Utseendelista, valtUtseende, visasNu } from '../utseendeval.ts';
import { lugn } from './oppnat.ts';
import { spela } from './rundan.ts';
import { filen, las, provyta, SCENEN } from './scen.ts';

const bord = (id: string): Bord => ({ id, namn: id, form: 'halvrund', filt: '#101010', tryck: '#eeeeee', tra: '#555555' });
const rum: Bakgrundsvisning = { slag: 'rum', bild: 'rummet', telefonbild: 'rummet-liten', horisont: 0, ljusstyrka: 1, oskarpa: 0, ljus: null, vridning: 0, speglad: false };
const LISTAN: Utseendelista = {
  bakgrunder: [{ id: 'egen', namn: null, visning: { slag: 'studio' } }, { id: 'bla', namn: 'Blå', visning: { slag: 'farg', farg: '#0000ff' } }, { id: 'rum', namn: 'Rum', visning: rum }],
  bord: [bord('gront'), bord('rott')],
};
/** Det som gäller, som id:n. */
const galler = (sparat: Sparat): string[] => { const { bakgrund, bord: bordet } = valtUtseende(LISTAN, sparat); return [bakgrund.id, bordet.id]; };
function minnet(fran: string | null = null): Lagring & { text(): string | null } {
  const sparat = new Map(fran === null ? [] : [[NYCKEL, fran]]);
  return { getItem: (nyckel) => sparat.get(nyckel) ?? null, setItem: (nyckel, varde) => { sparat.set(nyckel, varde); }, text: () => sparat.get(NYCKEL) ?? null };
}

test('ett annat bolags id, trasig text och fel typer ger förvalet, och varje del prövas för sig', () => {
  const trasigt = [null, '', '{', 'null', '7', '"rott"', '[]', '{}', '{"bakgrund":7,"bord":["rott"]}', '{"bakgrund":{"id":"bla"},"bord":true}'];
  for (const text of trasigt) assert.deepEqual(lasSparat(text), FORVALET, String(text));
  assert.deepEqual(galler(lasSparat('{"bakgrund":"annat-bolag","bord":"finns-inte"}')), ['egen', 'gront']);
  assert.deepEqual(galler(lasSparat('{"bakgrund":"annat-bolag","bord":"rott"}')), ['egen', 'rott']);
  assert.deepEqual(galler(lasSparat('{"bakgrund":"bla","bord":7}')), ['bla', 'gront']);
  // Förvalet är scenens egna delar, samma objekt, så att inget byts för den som inte har valt.
  const scen = { bakgrund: { slag: 'studio' } as const, bord: bord('gront') };
  for (const [lista, sparat] of [[null, { bakgrund: 'bla', bord: 'rott' }], [LISTAN, FORVALET], [LISTAN, { bakgrund: 'annat-bolag', bord: 'finns-inte' }]] as const) {
    const visas = visasNu(scen, lista, sparat);
    assert.ok(visas.bakgrund === scen.bakgrund && visas.bord === scen.bord);
  }
  assert.deepEqual(visasNu(scen, LISTAN, { bakgrund: 'bla', bord: null }), { bakgrund: LISTAN.bakgrunder[1]!.visning, bord: scen.bord });
  // Utan något att välja mellan finns inget menyval.
  const [bakgrunder, borden] = [LISTAN.bakgrunder.slice(0, 1), LISTAN.bord.slice(0, 1)];
  for (const tom of [null, undefined, { bakgrunder, bord: borden }, { bakgrunder: [], bord: LISTAN.bord }, { bakgrunder: LISTAN.bakgrunder, bord: [] }]) assert.equal(attValja(tom), null);
  for (const lista of [{ bakgrunder, bord: LISTAN.bord }, { bakgrunder: LISTAN.bakgrunder, bord: borden }]) assert.equal(attValja(lista), lista);
});

test('en lagring som kastar ger förvalet, och valet gäller ändå under besöket', () => {
  const nej = (): never => { throw new Error('Lagringen är avstängd.'); };
  for (const lagring of [nej, () => ({ getItem: nej, setItem: nej }), () => ({ ...minnet(), setItem: nej })]) {
    const val = skapaUtseendeval(lagring);
    assert.deepEqual(val.las(), FORVALET);
    val.valj(LISTAN, 'bakgrund', 'bla');
    assert.deepEqual(galler(val.las()), ['bla', 'gront']);
  }
});

test('valet ligger kvar i samma lagring, det första töms, och inget annat än listans id sparas', () => {
  const lagring = minnet(), val = skapaUtseendeval(() => lagring);
  let ritat = 0;
  const slapp = val.lyssna(() => { ritat++; });
  assert.equal(val.las(), val.las());
  val.valj(LISTAN, 'bakgrund', 'rum');
  const efter = val.las();
  val.valj(LISTAN, 'bord', 'rott');
  assert.notEqual(val.las(), efter);
  assert.equal(val.las(), val.las());
  // Omladdningen.
  assert.deepEqual(galler(skapaUtseendeval(() => lagring).las()), ['rum', 'rott']);
  const fore = lagring.text();
  val.valj(LISTAN, 'bakgrund', 'annat-bolag');
  assert.deepEqual([lagring.text(), ritat], [fore, 2]);
  val.valj(LISTAN, 'bakgrund', 'egen');
  assert.deepEqual(lasSparat(lagring.text()), { bakgrund: null, bord: 'rott' });
  slapp();
  val.valj(LISTAN, 'bord', 'gront');
  assert.deepEqual([lasSparat(lagring.text()), ritat], [FORVALET, 3]);
});

type Byten = Pick<Uppspelare, 'bytBord' | 'bytBakgrund'>;
/** Hela rundan med dealern. Med `byten` väljs en ny bakgrund eller ett nytt bord var tionde ms, så som menyn och Dealerbild gör det. */
async function rundan(byten: Byten | null) {
  const kort: string[] = [];
  let scen: (ReturnType<typeof provyta> & { spelare: ReturnType<typeof skapaScenspelare> }) | null = null;
  const val = skapaUtseendeval(() => minnet());
  const visat = () => { const { bakgrund, bord: bordet } = valtUtseende(LISTAN, val.las()); return { bakgrund: bakgrund.visning, bord: bordet }; };
  const bordets = await spela(async (h) => {
    const ytan = provyta(() => h.bord.scenen.nu());
    const spelare = skapaScenspelare({
      kalla: h.bord.scenen, scen: SCENEN, klipp: [], telefon: false, lugn: false, tid: h.tid, synlig: () => true, vidLage() {},
      oppna: async () => ytan.yta, hamta: async (adress) => filen(adress),
    }, las);
    scen = { ...ytan, spelare };
    await lugn();
  }, (nu) => {
    if (byten) {
      const fore = visat(), varv = nu / 10;
      if (varv % 2 === 0) val.valj(LISTAN, 'bord', LISTAN.bord[(varv / 2) % 2]!.id);
      val.valj(LISTAN, 'bakgrund', LISTAN.bakgrunder[varv % 3]!.id);
      bytUtseende(byten, fore, visat(), false);
    }
    kort.push(`${nu} ${scen!.spelare.lage()} ${scen!.spelare.ligger().join(' ')} | ${scen!.ligger().map(({ id }) => id).join(' ')}`);
  });
  return { bordets, kort, brott: scen!.brott, stallt: scen!.stallt, lagt: scen!.lagt, lage: scen!.spelare.lage() };
}

test('samma hand med ett byte vid varje tid: bilden, knapparna, korten i scenen och det som skickas är desamma', async () => {
  const utan = await rundan(null);
  assert.deepEqual([utan.lage, utan.brott, utan.bordets.skickat.length], ['dealer', [], 2]);
  const trasigt = (): never => { throw new Error('Bordet har en annan form.'); };
  const bakgrunden: Record<string, Byten['bytBakgrund']> = {
    byter: async () => {}, kastar: trasigt, hänger: () => new Promise(() => {}), nekas: async () => { throw new Error('Bilden saknas.'); },
  };
  for (const [namn, bytBakgrund] of Object.entries(bakgrunden)) {
    const bett: string[] = [];
    const med = await rundan({
      bytBord: ({ id }) => { bett.push(id); if (namn !== 'byter') trasigt(); },
      bytBakgrund: (visning, bild) => { bett.push(bild ?? visning.slag); return bytBakgrund(visning, bild); },
    });
    assert.deepEqual(med, utan, namn);
    // Också när bordets byte kastar kommer bakgrundens, och bara det som har ändrats byts.
    assert.deepEqual([...new Set(bett)].sort(), ['farg', 'gront', 'rott', 'rummet', 'studio'], namn);
  }
});

test('bara det som har ändrats byts, och telefonen får den lilla bilden', () => {
  const bett: unknown[] = [];
  const yta: Byten = { bytBord: ({ id }) => { bett.push(id); }, bytBakgrund: async (_, bild) => { bett.push(bild); } };
  const fore = { bakgrund: LISTAN.bakgrunder[0]!.visning, bord: LISTAN.bord[0]! };
  bytUtseende(yta, fore, { ...fore }, true);
  assert.deepEqual(bett, []);
  bytUtseende(yta, fore, { ...fore, bakgrund: rum }, true);
  bytUtseende(yta, fore, { ...fore, bakgrund: { ...rum, telefonbild: null } }, true);
  bytUtseende(yta, fore, { ...fore, bakgrund: rum }, false);
  bytUtseende(yta, fore, { ...fore, bord: LISTAN.bord[1]! }, false);
  assert.deepEqual(bett, ['rummet-liten', 'rummet', 'rummet', 'rott']);
});
