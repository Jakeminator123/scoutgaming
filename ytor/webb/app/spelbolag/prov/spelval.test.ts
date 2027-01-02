import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Aktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { PubliceringsFel, skapaSpel } from '@scout/grund-publicering';
import { spelgranser } from '@scout/spel-blackjack/kontrakt/granser';
import { lasNyttSpel, lasSpelandring } from '../../api/bolagskroppar.ts';
import { nytt as ord } from '../../../texter/spelbolag/nytt.ts';
import type { Dealerrad, Forval, Valen } from '../[bolag]/nytt/nytt.ts';
import { EGET } from '../bolagsval.ts';
import { type Forsoksminne, skapaForsoksminne } from '../forsoksminne.ts';
import {
  andrat, andringsfel, andringskropp, borden, bytDealer, dealernsBord, egetBordSparat, type Forsokslage, forvalt, kortbild, kropp, kvarvalen, lobbyraden, NIVAER, REDO, skapaAndringsforsok, skapaSpelforsok, type Spelforsok, type Spelval, stegetAttRatta,
} from '../spelval.ts';

const id = (nr: number) => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const dealer = (nr: number, spelnamn: string): Dealerrad => (
  { scen: id(nr), version: nr, slag: 'stillbild', namn: `Dealer ${nr}`, spelnamn, bild: null, bakgrund: id(10 + nr), bord: id(20 + nr) });
const [ett, tva, tre] = [dealer(1, 'Rum ett'), dealer(2, 'Rum två'), dealer(3, 'Rum tre')];
const DEALERS = [ett, tva, tre];
const valen: Valen = {
  dealers: DEALERS,
  ejKlara: [],
  bakgrunder: DEALERS.map(({ bakgrund }) => ({ id: bakgrund, namn: 'Rum', bild: null, visning: { slag: 'studio' } })),
  bord: DEALERS.map(({ bord }) => ({ bild: null, bord: { id: bord, namn: 'Bord', form: 'halvcirkel', filt: '#000000', tryck: '#ffffff', tra: '#000000' } })),
};
const FORVAL: Forval = { scen: ett.scen, sprak: 'sv', grans: 'prive' };
const forst = forvalt(valen, FORVAL);
const NYCKEL = id(99);

test('allt är ifyllt från början, med scenens bakgrund, bord och namn, och scenens egna skickas som null', () => {
  assert.deepEqual(forst, { scen: ett.scen, bakgrund: ett.bakgrund, bord: ett.bord, namn: 'Rum ett', sprak: 'sv', grans: 'prive' });
  assert.deepEqual(kropp(forst, valen, NYCKEL), {
    nyckel: NYCKEL, namn: 'Rum ett', sprak: 'sv', grans: 'prive', scen: ett.scen, version: 1, bakgrund: null, bord: null,
  });
});

test('bakgrund, bord och namn följer dealern, också när namnet är tömt, och språk och gräns rörs inte', () => {
  const nu: Spelval = { ...forst, namn: '  ', sprak: 'en', grans: 'high' };
  assert.deepEqual(bytDealer(nu, tva, valen), { scen: tva.scen, bakgrund: tva.bakgrund, bord: tva.bord, namn: 'Rum två', sprak: 'en', grans: 'high' });
});

test('det bolaget har ändrat står kvar när dealern byts, och resten följer med', () => {
  const eget = { ...forst, namn: 'Fredagsbordet', bord: tre.bord };
  const bytt = bytDealer(eget, tva, valen);
  assert.deepEqual(bytt, { ...eget, scen: tva.scen, bakgrund: tva.bakgrund });
  const { version, bakgrund, bord, namn } = kropp(bytt, valen, NYCKEL);
  assert.deepEqual({ version, bakgrund, bord, namn }, { version: 2, bakgrund: null, bord: tre.bord, namn: 'Fredagsbordet' });
  // Väljer man scenens eget igen är det inget eget val längre.
  assert.equal(kropp({ ...bytt, bord: tva.bord }, valen, NYCKEL).bord, null);
});

