// Minnet på disken: vad det håller, hur länge, vad som händer med en trasig fil, och glömskan mot en bild som är äldre än den.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Disk } from '../disk.ts';
import { KLOCKTOLERANS_MS, MINNET, provaSamtalssvar, type AvgjordHand, type Bordsbild, type Historik } from '../kontrakt.ts';
import type { Spelarminne } from '../minne/spelarna.ts';
import { ANNAN, BILD, BORDET, HISTORIK, NU, SAMTAL, SPELARE, uuid } from './former.ts';
import { nasta, OPPEN, prova, starta, tomDisk } from './hjalp.ts';

const TID = { timeout: 15_000 };
const DYGN = 86_400_000;
const VEM = { bolag: BORDET.bolag, dealer: BORDET.dealer, spelare: SPELARE };
const filen = (disk: Disk, spelare = SPELARE, { bolag, dealer } = BORDET): string => join(disk.mapp('minne'), 'spelare', spelare, `${bolag}_${dealer}.json`);
const las = (fil: string): Spelarminne => JSON.parse(readFileSync(fil, 'utf8')) as Spelarminne;
/** Varje fil under minne/, med namn och innehåll. */
const allt = (disk: Disk): [string, string][] => readdirSync(disk.mapp('minne'), { recursive: true, withFileTypes: true })
  .filter((post) => post.isFile()).map((post) => [join(post.parentPath, post.name), readFileSync(join(post.parentPath, post.name), 'utf8')]);
const text = (svar: object): string => {
  const provat = provaSamtalssvar(svar);
  return provat.ok ? provat.varde.text : assert.fail(JSON.stringify(svar));
};
const medHistorik = (bild: Bordsbild, historik: Historik): Bordsbild => ({ ...bild, platser: bild.platser.map((plats) => (plats.spelare === SPELARE ? { ...plats, historik } : plats)) });
const hand = (nr: number): AvgjordHand => ({ runda: `${String(nr).padStart(8, '0')}-0000-0000-0000-000000000000`, utfall: 'vann', insats: 777_777, netto: 777_777 });
const historik = (...hander: AvgjordHand[]): Historik => ({ senaste: hander, sittning: { hander: 0, netto: 0 } });

test('minnet har precis kontraktets fält, och varken saldo, insats eller belopp ligger någonstans på disken', TID, async (t) => {
  const { samtalet, disk } = prova(t);
  samtalet.taBild(BILD);
  for (const [nr, fraga] of ['Kom ihåg att jag gillar lugnt tempo', 'Vad är mitt saldo?', 'Hur har det gått?', 'Vad har jag?'].entries()) text(await samtalet.fraga({ ...SAMTAL, id: uuid(String(nr)), text: fraga }, OPPEN));
  const minne = las(filen(disk));
  assert.deepEqual(Object.keys(minne).sort(), [...MINNET.falt, 'senast', 'bildtid'].sort());
  assert.deepEqual(minne, {
    namn: 'Provspelare 1', raknare: { besok: 1, hander: 2, berom: 0, pahopp: 0 }, anteckningar: ['jag gillar lugnt tempo'],
    hander: HISTORIK.senaste.map(({ runda, utfall }) => ({ runda, utfall })), senast: NU, bildtid: NU,
  });
  const filer = allt(disk);
  assert.equal(filer.length, 7); // två spelare, fyra svar och ett bord
  for (const [fil, innehall] of filer) {
    assert.doesNotMatch(innehall, /"(?:saldo|insats|netto)"|\b(?:97500|100000|2500)\b/, fil);
    // Spelarens ord ligger bara i minnet, när spelaren har bett om det, och namnet aldrig i ett filnamn eller hos bordet.
    assert.doesNotMatch(innehall, /Hur har det gått/, fil);
    assert.doesNotMatch(fil, /Provspelare/);
    if (fil.includes('bord')) assert.doesNotMatch(innehall, /Provspelare|a1a1|b2b2|♠/);
  }
});

