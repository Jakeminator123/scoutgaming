// Prova egen docka utan webbläsare: scenen, provet, hämtningen och klockan är påhittade, så inget väntar på riktig tid. Att dockan och
// modellen syns prövas i visning/scen3d/prov, och beskeden i innehall/dockor/prov/egen.test.ts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Worker as Trad } from 'node:worker_threads';
import type { Egenprov } from '@scout/innehall-dockor/format';
import { docka as provfilen } from '@scout/innehall-dockor/prov/docka';
import { type Bakning, bakningUr, packaBakning, type Stallning } from '@scout/innehall-rigg/bakfil';
import { kontrolleraLeder } from '@scout/innehall-rigg/kontroll';
import type { Docka, Modell, Uppspelare } from '@scout/visning-scen3d';
import { VILANS_FIL } from '../../3-rorelser/leden.ts';
import { skapaEgenDocka, STORSTA_EGNA } from '../egen-docka.ts';
import { type Filprov, type Filsvar, PROVETS_TID, skapaFilprov, type Vilfraga } from '../filprovet.ts';
import { glesningen, matTakten } from '../takt.ts';

const DOCKFILER = '/filer/docka/';
const matt = { byte: 1, trianglar: 2, leder: 3, rorelser: 0 };
const DUGER: Egenprov = { besked: 'delar', saknas: [], matt };
const STAR: Egenprov = { besked: 'star', saknas: ['skelett'], matt };

/** Vilan för provfilen: varje led så som den står i filen. Med `vrid` pekar högra underarmen åt motsatt håll. */
async function vilan(vrid = false): Promise<Uint8Array<ArrayBuffer>> {
  const noder = kontrolleraLeder(provfilen()).doc.nodes as { name?: string; mesh?: number; translation?: number[]; rotation?: number[] }[];
  const leder = Object.fromEntries(
    noder.filter(({ name, mesh }) => name && mesh === undefined).map(({ name, translation = [0, 0, 0], rotation = [0, 0, 0, 1] }) =>
      [name!, { lage: translation.map((tal) => (vrid && name === 'RightForeArm' ? -tal : tal)), vridning: [...rotation] }]),
  );
  const ankare = { namn: 'A1', version: '1' };
  const stallning: Stallning = { leder, kort: null, former: {} };
  return (await packaBakning(bakningUr({
    nyckel: 'prov', handling: 'prov', plats: null, hand: null, kort: null, riktning: null, fran: ankare, till: ankare,
    bilderPerSekund: 30, landning: null, handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, 1],
  }, [stallning, stallning]))) as Uint8Array<ArrayBuffer>;
}

/** En klocka som bara går när provet säger det. */
function klocka() {
  const larm = new Set<{ ms: number; gor: () => void }>();
  return {
    larm,
    efter(ms: number, gor: () => void) {
      const ett = { ms, gor };
      larm.add(ett);
      return () => void larm.delete(ett);
    },
    /** Tiden är ute för allt som väntar just så länge. */
    ute(ms: number) {
      for (const ett of [...larm].filter((den) => den.ms === ms)) if (larm.delete(ett)) ett.gor();
    },
  };
}

const nasta = () => new Promise(setImmediate);
async function tills(klart: () => boolean): Promise<void> {
  for (let i = 0; i < 2000 && !klart(); i++) await nasta();
  assert.ok(klart(), 'det som provet väntar på hände aldrig');
}

