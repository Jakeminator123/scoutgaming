// Listan över personer, samtyckets text och filens personläge, i en riktig PostgreSQL som rollen studio.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KORTLAGEN, type Kortlage, PERSONLAGEN } from '../format.ts';
import { arTextversion } from '../kontroll.ts';
import { dealerbevis, kravPerson, lasFilensPersonlage, lasPersoner } from '../lagring.ts';
import { KONTAKTADRESS, SAMTYCKESTEXT, UTKAST } from '../samtyckestext.ts';
import {
  A, B, efter, gor, JA, KONTO, laggIn, medDealrar, medPersoner, NU, nyFil, nyttId, type Person, personFel, radera, sagJa, skapa, type Varld,
} from './hjalp.ts';

const MOT_UTKAST = { textversion: `${UTKAST}9` } as const;
const UTAN_BEVIS = { bevisFilId: null } as const;
const paVagBort = ({ admin }: Varld, filId: string): Promise<unknown> =>
  admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [filId]);
/** Raderingens sista steg, förbi koden: erase_person lämnar samma namn på alla. */
const raderad = async (v: Varld, p: Person): Promise<void> => {
  await radera(v.studio, p);
  await v.admin.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [p.id]);
};

test('kortet säger klar precis när kravPerson ger ett bevis, och varje läge har sitt skäl', async (t) => {
  const v = await medPersoner(t);
  const { admin, studio } = v;
  const fall: readonly (readonly [vad: string, vantat: Kortlage, gor: (p: Person) => Promise<unknown>])[] = [
    ['inget ja', 'samtycke-saknas', async () => {}],
    ['ett ja som lämnas senare', 'samtycke-saknas', (p) => sagJa(studio, p, { nu: efter(60) })],
    ['ett ja till ett utkast, med bevis', 'samtycke-saknas', (p) => sagJa(studio, p, MOT_UTKAST)],
    ['ett återkallat ja', 'samtycke-saknas', async (p) => {
      await sagJa(studio, p);
      await admin.query('UPDATE studio.person_consents SET withdrawn_at = $2 WHERE person_id = $1', [p.id, NU]);
    }],
    ['bara leverantören, förbi koden', 'samtycke-saknas', (p) => laggIn(admin, 'studio.person_consents', {
      person_id: p.id, scope: 'leverantor', text_version: JA.textversion, how: JA.satt, document_asset_id: p.bevis, given_at: NU, recorded_by: KONTO,
    })],
    ['ett ja utan bevis', 'bevis-saknas', (p) => sagJa(studio, p, UTAN_BEVIS)],
    ['beviset hör bara till utkastet', 'bevis-saknas', async (p) => {
      await sagJa(studio, p, MOT_UTKAST);
      await sagJa(studio, p, UTAN_BEVIS);
    }],
    ['beviset är på väg bort', 'bevis-saknas', async (p) => {
      await sagJa(studio, p);
      await paVagBort(v, p.bevis);
    }],
    ['ett ja med bevis', 'klar', (p) => sagJa(studio, p)],
    ['ett ja utan bevis och sedan ett med', 'klar', async (p) => {
      await sagJa(studio, p, UTAN_BEVIS);
      await sagJa(studio, p);
    }],
    ['raderingen har börjat', 'raderas', async (p) => {
      await sagJa(studio, p);
      await radera(studio, p);
    }],
    ['raderad', 'raderad', (p) => raderad(v, p)],
  ];
  assert.deepEqual(new Set(fall.map(([, vantat]) => vantat)), new Set(KORTLAGEN));

  const personer: Person[] = [];
  for (const [nr, [vad, , forbered]] of fall.entries()) {
    const p = { ...A, id: nyttId(401 + nr), namn: `Provfigur ${nr + 1}`, bevis: nyttId(451 + nr) };
    await skapa(studio, p);
    await nyFil(admin, p.bevis, 'personer', p.id);
    await assert.doesNotReject(forbered(p), vad);
    personer.push(p);
  }
  const korten = new Map((await lasPersoner(studio, NU)).map((kort) => [kort.id, kort]));
  assert.equal(korten.size, fall.length + 2);
  for (const [nr, [vad, lage]] of fall.entries()) {
    const { id, namn } = personer[nr]!;
    // Det andra ja:ets lägen prövas i andra-jaet.test.ts.
    const leverantor = vad === 'bara leverantören, förbi koden' ? 'raknas-inte' : 'inte-lamnat';
    assert.deepEqual(korten.get(id), { id, namn: lage === 'raderad' ? null : namn, lage, leverantor }, vad);
    const fickBevis = await gor(studio, (tx) => kravPerson(tx, { personId: id, andamal: 'bygga', nu: NU })).then(() => true, () => false);
    assert.equal(fickBevis, lage === 'klar', `${vad}: kravPerson`);
  }
});

