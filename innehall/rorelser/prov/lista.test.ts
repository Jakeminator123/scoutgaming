// Den incheckade listan och kvittot, bara mot varandra och mot bordet. Inget antal ur paketet står här: ett nytt paket ska gå
// igenom utan att provet ändras. Är något rött skrivs filerna om med ta-in.ts, aldrig för hand.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { delningsbrister, kallhand } from '../paket/delning.ts';
import { foljerTeckenregeln, type Rad } from '../paket/format.ts';
import { KVITTO } from '../paket/kvitto.ts';
import { LISTA } from '../paket/lista.ts';
import { bordsavtryck } from '../paket/rader.ts';
import { KVITTOFIL, kvittotext, LISTFIL, listtext, STORSTA_LISTA } from '../ta-in.ts';

const { poser, rader } = LISTA;
const efterAvtryck = new Map(rader.map((rad) => [rad.avtryck, rad]));
/** Hur en film pekas ut i ett fel. */
const film = ({ avtryck, kategori, fran, till }: Rad) => `${avtryck.slice(0, 12)} (${kategori}, ${fran} till ${till})`;

/** Ställningen som filmen står i vid rutan, om den gör det. */
const posVid = (rad: Rad, ruta: number): string | undefined =>
  ruta === 0 ? rad.fran : ruta === rad.rutor - 1 ? rad.till : rad.skarvar?.find(([forsta, sista]) => forsta <= ruta && ruta <= sista)?.[2];

function falten(varde: object, tillatna: string, vad: string): void {
  const kanda = tillatna.split(' ');
  assert.deepEqual(Object.keys(varde).filter((namn) => !kanda.includes(namn)), [], `${vad} har fält som formatet inte har`);
}

test('listan är skriven av kommandot, har filmer och ryms i Git', () => {
  const [lista, kvitto] = [LISTFIL, KVITTOFIL].map((fil) => readFileSync(fil, 'utf8').replaceAll('\r\n', '\n'));
  assert.ok(rader.length > 0, 'listan är tom: kör ta-in.ts med --skriv');
  assert.equal(efterAvtryck.size, rader.length, 'två rader har samma avtryck');
  assert.ok(lista === listtext(LISTA) && kvitto === kvittotext(KVITTO), 'en fil är inte skriven av ta-in.ts');
  assert.ok(Buffer.byteLength(lista!) <= STORSTA_LISTA);
});

test('listan har bara formatets fält, och varje text följer teckenregeln', () => {
  falten(LISTA, 'bilderPerSekund bild poser rader', 'listan');
  for (const [namn, pos] of Object.entries(poser)) {
    falten(pos, 'ankare mal version', 'en ställning');
    falten(pos.mal ?? {}, 'plats hand kort riktning', 'en ställnings mål');
    assert.ok(foljerTeckenregeln(namn) && foljerTeckenregeln(pos.ankare));
    assert.match(pos.version, /^[0-9a-f]{16}$/);
  }
  for (const rad of rader) {
    falten(rad, 'avtryck kategori mapp niva fran till rutor handling mal ur start skarvar segment kort', film(rad));
    falten(rad.mal ?? {}, 'plats hand kort riktning franHand', film(rad));
    for (const foljd of rad.kort ?? []) falten(foljd, 'rutor tar lagger', film(rad));
    assert.match(rad.avtryck, /^[0-9a-f]{64}$/);
    assert.ok(foljerTeckenregeln(rad.kategori) && foljerTeckenregeln(rad.mapp) && (rad.handling === undefined || foljerTeckenregeln(rad.handling)));
    assert.ok(rad.segment.every((s) => /^[0-9a-f]{12}$/.test(s)), film(rad));
  }
});

test('varje film börjar, slutar och skarvas i en ställning som listan har', () => {
  for (const rad of rader) {
    const skarvar = rad.skarvar ?? [];
    for (const namn of [rad.fran, rad.till, ...skarvar.map(([, , pos]) => pos)]) assert.ok(Object.hasOwn(poser, namn), film(rad));
    assert.equal(rad.segment.length, skarvar.length + 1, film(rad));
    let forra = 0;
    for (const [forsta, sista] of skarvar) {
      assert.ok(forra < forsta && forsta <= sista && sista < rad.rutor - 1, `skarvarna i ${film(rad)} ligger inte i ordning`);
      forra = sista;
    }
    for (const { rutor: [forsta, sista], lagger } of rad.kort ?? []) {
      assert.ok(0 <= forsta && forsta <= sista && sista < rad.rutor, film(rad));
      assert.ok(!lagger || sista < rad.rutor - 1, `${film(rad)} lägger ett kort som den fortfarande visar`);
    }
  }
});