/** En scen som följer samma regler som den riktiga: den senaste filen gäller, och den förra dealern står kvar tills den nya är klar. */
function scenen(namn: string, { huvudet = 1.5 }: { huvudet?: number } = {}) {
  const s = {
    /** Den som står framme: slag och scen. */
    star: null as string | null,
    /** Varje fil som har ställts fram, i ordning. */
    framme: [] as string[],
    adresser: [] as string[],
    /** Om modellen som ställdes fram sist skulle spela filens egna rörelser. Null när ingen modell har ställts fram. */
    spelar: null as boolean | null,
    /** Scenen väntar med att bli klar tills `slapp`. */
    hall: null as Promise<void> | null,
  };
  let varv = 0;
  const lagg = async <T extends { stang(): void }>(slag: string, fil: string, avbryt: AbortSignal | undefined, resten: Omit<T, 'stang'>): Promise<T> => {
    const mitt = ++varv;
    s.adresser.push(fil);
    const innehall = await (await fetch(fil)).arrayBuffer();
    assert.ok(innehall.byteLength > 0);
    await s.hall;
    if (mitt !== varv || avbryt?.aborted) throw new Error('En annan docka ställdes fram.');
    const jag = `${slag} i ${namn} nr ${mitt}`;
    s.star = jag;
    s.framme.push(slag);
    return { ...resten, stang: () => void (s.star === jag && (s.star = null)) } as T;
  };
  const uppspelare = {
    docka: ({ fil, avbryt }) => lagg<Docka>('docka', fil, avbryt, { punkt: (led: string) => [0, led === 'Head' ? huvudet : 1, 0] } as Partial<Docka> as Docka),
    modell: ({ fil, spela, avbryt }) => ((s.spelar = spela), lagg<Modell>('modell', fil, avbryt, { hojd: 1.8, rorelser: 3 })),
  } as Partial<Uppspelare> as Uppspelare;
  return { s, uppspelare };
}

/** `passar` är vad arbetaren svarar när den har fått vilan. */
function rigga({ svar = DUGER, vila = vilan(), dockfiler = DOCKFILER, passar = true, prova: riktig }: {
  svar?: Egenprov; vila?: Promise<Uint8Array<ArrayBuffer>> | null; dockfiler?: string | null; passar?: boolean; prova?: (tid: ReturnType<typeof klocka>) => Filprov;
} = {}) {
  const tid = klocka();
  const hamtat: string[] = [];
  const provade: { fil: Blob; avbrott: AbortSignal }[] = [];
  const r = { svar: svar as Egenprov | Promise<Filsvar> };
  const prova: Filprov = async (fil, avbrott, hamtaVilan) => {
    provade.push({ fil, avbrott });
    if (!('besked' in r.svar)) return r.svar;
    const { besked } = r.svar;
    const fick = besked === 'delar' && (await hamtaVilan()) !== null;
    return { prov: r.svar, innehall: besked === 'oppnas-inte' ? null : provfilen().buffer, hojd: 1.72, passar: fick && passar };
  };
  const egna = skapaEgenDocka({
    dockfiler, prova: riktig?.(tid) ?? prova, efter: tid.efter,
    async hamta(adress, val) {
      hamtat.push(String(adress));
      const avbruten = new Promise<never>((_, nej) => val?.signal?.addEventListener('abort', () => nej(new Error('Avbruten.'))));
      return vila ? new Response(await Promise.race([vila, avbruten])) : new Response(null, { status: 404 });
    },
  });
  return { egna, tid, hamtat, provade, r };
}
const fil = (namn = 'Provperson A.glb', size?: number): File => {
  const ny = new File(['x'], namn);
  return size === undefined ? ny : Object.defineProperty(ny, 'size', { value: size });
};

test('över 96 MB nekas innan filen läses, och just 96 MB prövas', async () => {
  const { egna, provade } = rigga({ svar: STAR });
  egna.vidScen(scenen('ett').uppspelare);
  await egna.valj(fil('stor.glb', STORSTA_EGNA + 1));
  assert.deepEqual([egna.lage().svar?.besked, egna.lage().svar?.skal, egna.lage().laser, provade.length], ['oppnas-inte', 'for-stor', false, 0]);
  await egna.valj(fil('lagom.glb', STORSTA_EGNA));
  assert.deepEqual([egna.lage().svar?.besked, provade.length], ['star', 1]);
});

test('en docka som duger delar, och utan rörelser som passar står hon stilla med skälet', async () => {
  const fall = async (val: Parameters<typeof rigga>[0], huvudet?: number) => {
    const { egna, hamtat } = rigga(val);
    const { s, uppspelare } = scenen('ett', { huvudet });
    egna.vidScen(uppspelare);
    await egna.valj(fil());
    const { svar, framme, docka } = egna.lage();
    assert.ok(framme);
    return [svar!.besked, svar!.still, svar!.hojd, docka !== null, s.star?.split(' ')[0], hamtat];
  };
  const vilans = [DOCKFILER + VILANS_FIL];
  assert.deepEqual(await fall({}), ['delar', null, 1.72, true, 'docka', vilans]);
  assert.deepEqual(await fall({ passar: false }), ['delar', 'passar-inte', 1.8, false, 'modell', vilans]);
  // Filens leder stämmer, men vid bordet hamnar huvudet för lågt.
  assert.deepEqual(await fall({}, 1.3), ['delar', 'passar-inte', 1.8, false, 'modell', vilans]);
  assert.deepEqual(await fall({ vila: null }), ['delar', 'finns-inte', 1.8, false, 'modell', vilans]);
  assert.deepEqual(await fall({ dockfiler: null }), ['delar', 'finns-inte', 1.8, false, 'modell', []]);
  // De andra beskeden behöver inga rörelser.
  assert.deepEqual(await fall({ svar: STAR }), ['star', null, 1.8, false, 'modell', []]);
});

