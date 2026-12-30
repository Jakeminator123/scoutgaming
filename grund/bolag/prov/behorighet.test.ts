// Bolagets roller. Facit är skrivet för hand, så att en ändring i matrisen aldrig ändrar provet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ratt, RATTER, scoutHarRatt } from '@scout/grund-konton/regler';
import { type Bolagsroll, bolagsrollHarRatt, type Bolagsvy, farAndraMedlem, type Teamhandling, VYNS_RATT } from '../behorighet.ts';

const LASAREN: readonly Ratt[] = [
  'oversikt.lasa', 'rapport.lasa', 'publiceringar.lasa', 'team.lasa', 'bolag.lasa', 'spel.lasa', 'scen.lasa', 'spelare.lasa',
  'skobevis.lasa',
];
const FACIT: Readonly<Record<Bolagsroll, readonly Ratt[]>> = {
  admin: [
    ...LASAREN, 'journal.lasa', 'team.bjud_in', 'team.lage', 'spel.skapa', 'spel.publicera', 'spel.lage', 'spel.adress',
  ],
  member: LASAREN,
};
const ROLLER = Object.keys(FACIT) as Bolagsroll[];

// operator-admin-api:54
test('administratören har 16 rätter av 36 och läsaren 9, och ingen annan', () => {
  assert.deepEqual([RATTER.length, FACIT.admin.length, FACIT.member.length], [36, 16, 9]);
  for (const roll of ROLLER) {
    for (const ratt of RATTER) assert.equal(bolagsrollHarRatt(roll, ratt), FACIT[roll].includes(ratt), `${roll} ${ratt}`);
  }
  // De här står utskrivna, eftersom de är beslut: rollbyten, administratörer och borttagna spel är Scouts.
  for (const ratt of ['team.roll', 'team.administrator', 'spel.tabort', 'bolag.andra', 'konto.lasa', 'innehall.lasa']) {
    assert.equal(bolagsrollHarRatt('admin', ratt), false, ratt);
  }
});

const SKRAP: readonly unknown[] = [
  undefined, null, '', '*', 7, {}, [], '__proto__', 'constructor', 'toString', 'hasOwnProperty',
];

// partner-access-policy:42
test('en okänd rätt nekas alltid, också för administratören', () => {
  for (const ratt of [
    ...SKRAP, 'admin', 'team', 'team.*', 'Team.lasa', 'team.lasa ', 'spelare.kredit', ['team.lasa'], new String('team.lasa'),
  ]) {
    for (const roll of ROLLER) assert.equal(bolagsrollHarRatt(roll, ratt), false, String(ratt));
  }
});

// partner-access-policy:99
test('en okänd roll har ingen rätt, och en getter körs aldrig', () => {
  const falla = Object.defineProperty({}, 'roll', { get() { throw new Error('får inte köras'); } });
  for (const roll of [
    ...SKRAP, falla, 'scout', 'operator', 'player', 'chief', 'Admin', ' admin', ['admin'], new String('admin'), { roll: 'admin' },
  ]) {
    for (const ratt of RATTER) assert.equal(bolagsrollHarRatt(roll, ratt), false, ratt);
  }
});

// workspace-surfaces:25
test('varje vy i portalen har en rätt, och båda rollerna har den', () => {
  const vyer: Readonly<Record<Bolagsvy, Ratt>> = {
    oversikt: 'oversikt.lasa', spel: 'spel.lasa', scener: 'scen.lasa', rapport: 'rapport.lasa', team: 'team.lasa',
  };
  assert.deepEqual(VYNS_RATT, vyer);
  for (const ratt of Object.values(VYNS_RATT)) {
    for (const roll of ROLLER) assert.equal(bolagsrollHarRatt(roll, ratt), true, `${roll} ${ratt}`);
  }
});

type Vem = Parameters<typeof farAndraMedlem>[0];
const VEM: Readonly<Record<'scout' | Bolagsroll, Vem>> = { scout: 'scout', admin: { roll: 'admin' }, member: { roll: 'member' } };
const HANDLINGAR: readonly Teamhandling[] = ['bjud_in', 'roll', 'avstang', 'slapp_in'];
/** vem, handling, målets roll och, för ett rollbyte, den nya rollen. Allt som inte står här är nej. */
const FAR = [
  'scout bjud_in admin', 'scout bjud_in member',
  'scout roll admin member', 'scout roll member admin',
  'scout avstang admin', 'scout avstang member',
  'scout slapp_in admin', 'scout slapp_in member',
  'admin bjud_in member', 'admin avstang member', 'admin slapp_in member',
];