test('en hand räknas en gång, de tio senaste sparas nyast först, och ett nytt besök räknas när spelaren har varit borta', TID, async (t) => {
  const { samtalet, disk, tid } = prova(t);
  let bild = medHistorik(BILD, historik(hand(2), hand(1)));
  const visa = (...hander: AvgjordHand[]): Spelarminne => {
    bild = medHistorik(nasta(bild, tid.nu), historik(...hander));
    assert.deepEqual(samtalet.taBild(bild), { klart: true });
    return las(filen(disk));
  };
  assert.equal(visa(hand(2), hand(1)).raknare.hander, 2);
  assert.equal(visa(hand(2), hand(1)).raknare.hander, 2);
  // En delad plats har två händer i samma runda.
  const delad = visa(hand(3), { ...hand(3), utfall: 'forlorade' }, hand(2), hand(1));
  assert.deepEqual([delad.raknare.hander, delad.hander.length], [4, 4]);
  const full = visa(...[12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(hand));
  assert.deepEqual([full.raknare.hander, full.hander.map(({ runda }) => Number(runda.slice(0, 8)))], [13, [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]]);
  assert.equal(full.raknare.besok, 1);
  tid.nu += 3_600_001;
  assert.equal(visa(hand(12)).raknare.besok, 2);
  assert.equal(visa(hand(12)).raknare.besok, 2);
});

test('en försenad bild från ett annat bord räknar aldrig om en hand som redan har lämnat minnet', TID, async (t) => {
  const { samtalet, disk, tid } = prova(t);
  const handerna = (fran: number): Historik => historik(...Array.from({ length: 10 }, (_, i) => hand(fran - i)));
  const bord = { ena: BILD, andra: { ...BILD, bord: uuid('9') } };
  /** Bordets nästa bild, skickad då. Den kommer fram tidigast när tjänstens klocka har hunnit dit. */
  const efter = (vilket: keyof typeof bord, skickad: number, senaste: Historik): Spelarminne => {
    tid.nu = Math.max(tid.nu, skickad);
    bord[vilket] = medHistorik(nasta(bord[vilket], skickad), senaste);
    assert.deepEqual(samtalet.taBild(bord[vilket]), { klart: true });
    return las(filen(disk));
  };
  const nummer = ({ hander }: Spelarminne): number[] => hander.map(({ runda }) => Number(runda.slice(0, 8)));
  const forst = tid.nu;
  assert.equal(efter('ena', forst, handerna(10)).raknare.hander, 10);
  const elva = efter('ena', forst + 2000, handerna(11));
  assert.deepEqual([elva.raknare.hander, nummer(elva)], [11, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]]);
  // Det andra bordets bild skickades före den elfte handen och kommer fram efter den: hand 1 har då lämnat minnet.
  const sen = efter('andra', forst + 1000, handerna(10));
  assert.deepEqual([sen.raknare.hander, nummer(sen), sen.bildtid], [11, nummer(elva), forst + 2000]);
  // Samma gamla historik i en bild som ändå är skickad senare: allt från den första kända handen och bakåt är redan räknat.
  const gammal = efter('andra', forst + 3000, handerna(10));
  assert.deepEqual([gammal.raknare.hander, nummer(gammal)], [11, nummer(elva)]);
  // En ny hand i en nyare bild räknas som vanligt, också från det andra bordet.
  const tolv = efter('andra', forst + 4000, handerna(12));
  assert.deepEqual([tolv.raknare.hander, nummer(tolv), tolv.bildtid], [12, [12, 11, 10, 9, 8, 7, 6, 5, 4, 3], forst + 4000]);
  // En äldre bild med bara händer som minnet har släppt: ingen av dem är känd längre, och de räknas ändå inte.
  const slappta = efter('ena', forst + 3500, historik(hand(2), hand(1)));
  assert.deepEqual([slappta.raknare.hander, nummer(slappta), slappta.bildtid], [12, nummer(tolv), forst + 4000]);
});