test('vilan som aldrig kommer fram: efter fyra sekunder står dockan stilla, utan att resten av provet faller', async () => {
  const { egna, tid } = rigga({ vila: new Promise(() => {}) });
  egna.vidScen(scenen('ett').uppspelare);
  const klart = egna.valj(fil());
  await tills(() => tid.larm.size === 1);
  tid.ute(4000);
  await klart;
  assert.deepEqual([egna.lage().svar?.besked, egna.lage().svar?.still, egna.lage().framme], ['delar', 'finns-inte', true]);
});

test('bara beskedet om egna rörelser får dockan att röra sig', async () => {
  const MED_RORELSER = { ...matt, rorelser: 3 };
  const spelar = async (besked: Exclude<Egenprov['besked'], 'oppnas-inte'>, val: Parameters<typeof rigga>[0] = {}) => {
    const { egna } = rigga({ ...val, svar: { besked, saknas: [], matt: MED_RORELSER } });
    const [ett, tva] = [scenen('ett'), scenen('två')];
    egna.vidScen(ett.uppspelare);
    await egna.valj(fil());
    // En ny nivå ställer fram samma docka igen, på samma sätt.
    egna.vidScen(tva.uppspelare);
    await tills(() => egna.lage().framme);
    assert.equal(tva.s.spelar, ett.s.spelar);
    return ett.s.spelar;
  };
  assert.equal(await spelar('ror-sig'), true);
  assert.equal(await spelar('handprofil'), false);
  assert.equal(await spelar('star'), false);
  assert.equal(await spelar('delar', { passar: false }), false, 'rörelserna passar inte');
  assert.equal(await spelar('delar', { vila: null }), false, 'rörelserna finns inte');
});

test('ett nej lämnar den förra dockan vid bordet, och filnamnet står bara i svaret', async () => {
  const { egna, r, hamtat } = rigga();
  const { s, uppspelare } = scenen('ett');
  egna.vidScen(uppspelare);
  await egna.valj(fil());
  const { docka } = egna.lage();
  const stod = s.star;
  r.svar = { besked: 'oppnas-inte', skal: 'annan-adress' };
  await egna.valj(fil('Provperson B.glb'));
  const { svar, ...lage } = egna.lage();
  assert.deepEqual([lage, s.star], [{ laser: false, framme: true, docka }, stod]);
  const { filnamn, ...resten } = svar!;
  assert.deepEqual(resten, { besked: 'oppnas-inte', saknas: [], matt: null, hojd: null, skal: 'annan-adress', still: null });
  assert.equal(filnamn, 'Provperson B.glb');
  assert.doesNotMatch(JSON.stringify([s.adresser, hamtat]), /Provperson/);
  assert.ok(s.adresser.every((adress) => adress.startsWith('blob:')));
  // Adresserna är släppta: ingen når filen efteråt.
  for (const adress of s.adresser) await assert.rejects(fetch(adress));

  egna.taBort();
  assert.deepEqual([egna.lage(), s.star], [{ laser: false, svar: null, framme: false, docka: null }, null]);
});