test('orörda förval är inte ändrade, inte heller efter att dealern bytts fram och tillbaka, men varje annat val är det', () => {
  assert.equal(andrat(forst, forvalt(valen, FORVAL)), false);
  assert.equal(andrat(bytDealer(bytDealer(forst, tva, valen), ett, valen), forst), false);
  assert.equal(andrat({ ...forst, namn: 'Rum ett ' }, forst), false);
  for (const andring of [
    { scen: tva.scen }, { bakgrund: tva.bakgrund }, { bord: tva.bord }, { namn: 'Fredagsbordet' }, { namn: '' }, { sprak: 'en' }, { grans: 'high' },
  ] as const) assert.equal(andrat({ ...forst, ...andring }, forst), true, JSON.stringify(andring));
});

test('kortet visar scenens bild som lobbyn gör, och raden säger när bolaget har valt en annan bakgrund eller ett annat bord', () => {
  const medBild: Valen = { ...valen, dealers: [{ ...ett, bild: '/bild-ett.jpg' }, { ...tva, bild: '/bild-tva.jpg' }, tre] };
  const { rad, medBild: riktig, egnaVal } = ord.lobbyn;
  for (const byt of [{}, { namn: 'Fredagsbordet', sprak: 'en', grans: 'high' }, { bakgrund: EGET, bord: EGET }] as const) {
    assert.deepEqual(kortbild({ ...forst, ...byt }, medBild), { bild: '/bild-ett.jpg', rad: riktig }, JSON.stringify(byt));
  }
  for (const byt of [{ bakgrund: tva.bakgrund }, { bord: tva.bord }]) assert.deepEqual(kortbild({ ...forst, ...byt }, medBild), { bild: '/bild-ett.jpg', rad: egnaVal }, JSON.stringify(byt));
  assert.equal(kortbild(bytDealer(forst, tva, medBild), medBild).bild, '/bild-tva.jpg');
  // En dealer vars scen saknar bild: kortet och raden är som förut, vad bolaget än väljer.
  for (const byt of [{}, { bord: tva.bord }]) assert.deepEqual(kortbild({ ...bytDealer(forst, tre, medBild), ...byt }, medBild), { bild: null, rad });
});

// room-limit-profiles.
test('nivåerna heter Låg, Mellan och Hög, och raden visar gränserna som spelet får', () => {
  const lika = (text: string) => text.replaceAll(/\s/g, ' ');
  assert.deepEqual(NIVAER.map(({ varde, namn, rad }) => [varde, namn, lika(rad)]), [
    ['casual', 'Låg', '1 till 500'], ['prive', 'Mellan', '5 till 2 000'], ['high', 'Hög', '100 till 25 000'],
  ]);
  for (const { varde } of NIVAER) {
    const { minMinor, maxMinor } = spelgranser(varde);
    assert.deepEqual(lobbyraden({ ...forst, namn: ' Åkes bord nr 2! ', grans: varde }, 'EUR'), {
      namn: 'Åkes bord nr 2!', sprak: 'sv', valuta: 'EUR', minMinor, maxMinor,
    });
  }
  assert.equal(lobbyraden({ ...forst, namn: ' ' }, 'SEK').namn, 'Namn saknas');
});

// Publicera ------------------------------------------------------------------------------------------------------

type Svara = () => Response | Promise<Response>;
const json = (varde: object, status = 200): Response => Response.json(varde, { status });
const [JA, BRUTET, LAGRING]: Svara[] = [
  () => json({ adress: 'rum-ett' }), () => Promise.reject(new Error('PRIVAT')), () => json({ kod: 'lagring' }, 503),
] as [Svara, Svara, Svara];
const nej = (kod: string, status: number): Svara => () => json({ kod, text: 'PRIVAT' }, status);