test('tre anteckningar som mest, den nyaste först, och aldrig en privat uppgift', TID, async (t) => {
  const { samtalet, disk } = prova(t);
  samtalet.taBild(BILD);
  let nr = 0;
  const skriv = async (ord: string): Promise<string> => text(await samtalet.fraga({ ...SAMTAL, id: `${String(++nr).padStart(8, '0')}-0000-0000-0000-000000000000`, text: ord }, OPPEN));
  for (const ord of ['ett', 'två', 'tre', 'två', 'fyra']) await skriv(`Kom ihåg att jag gillar ${ord}`);
  const vantat = ['jag gillar fyra', 'jag gillar två', 'jag gillar tre'];
  assert.deepEqual(las(filen(disk)).anteckningar, vantat);
  assert.match(await skriv('Vad minns du om mig?'), /Du bad mig minnas: jag gillar fyra$/);
  const privata = [
    'jag heter Provperson A', 'mitt namn är Provperson A', 'mitt smeknamn', 'jag kallas Provperson A', 'kalla mig Provperson A', 'my name is Provperson A', 'I am called Provperson A', 'my nickname',
    'prov@example.test', 'min e-post: prov at example', 'my e-mail', 'min mejl', 'min adress', 'mitt nummer är 070 12 3', 'my address',
    'mitt lösenord', 'min bankkod', 'min kod är 482', 'my code', 'my passwords',
    'mitt saldo', 'jag har 975 kvar', 'jag har 9750 kronor kvar', 'jag har 50 kr', 'jag har 50kr', 'jag är skyldig banken 90', 'mina pengar är slut', 'jag har femhundra kvar', 'jag lånade av en vän', 'I have $50',
    'I have 50 dollars left', 'my money is gone', 'I owe the bank', 'my debt', 'x'.repeat(141),
  ];
  for (const privat of privata) assert.match(await skriv(`Kom ihåg ${privat}`), /^Det sparar jag inte/, privat);
  assert.deepEqual(las(filen(disk)).anteckningar, vantat);
  // Spärren tar inte det som dealern ska minnas.
  for (const onskan of ['jag gillar långa pauser', 'jag vill sitta på plats 7', 'jag spelar bäst efter klockan 21', 'I like tournaments and a slow pace']) {
    await skriv(`Kom ihåg att ${onskan}`);
    assert.equal(las(filen(disk)).anteckningar[0], onskan);
  }
});

test('minnet lever i 30 dagar efter det senaste besöket: sedan läses det aldrig, och filen tas bort', TID, async (t) => {
  const { samtalet, disk, tid } = prova(t);
  samtalet.taBild(BILD);
  await samtalet.fraga({ ...SAMTAL, text: 'Kom ihåg att jag gillar rött' }, OPPEN);
  // Ett bord utan händer, så att bara minnet kan svara.
  const fraga = async (id: string): Promise<string> => text(await samtalet.fraga({ ...SAMTAL, id: uuid(id), version: 9, text: 'Vad minns du?' }, OPPEN));
  const annatBord = (skickad: number) => medHistorik({ ...BILD, bord: uuid('c'), version: 9, skickad, synligFran: skickad, slut: null }, historik());
  tid.nu = NU + 30 * DYGN;
  await samtalet.stada();
  assert.ok(existsSync(filen(disk)));
  samtalet.taBild(annatBord(tid.nu));
  assert.match(text(await samtalet.fraga({ ...SAMTAL, bord: uuid('c'), id: uuid('1'), version: 9, text: 'Vad minns du?' }, OPPEN)), /rött/);
  // Besöket förlängde tiden. En dag till utöver den nya gränsen, och minnet är borta redan när det läses.
  tid.nu += 30 * DYGN + 1;
  samtalet.taBild({ ...annatBord(tid.nu), bord: BORDET.bord });
  assert.doesNotMatch(await fraga('2'), /rött/);
  assert.deepEqual(las(filen(disk)).anteckningar, []);
  assert.equal(las(filen(disk)).raknare.besok, 1);
});

test('genomgången tar bort gamla minnen utan att någon läser dem, och låter de andra stå', TID, async (t) => {
  const { samtalet, disk, tid } = prova(t);
  samtalet.taBild(BILD);
  const fil = filen(disk);
  writeFileSync(`${fil}.ny`, '{"namn":"halv');
  tid.nu += 20 * DYGN;
  samtalet.taBild({ ...nasta(BILD, tid.nu), platser: BILD.platser.filter(({ spelare }) => spelare === ANNAN) });
  await samtalet.stada();
  assert.deepEqual([existsSync(fil), existsSync(`${fil}.ny`)], [true, false]);
  tid.nu += 10 * DYGN + 1;
  await samtalet.stada();
  // Mappen heter som referensen, så den försvinner också.
  assert.deepEqual(readdirSync(join(disk.mapp('minne'), 'spelare')), [ANNAN]);
  assert.ok(existsSync(filen(disk, ANNAN)));
  tid.nu += 20 * DYGN;
  await samtalet.stada();
  assert.deepEqual(allt(disk), []);
});

