// Prova eget bord: filer genom den riktiga arbetaren, läget med en påhittad scen, och rutan som servern ritar den. Reglerna för valet,
// tiden och avbrotten delas med dockan och prövas i egen-docka.test.ts, och bordet i scenen i visning/scen3d/prov/eget-bord.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordsbrist, Bordsprov } from '@scout/innehall-bord/kontroll';
import { docka } from '@scout/innehall-dockor/prov/docka';
import type { Egetbordsval, Uppspelare } from '@scout/visning-scen3d';
import type { Bordsstallning } from '@scout/visning-scen3d/bordsmatning';
import { type ComponentType, createElement } from 'react';
import { rita } from '../../../../prov/rita.ts';
import { egenDocka, egetBord as ord } from '../../../../texter/gra-studio.ts';
import { STORSTA_EGNA } from '../egen-fil.ts';
import { type Bordslage, type Bordssvar, skapaEgetBord } from '../eget-bord.ts';
import { type Bordsfilprov, type Bordsfilsvar, PROVETS_TID, skapaBordsfilprov } from '../filprovet.ts';
import { tradarbetare } from './trad.ts';

const PASSAR: Bordsprov = { brister: [], bredd: 1.59, hojd: 0 };
const SOM_I_FILEN: Bordsstallning = { prov: PASSAR, plats: { skala: 1, flytt: [0, 0, 0] }, flyttat: false };
const FOR_HOGT: Bordsstallning = { prov: { brister: ['hojd'], bredd: 1.59, hojd: 1.05 }, plats: { skala: 1, flytt: [0, -1.05, 0] }, flyttat: true };

/** En platt skiva på höjden `y`, stor nog för alla kort. Utan `yta` finns det inget att visa. */
function skivan(y = 0, yta = true): Uint8Array<ArrayBuffer> {
  const horn = new Float32Array([[-0.8, -1.56], [0.8, -1.56], [0.8, -0.76], [-0.8, -0.76]].flatMap(([x, z]) => [x!, y, z!]));
  const nummer = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const dok = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [yta ? { mesh: 0 } : {}],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-0.8, y, -1.56], max: [0.8, y, -0.76] },
      { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' },
    ],
    bufferViews: [{ buffer: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 12 }], buffers: [{ byteLength: 60 }],
  };
  const text = new TextEncoder().encode(JSON.stringify(dok).padEnd(Math.ceil(JSON.stringify(dok).length / 4) * 4));
  const fil = new Uint8Array(28 + text.length + 60);
  const vy = new DataView(fil.buffer);
  [0x46546c67, 2, fil.length, text.length, 0x4e4f534a].forEach((tal, nr) => vy.setUint32(nr * 4, tal, true));
  fil.set(text, 20);
  vy.setUint32(20 + text.length, 60, true);
  vy.setUint32(24 + text.length, 0x004e4942, true);
  fil.set(new Uint8Array(horn.buffer), 28 + text.length);
  fil.set(new Uint8Array(nummer.buffer), 76 + text.length);
  return fil;
}

/** En scen med det vanliga bordet, tills ett eget ställs fram. */
function scenen() {
  const s = { star: 'vanligt', fick: [] as Egetbordsval[] };
  const uppspelare = {
    async egetBord(val) {
      s.fick.push(val);
      assert.ok((await (await fetch(val.fil)).arrayBuffer()).byteLength > 0);
      const jag = `eget ${s.fick.length}`;
      s.star = jag;
      return { fargas: true, stang: () => void (s.star === jag && (s.star = 'vanligt')) };
    },
  } as Partial<Uppspelare> as Uppspelare;
  return { s, uppspelare };
}

test('den riktiga arbetaren prövar och mäter filen: ett bord behöver inget skelett, och ett nej är alltid en kod', async () => {
  const egna = skapaEgetBord({ prova: skapaBordsfilprov({ starta: () => tradarbetare(new URL('../bordsarbetaren.ts', import.meta.url)) }) });
  const { s, uppspelare } = scenen();
  egna.vidScen(uppspelare);
  const fall = async (innehall: BlobPart) => {
    await egna.valj(new File([innehall], 'Provperson A.glb'));
    const { svar, framme } = egna.lage();
    return [svar!.besked, svar!.skal, svar!.prov?.brister ?? null, svar!.flyttat, framme, s.star];
  };
  assert.deepEqual(await fall('inget bord'), ['oppnas-inte', 'trasig', null, false, false, 'vanligt']);
  assert.deepEqual(await fall(skivan()), ['passar', null, [], false, true, 'eget 1']);
  assert.deepEqual(await fall(skivan(1)), ['korten-fel', null, ['hojd'], true, true, 'eget 2']);
  assert.deepEqual(s.fick.map(({ plats }) => plats), [{ skala: 1, flytt: [0, 0, 0] }, { skala: 1, flytt: [0, -1, 0] }]);
  // En docka är inget bord, men filen går att öppna. Måtten säger vad som är fel.
  const dockans = await fall(docka());
  assert.deepEqual([dockans[0], dockans[4]], ['korten-fel', true]);
  assert.deepEqual(await fall(skivan(0, false)), ['oppnas-inte', 'trasig', null, false, true, 'eget 3']);
  // Filnamnet står bara i svaret, och adresserna är släppta.
  for (const { fil } of s.fick) {
    assert.match(fil, /^blob:(?!.*Provperson)/);
    await assert.rejects(fetch(fil));
  }
});