type Forsoksdel = Omit<Parameters<typeof skapaSpelforsok>[0], 'minne'>;

/** Flikens sessionStorage, som är kvar när sidan laddas om. */
function flik() {
  const lager = new Map<string, string>();
  const lagring = () => ({
    getItem: (plats: string) => lager.get(plats) ?? null,
    setItem: (plats: string, text: string) => void lager.set(plats, text),
    removeItem: (plats: string) => void lager.delete(plats),
  });
  return { lager, minnet: (konto = id(70), bolag = 'nord') => skapaForsoksminne({ konto, bolag }, lagring) };
}

/** Formuläret utan React. Svaren tas i ordning. En ny sida i samma flik har samma minne. */
const sidan = (minne: Forsoksminne, ...svaren: Svara[]) => formularet((p) => skapaSpelforsok({ ...p, minne }), forst, valen, svaren);
const formular = (...svaren: Svara[]) => sidan(flik().minnet(), ...svaren);

function formularet(skapa: (p: Forsoksdel) => Spelforsok, fran: Spelval, valbara: Valen, svaren: Svara[]) {
  const lagen: Forsokslage[] = [];
  const sidor: string[] = [];
  const anrop: { vag: string; kropp: { nyckel: string } }[] = [];
  const { publicera } = skapa({
    visa: (lage) => void lagen.push(lage),
    ga: (vag) => void sidor.push(vag),
    hamta: async (vag, val) => {
      anrop.push({ vag: String(vag), kropp: JSON.parse(String(val?.body)) as { nyckel: string } });
      return svaren.shift()!();
    },
  });
  return { lagen, sidor, anrop, tryck: (val: Spelval = fran) => publicera({ bolag: 'nord', val, valen: valbara }) };
}
const LADDAR = { ...REDO, laddar: true };

test('formuläret och servern nekar samma namn, och ett nej i formuläret skickar inget', async () => {
  /** Namnet prövas före databasen. Kommer det förbi faller anropet på att transaktionen är tom. */
  const servernsNej = async (namn: string): Promise<boolean> => {
    const u = { operatorId: id(1), spel: 'blackjack', namn, adress: null, requestId: NYCKEL } as const;
    const fel: unknown = await skapaSpel({} as Tx, {} as Aktor, u).then(() => null, (orsak: unknown) => orsak);
    assert.ok(fel !== null);
    return fel instanceof PubliceringsFel && fel.kod === 'ogiltigt';
  };
  for (const [namn, nekas] of [
    ['', true], ['   ', true], ['a'.repeat(101), true], ['Rum\nett', true], ['Rum\u200Bett', true], ['\uD83C', true],
    [' Rum ett ', false], ['a'.repeat(100), false], ['\u{1F0A1}'.repeat(100), false],
  ] as const) {
    const { lagen, anrop, tryck } = formular(JA);
    await tryck({ ...forst, namn });
    assert.equal(anrop.length, nekas ? 0 : 1, JSON.stringify(namn));
    assert.deepEqual(lagen, [nekas ? { ...REDO, brist: true } : LADDAR], JSON.stringify(namn));
    assert.equal(await servernsNej(namn), nekas, JSON.stringify(namn));
  }
});

test('ett fel öppnar steget med det som ska rättas, och ett fel som inte hör till ett fält byter inget steg', () => {
  const nej = (kod: string) => ({ ...REDO, fel: { ok: false, kod } }) as Forsokslage;
  assert.equal(stegetAttRatta({ ...REDO, brist: true }), 'namn');
  for (const kod of ['scen_ej_tilldelad', 'scen_ej_godkand', 'radering_paus']) assert.equal(stegetAttRatta(nej(kod)), 'dealer', kod);
  for (const kod of ['okant', 'lagring', 'inaktuell', 'nekad', 'ogiltigt']) assert.equal(stegetAttRatta(nej(kod)), null, kod);
  assert.equal(stegetAttRatta(REDO), null);
});