test('en fil som inte går att ta bort stoppar inte genomgången för de andra', TID, async (t) => {
  const { samtalet, disk, tid, logg } = prova(t);
  const borden = [BORDET, { ...BORDET, bord: uuid('c') }];
  for (const bordet of borden) samtalet.taBild({ ...BILD, ...bordet });
  const gamla = [filen(disk), filen(disk, ANNAN), ...borden.map(({ bolag, bord }) => join(disk.mapp('minne'), 'bord', `${bolag}_${bord}.json`))];
  // En mapp där den halva skrivningen ska ligga går inte att ta bort. Alla har en, så ordningen i mappen spelar ingen roll.
  for (const fil of gamla) {
    assert.ok(existsSync(fil), fil);
    mkdirSync(`${fil}.ny`);
  }
  tid.nu += 40 * DYGN;
  await samtalet.stada();
  assert.deepEqual(gamla.map((fil) => existsSync(fil)), [false, false, false, false]);
  assert.ok(logg.some((rad) => rad.includes('fil_gick_inte_att_stada')));
  for (const rad of logg) assert.doesNotMatch(rad, /a1a1|b2b2|[A-Z]:|\/minne/, rad);
});

test('servern går själv igenom minnet, vid start och sedan om och om igen', TID, async (t) => {
  const { samtalet, disk } = prova(t);
  samtalet.taBild(BILD);
  const tid = { nu: NU + 31 * DYGN };
  // Väntan slutar när provets tid är ute, så att ett fel fäller provet i stället för att hänga körningen.
  const borta = async (fil: string): Promise<void> => {
    while (existsSync(fil)) await vanta(5, undefined, { signal: t.signal });
  };
  await starta(t, { disk, nu: () => tid.nu, stadasVarMs: 10 });
  await borta(filen(disk));
  const ny = { ...las(filen(tomFil(disk))), senast: tid.nu };
  writeFileSync(filen(disk), JSON.stringify(ny));
  await vanta(50);
  assert.ok(existsSync(filen(disk)));
  tid.nu += 31 * DYGN;
  await borta(filen(disk));
});
/** Ett minne skrivet för hand, så att mappen finns. */
function tomFil(disk: Disk): Disk {
  mkdirSync(join(filen(disk), '..'), { recursive: true });
  writeFileSync(filen(disk), JSON.stringify({ namn: 'Provspelare 1', raknare: { besok: 1, hander: 0, berom: 0, pahopp: 0 }, anteckningar: [], hander: [], senast: NU + 31 * DYGN, bildtid: NU }));
  return disk;
}

test('en trasig fil läggs åt sidan, svaret kommer utan minne, och varken start eller glömska stoppas', TID, async (t) => {
  const hela = { namn: 'Provspelare 1', raknare: { besok: 5, hander: 0, berom: 0, pahopp: 0 }, anteckningar: [], hander: [], senast: NU, bildtid: NU };
  const trasiga = ['{"namn":"Provspel', '', 'null', '[]', '7', JSON.stringify({ ...hela, raknare: null }), JSON.stringify({ ...hela, anteckningar: ['a', 'b', 'c', 'd'] }), JSON.stringify({ ...hela, hander: [{ runda: 1 }] })];
  for (const trasig of trasiga) {
    const { samtalet, disk, omstart, logg, tid } = prova(t);
    samtalet.taBild(BILD);
    writeFileSync(filen(disk), trasig);
    const svar = text(await samtalet.fraga({ ...SAMTAL, text: 'Vad minns du?' }, OPPEN));
    assert.match(svar, /nyss träffats/, trasig);
    assert.ok(existsSync(`${filen(disk)}.trasig`));
    assert.ok(logg.some((rad) => rad.includes('trasig_fil')) && !logg.some((rad) => rad.includes('Provspel')));
    // Nästa bild börjar ett nytt minne bredvid den trasiga filen.
    tid.nu += 1000;
    samtalet.taBild(nasta(BILD, tid.nu));
    assert.equal(las(filen(disk)).raknare.besok, 1);
    // Den trasiga filen kan ha spelarens namn, så glömskan tar den också.
    samtalet.glom(VEM);
    assert.equal(existsSync(join(filen(disk), '..')), false);
    omstart();
  }
});

