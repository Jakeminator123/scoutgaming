// Rutan Beställ ett klipp utan webbläsare: det som står i den i varje läge, orden, och nyckeln som gör två tryck till en beställning.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Jobblage } from '@scout/grund-jobb/typer';
import { createElement } from 'react';
import type { Plansvar } from '../../../../bestallningsrutter.ts';
import type { Klipprad } from '../../../../klippvalsrutter.ts';
import { rita } from '../../../../prov/rita.ts';
import { skapaKlippforsok } from '../../../../delar/klippforsok.ts';
import { bestall as ord } from '../../../../texter/bestall.ts';
import { type Bestallmal, direktivetNu, hamtaPlan, type Planutfall, skapaBestallning, sparaDirektivet, type Valt } from '../bestallning.ts';

// .tsx går att läsa först när rita.ts är laddad.
const { Bestallinnehall, knappord, Ogjort, valbart } = await import('../bestall.tsx');

const DEALER = '00000000-0000-4000-8000-000000000011';
const KORTET = { handling: 'ge-kort', mal: { plats: 4, hand: 1, kort: 2 }, fran: 'A2.3', till: 'A2.3' } as const;
const KALLAN = { id: '00000000-0000-4000-8000-000000000021', version: 1 };
const DIREKTIVET = 'Lägg kortet mjukt och se på spelaren.';
const SENARE = { vag: 'ladda-upp-rorelse', skal: 'kommer-senare' } as const;
const klar = (plan: Partial<Plansvar>): Planutfall => ({ lage: 'klar', plan: { version: 1, vagar: [], stangda: [], gors: false, ...plan } });

const ritad = (plan: Planutfall | null, val: { egen?: boolean; direktiv?: string | null; fel?: string | null } = {}): string =>
  rita(createElement(Bestallinnehall, {
    id: 'rutan', egen: val.egen ?? true, dealernamn: 'Provdocka 1', rutnamn: 'Ge kort, plats 4, kort 2', direktiv: val.direktiv === undefined ? DIREKTIVET : val.direktiv, plan,
    vald: valbart(plan, null)?.satt ?? null, fel: val.fel ?? null, onValj() {}, onSkicka() {},
  }));
const antal = (html: string, monster: RegExp): number => html.match(monster)?.length ?? 0;