test('två tryck skickar en gång, rutten godtar kroppen, och bara ett ja med en adress öppnar Era spel, med beskedet om spelet', async () => {
  const { lagen, sidor, anrop, tryck } = formular(JA);
  await Promise.all([tryck(), tryck()]);
  await tryck();
  assert.deepEqual([anrop.length, anrop[0]!.vag, sidor], [1, '/api/spelbolag/nord/spel', ['/spelbolag/nord?utlagt=rum-ett']]);
  assert.deepEqual(lasNyttSpel(anrop[0]!.kropp), kropp(forst, valen, anrop[0]!.kropp.nyckel));
  // Knappen laddar fortfarande: ingen ritning efter den första.
  assert.deepEqual(lagen, [LADDAR]);

  for (const svar of [{ ok: true }, { adress: '/annan' }, { adress: 'rum-ett', id: 'x' }]) {
    const oklart = formular(() => json(svar));
    await oklart.tryck();
    assert.deepEqual([oklart.sidor, oklart.lagen.at(-1)], [[], { ...REDO, last: true, fel: { ok: false, kod: 'okant' } }], JSON.stringify(svar));
  }
});

test('efter ett oklart svar är valen låsta, och nästa försök skickar samma nyckel och samma val', async () => {
  for (const [oklart, kod] of [[BRUTET, 'okant'], [LAGRING, 'lagring']] as const) {
    // Ett nej som inte säger något om spelet låser inte upp.
    const { lagen, sidor, anrop, tryck } = formular(oklart, nej('for_manga', 429), nej('ej_inloggad', 401), JA);
    await tryck();
    for (const andring of [{ namn: 'Ett annat namn' }, { grans: 'high' }, { scen: tva.scen }] as const) await tryck({ ...forst, ...andring });
    assert.deepEqual(anrop.map((ett) => ett.kropp), Array.from({ length: 4 }, () => anrop[0]!.kropp));
    assert.deepEqual(sidor, ['/spelbolag/nord?utlagt=rum-ett']);
    assert.deepEqual(lagen.map(({ last, fel }) => [last, fel?.kod]), [
      [false, undefined], [true, kod], [true, undefined], [true, 'for_manga'], [true, undefined], [true, 'ej_inloggad'], [true, undefined],
    ]);
  }
});

test('ett säkert nej låser inget, och nästa försök har en ny nyckel och de nya valen', async () => {
  for (const kod of ['scen_ej_tilldelad', 'scen_ej_godkand', 'ogiltigt']) {
    // Först direkt, sedan efter ett oklart svar: då finns inget spel med nyckeln.
    const { lagen, anrop, tryck } = formular(nej(kod, 422), BRUTET, nej(kod, 422), JA);
    for (const val of [forst, forst, forst, bytDealer(forst, tva, valen)]) await tryck(val);
    assert.deepEqual(lagen.flatMap(({ fel, last }) => (fel ? [[fel.kod, last]] : [])), [[kod, false], ['okant', true], [kod, false]]);
    const [a, b, c, d] = anrop.map((ett) => ett.kropp);
    assert.deepEqual(b, c);
    assert.equal(new Set([a!.nyckel, b!.nyckel, d!.nyckel]).size, 3);
    assert.deepEqual(d, kropp(bytDealer(forst, tva, valen), valen, d!.nyckel));
  }
});