test('en trasig fil hos bordet eller svaren stoppar inte starten, och en trasig minnesfil ligger inte kvar längre än ett minne', TID, async (t) => {
  const { samtalet, disk, omstart, tid } = prova(t);
  samtalet.taBild(BILD);
  await samtalet.fraga(SAMTAL, OPPEN);
  const [bordet, svaret] = [join(disk.mapp('minne'), 'bord', `${BORDET.bolag}_${BORDET.bord}.json`), join(disk.mapp('minne'), 'svar', `${SAMTAL.id}.json`)];
  for (const fil of [bordet, svaret, filen(disk)]) assert.ok(existsSync(fil), fil);
  writeFileSync(bordet, '{');
  writeFileSync(svaret, '{"kom":1,"summa":"x","besked":{"text":"Ditt namn');
  writeFileSync(`${svaret}.ny`, 'halv');
  const ny = omstart();
  // Svaret går inte att läsa, så id:t räknas som använt. Orden i filen är borta: ingen vet vems de var.
  assert.deepEqual(await ny.fraga(SAMTAL, OPPEN), { tyst: 'fel' });
  assert.deepEqual(readdirSync(join(disk.mapp('minne'), 'svar')), [`${SAMTAL.id}.json`]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(svaret, 'utf8')) as object), ['kom']);
  assert.deepEqual(ny.taBild(BILD), { klart: true });

  const trasig = `${filen(disk)}.trasig`;
  writeFileSync(trasig, '{"namn":"Provspel');
  for (const [dagar, kvar] of [[29, true], [31, false]] as const) {
    utimesSync(trasig, new Date(tid.nu - dagar * DYGN), new Date(tid.nu - dagar * DYGN));
    await ny.stada();
    assert.equal(existsSync(trasig), kvar, String(dagar));
  }
});

test('glömskan hos en dealer tar bara det minnet, och den hela tar spelaren överallt men ingen annan', TID, async (t) => {
  const { samtalet, disk } = prova(t);
  const borden = [BORDET, { ...BORDET, bolag: uuid('b') }, { ...BORDET, bord: uuid('c'), dealer: uuid('d') }];
  for (const bordet of borden) samtalet.taBild({ ...BILD, ...bordet });
  const finns = (spelare = SPELARE): boolean[] => borden.map((bordet) => existsSync(filen(disk, spelare, bordet)));
  assert.deepEqual(samtalet.glom(VEM), { klart: true });
  assert.deepEqual(finns(), [false, true, true]);
  // Att glömma någon som inte finns är också klart: svaret säger aldrig om det fanns något.
  assert.deepEqual(samtalet.glom({ ...VEM, bolag: uuid('e') }), { klart: true });
  assert.deepEqual(samtalet.glom({ spelare: SPELARE }), { klart: true });
  assert.deepEqual([finns(), finns(ANNAN)], [[false, false, false], [true, true, true]]);
  assert.deepEqual(readdirSync(join(disk.mapp('minne'), 'spelare')), [ANNAN]);
});

test('det glömda kommer inte tillbaka ur en bild som är äldre än glömskan, inte heller i dealerns svar', TID, async (t) => {
  const { samtalet, disk, tid } = prova(t);
  const fraga = async (id: string): Promise<string> => text(await samtalet.fraga({ ...SAMTAL, id: uuid(id), text: 'Hur har det gått?' }, OPPEN));
  samtalet.taBild(BILD);
  assert.match(await fraga('1'), /2 senaste händer/);
  samtalet.glom(VEM);
  // Bilden som redan fanns i tjänsten har tömts på historiken, men spelaren sitter kvar.
  assert.match(await fraga('2'), /minns ingen avgjord hand/);
  let bild = BILD;
  for (const skickad of [NU - 500, NU + 1, NU + KLOCKTOLERANS_MS]) {
    bild = nasta(bild, skickad);
    assert.deepEqual(samtalet.taBild(bild), { klart: true });
    assert.equal(existsSync(filen(disk)), false, String(skickad - NU));
  }
  assert.match(await fraga('3'), /minns ingen avgjord hand/);
  // Utan minne går det inte att anteckna, och då säger dealern det.
  assert.match(text(await samtalet.fraga({ ...SAMTAL, id: uuid('4'), text: 'Kom ihåg att jag gillar rött' }, OPPEN)), /kan inte anteckna/);
  assert.equal(existsSync(filen(disk)), false);
  // En bild som säkert är nyare börjar ett nytt minne. Grannens minne rördes aldrig.
  tid.nu = NU + KLOCKTOLERANS_MS + 1;
  samtalet.taBild(medHistorik(nasta(bild, tid.nu), historik()));
  assert.deepEqual([las(filen(disk)).raknare.besok, las(filen(disk)).hander], [1, []]);
  assert.ok(existsSync(filen(disk, ANNAN)));
});