test('varje film med mål lägger kortet på målets plats, och ett givet kort läggs precis en gång', () => {
  const lagda = rader.flatMap((rad) => (rad.kort ?? []).flatMap(({ lagger }) => (rad.mal && lagger ? [{ rad, mal: rad.mal, lagger }] : [])));
  assert.ok(lagda.length > 0, 'ingen film med mål lägger ett kort');
  for (const { rad, mal, lagger } of lagda) {
    const [hand = '', kort] = lagger.split('C');
    const ligger = { plats: hand === 'D' ? undefined : Number(hand[1]), hand: hand === 'D' ? undefined : Number(hand[3]), kort: Number(kort) };
    // Ett mål utan plats och hand är dealerns: då ska kortet ligga i dealerns rad.
    if (mal.plats === undefined && mal.hand === undefined) assert.equal(hand, 'D', `${film(rad)} lägger dealerns kort hos en spelare`);
    for (const falt of ['plats', 'hand', 'kort'] as const) {
      if (mal[falt] !== undefined) assert.equal(ligger[falt], mal[falt], `${film(rad)} lägger kortet på en annan plats än målets`);
    }
  }
  for (const rad of rader.filter(({ handling }) => handling === 'ge-kort')) {
    assert.equal(rad.kort?.filter(({ lagger }) => lagger).length, 1, `${film(rad)} lägger inte precis ett kort`);
  }
});

test('varje delning har en väg för sig, och tar kortet från den hand som den säger', () => {
  const delningar = rader.filter(({ handling }) => handling === 'dela');
  assert.ok(delningar.length > 0);
  assert.deepEqual(delningsbrister(rader).map(({ film: rad, brist }) => `${film(rad)}: ${brist}`), []);
  for (const rad of delningar) {
    const tar = rad.kort?.flatMap((foljd) => foljd.tar ?? []);
    assert.deepEqual(tar?.map((kort) => kort.split('C')[0]), [`P${rad.mal?.plats}H${kallhand(rad)}`], `${film(rad)} tar kortet från en annan hand`);
  }
});

test('varje del är kapad ur en film i listan, och möter den i samma ställningar', () => {
  for (const rad of rader) {
    assert.equal(rad.ur === undefined, rad.start === undefined, film(rad));
    if (rad.ur === undefined || rad.start === undefined) continue;
    const kalla = efterAvtryck.get(rad.ur);
    assert.ok(kalla, `${film(rad)} är kapad ur en film som inte finns`);
    assert.equal(rad.mapp, kalla.mapp, film(rad));
    assert.deepEqual([posVid(kalla, rad.start), posVid(kalla, rad.start + rad.rutor - 1)], [rad.fran, rad.till], film(rad));
    assert.ok(rad.segment.every((ett) => kalla.segment.includes(ett)), `${film(rad)} har andra bilder än filmen den är kapad ur`);
  }
});

test('kvittots antal är listans', () => {
  const per = (falt: 'kategori' | 'mapp') => Object.fromEntries([...Map.groupBy(rader, (rad) => rad[falt])].map(([namn, dem]) => [namn, dem.length]));
  assert.equal(KVITTO.filmer, rader.length);
  assert.deepEqual(KVITTO.perKategori, per('kategori'));
  assert.deepEqual(KVITTO.perMapp, per('mapp'));
  assert.equal(KVITTO.otolkade, rader.filter((rad) => rad.handling === undefined).length);
  assert.equal(KVITTO.bilderPerSekund, LISTA.bilderPerSekund);
  assert.deepEqual(KVITTO.bild, LISTA.bild);
  assert.match(KVITTO.paket, /^[0-9a-f]{64}$/);
});

test('kvittot bär avtrycken av paketets styrkod, sorterade', () => {
  // Typen kräver fältet, men filen skrivs av kommandot: ett paket utan mappen styrkod ger ett kvitto utan det.
  const styrkod: readonly string[] | undefined = KVITTO.styrkod;
  assert.ok(styrkod?.length, 'paketet bär inte sin styrkod: ta in ett paket som har mappen styrkod');
  assert.ok(styrkod.every((ett) => /^[0-9a-f]{64}$/.test(ett)));
  assert.deepEqual(styrkod, styrkod.toSorted());
});

test('kvittot är räknat mot bordets tal som de är nu, också när versionen inte är höjd', () => {
  assert.equal(KVITTO.bordet.avtryck, bordsavtryck(), 'bordets kamera eller kortplatser är ändrade sedan paketet jämfördes: kör ta-in.ts igen');
});

test('paketet och bordet är överens, och namnlistan är körd', () => {
  const { matt, platser, kort, utanfor, kamerafalt } = KVITTO.bordet;
  assert.equal(matt, MATT.version, 'paketet är jämfört med andra mått än bordets: kör ta-in.ts igen');
  assert.equal(platser, PLATSVERSION, 'korten är jämförda med andra kortplatser än bordets: kör ta-in.ts igen');
  assert.ok(kort > 0, 'inget kort är jämfört med bordet');
  assert.equal(utanfor, 0, 'lagda kort ligger inte på bordets kortplatser');
  assert.deepEqual(kamerafalt, [], 'paketets kamera är inte bordets');
  assert.equal(KVITTO.namnlista, true, 'kör ta-in.ts med --namnlista');
});