test('Avbryt och tiden stänger arbetaren mitt i mätningen, och det förra bordet står kvar', async () => {
  const arbetarna: { stangd: number; fick: unknown[] }[] = [];
  const starta = (): Worker => {
    const den = Object.assign(new EventTarget(), { stangd: 0, fick: [] as unknown[], postMessage: (vad: unknown) => void den.fick.push(vad), terminate: () => void den.stangd++ });
    arbetarna.push(den);
    return den as unknown as Worker;
  };
  const larm = new Map<number, () => void>();
  const efter = (ms: number, gor: () => void) => (larm.set(ms, gor), () => void larm.delete(ms));
  let svar: Bordsfilprov = async (fil) => ({ innehall: await fil.arrayBuffer(), stallning: SOM_I_FILEN });
  const egna = skapaEgetBord({ prova: (fil, avbrott) => svar(fil, avbrott), efter });
  const { s, uppspelare } = scenen();
  egna.vidScen(uppspelare);
  await egna.valj(new File(['bord'], 'ett.glb'));
  const fore = egna.lage();

  svar = skapaBordsfilprov({ starta, efter });
  const avbruten = egna.valj(new File(['bord'], 'två.glb'));
  assert.deepEqual([egna.lage().laser, egna.lage().framme, arbetarna[0]!.fick.length], [true, true, 1]);
  egna.avbryt();
  await avbruten;
  assert.deepEqual([arbetarna[0]!.stangd, egna.lage(), s.star], [1, fore, 'eget 1']);

  const sen = egna.valj(new File(['bord'], 'tre.glb'));
  larm.get(PROVETS_TID)!();
  await sen;
  assert.deepEqual([arbetarna[1]!.stangd, egna.lage().svar?.skal, egna.lage().framme, s.star], [1, 'for-lange', true, 'eget 1']);
});

test('ett nej lämnar det förra bordet, ett bord som korten hamnar fel på visas ändå, och en ny scen får samma bord utan en ny mätning', async () => {
  const r: { svar: Bordsfilsvar; antal: number } = { svar: { innehall: new ArrayBuffer(1), stallning: SOM_I_FILEN }, antal: 0 };
  const egna = skapaEgetBord({ prova: async () => (r.antal++, r.svar) });
  const [ett, tva] = [scenen(), scenen()];
  egna.vidScen(ett.uppspelare);
  const valj = (namn: string) => egna.valj(new File(['x'], namn));
  await valj('pahittat.glb');
  const svar: Bordssvar = { filnamn: 'pahittat.glb', besked: 'passar', prov: PASSAR, flyttat: false, fargas: true, skal: null };
  assert.deepEqual([egna.lage(), ett.s.star], [{ laser: false, svar, framme: true }, 'eget 1']);

  r.svar = { skal: 'annan-adress' };
  await valj('annat.glb');
  const nej: Bordssvar = { filnamn: 'annat.glb', besked: 'oppnas-inte', prov: null, flyttat: false, fargas: false, skal: 'annan-adress' };
  assert.deepEqual([egna.lage(), ett.s.star], [{ laser: false, svar: nej, framme: true }, 'eget 1']);

  r.svar = { innehall: new ArrayBuffer(1), stallning: FOR_HOGT };
  await valj('pahittat.glb');
  assert.deepEqual([egna.lage().svar?.besked, egna.lage().framme, ett.s.star], ['korten-fel', true, 'eget 2']);

  egna.vidScen(null);
  assert.equal(egna.lage().framme, false);
  const klar = Promise.withResolvers<void>();
  const av = egna.vidAndring(() => egna.lage().framme && klar.resolve());
  egna.vidScen(tva.uppspelare);
  await klar.promise;
  av();
  assert.deepEqual([tva.s.star, tva.s.fick[0]!.plats, r.antal], ['eget 1', FOR_HOGT.plats, 3]);
  egna.taBort();
  assert.deepEqual([egna.lage(), tva.s.star], [{ laser: false, svar: null, framme: false }, 'vanligt']);
  await egna.valj(Object.defineProperty(new File(['x'], 'stor.glb'), 'size', { value: STORSTA_EGNA + 1 }));
  assert.deepEqual([egna.lage().svar?.skal, r.antal], ['for-stor', 3]);
});