test('efter den hela glömskan är spelaren borta också ur bilden, och en äldre bild sätter inte tillbaka den', TID, async (t) => {
  const { samtalet, disk } = prova(t);
  samtalet.taBild(BILD);
  samtalet.glom({ spelare: SPELARE });
  assert.deepEqual(await samtalet.fraga(SAMTAL, OPPEN), { tyst: 'fel' });
  samtalet.taBild(nasta(BILD, NU + 1));
  assert.deepEqual(await samtalet.fraga({ ...SAMTAL, id: uuid('9') }, OPPEN), { tyst: 'fel' });
  assert.deepEqual(readdirSync(join(disk.mapp('minne'), 'spelare')), [ANNAN]);
});

test('efter en omstart vet ingen vem som har glömts, så en bild från före starten blir inget minne och bär ingen historik', TID, async (t) => {
  const { samtalet, disk, tid, omstart } = prova(t);
  samtalet.taBild(BILD);
  samtalet.glom(VEM);
  const ny = omstart(undefined, 0);
  const fraga = async (id: string): Promise<string> => text(await ny.fraga({ ...SAMTAL, id: uuid(id), text: 'Hur har det gått?' }, OPPEN));
  tid.nu += KLOCKTOLERANS_MS + 1;
  // Bilden skickades före glömskan och kommer fram efter omstarten. Spelaren sitter kvar, men den glömda historiken följer inte med.
  const pavag = nasta(BILD, NU + KLOCKTOLERANS_MS);
  assert.deepEqual(ny.taBild(pavag), { klart: true });
  assert.equal(existsSync(filen(disk)), false);
  assert.match(await fraga('1'), /minns ingen avgjord hand/);
  // En bild som säkert är nyare än starten bär sin historik, och blir ett minne.
  ny.taBild(nasta(pavag, tid.nu));
  assert.equal(existsSync(filen(disk)), true);
  assert.match(await fraga('2'), /2 senaste händer/);
});

test('när disken säger nej är glömskan inte klar, resten är ändå glömt, och nästa försök gör den klar', TID, async (t) => {
  const { samtalet, disk } = prova(t);
  samtalet.taBild(BILD);
  const svaret = join(disk.mapp('minne'), 'svar', `${SAMTAL.id}.json`);
  await samtalet.fraga(SAMTAL, OPPEN);
  // En mapp där den halva skrivningen ska ligga gör att den inte går att skriva.
  mkdirSync(`${svaret}.ny`);
  assert.throws(() => samtalet.glom(VEM));
  assert.equal(existsSync(filen(disk)), false);
  assert.deepEqual(await samtalet.fraga(SAMTAL, OPPEN), { tyst: 'fel' });
  assert.match(readFileSync(svaret, 'utf8'), /besked/);
  rmSync(`${svaret}.ny`, { recursive: true });
  assert.deepEqual(samtalet.glom(VEM), { klart: true });
  assert.deepEqual(JSON.parse(readFileSync(svaret, 'utf8')), { kom: NU });
});

test('utan disk, och med en disk som inte går att skriva på, kommer svaren ändå', TID, async (t) => {
  const trasig = tomDisk(t);
  rmSync(trasig.mapp('minne'), { recursive: true });
  writeFileSync(trasig.mapp('minne'), 'en fil i stället för en mapp');
  for (const disk of [null, trasig]) {
    const { samtalet, logg } = prova(t, { disk });
    assert.deepEqual(samtalet.taBild(BILD), { klart: true });
    const svar = await samtalet.fraga(SAMTAL, OPPEN);
    text(svar);
    assert.deepEqual(await samtalet.fraga(SAMTAL, OPPEN), svar);
    await samtalet.stada();
    for (const rad of logg) assert.doesNotMatch(rad, /a1a1|Provspelare|[A-Z]:|\/minne/, rad);
  }
});