test('tappas svaret och sidan laddas om skickar samma val samma nyckel igen, tills ett ja har kommit', async () => {
  for (const oklart of [BRUTET, LAGRING, () => json({ ok: true })]) {
    const { lager, minnet } = flik();
    // Försöket är sparat redan medan svaret väntas.
    const forsta = sidan(minnet(), () => (assert.equal(lager.size, 1), oklart()));
    await forsta.tryck();
    // Ett nej som inte säger något om spelet behåller nyckeln, också på en ny sida, och då är valen låsta.
    const andra = sidan(minnet(), nej('ej_inloggad', 401));
    await andra.tryck();
    assert.deepEqual(andra.lagen.map(({ last, fel }) => [last, fel?.kod]), [[true, undefined], [true, 'ej_inloggad']]);
    const tredje = sidan(minnet(), JA);
    await tredje.tryck({ ...forst, namn: ' Rum ett ' });
    assert.deepEqual([andra.anrop, tredje.anrop, tredje.sidor], [forsta.anrop, forsta.anrop, ['/spelbolag/nord?utlagt=rum-ett']]);
    // Efter ett ja är samma val ett nytt spel.
    assert.equal(lager.size, 0);
    const nasta = sidan(minnet(), JA);
    await nasta.tryck();
    assert.notEqual(nasta.anrop[0]!.kropp.nyckel, forsta.anrop[0]!.kropp.nyckel);
  }
});

test('andra val, ett annat konto och ett annat bolag får en egen nyckel i samma flik, och det första försöket har kvar sin', async () => {
  const { minnet } = flik();
  const forsta = sidan(minnet(), BRUTET);
  await forsta.tryck();
  const nycklar = [forsta.anrop[0]!.kropp.nyckel];
  for (const [minne, val] of [
    ...[{ namn: 'Ett annat namn' }, { sprak: 'en' }, { grans: 'high' }, { bord: tva.bord }, { bakgrund: tva.bakgrund }].map((byt) => [minnet(), { ...forst, ...byt } as Spelval] as const),
    [minnet(), bytDealer(forst, tva, valen)], [minnet(id(71)), forst], [minnet(id(70), 'syd'), forst],
  ] as const) {
    const annan = sidan(minne, JA);
    await annan.tryck(val);
    assert.deepEqual(annan.lagen, [LADDAR]);
    nycklar.push(annan.anrop[0]!.kropp.nyckel);
  }
  assert.equal(new Set(nycklar).size, 9);
  const igen = sidan(minnet(), JA);
  await igen.tryck();
  assert.deepEqual(igen.anrop, forsta.anrop);
});

test('efter ett säkert nej glömmer fliken försöket, också när spelet har bytt namn eller tagits bort sedan dess', async () => {
  for (const kod of ['scen_ej_tilldelad', 'scen_ej_godkand', 'ogiltigt', 'borttaget', 'nyckel_anvand', 'for_manga']) {
    const { lager, minnet } = flik();
    // for_manga är ett säkert nej bara när inget har skickats förut.
    if (kod !== 'for_manga') await sidan(minnet(), BRUTET).tryck();
    const { lagen, anrop, tryck } = sidan(minnet(), nej(kod, 422), JA);
    await tryck();
    assert.deepEqual([lagen.at(-1)?.last, lager.size], [false, 0], kod);
    await tryck();
    assert.notEqual(anrop[0]!.kropp.nyckel, anrop[1]!.kropp.nyckel, kod);
  }
});

test('har scenen fått en ny version sedan svaret tappades skickas ändå det gamla försöket, oförändrat', async () => {
  const { minnet } = flik();
  const forsta = sidan(minnet(), BRUTET);
  await forsta.tryck();
  const nyare: Valen = { ...valen, dealers: [{ ...ett, version: 9 }, tva, tre] };
  const igen = formularet((p) => skapaSpelforsok({ ...p, minne: minnet() }), forst, nyare, [JA]);
  await igen.tryck();
  assert.deepEqual(igen.anrop, forsta.anrop);
});

test('utan lagring i webbläsaren, eller med en full, fungerar sidan, och Försök igen har kvar sin nyckel', async () => {
  const full = () => { throw new DOMException('PRIVAT', 'QuotaExceededError'); };
  for (const lagring of [full, () => ({ getItem: () => null, setItem: full, removeItem: full }), undefined]) {
    const { sidor, anrop, tryck } = sidan(skapaForsoksminne({ konto: id(70), bolag: 'nord' }, lagring), BRUTET, JA);
    await tryck();
    await tryck();
    assert.deepEqual([anrop[0], sidor], [anrop[1], ['/spelbolag/nord?utlagt=rum-ett']]);
  }
});

