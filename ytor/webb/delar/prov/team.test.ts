import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Medlem } from '@scout/grund-bolag';
import { lasChefsinbjudan, lasInbjudan, lasMedlemsandring } from '../../app/api/bolagskroppar.ts';
import { andra, bjudIn, oklart, team as ord, teamfel } from '../../texter/team.ts';
import { forvaldRoll, inbjudan, skapaTeamandring, type Teamlage, teamrader } from '../team.ts';

const id = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const JAG = id(1);
const EPOST = 'ny@bolaget.example';
const medlem = (nr: number, andrat: Partial<Medlem> = {}): Medlem => ({
  kontoId: id(nr), visningsnamn: `Person ${nr}`, roll: 'member', lage: 'active', revision: nr + 1, far: [], epost: null, tillagd: null, ...andrat,
});
/** Så som bolagets administratör får listan. */
const TEAMET: readonly Medlem[] = [
  medlem(1, { roll: 'admin' }),
  medlem(2, { far: ['avstang'] }),
  medlem(3, { lage: 'invited', visningsnamn: 'Inbjuden', far: ['avstang'] }),
  medlem(4, { lage: 'suspended', far: ['slapp_in'] }),
];

type Svaren = ([status: number, kropp: unknown] | null)[];
/** Ett team i minnet. Svaren tas i tur och ordning, och null är en anslutning som bröts. */
const nyttTeam = (...svaren: Svaren) => teametMed(true, svaren);
function teametMed(mejlPa: boolean, svaren: Svaren) {
  const skickat: { vag: string; kropp: unknown }[] = [];
  const lagen: Teamlage[] = [];
  let omlasta = 0;
  const hamta = (async (vag: string, val: RequestInit) => {
    skickat.push({ vag, kropp: JSON.parse(String(val.body)) });
    const svar = svaren.shift();
    if (!svar) throw new TypeError('avbrott');
    return Response.json(svar[1], { status: svar[0] });
  }) as unknown as typeof fetch;
  const vag = '/api/spelbolag/bolag-a/team';
  const skriv = skapaTeamandring({ vag, mejlPa, visa: (lage) => lagen.push(lage), lasOm: () => { omlasta += 1; }, hamta });
  return { ...skriv, skickat, nu: () => lagen.at(-1), omlasta: () => omlasta };
}

test('bara det som servern tillåter blir en knapp, och rollbytet syns inte än', () => {
  const kan = (team: readonly Medlem[]) => teamrader(team, JAG).map((rad) => rad.kan);
  assert.deepEqual(kan(TEAMET), [null, 'avstang', 'dra_tillbaka', 'slapp_in']);
  // Läsaren, och chefen i ett avstängt bolag, får en tom far på varje rad.
  assert.deepEqual(kan(TEAMET.map((en) => ({ ...en, far: [] }))), [null, null, null, null]);
  assert.deepEqual(kan([medlem(5, { far: ['roll'] }), medlem(6, { far: ['roll', 'avstang'] })]), [null, 'avstang']);
});

test('raden säger namn, roll och läge med vanliga ord, och Du bara på den egna', () => {
  const rader = teamrader(TEAMET, JAG);
  assert.deepEqual(rader.map(({ namn, roll, lage }) => [namn, roll, lage]), [
    ['Person 1', 'Administratör', 'Aktiv'],
    ['Person 2', 'Läsare', 'Aktiv'],
    // Kontots namn är Inbjuden tills personen väljer ett eget, också när läget är Aktiv.
    [ord.utanNamn, 'Läsare', 'Inbjuden'],
    ['Person 4', 'Läsare', 'Avstängd'],
  ]);
  assert.deepEqual(rader.map(({ du }) => du), [true, false, false, false]);
  assert.equal(new Set(rader.slice(1).map(({ ton }) => ton)).size, 3, 'två lägen har samma färg');
});

test('den som saknar ett eget namn visas med sin maskerade adress, och ett eget namn går före', () => {
  const med = (nr: number, epost: string | null, visningsnamn = 'Inbjuden') => medlem(nr, { visningsnamn, epost, tillagd: new Date('2026-12-03T12:00:00Z') });
  const team = [med(1, 'p***@bolaget.example', 'Person 1'), med(2, 'a***@bolaget.example'), med(3, null)];
  assert.deepEqual(teamrader(team, JAG).map(({ namn }) => namn), ['Person 1', 'a***@bolaget.example', ord.utanNamn]);
});

