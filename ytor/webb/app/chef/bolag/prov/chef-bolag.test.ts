// Nytt bolag: förslaget på adress, det som stoppas före anropet, och svaren. Sist vägen till Kontrollera kortleken. Rutten prövas mot databasen i
// prov/klick/startat/sidan/bolagsskrivning.test.ts, och sidan i Chrome i start.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BolagsFel, type ScoutAktor, skapaBolag } from '@scout/grund-bolag';
import { arBolagsslug, UPPTAGNA } from '@scout/grund-bolag/slug';
import type { Tx } from '@scout/grund-databas';
import { lasNyttBolag } from '../../../api/bolagskroppar.ts';
import type { Bolagetsspel } from '../../../../delar/spellage.ts';
import { kortlekensSida, spelrader } from '../bolaget.ts';
import { adressUr, arNyAdress } from '../nytt/adress.ts';
import { type Bolagsformular, medAdress, medNamn, REDO, skapaBolagsforsok, stadat, TOMT } from '../nytt/nytt-bolag.ts';

type Svara = () => Response | Promise<Response>;
const json = (data: unknown, status = 200) => Response.json(data, { status });
const LADDAR: Bolagsformular = { ...REDO, laddar: true };

/** Formuläret utan webbläsare: det som ritades, sidorna som öppnades och anropen. */
function formular(svara: Svara) {
  const lagen: Bolagsformular[] = [];
  const sidor: string[] = [];
  const anrop: { vag: string; kropp: unknown }[] = [];
  const { skapa } = skapaBolagsforsok({
    visa: (lage) => void lagen.push(lage),
    ga: (vag) => void sidor.push(vag),
    hamta: async (vag, val) => {
      anrop.push({ vag: String(vag), kropp: JSON.parse(String(val?.body)) });
      return svara();
    },
  });
  return { lagen, sidor, anrop, skapa };
}
const brister = async (namn: string, adress: string) => {
  const { lagen, anrop, skapa } = formular(() => json({ adress }));
  await skapa({ namn, adress });
  // Med en brist har inget skickats.
  assert.equal(anrop.length, lagen[0]?.brist ? 0 : 1, `${namn} ${adress}`);
  return lagen[0]?.brist ?? null;
};

test('adressen följer namnet tills chefen skriver en egen, och är alltid ett giltigt förslag eller tom', () => {
  for (const [namn, adress] of [
    ['Norra Kasinot', 'norra-kasinot'], ['  Åsas  Spel & Bord AB ', 'asas-spel-bord-ab'], ['21 Bord', 'bord'], ['Café Ørn', 'cafe-orn'],
    ['Nytt', 'nytt'], ['—', ''], ['a'.repeat(80), 'a'.repeat(63)], [`${'a'.repeat(62)} b`, 'a'.repeat(62)],
  ] as const) {
    assert.equal(adressUr(namn), adress, namn);
    assert.ok(adress === '' || arBolagsslug(adress), adress);
  }
  const forst = medNamn(medNamn(TOMT, 'Norra'), 'Norra Kasinot');
  assert.deepEqual(forst, { namn: 'Norra Kasinot', adress: 'norra-kasinot', egen: false });
  const egen = medNamn(medAdress(forst, 'norra'), 'Södra Kasinot');
  assert.deepEqual(egen, { namn: 'Södra Kasinot', adress: 'norra', egen: true });
  // Den som tömmer fältet får förslaget tillbaka.
  assert.equal(medNamn(medAdress(egen, ''), 'Södra').adress, 'sodra');
});

// admin-company-pages rad 48.
test('en adress som en sida har, eller som har fel form, stoppas i fältet, och servern säger nej till samma', async () => {
  for (const adress of ['nytt', 'chef', 'lobby', ...UPPTAGNA.filter((ord) => ord !== '_next')]) {
    assert.equal(await brister('Alfa', adress), 'upptagen', adress);
    assert.ok(!arNyAdress(adress) && lasNyttBolag({ namn: 'Alfa', adress }) === null, adress);
  }
  for (const adress of ['', ' ', 'Alfa', '7-spel', 'a--b', 'a-', 'å', 'a b', ' alfa', '_next', '[bolag]', 'a'.repeat(64)]) {
    assert.equal(await brister('Alfa', adress), 'adress', adress);
    assert.equal(lasNyttBolag({ namn: 'Alfa', adress }), null, adress);
  }
  for (const adress of ['alfa', 'alfa-spel', 'a1', 'nytt-spel', 'a'.repeat(63)]) assert.equal(await brister('Alfa', adress), null, adress);
});