test('Avbryt medan filen prövas eller ställs fram: det förra gäller, också när scenen blir klar efteråt', async () => {
  const { egna, r, provade } = rigga();
  const { s, uppspelare } = scenen('ett');
  egna.vidScen(uppspelare);
  await egna.valj(fil());
  const [fore, stod] = [egna.lage(), s.star];

  const svaret = Promise.withResolvers<Filsvar>();
  r.svar = svaret.promise;
  const provas = egna.valj(fil('Provperson B.glb'));
  assert.deepEqual([egna.lage().laser, egna.lage().framme], [true, true]);
  egna.avbryt();
  assert.ok(provade.at(-1)!.avbrott.aborted);
  assert.deepEqual(egna.lage(), fore);
  svaret.resolve({ skal: 'ingen-kontroll' });
  await provas;
  assert.deepEqual(egna.lage(), fore);

  r.svar = STAR;
  const hall = Promise.withResolvers<void>();
  s.hall = hall.promise;
  const stalls = egna.valj(fil('Provperson B.glb'));
  await tills(() => s.adresser.length === 2);
  egna.avbryt();
  hall.resolve();
  await stalls;
  for (let i = 0; i < 20; i++) await nasta();
  assert.deepEqual([egna.lage(), s.star], [fore, stod]);
});

test('två val i följd: det senaste gäller, också när det första blir klart sist', async () => {
  const { egna, r, provade } = rigga();
  const { s, uppspelare } = scenen('ett');
  egna.vidScen(uppspelare);
  const svaret = Promise.withResolvers<Filsvar>();
  r.svar = svaret.promise;
  const forsta = egna.valj(fil());
  r.svar = STAR;
  await egna.valj(fil('Provperson B.glb'));
  const efter = egna.lage();
  assert.deepEqual([efter.svar?.filnamn, efter.svar?.besked, efter.laser], ['Provperson B.glb', 'star', false]);
  assert.ok(provade[0]!.avbrott.aborted);
  svaret.resolve({ prov: DUGER, innehall: provfilen().buffer, hojd: 1.72, passar: true });
  await forsta;
  assert.deepEqual([egna.lage(), s.framme], [efter, ['modell']]);
});

test('en scen som aldrig blir klar: tiden tar slut, och den förra dockan står kvar', async () => {
  const { egna, r, tid } = rigga();
  const { s, uppspelare } = scenen('ett');
  egna.vidScen(uppspelare);
  await egna.valj(fil());
  const { docka } = egna.lage();
  const stod = s.star;
  r.svar = STAR;
  const hall = Promise.withResolvers<void>();
  s.hall = hall.promise;
  const stalls = egna.valj(fil('Provperson B.glb'));
  await tills(() => s.adresser.length === 2);
  tid.ute(15_000);
  await stalls;
  const { svar, ...lage } = egna.lage();
  assert.deepEqual([svar?.skal, svar?.matt, lage], ['gar-inte-att-visa', matt, { laser: false, framme: true, docka }]);
  hall.resolve();
  for (let i = 0; i < 20; i++) await nasta();
  assert.equal(s.star, stod);
  assert.equal(tid.larm.size, 0);
});

test('en ny nivå är en ny scen och får samma docka, också när scenen byts medan filen ställs fram', async () => {
  const { egna, provade } = rigga();
  const [ett, tva, tre] = [scenen('ett'), scenen('två'), scenen('tre')];
  egna.vidScen(ett.uppspelare);
  await egna.valj(fil());
  const { docka, svar } = egna.lage();
  egna.vidScen(null);
  assert.deepEqual(egna.lage(), { laser: false, svar, framme: false, docka: null });
  egna.vidScen(tva.uppspelare);
  assert.ok(egna.lage().laser);
  await tills(() => egna.lage().framme);
  assert.ok(egna.lage().docka !== null && egna.lage().docka !== docka);
  assert.deepEqual([egna.lage().laser, egna.lage().svar, tva.s.framme, provade.length], [false, svar, ['docka'], 1]);

  const hall = Promise.withResolvers<void>();
  tva.s.hall = hall.promise;
  const pagar = egna.valj(fil('Provperson B.glb'));
  await tills(() => tva.s.adresser.length === 2);
  egna.vidScen(null);
  egna.vidScen(tre.uppspelare);
  hall.resolve();
  await pagar;
  assert.deepEqual([egna.lage().svar?.filnamn, egna.lage().framme, tre.s.framme, tva.s.star], ['Provperson B.glb', true, ['docka'], null]);

  // Efter Ta bort får nästa scen ingen docka.
  egna.taBort();
  const fyra = scenen('fyra');
  egna.vidScen(fyra.uppspelare);
  await nasta();
  assert.deepEqual([egna.lage().laser, fyra.s.adresser], [false, []]);
});