test('två som heter likadant går att skilja åt i listan och i frågan, och läsaren får inte veta mer än namnet', () => {
  const tillagd = new Date('2026-12-03T23:30:00Z');
  const lika = (kontoId: string, andrat: Partial<Medlem> = {}) => medlem(0, { kontoId, visningsnamn: 'Inbjuden', far: ['avstang'], tillagd, ...andrat });
  const team = [
    lika('11111111-1111-4111-8111-11111111a3f2'), lika('22222222-2222-4222-8222-22222222b3f2'),
    // Samma mask, och samma eget namn.
    lika(id(3), { epost: 'a***@bolaget.example' }), lika(id(4), { epost: 'a***@bolaget.example', roll: 'admin' }),
    lika(id(5), { visningsnamn: 'Kim Prov', epost: 'k***@bolaget.example' }), lika(id(6), { visningsnamn: 'Kim Prov' }),
    // Samma slut på id:t: då visas mer av det.
    lika('33333333-3333-4333-8333-3333333c5555', { visningsnamn: 'Lo Prov' }), lika('44444444-4444-4444-8444-4444444d5555', { visningsnamn: 'Lo Prov' }),
    medlem(9, { tillagd }),
  ];
  const rader = teamrader(team, JAG);
  assert.deepEqual(rader.map(({ namn }) => namn), [
    'Utan namn (tillagd 4 december 2026, nr a3f2)', 'Utan namn (tillagd 4 december 2026, nr b3f2)',
    'a***@bolaget.example (tillagd 4 december 2026, nr 0003)', 'a***@bolaget.example (tillagd 4 december 2026, nr 0004)',
    'Kim Prov (k***@bolaget.example, tillagd 4 december 2026, nr 0005)', 'Kim Prov (tillagd 4 december 2026, nr 0006)',
    'Lo Prov (tillagd 4 december 2026, nr c5555)', 'Lo Prov (tillagd 4 december 2026, nr d5555)',
    'Person 9',
  ]);
  // Så som lasTeam ger listan till en läsare.
  const lasarens = teamrader(team.map((en) => ({ ...en, far: [], epost: null, tillagd: null })), JAG);
  assert.deepEqual(lasarens.map(({ namn }) => namn), [...Array(4).fill(ord.utanNamn), 'Kim Prov', 'Kim Prov', 'Lo Prov', 'Lo Prov', 'Person 9']);
});

test('varje ändring skickar revisionen som listan visade, i den form som rutten läser', async () => {
  const team = nyttTeam([200, { ok: true }], [200, { ok: true }], [200, { ok: true }]);
  const rader = teamrader(TEAMET, JAG);
  assert.equal(await team.andraMedlem(rader[0]!), false);
  for (const rad of rader.slice(1)) {
    assert.equal(await team.andraMedlem(rad), true);
    assert.equal(team.nu()?.besked?.text, andra[rad.kan!].klart);
  }
  assert.deepEqual(team.skickat.map(({ kropp }) => kropp), [
    { konto: id(2), revision: 3, lage: 'suspended' },
    { konto: id(3), revision: 4, lage: 'suspended' },
    { konto: id(4), revision: 5, lage: 'active' },
  ]);
  for (const { vag, kropp } of team.skickat) {
    assert.equal(vag, '/api/spelbolag/bolag-a/team/medlem');
    assert.deepEqual(lasMedlemsandring(kropp), kropp);
  }
  assert.equal(team.omlasta(), 3);
});

test('den första som bjuds in föreslås bli administratör, sedan läsare', () => {
  assert.equal(forvaldRoll([]), 'admin');
  assert.equal(forvaldRoll([medlem(1, { roll: 'admin', lage: 'invited' })]), 'member');
  assert.equal(forvaldRoll([medlem(1)]), 'member');
  assert.equal(forvaldRoll([medlem(1, { roll: 'admin', lage: 'suspended' })]), 'admin');
});

test('bolagets inbjudan har aldrig en roll, och en trasig adress skickas inte', () => {
  const bolagets = inbjudan('  Ny@Bolaget.Example ', null);
  assert.deepEqual(bolagets, { epost: 'ny@bolaget.example', igen: null });
  assert.deepEqual(lasInbjudan(bolagets), bolagets);
  const chefens = inbjudan('ny@bolaget.example', 'admin');
  assert.deepEqual(lasChefsinbjudan(chefens), { epost: 'ny@bolaget.example', igen: null, roll: 'admin' });
  assert.equal(lasInbjudan(chefens), null);
  for (const fel of ['', '   ', 'ny', 'ny@bolaget', '@bolaget.example', 'ny person@bolaget.example']) assert.equal(inbjudan(fel, null), null, fel);
});