// partner-access-policy:119, 127, 138, 191 och 215
test('vem som får ändra vem: varje kombination mot en handskriven tabell', () => {
  const ja: string[] = [];
  let antal = 0;
  for (const [namn, vem] of Object.entries(VEM)) {
    for (const handling of HANDLINGAR) {
      for (const roll of ROLLER) {
        for (const nyRoll of handling === 'roll' ? [undefined, ...ROLLER] : [undefined]) {
          antal += 1;
          if (farAndraMedlem(vem, { roll, sigSjalv: false }, handling, nyRoll)) {
            ja.push([namn, handling, roll, nyRoll].filter(Boolean).join(' '));
          }
        }
      }
    }
  }
  assert.equal(antal, 36);
  assert.deepEqual(ja.sort(), [...FAR].sort());
});

// partner-access-policy:152
test('ingen ändrar sig själv, och en okänd roll, handling eller ny roll är nej', () => {
  type Okant = (vem: unknown, mal: unknown, handling: unknown, nyRoll?: unknown) => boolean;
  const far = farAndraMedlem as Okant;
  for (const vem of Object.values(VEM)) {
    for (const roll of ROLLER) {
      for (const handling of HANDLINGAR) {
        for (const nyRoll of [undefined, ...ROLLER]) {
          assert.equal(far(vem, { roll, sigSjalv: true }, handling, nyRoll), false, `${handling} ${roll}`);
        }
      }
    }
  }
  const lasare = { roll: 'member', sigSjalv: false };
  assert.equal(far('scout', lasare, 'roll', 'admin'), true);
  for (const skrap of [...SKRAP, 'Admin', 'operator', 'spelare']) {
    assert.equal(far({ roll: skrap }, lasare, 'avstang'), false, `vem ${String(skrap)}`);
    assert.equal(far('scout', { roll: skrap, sigSjalv: false }, 'avstang'), false, `målet ${String(skrap)}`);
    assert.equal(far('scout', lasare, skrap), false, `handling ${String(skrap)}`);
    assert.equal(far('scout', lasare, 'roll', skrap), false, `ny roll ${String(skrap)}`);
    if (skrap !== undefined) assert.equal(far('scout', lasare, 'avstang', skrap), false, `ny roll i avstang ${String(skrap)}`);
  }
  // Saknas uppgiften om det är personen själv är svaret nej.
  assert.equal(far('scout', { roll: 'member' }, 'avstang'), false);
});

const annan = (roll: Bolagsroll): Bolagsroll => (roll === 'admin' ? 'member' : 'admin');

test('den som har en rätt till teamet kan använda den i minst ett fall, och den som saknar den får aldrig', () => {
  const RATTENS: Readonly<Record<string, { handlingar: readonly Teamhandling[]; mal: readonly Bolagsroll[] }>> = {
    'team.bjud_in': { handlingar: ['bjud_in'], mal: ROLLER },
    'team.administrator': { handlingar: ['bjud_in'], mal: ['admin'] },
    'team.roll': { handlingar: ['roll'], mal: ROLLER },
    'team.lage': { handlingar: ['avstang', 'slapp_in'], mal: ROLLER },
  };
  const skriver = RATTER.filter((ratt) => ratt.startsWith('team.') && ratt !== 'team.lasa');
  assert.deepEqual([...skriver].sort(), Object.keys(RATTENS).sort());
  for (const ratt of skriver) {
    const { handlingar, mal } = RATTENS[ratt]!;
    for (const [namn, vem] of Object.entries(VEM)) {
      const har = vem === 'scout' ? scoutHarRatt('admin', 'chef', ratt) : bolagsrollHarRatt(vem.roll, ratt);
      for (const handling of handlingar) {
        const gar = mal.some((roll) => farAndraMedlem(vem, { roll, sigSjalv: false }, handling, handling === 'roll' ? annan(roll) : undefined));
        assert.equal(gar, har, `${namn} ${ratt} ${handling}`);
      }
    }
  }
});

// partner-access-policy:172
test('prövningen ändrar inget i underlaget, och listorna går inte att ändra', () => {
  const vem = Object.freeze({ roll: 'admin' as const });
  const mal = Object.freeze({ roll: 'member' as const, sigSjalv: false });
  assert.equal(farAndraMedlem(vem, mal, 'avstang'), true);
  assert.throws(() => { (VYNS_RATT as Record<string, unknown>).team = 'oversikt.lasa'; }, TypeError);
  assert.throws(() => (RATTER as string[]).push('spelare.kredit'), TypeError);
});