/** En arbetare som inte gör något förrän provet säger det. */
function arbetare() {
  const mal = new EventTarget();
  return Object.assign(mal, {
    fick: [] as unknown[], stangd: 0,
    postMessage(vad: unknown) {
      this.fick.push(vad);
    },
    terminate() {
      this.stangd++;
    },
    svarar: (data: Filsvar | Vilfraga) => void mal.dispatchEvent(new MessageEvent('message', { data })),
  });
}

test('arbetaren stängs av svaret, tiden, avbrottet och ett fel, och startar den inte räknar ingen annan', async () => {
  const fall = async (hand: (den: ReturnType<typeof arbetare>, tid: ReturnType<typeof klocka>, styr: AbortController) => void) => {
    const [den, tid, styr] = [arbetare(), klocka(), new AbortController()];
    const filen = fil();
    const svar = skapaFilprov({ starta: () => den as unknown as Worker, efter: tid.efter })(filen, styr.signal, async () => assert.fail('ingen bad om vilan'));
    assert.deepEqual([den.fick, den.stangd], [[filen], 0]);
    hand(den, tid, styr);
    const klart = await svar;
    assert.deepEqual([den.stangd, tid.larm.size], [1, 0]);
    return klart;
  };
  const data: Filsvar = { prov: STAR, innehall: new ArrayBuffer(1), hojd: null, passar: false };
  assert.equal(await fall((den) => den.svarar(data)), data);
  assert.deepEqual(await fall((_, tid) => tid.ute(PROVETS_TID)), { skal: 'for-lange' });
  assert.deepEqual(await fall((den) => den.dispatchEvent(new Event('error'))), { skal: 'ingen-kontroll' });
  await fall((_den, _tid, styr) => styr.abort());
  const utan = skapaFilprov({
    starta() {
      throw new Error('Arbetaren går inte att starta.');
    },
  });
  assert.deepEqual(await utan(fil(), new AbortController().signal, async () => null), { skal: 'ingen-kontroll' });
});

test('rörelseprovet räknas i arbetaren, och Avbryt, ett nytt val och tiden stänger den mitt i det', async () => {
  const arbetarna: ReturnType<typeof arbetare>[] = [];
  const starta = (): Worker => arbetarna[arbetarna.push(arbetare()) - 1] as unknown as Worker;
  // Vilan på sidan passar inte filen. Sidan ska ändå tro på arbetaren, för den räknar inget själv.
  const { egna, tid } = rigga({ vila: vilan(true), prova: (klockan) => skapaFilprov({ starta, efter: klockan.efter }) });
  const { s, uppspelare } = scenen('ett');
  egna.vidScen(uppspelare);
  /** Väljer en fil och väntar tills arbetaren har fått vilan. Där räknar den rörelseprovet. */
  const raknar = async (namn: string) => {
    const klart = egna.valj(fil(namn));
    const den = arbetarna.at(-1)!;
    den.svarar('vilan');
    await tills(() => den.fick.length === 2);
    assert.deepEqual([(den.fick[1] as Bakning).huvud.tider, den.stangd, egna.lage().laser], [[0, 1], 0, true]);
    return { den, klart };
  };
  const svar: Filsvar = { prov: DUGER, innehall: provfilen().buffer, hojd: 1.72, passar: true };

  const ett = await raknar('Provperson A.glb');
  ett.den.svarar(svar);
  await ett.klart;
  const [fore, stod] = [egna.lage(), s.star];
  assert.deepEqual([fore.svar?.still, fore.docka !== null, ett.den.stangd], [null, true, 1]);

  const tva = await raknar('Provperson B.glb');
  egna.avbryt();
  assert.deepEqual([tva.den.stangd, egna.lage()], [1, fore]);
  tva.den.svarar(svar);
  await tva.klart;
  assert.deepEqual([egna.lage(), s.star], [fore, stod]);

  const tre = await raknar('Provperson C.glb');
  const fyra = await raknar('Provperson D.glb');
  assert.deepEqual([tre.den.stangd, fyra.den.stangd], [1, 0]);
  tid.ute(PROVETS_TID);
  await Promise.all([tre.klart, fyra.klart]);
  const { svar: nej, ...lage } = egna.lage();
  assert.deepEqual([nej?.filnamn, nej?.skal, lage, s.star], ['Provperson D.glb', 'for-lange', { laser: false, framme: true, docka: fore.docka }, stod]);
  assert.deepEqual([fyra.den.stangd, tid.larm.size], [1, 0]);
});

