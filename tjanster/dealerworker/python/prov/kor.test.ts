// Dörren till byggkedjan, utan avbilden: hur ett steg startas, och vad som nekas. Att korSteg verkligen stänger nätet
// (dorrprov.ts), att stegen bygger en docka och att mätningen mäter (matprov.ts) prövar kedjan.ts i avbilden.
import assert from 'node:assert/strict';
import barnprocess from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test, type TestContext } from 'node:test';
import { BYGGSTEG, type Byggsteg } from '@scout/innehall-dockor/byggformat';
import { byggDockan, byggKroppen, byggMunformerna, byggMunnen, type Forval, gorFardig, korSteg, lasDockan, lasKroppen, lasMatningen, lasMunsteget, MATMODELLER, matPersonen, type Min, type Minbild, MINER, PLATSER, type Stegfil, stegetsStart } from '../kor.ts';
import { KVITTO } from '../kvitto.ts';
import { DELAR } from '../regler.ts';

const PYTHON = join(import.meta.dirname, '..');
const mappen = (t: TestContext): string => {
  const mapp = mkdtempSync(join(tmpdir(), 'scout-kor-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true, maxRetries: 5 }));
  return mapp;
};
const avtryck = (data: string): string => createHash('sha256').update(data).digest('hex');
const stegfil = (mapp: string, namn: string, data = `påhittad ${namn}`): Stegfil => {
  writeFileSync(join(mapp, namn), data);
  return { modell: join(mapp, namn), sha256: avtryck(data) };
};
/** Förval som provet har gjort själv. Inget steg körs här, så innehållet spelar ingen roll. */
const pahittade = (mapp: string): Forval => ({ pahittade: stegfil(mapp, 'pahittade-forval.json').modell });
/** Skälet ska stå med: utan avbilden saknas programmet, så ett steg som aldrig fick signalen faller också. */
const AVBRUTET = { name: 'Stegfel', skal: 'avbrutet' };

test('varje steg startas av programmet som stänger nätet, och inget annat startas först', () => {
  for (const { till } of Object.values(DELAR).flat().filter(({ till: fil }) => /^bygge\/.+\.py$/.test(fil))) {
    const skript = till.slice('bygge/'.length);
    const { program, argument, miljo } = stegetsStart({ skript, argument: ['--ett', 'två'] });
    assert.equal(program, PLATSER.rigg);
    const nat = argument.findIndex((en) => !en.startsWith('-') && en !== 'utf8');
    assert.equal(argument[nat], join(PYTHON, 'utan_nat.py'));
    assert.ok(existsSync(argument[nat]!));
    // Efter spärren kommer hela kommandot som ska köras, med samma flaggor: -I läser varken miljön eller mappen, och -B skriver inget bredvid koden.
    assert.deepEqual(argument.slice(nat + 1), [PLATSER.rigg, ...argument.slice(0, nat), join(PYTHON, 'bygge', skript), '--ett', 'två']);
    for (const flagga of ['-I', '-B']) assert.ok(argument.slice(0, nat).includes(flagga), flagga);
    assert.ok(existsSync(join(PYTHON, 'bygge', skript)), skript);
    assert.deepEqual(Object.keys(miljo).sort(), ['BLENDER_EXE', 'MATMODELLER', 'MATNINGENS_PYTHON', 'OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'PYTHONDONTWRITEBYTECODE', 'PYTHONUTF8']);
    assert.equal(miljo['MATNINGENS_PYTHON'], PLATSER.matning);
    assert.ok(Number(miljo['OMP_NUM_THREADS']) >= 1 && Number(miljo['OMP_NUM_THREADS']) <= 2);
  }
});

/** Filen som varje steg kör, från bygge/. Ett nytt steg får en rad här. */
const SKRIPT: Readonly<Record<Byggsteg, string>> = {
  kropp: 'grundperson/grundperson.py',
  mun: 'miner/mun_blick.py',
  tal: 'lappsynk/lappformer.py',
  slut: 'grundperson/export.py',
};

type Startat = { program: string; argument: readonly string[]; miljo: NodeJS.ProcessEnv };
/** Fångar det som verkligen startas, så att ett steg som går förbi korSteg syns. Inget program körs. */
function fangaStarter(t: TestContext): Startat[] {
  const startade: Startat[] = [];
  const riktig = barnprocess.spawn;
  t.after(() => {
    barnprocess.spawn = riktig;
    syncBuiltinESMExports();
  });
  barnprocess.spawn = ((program: string, argument: readonly string[], { env: miljo }: { env: NodeJS.ProcessEnv }) => {
    startade.push({ program, argument, miljo });
    const barn = new EventEmitter();
    process.nextTick(() => barn.emit('error', Object.assign(new Error('påhittat'), { code: 'ENOENT' })));
    return barn;
  }) as unknown as typeof riktig;
  syncBuiltinESMExports();
  return startade;
}

/** Som i avbilden, resten av provet. */
function iProduktionen(t: TestContext): void {
  const fore = process.env['NODE_ENV'];
  t.after(() => {
    if (fore === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = fore;
  });
  process.env['NODE_ENV'] = 'production';
}

test('varje steg i bygget startar sitt skript genom spärren, och startar inget annat', async (t) => {
  const startade = fangaStarter(t);
  for (const [nr, steg] of BYGGSTEG.entries()) {
    const mapp = mappen(t);
    const fore = BYGGSTEG[nr - 1] as Exclude<Byggsteg, 'slut'> | undefined;
    const efter = fore && { steg: fore, ...stegfil(mapp, 'klar.glb') };
    startade.length = 0;
    await assert.rejects(byggDockan({ yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning: 'provdocka', forval: pahittade(mapp), mapp, efter }), { name: 'Stegfel', skal: 'saknas' }, steg);
    assert.equal(startade.length, 1, steg);
    const { program, argument, miljo } = startade[0]!;
    const plats = argument.indexOf(join(PYTHON, 'bygge', SKRIPT[steg]));
    assert.ok(plats > 0, `${steg} startade inte ${SKRIPT[steg]}.`);
    const ratt = stegetsStart({ skript: SKRIPT[steg], argument: argument.slice(plats + 1) });
    assert.deepEqual({ program, argument }, { program: ratt.program, argument: ratt.argument }, `${steg} startades förbi utan_nat.py.`);
    // Bara steget mun får veta var förvalen ligger.
    assert.equal(miljo['MUNNENS_FORVAL'], steg === 'mun' ? join(mapp, 'pahittade-forval.json') : undefined, steg);
  }
});

test('förval som saknas eller har fel avtryck nekas innan något startas, och påhittade nekas i produktionen', async (t) => {
  const startade = fangaStarter(t);
  const mapp = mappen(t);
  const fran = stegfil(mapp, 'kropp.glb');
  const fel = stegfil(mapp, 'forval.json').modell;
  const val = { yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning: 'provdocka', mapp };
  const nekas = async (forval: Forval, vad: RegExp): Promise<void> => {
    for (const gor of [
      () => byggDockan({ ...val, forval }),
      () => byggDockan({ ...val, forval, efter: { steg: 'kropp', ...fran } }),
      () => byggMunnen({ fran, ut: val.ut, mapp, forval }),
    ]) await assert.rejects(gor(), (orsak: Error) => vad.test(orsak.message) && !orsak.message.includes(mapp), String(vad));
    assert.deepEqual(startade, [], String(vad));
    assert.ok(!existsSync(val.ut), String(vad));
  };
  await nekas(join(mapp, 'finns-inte.json'), /förval saknas/);
  await nekas({ pahittade: join(mapp, 'finns-inte.json') }, /förval saknas/);
  await nekas(fel, /inte det avtryck/);

  // Samma påhittade fil som duger i de andra proven.
  iProduktionen(t);
  await nekas(pahittade(mapp), /duger bara i proven/);
});

test('filen med kvittots avtryck duger, också i produktionen, och läses bara när munnen ska göras', async (t) => {
  const startade = fangaStarter(t);
  const mapp = mappen(t);
  // Den riktiga filen finns inte här, så kvittot låser för en stund en annan.
  const fil = stegfil(mapp, 'forval.json');
  const rad = KVITTO.utanforGit['forval.json'] as { efter: string };
  const last = rad.efter;
  t.after(() => (rad.efter = last));
  rad.efter = fil.sha256;
  iProduktionen(t);
  const klar = stegfil(mapp, 'klar.glb');
  const bygg = (steg: 'kropp' | 'mun', forval: Forval): Promise<unknown> =>
    byggDockan({ yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning: 'provdocka', mapp, forval, efter: { steg, ...klar } });
  await assert.rejects(bygg('kropp', fil.modell), { name: 'Stegfel', skal: 'saknas' });
  assert.equal(startade[0]?.miljo['MUNNENS_FORVAL'], fil.modell);
  // Är munnen klar spelar det ingen roll att filen är borta.
  await assert.rejects(bygg('mun', join(mapp, 'finns-inte.json')), { name: 'Stegfel', skal: 'saknas' });
  assert.deepEqual(startade.map(({ argument }) => argument.some((en) => en.endsWith('lappformer.py'))), [false, true]);
});

test('en beteckning som inte är ett id nekas innan något startas', async (t) => {
  const mapp = mappen(t);
  for (const beteckning of ['', 'Med Mellanslag', 'åäö', '../ut', '-a', 'a--b', 'a'.repeat(65)]) {
    await assert.rejects(byggKroppen({ yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning, mapp }), /Beteckningen ska vara ett id/, beteckning);
  }
});

/** Ett underlag och mätmodeller som provet har gjort själv. Avtrycken i MATMODELLER byts så länge provet kör. */
function personval(t: TestContext): { underlag: string; ut: string; mapp: string; modeller: string } {
  const mapp = mappen(t);
  const [underlag, modeller] = [join(mapp, 'underlag'), join(mapp, 'modeller')];
  for (const en of [underlag, modeller]) mkdirSync(en);
  stegfil(underlag, 'bild-1.png');
  const ratta = { ...MATMODELLER };
  t.after(() => void Object.assign(MATMODELLER, ratta));
  for (const modell of Object.keys(ratta)) Object.assign(MATMODELLER, { [modell]: stegfil(modeller, modell).sha256 });
  return { underlag, ut: join(mapp, 'ut'), mapp, modeller };
}

test('mätningen startas i sin egen Python, genom spärren, och startar inget annat', async (t) => {
  const startade = fangaStarter(t);
  const val = personval(t);
  await assert.rejects(matPersonen(val), { name: 'Stegfel', skal: 'saknas' });
  assert.equal(startade.length, 1);
  const { program, argument, miljo } = startade[0]!;
  // Spärren körs av byggets Python. Efter den kommer hela kommandot, med samma flaggor.
  const flaggor = ['-I', '-B', '-X', 'utf8'];
  assert.equal(program, PLATSER.rigg);
  assert.deepEqual(argument, [...flaggor, join(PYTHON, 'utan_nat.py'), PLATSER.matning, ...flaggor, join(PYTHON, 'mat_person.py'), val.underlag, val.ut]);
  assert.ok(existsSync(join(PYTHON, 'mat_person.py')));
  assert.equal(miljo['MATMODELLER'], val.modeller);
});

test('mätmodellerna är låsta till samma avtryck i dörren, i mätningen och i avbilden', () => {
  const kod = readFileSync(join(PYTHON, 'matning/matning.py'), 'utf8');
  assert.deepEqual(Object.fromEntries([...kod.matchAll(/^ {4}"([a-z_]+\.task)": "([\da-f]{64})",$/gm)].map(([, modell, sha256]) => [modell, sha256])), MATMODELLER);
  const avbilden = readFileSync(join(PYTHON, '../Dockerfile'), 'utf8');
  for (const sha256 of Object.values(MATMODELLER)) assert.ok(avbilden.includes(sha256));
});

test('en mätmodell som saknas eller har fel avtryck nekas innan något startas', async (t) => {
  const startade = fangaStarter(t);
  for (const modell of Object.keys(MATMODELLER)) {
    for (const gor of [(fil: string) => rmSync(fil), (fil: string) => writeFileSync(fil, 'en annan modell')]) {
      const val = personval(t);
      gor(join(val.modeller, modell));
      await assert.rejects(matPersonen(val), (fel: Error) => fel.message.startsWith(`Mätmodellen ${modell} saknas eller har fel avtryck`) && !fel.message.includes(val.mapp), modell);
      assert.deepEqual([startade, existsSync(val.ut)], [[], false], modell);
    }
  }
});

test('ett underlag med annat än filer som heter som ett id nekas, och felet säger inte namnet', async (t) => {
  const startade = fangaStarter(t);
  const fall: Readonly<Record<string, (mapp: string) => unknown>> = {
    'tom mapp': (mapp) => rmSync(join(mapp, 'bild-1.png')),
    'undermapp': (mapp) => mkdirSync(join(mapp, 'mapp.png')),
    'länk': (mapp) => symlinkSync(join(mapp, '..'), join(mapp, 'lank.png'), 'junction'),
    'namn': (mapp) => stegfil(mapp, 'Provperson A.png'),
    'utan filslag': (mapp) => stegfil(mapp, 'bild-2'),
  };
  for (const [vad, gor] of Object.entries(fall)) {
    const val = personval(t);
    gor(val.underlag);
    await assert.rejects(matPersonen(val), (fel: Error) => fel.message.startsWith('Underlaget ska vara en mapp') && !/Provperson|scout-kor/.test(fel.message), vad);
    assert.deepEqual([startade, existsSync(val.ut)], [[], false], vad);
  }
});

test('mätningens svar läses med hela sökvägar, och ett som inte stämmer med sina bilder nekas', async (t) => {
  const mapp = mappen(t);
  const matt = (namn: string, mer: object = {}): object => ({ fil: namn, sha256: stegfil(mapp, namn).sha256, kalla: 'film-1.mp4', bild: 2, tid: 0.1, yaw: 1, pitch: -2, roll: 0, ansiktshojd: 240, skarpa: 900, anmarkningar: ['bakgrund'], ...mer });
  const rakt = {
    metod: 'provmetod', profil: 'a'.repeat(64),
    kallor: [{ fil: 'film-1.mp4', sha256: 'b'.repeat(64), bilder: 2, medAnsikte: 2, flerAnsikten: 0 }, { fil: 'tva.png', sha256: 'c'.repeat(64), bilder: 1, medAnsikte: 0, flerAnsikten: 1 }],
    olasta: [{ fil: 'trasig.jpg', skal: 'Filen gick inte att läsa.' }],
    vinklar: [{ vinkel: 'rakt-fram', grader: 0, bilder: [matt('rakt-fram-1.png'), matt('rakt-fram-2.png', { tid: null })] }, { vinkel: 'hoger-25', grader: 25, bilder: [] }],
    miner: [{ min: 'mimik-leende', ...matt('mimik-leende.png') }],
  };
  const skriv = (mer: object = {}): string => {
    const text = JSON.stringify({ ...rakt, ...mer });
    writeFileSync(join(mapp, 'matning.json'), text);
    return text;
  };
  const text = skriv();
  const svar = await lasMatningen(mapp);
  assert.deepEqual([svar.fil, svar.sha256], [join(mapp, 'matning.json'), avtryck(text)]);
  assert.deepEqual(svar.vinklar.map(({ vinkel, bilder }) => [vinkel, bilder.map(({ fil }) => fil)]), [['rakt-fram', [join(mapp, 'rakt-fram-1.png'), join(mapp, 'rakt-fram-2.png')]], ['hoger-25', []]]);
  assert.deepEqual([svar.miner[0]!.min, svar.miner[0]!.fil, svar.kallor], ['mimik-leende', join(mapp, 'mimik-leende.png'), rakt.kallor]);

  const vinkel = (bild: object): object => ({ vinklar: [{ vinkel: 'rakt-fram', grader: 0, bilder: [bild] }] });
  const nekas = (vad: string): Promise<void> => assert.rejects(lasMatningen(mapp), { message: 'Mätningen lämnade ett svar som inte stämmer med sina bilder.' }, vad);
  for (const mer of [
    { metod: undefined }, { profil: '' }, { vinklar: [] }, { vinklar: undefined }, { kallor: [] }, { kallor: [{ ...rakt.kallor[0], flerAnsikten: undefined }] }, { kallor: [{ ...rakt.kallor[0], flerAnsikten: 1 }] }, { olasta: [{ fil: 'trasig.jpg' }] }, { vinklar: [{ vinkel: '../ut', grader: 0, bilder: [] }] },
    vinkel(matt('rakt-fram-1.png', { sha256: 'a'.repeat(64) })), vinkel(matt('../annan.png')), vinkel(matt('rakt-fram-1.png', { kalla: 'okand.png' })), vinkel(matt('rakt-fram-1.png', { bild: 3 })), vinkel(matt('rakt-fram-1.png', { yaw: null })),
    { miner: [{ min: 'mimik-okand', ...matt('mimik-okand.png') }] },
  ]) {
    skriv(mer);
    await nekas(JSON.stringify(mer));
  }
  skriv();
  rmSync(join(mapp, 'rakt-fram-2.png'));
  await nekas('en bild saknas');
});

test('steget mun får personens egna minbilder som en session, och utan dem ingen', async (t) => {
  // Samma lista som förlagan läser.
  const [, lista] = /^STEG = \(([^)]+)\)/m.exec(readFileSync(join(PYTHON, 'bygge/miner/minbilder.py'), 'utf8'))!;
  assert.deepEqual([...lista!.matchAll(/"([a-z_]+)"/g)].map(([, steg]) => steg!.replaceAll('_', '-')).sort(), [...MINER].sort());

  const startade = fangaStarter(t);
  const mapp = mappen(t);
  const val = { yta: join(mapp, 'yta.glb'), beteckning: 'provdocka', forval: pahittade(mapp), mapp, efter: { steg: 'kropp' as const, ...stegfil(mapp, 'klar.glb') } };
  const minbild = (min: Min): Minbild => ({ min, fil: stegfil(mapp, `${min}-1.png`).modell, sha256: avtryck(`påhittad ${min}-1.png`) });
  await assert.rejects(byggDockan({ ...val, ut: join(mapp, 'med'), minbilder: [minbild('rakt-fram'), minbild('mimik-oppen-mun'), minbild('blick-upp')] }), { name: 'Stegfel', skal: 'saknas' });
  await assert.rejects(byggDockan({ ...val, ut: join(mapp, 'tom'), minbilder: [] }), { name: 'Stegfel', skal: 'saknas' });
  const session = join(mapp, 'med/mun/minbilder');
  assert.deepEqual(startade.map(({ argument }) => argument.slice(-2)), [['--session', session], ['--ut', join(mapp, 'tom/mun/mun.glb')]]);
  assert.deepEqual(readdirSync(session).sort(), ['blick-upp.png', 'manifest.json', 'mimik-oppen-mun.png', 'rakt-fram.png']);
  assert.equal(readFileSync(join(session, 'rakt-fram.png'), 'utf8'), 'påhittad rakt-fram-1.png');
  assert.deepEqual(JSON.parse(readFileSync(join(session, 'manifest.json'), 'utf8')), { bilder: [
    { steg: 'rakt_fram', fil: 'rakt-fram.png' },
    { steg: 'mimik_oppen_mun', fil: 'mimik-oppen-mun.png', uttryck: { bekraftat_i_bilden: true } },
    { steg: 'blick_upp', fil: 'blick-upp.png', blick: { bekraftad_i_bilden: true, huvudet_rakt_i_bilden: true } },
  ] });

  // Fel bilder nekas innan steget kropp startar, som tar flera minuter.
  startade.length = 0;
  const rakt = minbild('rakt-fram');
  for (const [vad, minbilder, fel] of [
    ['ändrad', [{ ...rakt, sha256: avtryck('en annan') }], /är ändrad/],
    ['saknas', [{ ...rakt, fil: join(mapp, 'finns-inte.png') }], /saknas/],
    ['dubbel', [rakt, rakt], /är dubbel/],
    ['okänd', [rakt, { ...rakt, min: '../ut' as Min }], /okänd min/],
    ['utan vila', [minbild('mimik-leende')], /saknar ansiktet i vila/],
  ] as const) {
    for (const efter of [undefined, val.efter]) {
      await assert.rejects(byggDockan({ ...val, efter, ut: join(mapp, 'fel'), minbilder }), (orsak: Error) => fel.test(orsak.message) && !orsak.message.includes(mapp), vad);
    }
    assert.deepEqual([startade, existsSync(join(mapp, 'fel'))], [[], false], vad);
  }
});

test('ett redan avbrutet steg startar inte, vilken dörr det än går genom', async (t) => {
  const mapp = mappen(t);
  const avbryt = AbortSignal.abort();
  await assert.rejects(korSteg({ skript: 'lokalt.py', argument: [], mapp, avbryt }), AVBRUTET);
  await assert.rejects(matPersonen({ ...personval(t), avbryt }), AVBRUTET);
  await assert.rejects(byggKroppen({ yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning: 'provdocka', mapp, avbryt }), AVBRUTET);
  for (const steget of [byggMunnen, byggMunformerna, gorFardig]) {
    await assert.rejects(steget({ fran: stegfil(mapp, 'fran.glb'), ut: join(mapp, 'ut'), forval: pahittade(mapp), mapp, avbryt }), AVBRUTET, steget.name);
  }
});

test('hela vägen börjar på steget efter det som är klart, och avbrottet når varje steg', async (t) => {
  const klara = [undefined, 'kropp', 'mun', 'tal'] as const;
  for (const [nr, steg] of klara.entries()) {
    const mapp = mappen(t);
    const val = { yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning: 'provdocka', forval: pahittade(mapp), mapp, avbryt: AbortSignal.abort(), klart: () => assert.fail('Inget steg blev klart.') };
    const efter = steg && { steg, ...stegfil(mapp, 'klar.glb') };
    await assert.rejects(byggDockan({ ...val, efter }), AVBRUTET, steg);
    // Mappen för ett steg skapas strax innan det startas. Den första, kropp, gör steget själv.
    for (const en of BYGGSTEG) assert.equal(existsSync(join(mapp, 'ut', en)), nr > 0 && en === BYGGSTEG[nr], `${steg}: ${en}`);
    // En fil som har ändrats sedan steget före stoppar innan något startas, och då spelar avbrottet ingen roll.
    if (efter) await assert.rejects(byggDockan({ ...val, efter: { ...efter, sha256: avtryck('en annan fil') } }), /Filen från steget före är ändrad/);
  }
});

test('ett kvitto som inte stämmer med sin modell nekas', async (t) => {
  const mapp = mappen(t);
  const modell = Buffer.from('en påhittad modell');
  const kvitto = { modell: 'grundperson.glb', sha256: createHash('sha256').update(modell).digest('hex'), leder: 3, ansiktsformer: 2 };
  const skriv = (mer: object = {}, oga: unknown = [0, 1.6, 0.1]): void => {
    writeFileSync(join(mapp, 'grundperson.glb'), modell);
    writeFileSync(join(mapp, 'grundperson.json'), JSON.stringify({ ...kvitto, ...mer }));
    writeFileSync(join(mapp, 'ogonpunkt.json'), JSON.stringify({ eye_pivot_mesh: oga }));
  };
  skriv();
  assert.deepEqual(await lasKroppen(mapp), { modell: join(mapp, 'grundperson.glb'), sha256: kvitto.sha256, leder: 3, ansiktsformer: 2, oga: [0, 1.6, 0.1] });
  const nekas = (): Promise<void> => assert.rejects(lasKroppen(mapp), /kvitto som inte stämmer/);
  for (const mer of [{ modell: 'annan.glb' }, { sha256: 'a'.repeat(64) }, { sha256: null }, { leder: 0 }, { ansiktsformer: '2' }]) {
    skriv(mer);
    await nekas();
  }
  for (const oga of [null, [0, 1], [0, 1, null]]) {
    skriv({}, oga);
    await nekas();
  }
  skriv();
  writeFileSync(join(mapp, 'grundperson.glb'), 'en halv modell');
  await nekas();
});

test('munstegens kvitto ska gälla filen från steget före, den färdiga filen och godkända kontroller', async (t) => {
  for (const [steg, kvittofil] of [['mun', 'mun.mun-blick.json'], ['tal', 'tal.lappformer.json']] as const) {
    const mapp = mappen(t);
    const fran = stegfil(mapp, 'fran.glb');
    const fil = stegfil(mapp, `${steg}.glb`);
    const rakt = { in: { sha256: fran.sha256 }, ut: { sha256: fil.sha256 }, kontroller: [{ kontroll: 'ett', ok: true }, { kontroll: 'två', ok: true }] };
    const skriv = (mer: object = {}): void => writeFileSync(join(mapp, kvittofil), JSON.stringify({ ...rakt, ...mer }));
    skriv();
    assert.deepEqual(await lasMunsteget(steg, mapp, fran), fil);
    for (const mer of [
      { in: { sha256: fil.sha256 } }, { in: undefined }, { ut: { sha256: fran.sha256 } }, { ut: null },
      { kontroller: [] }, { kontroller: undefined }, { kontroller: [{ ok: true }, { ok: false }] }, { kontroller: [{ kontroll: 'ett' }] }, { kontroller: [null] },
    ]) {
      skriv(mer);
      await assert.rejects(lasMunsteget(steg, mapp, fran), new RegExp(`Steget ${steg} lämnade ett kvitto som inte stämmer`), JSON.stringify(mer));
    }
  }
});

test('den färdiga dockans kvitto ska gälla dockan', async (t) => {
  const mapp = mappen(t);
  const ut = join(mapp, 'slut');
  mkdirSync(ut);
  const fil = stegfil(ut, 'grundperson.glb');
  const skriv = (mer: object = {}): void => writeFileSync(join(ut, 'anatomi.json'), JSON.stringify({ sha256: fil.sha256, leder: 3, former: 2, ...mer }));
  skriv();
  assert.deepEqual(await lasDockan(ut), { ...fil, leder: 3, ansiktsformer: 2 });
  for (const mer of [{ sha256: avtryck('en annan') }, { sha256: undefined }, { leder: 0 }, { former: '2' }]) {
    skriv(mer);
    await assert.rejects(lasDockan(ut), /Steget slut lämnade ett kvitto som inte stämmer/, JSON.stringify(mer));
  }
});