test('en öppen inbjudan går att skicka igen med det som sidan har sett, till samma person', async () => {
  const team = nyttTeam([409, { kod: 'inbjuden' }], [200, { skickat: true }], [409, { kod: 'inbjuden' }], [409, { kod: 'inaktuell' }], [409, { kod: 'inaktuell' }]);
  const kropp = inbjudan(EPOST, 'member')!;
  assert.equal(await team.bjudIn(kropp), false);
  const { besked, igen } = team.nu()!;
  assert.equal(besked?.text, `${bjudIn.inbjuden(EPOST)} ${bjudIn.nyLank}`);
  assert.deepEqual(igen, { epost: EPOST, roll: 'member' });
  const omigen = { ...igen!, igen: 17 };
  assert.deepEqual(lasChefsinbjudan(omigen), omigen);
  assert.equal(await team.bjudIn(omigen), true);
  assert.deepEqual(team.nu(), { laddar: false, last: false, besked: { ton: 'godkant', text: bjudIn.skickad(EPOST) }, igen: null });
  assert.deepEqual(team.skickat, [kropp, omigen].map((en) => ({ vag: '/api/spelbolag/bolag-a/team', kropp: en })));
  assert.equal(team.omlasta(), 2);

  // Någon annan hann skicka en ny länk. Knappen försvinner, så att det inte blir en till av misstag.
  await team.bjudIn(kropp);
  await team.bjudIn(omigen);
  assert.deepEqual(team.nu(), { laddar: false, last: false, besked: { ton: 'fel', text: bjudIn.hannFore(EPOST) }, igen: null });
  await team.bjudIn(kropp);
  assert.equal(team.nu()?.besked?.text, teamfel.inaktuell);
  assert.equal(team.omlasta(), 5);
});

test('den som är med eller avstängd går inte att skicka igen till, och beskedet säger vägen', async () => {
  const team = nyttTeam([409, { kod: 'finns' }]);
  await team.bjudIn(inbjudan(EPOST, null)!);
  assert.deepEqual(team.nu(), { laddar: false, last: false, besked: { ton: 'fel', text: bjudIn.finns(EPOST) }, igen: null });
  assert.ok(bjudIn.finns(EPOST).includes(andra.slapp_in.knapp));
  assert.equal(team.omlasta(), 1);
});

test('ett mejl som faller går att skicka igen, och utan mejltjänst lovas varken länk eller knapp', async () => {
  const kropp = inbjudan(EPOST, 'member')!;
  const foll = nyttTeam([200, { skickat: false }]);
  assert.equal(await foll.bjudIn(kropp), true);
  assert.deepEqual(foll.nu(), {
    laddar: false, last: false, besked: { ton: 'varning', text: bjudIn.utanMejl(EPOST) }, igen: { epost: EPOST, roll: 'member' },
  });
  assert.equal(foll.omlasta(), 1);

  const av = teametMed(false, [[200, { skickat: false }], [409, { kod: 'inbjuden' }]]);
  assert.equal(await av.bjudIn(kropp), true);
  assert.deepEqual(av.nu(), { laddar: false, last: false, besked: { ton: 'varning', text: bjudIn.mejletAv(EPOST) }, igen: null });
  assert.equal(await av.bjudIn(kropp), false);
  assert.deepEqual(av.nu(), { laddar: false, last: false, besked: { ton: 'fel', text: bjudIn.inbjuden(EPOST) }, igen: null });
});

test('ett tydligt nej hämtar listan på nytt, och ett oklart svar låser hela teamet', async () => {
  const rader = teamrader(TEAMET, JAG);
  const kropp = inbjudan('ny@bolaget.example', null)!;
  const tydligt = nyttTeam([409, { kod: 'inaktuell' }], [200, { ok: true }]);
  assert.equal(await tydligt.andraMedlem(rader[1]!), false);
  assert.deepEqual([tydligt.nu()?.besked?.text, tydligt.nu()?.last, tydligt.omlasta()], [teamfel.inaktuell, false, 1]);
  assert.equal(await tydligt.andraMedlem(rader[1]!), true);

  // Avbrott, svaret på en inbjudan till en medlemsändring, och ett ja med något extra.
  for (const svar of [null, [200, { skickat: true }], [200, { ok: true, lank: 'x' }]] satisfies Parameters<typeof nyttTeam>) {
    const team = nyttTeam(svar, [200, { ok: true }]);
    const [forsta, andraKlicket] = await Promise.all([team.andraMedlem(rader[1]!), team.bjudIn(kropp)]);
    assert.deepEqual([forsta, andraKlicket], [false, false]);
    assert.deepEqual(team.nu(), { laddar: false, last: true, besked: { ton: 'fel', text: oklart.besked }, igen: null });
    assert.equal(await team.andraMedlem(rader[3]!), false);
    assert.equal(await team.bjudIn(kropp), false);
    assert.equal(team.skickat.length, 1);
  }
});