/** Den riktiga arbetaren i en egen tråd, med de två namn som webbläsaren ger den. Det som skickas kopieras som i webbläsaren. */
function tradarbetare(): Worker {
  const trad = new Trad(
    `const { parentPort, workerData } = require('node:worker_threads');
    globalThis.addEventListener = (slag, gor, { once } = {}) => parentPort[once ? 'once' : 'on'](slag, (data) => gor({ data }));
    globalThis.postMessage = (data, { transfer } = {}) => parentPort.postMessage(data, transfer);
    import(workerData);`,
    { eval: true, workerData: new URL('../arbetaren.ts', import.meta.url).href },
  );
  return {
    addEventListener: (slag: string, gor: (handelse: { data: unknown }) => void) => void trad.on(slag, (data) => gor({ data })),
    postMessage: (data: unknown) => trad.postMessage(data),
    terminate: () => void trad.terminate(),
  } as unknown as Worker;
}

test('den riktiga arbetaren prövar rörelserna mot vilan som sidan skickar', async () => {
  const fall = async (val: Parameters<typeof rigga>[0], innehall: BlobPart = provfilen()) => {
    const { egna, hamtat } = rigga({ ...val, prova: (tid) => skapaFilprov({ starta: tradarbetare, efter: tid.efter }) });
    egna.vidScen(scenen('ett').uppspelare);
    await egna.valj(new File([innehall], 'pahittad.glb'));
    const { svar, docka } = egna.lage();
    return [svar!.besked, svar!.skal, svar!.still, docka !== null, hamtat.length];
  };
  assert.deepEqual(await fall({}), ['delar', null, null, true, 1]);
  assert.deepEqual(await fall({ vila: vilan(true) }), ['delar', null, 'passar-inte', false, 1]);
  assert.deepEqual(await fall({ vila: null }), ['delar', null, 'finns-inte', false, 1]);
  assert.deepEqual(await fall({ dockfiler: null }), ['delar', null, 'finns-inte', false, 0]);
  // En fil som inte delar frågar aldrig efter vilan.
  assert.deepEqual(await fall({}, 'x'), ['oppnas-inte', 'trasig', null, false, 0]);
});

test('bara arbetaren läser kontrollen av en dockas fil, så att den aldrig räknas på sidan', () => {
  const mappen = new URL('../', import.meta.url);
  const lasare = readdirSync(mappen).filter((namn) => /\.tsx?$/.test(namn) && /@scout\/innehall-(?:dockor|rigg)\/kontroll'/.test(readFileSync(new URL(namn, mappen), 'utf8')));
  assert.deepEqual(lasare, ['arbetaren.ts']);
});

test('takten är bilderna per sekund, och mätningen slutar när den stoppas', () => {
  let visa: ((nu: number) => void) | null = null;
  const takter: number[] = [];
  const av = matTakten((bilder) => void takter.push(bilder), 0, {
    requestAnimationFrame: (gor) => ((visa = gor), 1),
    cancelAnimationFrame: () => void (visa = null),
  });
  for (let bild = 0; bild <= 60; bild++) visa!(bild * 20);
  assert.deepEqual(takter, [50]);
  av();
  assert.equal(visa, null);
});

test('takten räknar bilderna som scenen ritar, inte varje gång webbläsaren säger till', () => {
  const taktVid = (hertz: number, glesast: number): number[] => {
    let visa: ((nu: number) => void) | null = null;
    const takter: number[] = [];
    matTakten((bilder) => void takter.push(bilder), glesast, { requestAnimationFrame: (gor) => ((visa = gor), 1), cancelAnimationFrame() {} });
    // Lite över tre sekunder, så att avrundningen i klockan inte tar bort det sista talet.
    for (let bild = 0; bild <= 3.2 * hertz; bild++) visa!((bild * 1000) / hertz);
    return takter;
  };
  assert.deepEqual([glesningen('dator'), glesningen('telefon')], [0, 0]);
  assert.deepEqual(taktVid(60, glesningen('enkel')), [30, 30, 30]);
  assert.deepEqual(taktVid(60, glesningen('dator')), [60, 60, 60]);
  // En långsam dator visas inte som snabbare än den är.
  assert.deepEqual(taktVid(20, glesningen('enkel')), [20, 20, 20]);
});