type Delen = ComponentType<{ lage: Bordslage; harScen: boolean; onValj(): void; onAvbryt(): void; onTaBort(): void }>;
const { ProvaBord } = (await import(new URL('../prova-bord.tsx', import.meta.url).href)) as { ProvaBord: Delen };
const rutan = (lage: Partial<Bordslage>): string =>
  rita(createElement(ProvaBord, { lage: { laser: false, svar: null, framme: false, ...lage }, harScen: true, onValj() {}, onAvbryt() {}, onTaBort() {} })).replaceAll('\u00a0', ' ');
/** Ytan som skärmläsaren läser upp. Den är sist i rutan. */
const upplast = (html: string): string => html.slice(html.indexOf('<div aria-live="polite"'));

test('rutan säger om korten hamnar rätt, och annars varför med måtten ur filen', () => {
  const svaret = (prov: Bordsprov, resten: Partial<Bordssvar> = {}): string =>
    rutan({ framme: true, svar: { filnamn: 'pahittat.glb', besked: prov.brister.length === 0 ? 'passar' : 'korten-fel', prov, flyttat: false, fargas: true, skal: null, ...resten } });
  const bra = svaret(PASSAR);
  assert.match(bra, /data-eget-bord="passar" data-bordet="eget" data-laser="false"/);
  for (const mening of ['Korten ligger rätt på bordet', ord.fargas, 'pahittat.glb']) assert.ok(upplast(bra).includes(`>${mening}<`), mening);
  assert.ok(!bra.includes(ord.darfor) && !bra.includes(ord.flyttat));
  assert.ok(svaret(PASSAR, { fargas: false }).includes(ord.egnaFarger));

  const RADER: Record<Bordsbrist, readonly [Partial<Bordsprov>, string]> = {
    storlek: [{ bredd: 158.9 }, 'Bordet är 158,90 m brett i filen. Det ska vara omkring 1,6 m.'],
    plats: [{}, 'Bordet står på fel ställe i filen. Den raka kanten mot dealern ska ligga 1,54 m bakom filens mittpunkt.'],
    hojd: [{ hojd: 1.05 }, 'Ytan ligger 1 050 mm för högt i filen. Den ska ligga på höjden 0.'],
    'for-litet': [{}, 'Bordet når inte ut till alla platser för kort, sko och slask.'],
    ojamnt: [{}, 'Ytan är inte plan under kort, sko och slask. Ta bort kort och annat som ligger löst på bordet i filen.'],
  };
  for (const [brist, [matt, rad]] of Object.entries(RADER)) {
    const html = svaret({ ...PASSAR, brister: [brist as Bordsbrist], ...matt }, { flyttat: true });
    assert.match(html, /data-eget-bord="korten-fel" data-bordet="eget"/);
    for (const mening of ['Korten hamnar fel på bordet', ord.darfor, rad, ord.flyttat]) assert.ok(upplast(html).includes(`>${mening}<`), `${brist}: ${mening}`);
  }
  assert.ok(svaret({ brister: ['hojd'], bredd: 1.59, hojd: -0.0045 }).includes('Ytan ligger 4,5 mm för lågt i filen.'));
});

test('en fil som inte går att öppna säger varför och vilket bord som står kvar, och orden om dockan följer inte med', () => {
  for (const skal of Object.keys(ord.skal) as (keyof typeof ord.skal)[]) {
    assert.doesNotMatch(ord.skal[skal], /dock/i);
    for (const framme of [true, false]) {
      const html = rutan({ framme, svar: { filnamn: 'x.glb', besked: 'oppnas-inte', prov: null, flyttat: false, fargas: false, skal } });
      for (const mening of ['Filen går inte att öppna', ord.skal[skal], framme ? ord.kvar : ord.vanligKvar]) assert.ok(upplast(html).includes(`>${mening}<`), `${skal}: ${mening}`);
      assert.equal(html.includes(`>${ord.taBort}<`), framme);
    }
  }
  const tom = rutan({});
  for (const mening of [ord.rad, ord.stannar, ord.valj]) assert.ok(tom.includes(mening), mening);
  assert.ok(ord.rad.includes(` ${STORSTA_EGNA / 1024 / 1024} MB`));
  // Båda rutorna står på samma sida, och knapparna ska gå att skilja åt.
  for (const namn of ['rubrik', 'valj', 'taBort', 'stannar'] as const) assert.notEqual(ord[namn], egenDocka[namn]);
});