// Ändra spel -----------------------------------------------------------------------------------------------------

/** Spelets dealer, bakgrund och bord går inte att välja längre: bakgrunden är dealerns egen, och bordet är spelets eget val. */
const kvarDealer: Dealerrad = { ...dealer(4, ''), bakgrund: EGET, bord: EGET, kvar: 'gar' };
const andringsvalen: Valen = {
  ...valen,
  dealers: [kvarDealer, ...DEALERS.map((en) => ({ ...en, spelnamn: '' }))],
  kvar: { bakgrunder: [{ id: EGET, slag: 'eget' }], bord: [{ id: EGET, slag: 'eget' }, { id: id(50), slag: 'nu' }] },
};
const nu: Spelval = { scen: kvarDealer.scen, bakgrund: EGET, bord: id(50), namn: 'Kvällsbordet', sprak: 'sv', grans: 'prive' };
const andringen = (...svaren: Svara[]) =>
  formularet((p) => skapaAndringsforsok({ ...p, spel: 'kvallsbordet', revision: 7 }), nu, andringsvalen, svaren);

test('Ändra spel: dealerns egen skickas som null, det kvarvarande som det är, och rutten godtar kroppen', () => {
  const kroppen = andringskropp({ ...nu, namn: ' Fredagsbordet ' }, andringsvalen, 7);
  assert.deepEqual(kroppen, {
    revision: 7, namn: 'Fredagsbordet', sprak: 'sv', grans: 'prive', scen: kvarDealer.scen, version: 4, bakgrund: null, bord: id(50),
  });
  assert.deepEqual(lasSpelandring(kroppen), kroppen);
  assert.equal(andringskropp({ ...nu, bord: EGET }, andringsvalen, 7).bord, null);
  // EGET är sidans eget ord och skickas aldrig, vilken dealer som än är vald.
  assert.equal(andringskropp({ ...nu, scen: tva.scen }, andringsvalen, 7).bakgrund, null);
});

test('Ändra spel: ett byte av dealer byter bakgrund och bord men aldrig namnet, och det okända egna följer inte med', () => {
  const bytt = bytDealer({ ...nu, bord: EGET }, andringsvalen.dealers[2]!, andringsvalen);
  assert.deepEqual(bytt, { ...nu, scen: tva.scen, bakgrund: tva.bakgrund, bord: tva.bord });
  assert.equal(bytDealer({ ...nu, namn: '' }, andringsvalen.dealers[2]!, andringsvalen).namn, '');
  assert.deepEqual(kvarvalen(nu, andringsvalen), andringsvalen.kvar);
  // Hos en annan dealer hade Dealerns egen betytt något annat. Det spelet självt har kvar går att behålla.
  assert.deepEqual(kvarvalen(bytt, andringsvalen), { bakgrunder: [], bord: [{ id: id(50), slag: 'nu' }] });
  assert.deepEqual(bytDealer(bytt, kvarDealer, andringsvalen), { ...nu, bord: EGET });
  assert.deepEqual(kvarvalen(forst, valen), { bakgrunder: [], bord: [] });
});

/** Spelet har sparat den första dealerns egen bakgrund och eget bord som egna val, eller följer den (null). */
const medSparat = (bakgrund: string | null, bord: string | null): Valen => ({
  ...valen, dealers: DEALERS.map((en) => ({ ...en, spelnamn: '' })), kvar: { bakgrunder: [], bord: [] }, sparat: { bakgrund, bord },
});
const EGETVAL = { id: EGET, slag: 'eget' } as const;