test('ett ja till ett utkast ger aldrig ett bevis, men samma ja till en godkänd text gör det', async (t) => {
  const { studio, admin } = await medDealrar(t);
  // Personens dealer har redan ett ja som gäller. Det återkallas, så att bara utkastet är kvar.
  await admin.query('UPDATE studio.person_consents SET withdrawn_at = $1', [NU]);
  const krav = (andamal: 'bygga' | 'leverantor'): Promise<unknown> => gor(studio, (tx) => kravPerson(tx, { personId: A.id, andamal, nu: NU }));
  const nej = (svar: Promise<unknown>, vad: string): Promise<void> => assert.rejects(svar, personFel('samtycke_saknas'), vad);

  await sagJa(studio, A, MOT_UTKAST);
  await nej(krav('bygga'), 'kravPerson');
  await nej(gor(studio, (tx) => dealerbevis(tx, { dealerId: A.dealer, andamal: 'bygga', nu: NU })), 'dealerbevis');
  await nej(sagJa(studio, A, { ...MOT_UTKAST, samtycke: 'leverantor' }), 'det andra ja:et bygger på det första');

  await sagJa(studio, A);
  await krav('bygga');
  await gor(studio, (tx) => dealerbevis(tx, { dealerId: A.dealer, andamal: 'bygga', nu: NU }));
  await sagJa(studio, A, { ...MOT_UTKAST, samtycke: 'leverantor' });
  await nej(krav('leverantor'), 'leverantören mot ett utkast');
  await sagJa(studio, A, { samtycke: 'leverantor' });
  await krav('leverantor');
});

test('textens version går att spara med ett ja, varje stycke är hela meningar, och texten säger vart man skriver', () => {
  assert.ok(arTextversion(SAMTYCKESTEXT.version));
  assert.ok(arTextversion(MOT_UTKAST.textversion));
  assert.ok(SAMTYCKESTEXT.stycken.length > 0);
  for (const stycke of SAMTYCKESTEXT.stycken) assert.match(stycke, /^\p{Lu}.+\.$/u);
  // I samma stycke som rätten att ta tillbaka allt, så att den som vill det vet vad den ska göra.
  const medAdressen = SAMTYCKESTEXT.stycken.filter((stycke) => stycke.includes(KONTAKTADRESS));
  assert.equal(medAdressen.length, 1);
  assert.match(medAdressen[0]!, /ta tillbaka ditt ja.+allt om dig/);
  // En adress på en reserverad domän når ingen. Den duger bara i ett utkast.
  const nas = !/\.(?:example|invalid|test)$/.test(KONTAKTADRESS);
  assert.ok(nas || SAMTYCKESTEXT.version.startsWith(UTKAST), 'en godkänd text har en adress som når Scout');
});

test('filens personläge följer personen, också för en fil utan eget märke', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio } = v;
  const underlag = await nyFil(admin, nyttId(361), 'dockor', null);
  await laggIn(admin, 'studio.person_inputs', { person_id: A.id, kind: 'scan', asset_id: underlag });
  const ingens = await nyFil(admin, nyttId(362), 'dockor', null);
  const personens = { 'märkt': A.docka, 'omärkt i underlaget': underlag, 'dealerns publika': A.dator, 'beviset': A.bevis };

  const steg = { active: async () => {}, erasing: () => radera(studio, A), erased: () => raderad(v, A) } as const;
  for (const lage of PERSONLAGEN) {
    await steg[lage]();
    for (const [vad, filId] of Object.entries(personens)) assert.equal(await lasFilensPersonlage(studio, filId), lage, `${vad}: ${lage}`);
    assert.equal(await lasFilensPersonlage(studio, B.docka), 'active', `grannens fil: ${lage}`);
    for (const filId of [ingens, nyttId(369)]) assert.equal(await lasFilensPersonlage(studio, filId), null);
  }
  assert.equal(await lasFilensPersonlage(studio, A.docka.toUpperCase()), 'erased');
  await assert.rejects(lasFilensPersonlage(studio, 'fil-1'), personFel('felformad', 'filId'));
});