test('rutan är ifylld med dealern, kortet och direktivet, och sätten är bara de som ger något, med de andra bredvid med sitt skäl', () => {
  const plan = klar({ vagar: [{ satt: 'rakna-fram', ur: KALLAN }], stangda: [SENARE] });
  const html = ritad(plan);
  for (const ifyllt of ['Provdocka 1', 'Ge kort, plats 4, kort 2', DIREKTIVET, ord.ifyllt]) assert.ok(html.includes(ifyllt), ifyllt);
  // Ett enda sätt att välja, och det är förvalt.
  assert.equal(antal(html, /<input /g), 1);
  const [radion] = html.match(/<input [^>]*>/) as [string];
  for (const del of ['type="radio"', 'name="satt"', 'value="rakna-fram"', 'checked=""']) assert.ok(radion.includes(del), del);
  assert.ok(html.includes(ord.satt['rakna-fram'].namn) && !html.includes(ord.satt['gor-klar'].rad));
  // Det som inte går står med skälet, och köpt film som Kommer senare: inget pris och inget att trycka på.
  assert.deepEqual([...html.matchAll(/data-stangd="([^"]+)"/g)].map(([, vag]) => vag), ['ladda-upp-rorelse', 'kopt']);
  assert.ok(html.includes(ord.vagar['ladda-upp-rorelse']) && html.includes(ord.skal['kommer-senare']) && html.includes(ord.kopt.namn) && html.includes(ord.kopt.nar));
  assert.equal(antal(html, /<button/g), 0);
  assert.doesNotMatch(html, /\bkr\b|kronor|krediter|\d+ ?(?:kr|SEK|USD)/i);
  assert.deepEqual(valbart(plan, null), { satt: 'rakna-fram', version: 1, ur: KALLAN });
  assert.deepEqual([knappord('rakna-fram'), knappord('gor-klar')], [ord.knapp, ord.gorKlar]);
  assert.ok(ritad(plan, { direktiv: null }).includes(ord.utanDirektiv));
});

test('finns rörelsen men är inte färdig heter knappen Gör klar, och det valda sättet är ett som planen har', () => {
  const plan = klar({ vagar: [{ satt: 'gor-klar', ur: KALLAN }, { satt: 'rakna-fram', ur: KALLAN }] });
  assert.equal(knappord(valbart(plan, null)!.satt), 'Gör klar');
  assert.equal(valbart(plan, 'rakna-fram')!.satt, 'rakna-fram');
  // Ett sätt som planen inte har går inte att välja: då gäller det första.
  assert.equal(valbart(klar({ vagar: [{ satt: 'rakna-fram', ur: KALLAN }] }), 'gor-klar')!.satt, 'rakna-fram');
  assert.equal(antal(ritad(plan), /<input type="radio"/g), 2);
});

test('ett hål där inget ger något säger att rörelsen saknas, med skälen, och har inget att välja eller trycka på', () => {
  const plan = klar({ stangda: [{ vag: 'rakna-fram', skal: 'ingen-kalla' }, SENARE] });
  const html = ritad(plan);
  assert.match(html, /data-skal="saknas"/);
  assert.ok(html.includes('Rörelsen saknas. Lämna den med nästa omgång rörelser.'));
  assert.ok(!html.includes('ladda upp den här'));
  assert.ok(html.includes(ord.skal['ingen-kalla']));
  assert.deepEqual([antal(html, /<input /g), antal(html, /<button/g), valbart(plan, null)], [0, 0, null]);
  // Ett kort som redan är färdigt är inget hål, och sägs inte sakna något.
  const fardigt = ritad(klar({}));
  assert.match(fardigt, /data-skal="fardigt"/);
  assert.ok(!fardigt.includes(ord.saknas));
});

test('dockan som följer med Scout får skälet i ord, och en docka som inte går att göra rörelser för får sitt', () => {
  const html = ritad(null, { egen: false });
  assert.match(html, /data-bestall="standard"/);
  assert.ok(html.includes(ord.standard) && html.includes('Provdocka 1'));
  assert.deepEqual([antal(html, /<input /g), antal(html, /data-stangd/g), html.includes(ord.laser)], [0, 0, false]);
  // Medan servern tillfrågas står det, och sedan skälet för varje sätt.
  assert.ok(ritad(null).includes(ord.laser));
  const utan = klar({ version: null, stangda: (['gor-klar', 'rakna-fram', 'ladda-upp-rorelse'] as const).map((vag) => ({ vag, skal: 'gar-inte-att-gora' })) });
  assert.equal(antal(ritad(utan), new RegExp(ord.skal['gar-inte-att-gora'], 'g')), 3);
  assert.equal(valbart(utan, null), null);
});

test('medan ett annat klipp görs går inget att beställa, och ett nej står i ord', () => {
  const upptagen = klar({ vagar: [{ satt: 'gor-klar', ur: KALLAN }], gors: true });
  assert.equal(valbart(upptagen, 'gor-klar'), null);
  assert.match(ritad(upptagen), /data-skal="gors"/);
  assert.equal(valbart(klar({ version: null, vagar: [{ satt: 'gor-klar', ur: KALLAN }] }), null), null, 'utan docka går inget');
  for (const fel of Object.keys(ord.fel) as (keyof typeof ord.fel)[]) {
    const html = ritad({ lage: 'fel', fel });
    assert.match(html, /role="alert"/);
    assert.ok(html.includes(ord.fel[fel]) && valbart({ lage: 'fel', fel }, null) === null, fel);
  }
  assert.match(ritad(klar({ vagar: [{ satt: 'gor-klar', ur: KALLAN }] }), { fel: ord.fel.pagar_redan }), /role="alert"/);
});

// Ett klipp som inte är färdigt ---------------------------------------------------------------------------------------------

const raden = (lage: Jobblage | null, eget: boolean): Klipprad => ({
  klipp: { slag: 'rorelse', id: KALLAN.id, version: 1 }, kort: KORTET, namn: 'Klipp 1', granskning: eget ? 'ny' : 'godkand', val: eget ? 'bortvald' : 'forval',
  listans: eget ? null : 'forval', valt: !eget, revision: null, fil: null,
  ofardig: { jobb: lage && { id: '00000000-0000-4000-8000-000000000031', typ: 'baka-rorelser', lage, framsteg: null, fel: lage === 'failed' ? 'okant' : null, avbryts: false, skapad: '2027-01-02T10:00:00.000Z', slut: null } },
});
const ogjort = (lage: Jobblage | null, val: { eget?: boolean; kan?: boolean } = {}): string =>
  rita(createElement(Ogjort, { rad: raden(lage, val.eget ?? true), onGorKlar: val.kan === false ? null : () => {} }));
const knappen = new RegExp(`<button[^>]*data-gor-klar[^>]*>${ord.gorKlar}</button>`);

test('ett klipp som inte är färdigt står som Inte färdigt, Görs eller Gick inte, och Gör klar finns bara när inget görs', () => {
  const inte = ogjort(null);
  assert.match(inte, /data-ofardig="inte"/);
  assert.ok(inte.includes(ord.lagen.inte) && inte.includes(ord.egetInteFardigt));
  assert.match(inte, knappen);
  assert.ok(ogjort(null, { eget: false }).includes(ord.inteFardigt));

  for (const lage of ['queued', 'running'] as const) {
    const gors = ogjort(lage);
    assert.match(gors, /data-ofardig="gors"/, lage);
    assert.ok(gors.includes(ord.klippetGors), lage);
    assert.doesNotMatch(gors, knappen, lage);
  }
  for (const lage of ['failed', 'cancelled', 'succeeded'] as const) {
    const slut = ogjort(lage);
    assert.match(slut, /data-ofardig="gick-inte"/, lage);
    assert.ok(slut.includes(ord.gickInte), lage);
  }
  // Ett jobb som blev klart utan att rörelsen blev färdig har ingen Försök igen i sin rad. Då står knappen här.
  assert.match(ogjort('succeeded'), knappen);
  // Utan en ruta att öppna visas bara läget.
  assert.doesNotMatch(ogjort(null, { kan: false }), /<button/);
  assert.equal(rita(createElement(Ogjort, { rad: { ...raden(null, true), ofardig: undefined } as Klipprad, onGorKlar() {} })), '');
});

test('orden i rutan är vardagsord: inget om hur det görs bakom', () => {
  const texter = (varde: unknown): string[] => (typeof varde === 'string' ? [varde] : Object.values(varde as object).flatMap(texter));
  const alla = texter(ord);
  assert.ok(alla.length > 40);
  for (const text of alla) assert.doesNotMatch(text, /bakning|bakad|baka\b|jobb|payload|nyckel|version|recept|\bid\b|spår\b/i, text);
  assert.deepEqual([ord.knapp, ord.gorKlar, ord.kopt.nar], ['Beställ', 'Gör klar', 'Kommer senare']);
});

// Nyckeln -------------------------------------------------------------------------------------------------------------------

const MAL: Bestallmal = { dealerId: DEALER, kort: KORTET };
const VALT: Valt = { satt: 'rakna-fram', version: 1, ur: KALLAN };
const BESTALLD = { utfall: 'bestalld', nummer: 7, jobb: { id: '00000000-0000-4000-8000-000000000031' } };
type Svar = { status: number; kropp: unknown } | 'tappat';

/** Flikens minne och servern. Varje fråga står i `fragor`, och svaret ges av provet. */
function flik(minne = new Map<string, string>()) {
  const fragor: { vag: string; kropp: Record<string, unknown> }[] = [];
  const vantar: ((svar: Svar) => void)[] = [];
  const hamta = (async (adress: RequestInfo | URL, val?: RequestInit) => {
    fragor.push({ vag: String(adress), kropp: JSON.parse(String(val?.body)) as Record<string, unknown> });
    const svar = await new Promise<Svar>((klar) => vantar.push(klar));
    if (svar === 'tappat') throw new TypeError('Nätet är borta.');
    return Response.json(svar.kropp, { status: svar.status });
  }) as typeof fetch;
  let nr = 0;
  const bestall = skapaBestallning({
    hamta, nyNyckel: () => `00000000-0000-4000-8000-0000000001${String(++nr + minne.size * 10).padStart(2, '0')}`,
    minne: { getItem: (plats) => minne.get(plats) ?? null, setItem: (plats, text) => void minne.set(plats, text), removeItem: (plats) => void minne.delete(plats) },
  });
  /** Ett tryck, och svaret som servern ger på det. */
  const tryck = async (svar: Svar, valt: Valt = VALT, mal = MAL) => {
    const utfall = bestall(mal, valt);
    await new Promise((klar) => setImmediate(klar));
    vantar.shift()!(svar);
    return utfall;
  };
  return { minne, fragor, vantar, hamta, bestall, tryck, nycklar: () => fragor.map(({ kropp }) => kropp.nyckel) };
}

test('två tryck medan svaret väntas ger en fråga, och ett tappat svar följs av samma nyckel tills servern har svarat', async () => {
  const f = flik();
  const forsta = f.bestall(MAL, VALT);
  // Ett andra tryck som går till servern väntar på ett svar som aldrig kommer: då ska provet bli rött, inte hänga.
  const andra = await Promise.race([f.bestall(MAL, VALT), new Promise((klar) => setImmediate(() => klar('gick till servern')))]);
  assert.deepEqual(andra, { lage: 'pagar' });
  await new Promise((klar) => setImmediate(klar));
  assert.equal(f.fragor.length, 1);
  f.vantar.shift()!('tappat');
  assert.deepEqual(await forsta, { lage: 'fel', fel: 'oklart' });

  // Svaret kom aldrig fram, eller servern föll: nästa tryck är samma beställning.
  assert.deepEqual(await f.tryck({ status: 502, kropp: null }), { lage: 'fel', fel: 'oklart' });
  assert.deepEqual(await f.tryck({ status: 200, kropp: BESTALLD }), { lage: 'bestalld' });
  const [ett, tva, tre] = f.nycklar();
  assert.match(String(ett), /^[0-9a-f-]{36}$/);
  assert.deepEqual([tva, tre], [ett, ett]);
  assert.equal(f.minne.size, 0, 'servern har svarat: nyckeln är glömd');
  // Efter svaret är nästa tryck en ny beställning.
  assert.deepEqual(await f.tryck({ status: 200, kropp: { utfall: 'klar' } }), { lage: 'fardigt' });
  assert.notEqual(f.nycklar()[3], ett);
});

test('en omladdad sida håller nyckeln, ett annat val eller kort får en ny, och ett nej från servern glömmer den', async () => {
  const minne = new Map<string, string>();
  const fore = flik(minne);
  assert.deepEqual(await fore.tryck('tappat'), { lage: 'fel', fel: 'oklart' });
  assert.equal(minne.size, 1);
  // Sidan laddas om: rutan är ny, men flikens minne är kvar.
  const efter = flik(minne);
  assert.deepEqual(await efter.tryck('tappat'), { lage: 'fel', fel: 'oklart' });
  assert.deepEqual(efter.nycklar(), fore.nycklar());
  // Ett annat kort har sin egen nyckel, och stör inte det förstas.
  const annat = { dealerId: DEALER, kort: { ...KORTET, mal: { ...KORTET.mal, kort: 3 } } };
  assert.deepEqual(await efter.tryck('tappat', VALT, annat), { lage: 'fel', fel: 'oklart' });
  assert.deepEqual(await efter.tryck('tappat'), { lage: 'fel', fel: 'oklart' });
  assert.deepEqual([efter.nycklar()[1] === efter.nycklar()[0], efter.nycklar()[2] === efter.nycklar()[0], minne.size], [false, true, 2]);
  // Ett annat val på samma kort är en annan beställning.
  assert.deepEqual(await efter.tryck('tappat', { ...VALT, satt: 'gor-klar' }), { lage: 'fel', fel: 'oklart' });
  assert.notEqual(efter.nycklar()[3], efter.nycklar()[0]);

  // Servern säger nej: inget är sparat, så nästa tryck är ett nytt försök. Felet står i ord.
  for (const [kod, fel] of [['pagar_redan', 'pagar_redan'], ['inaktuell', 'andrat'], ['samtycke_saknas', 'samtycke'], ['nekad', 'nekad'], ['ej_inloggad', 'utloggad'], ['nagot_nytt', 'gick_inte']] as const) {
    const ny = flik();
    assert.deepEqual(await ny.tryck({ status: 409, kropp: { kod } }), { lage: 'fel', fel }, kod);
    assert.equal(ny.minne.size, 0, kod);
    await ny.tryck({ status: 200, kropp: BESTALLD });
    assert.notEqual(ny.nycklar()[1], ny.nycklar()[0], kod);
  }
  // Ett svar som inte går att läsa kan vara en beställning som gick igenom: då gäller samma nyckel.
  const oklart = flik();
  assert.deepEqual(await oklart.tryck({ status: 200, kropp: { utfall: 'nagot' } }), { lage: 'fel', fel: 'oklart' });
  await oklart.tryck({ status: 200, kropp: BESTALLD });
  assert.equal(oklart.nycklar()[1], oklart.nycklar()[0]);
});

/** Svarar på nästa fråga, när den har kommit. */
async function svara(f: ReturnType<typeof flik>, svar: Svar): Promise<void> {
  for (let varv = 0; f.vantar.length === 0; varv++) {
    assert.ok(varv < 50, 'Ingen fråga kom.');
    await new Promise((klar) => setImmediate(klar));
  }
  f.vantar.shift()!(svar);
}

test('en nyckel som fliken mindes och som servern säger är förbrukad byts mot en ny i samma tryck, en enda gång', async () => {
  const minne = new Map<string, string>();
  const fore = flik(minne);
  assert.deepEqual(await fore.tryck('tappat'), { lage: 'fel', fel: 'oklart' });
  // Beställningen gick fram fast svaret tappades, och sedan gick klippet inte att göra. Nästa ruta bär den gamla nyckeln.
  const efter = flik(minne);
  const utfall = efter.bestall(MAL, VALT);
  await svara(efter, { status: 409, kropp: { kod: 'inaktuell' } });
  await svara(efter, { status: 200, kropp: BESTALLD });
  assert.deepEqual(await utfall, { lage: 'bestalld' });
  const [gammal, ny] = efter.nycklar();
  assert.deepEqual([efter.fragor.length, gammal === fore.nycklar()[0], ny === gammal, minne.size], [2, true, false, 0]);

  // Säger servern nej också till den nya nyckeln står felet kvar, och inget tredje försök görs.
  const igen = flik(minne);
  assert.deepEqual(await igen.tryck('tappat'), { lage: 'fel', fel: 'oklart' });
  const andra = igen.bestall(MAL, VALT);
  await svara(igen, { status: 409, kropp: { kod: 'inaktuell' } });
  await svara(igen, { status: 409, kropp: { kod: 'inaktuell' } });
  assert.deepEqual(await andra, { lage: 'fel', fel: 'andrat' });
  assert.deepEqual([igen.fragor.length, minne.size], [3, 0]);
  // En nyckel som är ny i trycket skickas aldrig om, och inte heller en som fick ett annat nej.
  for (const kod of ['inaktuell', 'pagar_redan'] as const) {
    const ensam = flik();
    if (kod !== 'inaktuell') await ensam.tryck('tappat');
    const fragor = ensam.fragor.length;
    await ensam.tryck({ status: 409, kropp: { kod } });
    await new Promise((klar) => setImmediate(klar));
    assert.deepEqual([ensam.fragor.length - fragor, ensam.vantar.length], [1, 0], kod);
  }
});

test('rutan visar det som står på kortet just nu, och det som just skrevs sparas klart före beställningen', async () => {
  assert.deepEqual(
    [direktivetNu(undefined, 'Sparat.'), direktivetNu(' Nytt. ', 'Sparat.'), direktivetNu('  ', 'Sparat.'), direktivetNu(undefined, null)],
    ['Sparat.', 'Nytt.', null, null],
  );
  const anrop: { metod: string | undefined; kropp: Record<string, unknown> }[] = [];
  const svar: { status: number; kropp: unknown }[] = [];
  const forsok = skapaKlippforsok(DEALER, {
    hamta: (async (_adress: RequestInfo | URL, val?: RequestInit) => {
      anrop.push({ metod: val?.method, kropp: JSON.parse(String(val?.body)) as Record<string, unknown> });
      const { status, kropp } = svar.shift()!;
      return Response.json(kropp, { status });
    }) as typeof fetch,
  });
  const kortet = { kort: KORTET, beskrivning: null, stamning: null, lugn: false, revision: null };
  const sparad = { ...kortet, beskrivning: DIREKTIVET, revision: 1 };
  // Texten är skriven men inte sparad: rutan visar den ändå, och beställningen väntar på att servern har den.
  forsok.skriv(kortet, ` ${DIREKTIVET} `);
  assert.equal(direktivetNu(forsok.lage().utkast.get([...forsok.lage().utkast.keys()][0]!)?.text, forsok.kortetNu(kortet).beskrivning), DIREKTIVET);
  svar.push({ status: 200, kropp: { utfall: 'sparat', andrad: { fore: null, efter: sparad } } });
  assert.equal(await sparaDirektivet(forsok, KORTET), true);
  assert.deepEqual(anrop.map(({ metod, kropp }) => [metod, kropp.slag, kropp.beskrivning]), [['PUT', 'direktiv', DIREKTIVET]]);
  // Sparad, och sidan är inte omläst än: rutan visar det sparade, inte det som sidan lästes med.
  assert.deepEqual([forsok.lage().utkast.size, forsok.kortetNu(kortet).beskrivning], [0, DIREKTIVET]);
  // Utan något nytt skickas inget.
  assert.equal(await sparaDirektivet(forsok, KORTET), true);
  assert.equal(anrop.length, 1);
  // Går texten inte att spara får inget beställas: noteringen hade fått en annan text än den som rutan visar.
  forsok.skriv(sparad, 'En annan mening.');
  svar.push({ status: 409, kropp: { kod: 'inaktuell' } });
  assert.equal(await sparaDirektivet(forsok, KORTET), false);
  assert.equal(anrop.length, 2);
  assert.ok(ord.osparat.length > 0);
});

test('i flikens minne och i frågan står bara nyckeln, kortet och id:n, aldrig direktivet eller ett namn', async () => {
  const f = flik();
  await f.tryck('tappat');
  const [[plats, sparat]] = [...f.minne] as [[string, string]];
  assert.deepEqual(Object.keys(JSON.parse(sparat) as object).toSorted(), ['nyckel', 'satt', 'ur', 'version']);
  assert.ok(plats.includes(DEALER) && !plats.includes(' '));
  const [{ vag, kropp }] = f.fragor as [(typeof f.fragor)[number]];
  assert.equal(vag, '/studio/api/bestallningar');
  assert.deepEqual(Object.keys(kropp).toSorted(), ['dealerId', 'kort', 'nyckel', 'satt', 'ur', 'version']);
  assert.deepEqual([kropp.dealerId, kropp.kort, kropp.satt, kropp.version, kropp.ur], [DEALER, KORTET, 'rakna-fram', 1, KALLAN]);
  // Utan flikminne håller rutan själv nyckeln mellan två tryck.
  let nr = 0;
  const fragor: unknown[] = [];
  const utan = skapaBestallning({
    minne: null, nyNyckel: () => `00000000-0000-4000-8000-00000000020${++nr}`,
    hamta: (async (_adress: RequestInfo | URL, val?: RequestInit) => {
      fragor.push((JSON.parse(String(val?.body)) as { nyckel: string }).nyckel);
      throw new TypeError('Nätet är borta.');
    }) as typeof fetch,
  });
  await utan(MAL, VALT);
  await utan(MAL, VALT);
  assert.deepEqual([fragor.length, fragor[0] === fragor[1]], [2, true]);
});

test('planen läses ur serverns svar: ett sätt som sidan inte känner är inte med, och ett svar med fel form är inget ja', async () => {
  const svarar = (status: number, kropp: unknown) => {
    const fragor: { vag: string; kropp: unknown }[] = [];
    const hamta = (async (adress: RequestInfo | URL, val?: RequestInit) => {
      fragor.push({ vag: String(adress), kropp: JSON.parse(String(val?.body)) });
      return Response.json(kropp, { status });
    }) as typeof fetch;
    return { fragor, hamta };
  };
  const plan = { version: 1, vagar: [{ satt: 'rakna-fram', ur: KALLAN }, { satt: 'kop-film', ur: KALLAN }, { satt: 'gor-klar' }], stangda: [SENARE], gors: false };
  const ja = svarar(200, plan);
  assert.deepEqual(await hamtaPlan(MAL, { hamta: ja.hamta }), { lage: 'klar', plan: { version: 1, vagar: [{ satt: 'rakna-fram', ur: KALLAN }], stangda: [SENARE], gors: false } });
  assert.deepEqual(ja.fragor, [{ vag: '/studio/api/bestallningar/plan', kropp: MAL }]);
  assert.deepEqual(await hamtaPlan(MAL, { hamta: svarar(200, { vagar: [] }).hamta }), { lage: 'fel', fel: 'oklart' });
  assert.deepEqual(await hamtaPlan(MAL, { hamta: svarar(404, { kod: 'saknas' }).hamta }), { lage: 'fel', fel: 'andrat' });
  assert.deepEqual(await hamtaPlan(MAL, { hamta: svarar(403, { kod: 'nekad' }).hamta }), { lage: 'fel', fel: 'nekad' });
});