test('Ändra spel: ett nytt namn skickar bakgrund och bord som de är sparade, också när de är dealerns egna', () => {
  const nytt: Spelval = { ...forst, namn: 'Fredagsbordet' };
  const delarna = (val: Spelval, valbara: Valen) => {
    const { bakgrund, bord } = andringskropp(val, valbara, 7);
    return [bakgrund, bord];
  };
  for (const [bakgrund, bord] of [[ett.bakgrund, ett.bord], [ett.bakgrund, null], [null, ett.bord], [null, null]] as const) {
    assert.deepEqual(delarna(nytt, medSparat(bakgrund, bord)), [bakgrund, bord]);
  }
  // Bara Dealerns egen släpper det sparade, och den går att välja just då.
  const sparade = medSparat(ett.bakgrund, ett.bord);
  assert.deepEqual(kvarvalen(nytt, sparade), { bakgrunder: [EGETVAL], bord: [EGETVAL] });
  assert.deepEqual(kvarvalen(nytt, medSparat(null, tva.bord)), { bakgrunder: [], bord: [] });
  assert.deepEqual(delarna({ ...nytt, bakgrund: EGET }, sparade), [null, ett.bord]);
  // Ett annat sparat val, bytt till det som dealern har, är Dealerns egen som förut.
  assert.deepEqual(delarna(nytt, medSparat(tva.bakgrund, tva.bord)), [null, null]);
});

test('Ändra spel: ett sparat val följer inte med dealern, men Dealerns egen gör det, också fram och tillbaka', () => {
  const sparade = medSparat(ett.bakgrund, ett.bord);
  const [forsta, andra] = sparade.dealers as [Dealerrad, Dealerrad];
  const bytt = bytDealer({ ...forst, bord: EGET }, andra, sparade);
  assert.deepEqual([bytt.bakgrund, bytt.bord], [ett.bakgrund, tva.bord]);
  const { bakgrund, bord } = andringskropp(bytt, sparade, 7);
  assert.deepEqual([bakgrund, bord], [ett.bakgrund, null]);
  assert.deepEqual(bytDealer(bytt, forsta, sparade), { ...forst, bord: EGET });
});

/** Dealern har bytt till en annan bordsform. Den tredje dealerns bord har kvar den gamla, som bolagets sparade bord hade. */
const byttBord: Valen = {
  ...medSparat(null, ett.bord),
  bord: valen.bord.map(({ bild, bord }) => ({ bild, bord: { ...bord, form: bord.id === tre.bord ? 'halvcirkel' : 'ny-form' } })),
  bytt: { scen: ett.scen, form: 'ny-form' },
};
const efterBytet: Spelval = { ...forst, bord: EGET };
const idna = (val: Spelval, valbara = byttBord) => borden(val, valbara).map(({ bord }) => bord.id);

test('Ändra spel med bytt bord: ett nytt namn eller en ny gräns behåller det sparade, och bara ett bord med namn är ett nytt val', () => {
  const skickat = (andring: Partial<Spelval>) => andringskropp({ ...efterBytet, ...andring }, byttBord, 7).bord;
  assert.deepEqual([skickat({ namn: 'Fredagsbordet' }), skickat({ grans: 'high' }), skickat({ bakgrund: tva.bakgrund })], [null, null, null]);
  // Också dealerns eget bord, när det väljs med sitt namn.
  assert.deepEqual([skickat({ bord: ett.bord }), skickat({ bord: tva.bord })], [ett.bord, tva.bord]);
  assert.deepEqual(kvarvalen(efterBytet, byttBord).bord, [EGETVAL]);
});

test('Ändra spel med bytt bord: Dealerns egen visar dealerns bord, och inget när sidan inte vet vilket det är', () => {
  assert.deepEqual(kvarvalen(efterBytet, byttBord).bord.map(({ slag }) => slag), ['eget']);
  assert.equal(dealernsBord(efterBytet, byttBord)?.bord.id, ett.bord);
  assert.equal(dealernsBord({ ...efterBytet, scen: tva.scen }, byttBord)?.bord.id, tva.bord);
  assert.equal(dealernsBord(nu, andringsvalen), undefined);
});