test('formuläret och grund/bolag nekar samma namn', async () => {
  /** Namnet prövas före allt annat. Kommer det förbi faller anropet på att transaktionen är tom. */
  const servernsNej = async (namn: string): Promise<boolean> => {
    const u = { slug: 'alfa', namn, valuta: 'SEK', requestId: '00000000-0000-4000-8000-000000000001' };
    const fel: unknown = await skapaBolag({} as Tx, {} as ScoutAktor, u).then(() => null, (orsak: unknown) => orsak);
    assert.ok(fel !== null);
    return fel instanceof BolagsFel && fel.kod === 'ogiltigt';
  };
  for (const [namn, nej] of [
    ['', true], ['   ', true], ['a'.repeat(121), true], ['Al\nfa', true], ['Al\u200Bfa', true], ['Al\u2028fa', true], ['\uD83C', true],
    ['Alfa', false], [' Alfa ', false], ['a'.repeat(120), false], ['\u{1F0A1}'.repeat(120), false], ['Å', false],
  ] as const) {
    assert.equal(await brister(namn, 'alfa'), nej ? 'namn' : null, JSON.stringify(namn));
    assert.equal(await servernsNej(namn), nej, JSON.stringify(namn));
  }
});

// admin-company-pages rad 54.
test('det som skickas är exakt det som visas, en gång, och bara ett ja om samma adress öppnar bolagets sida', async () => {
  const visat = stadat(medAdress(medNamn(TOMT, '  Alfa  Spel '), ' alfa '));
  assert.deepEqual([visat.namn, visat.adress], ['Alfa  Spel', 'alfa']);
  const { lagen, sidor, anrop, skapa } = formular(() => json({ adress: 'alfa' }));
  await Promise.all([skapa(visat), skapa(visat)]);
  await skapa(visat);
  assert.deepEqual(anrop, [{ vag: '/api/chef/bolag', kropp: { namn: 'Alfa  Spel', adress: 'alfa' } }]);
  // Knappen laddar fortfarande: ingen ritning efter den första.
  assert.deepEqual([sidor, lagen], [['/chef/bolag/alfa'], [LADDAR]]);

  for (const [svar, kod] of [
    [() => json({ adress: 'beta' }), 'okant'], [() => json({ adress: 'alfa', id: 'x' }), 'okant'], [() => json({ ok: true }), 'okant'],
    [() => json({ kod: 'adress_upptagen', text: 'PRIVAT' }, 409), 'adress_upptagen'], [() => json({ kod: 'nekad' }, 403), 'nekad'],
    [() => json({ kod: 'ogiltigt' }, 422), 'ogiltigt'], [() => json({ kod: 'lagring' }, 503), 'okant'], [() => Promise.reject(new Error('PRIVAT')), 'okant'],
  ] as const) {
    const nekat = formular(svar);
    await nekat.skapa(visat);
    assert.deepEqual([nekat.sidor, nekat.lagen], [[], [LADDAR, { ...REDO, fel: { ok: false, kod } }]]);
  }
});

test('är adressen upptagen efter ett oklart svar kan bolaget vara skapat, och det gäller bara den adressen', async () => {
  const upptagen = () => json({ kod: 'adress_upptagen' }, 409);
  for (const oklart of [() => Promise.reject(new Error('bruten')), () => new Response('', { status: 502 }), () => json({ kod: 'lagring' }, 503)]) {
    // Ett annat nej däremellan får inte glömma det oklara försöket.
    const svaren: Svara[] = [oklart, () => json({ kod: 'nekad' }, 403), upptagen, upptagen, upptagen];
    const { lagen, anrop, sidor, skapa } = formular(() => svaren.shift()!());
    for (const adress of ['alfa', 'alfa', 'alfa', 'beta', 'alfa']) await skapa({ namn: 'Alfa', adress });
    assert.deepEqual([anrop.length, sidor], [5, []]);
    assert.deepEqual(lagen.flatMap(({ fel }) => fel?.kod ?? []), ['okant', 'nekad', 'okant', 'adress_upptagen', 'okant']);
  }
});

test('chefen kan kontrollera kortleken för varje spel som har lagts ut, också i ett avstängt bolag, men inte för ett utkast', () => {
  const spel = (adress: string, andrat: Partial<Bolagetsspel> = {}): Bolagetsspel => ({
    id: adress, operatorId: 'bolag-1', spel: 'blackjack', namn: adress, adress, valuta: 'SEK', lage: 'live', pausadAv: null, version: 1, revision: 1,
    publicerat: {
      sceneId: 'scen-1', sceneVersion: 1, backgroundId: null, tableDesignId: null, ownTableDesignId: null, sprak: 'sv',
      granser: { forval: 'casual', minMinor: 2_000, maxMinor: 70_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000, markerMinor: [5_000] },
      vid: new Date('2026-06-30T22:30:00Z'),
    },
    ...andrat,
  });
  const spelen = [spel('oppet'), spel('pausat', { lage: 'paused', pausadAv: 'scout' }), spel('utkast', { lage: 'draft', version: null, publicerat: null })];
  for (const lage of ['active', 'suspended'] as const) {
    assert.deepEqual(spelrader(lage, spelen).map(({ kortleken }) => kortleken), ['oppet', 'pausat', null], lage);
  }
  assert.equal(kortlekensSida('bolag-a', 'oppet'), '/chef/bolag/bolag-a/spel/oppet/kortleken');
});