test('Ändra spel med bytt bord: bord med fel form och raden om det egna bordet följer dealern', () => {
  const [forsta, andra] = byttBord.dealers as [Dealerrad, Dealerrad];
  assert.deepEqual(idna(efterBytet), [ett.bord, tva.bord]);
  const hosAndra = bytDealer(efterBytet, andra, byttBord);
  assert.deepEqual([hosAndra.bord, idna(hosAndra)], [tva.bord, [ett.bord, tva.bord, tre.bord]]);
  assert.deepEqual([egetBordSparat(efterBytet, byttBord), egetBordSparat(hosAndra, byttBord)], [true, false]);
  assert.deepEqual(bytDealer(hosAndra, forsta, byttBord), efterBytet);
  // Ett bord som inte visas för spelets dealer är inte valt i smyg när man byter tillbaka.
  assert.equal(bytDealer({ ...hosAndra, bord: tre.bord }, forsta, byttBord).bord, EGET);
  // En dealer som måste bytas kan inte ha kvar bordet.
  const masteBytas: Valen = { ...byttBord, dealers: [{ ...forsta, kvar: 'maste_bytas' }, andra] };
  assert.equal(egetBordSparat(efterBytet, masteBytas), false);
  // Utan ett bytt bord visas alla, som i Nytt spel.
  assert.deepEqual([idna(forst, valen), egetBordSparat(forst, valen)], [[ett.bord, tva.bord, tre.bord], false]);
});

test('Ändra spel: två tryck sparar en gång, och ett oklart svar låser utan att något skickas igen', async () => {
  const klart = andringen(() => json({ adress: 'kvallsbordet' }));
  await Promise.all([klart.tryck(), klart.tryck()]);
  await klart.tryck();
  assert.deepEqual([klart.anrop.map(({ vag }) => vag), klart.sidor], [['/api/spelbolag/nord/spel/kvallsbordet'], ['/spelbolag/nord?sparat=kvallsbordet']]);
  assert.deepEqual(klart.anrop[0]!.kropp, andringskropp(nu, andringsvalen, 7));

  for (const [oklart, kod] of [[BRUTET, 'okant'], [LAGRING, 'lagring'], [() => json({ ok: true }), 'okant']] as const) {
    const { lagen, sidor, anrop, tryck } = andringen(oklart, JA);
    await tryck();
    await tryck({ ...nu, namn: 'Ett annat namn' });
    assert.deepEqual([anrop.length, sidor, lagen], [1, [], [LADDAR, { ...REDO, last: true, fel: { ok: false, kod } }]], kod);
  }
});

test('Ändra spel: den som kom efter får läsa in igen, och ett annat nej går att rätta', async () => {
  const efter = andringen(nej('inaktuell', 409), JA);
  await efter.tryck();
  await efter.tryck();
  assert.deepEqual([efter.anrop.length, efter.lagen.at(-1)], [1, { ...REDO, last: true, fel: { ok: false, kod: 'inaktuell' } }]);
  assert.match(andringsfel(efter.lagen.at(-1)!.fel!), /^Någon annan hann ändra spelet\. .*Läs in igen/);
  assert.equal(andringsfel({ kod: 'lagring' }), andringsfel({ kod: 'okant' }));

  const rattat = andringen(nej('scen_ej_godkand', 422), () => json({ adress: 'kvallsbordet' }));
  await rattat.tryck({ ...nu, namn: ' ' });
  await rattat.tryck({ ...nu, grans: 'high' });
  await rattat.tryck({ ...nu, namn: 'Fredagsbordet' });
  assert.deepEqual(rattat.lagen.map(({ brist, last, fel }) => [brist, last, fel?.kod]), [
    [true, false, undefined], [false, false, undefined], [false, false, 'scen_ej_godkand'], [false, false, undefined],
  ]);
  assert.equal(rattat.sidor.length, 1);
});
