// Matrisen: varje rätt och varje funktion mot bolagets två roller och Scouts två vyer, genom den riktiga prövningen.
// Facit är skrivet för hand. Scout provas bara med rollen admin: rollen chief har egna undantag i grund/konton.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { taBortBolag } from '@scout/grund-bolag/borttagning';
import type { Tx } from '@scout/grund-databas';
import type { Aktor, Ratt, ScoutAktor } from '@scout/grund-konton';
import { RATTER } from '@scout/grund-konton/regler';
import { ID } from '@scout/prov-fixtur';
import {
  andraBolag, bjudIn, bytMedlemsroll, kravBehorighet, lasBolagen, lasJournal, lasTeam, sattBolagslage, sattMedlemslage, skapaBolag,
} from '../index.ts';
import { avtryck, laser, skriver, utfall, varld } from './hjalp.ts';

const requestId = '00000000-0000-4000-8000-0000000000be';
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const { a: A, b: B } = ID.bolag;
/** Ingen läsning i bolag A får bära något av det här. */
const BOLAG_B = /bolag.b|Administratör B|Läsare B/i;

type Vem = 'admin' | 'member' | 'chef' | 'utvecklare';
const v = await varld({ after } as unknown as TestContext);
const AKTORER: Readonly<Record<Vem, Aktor>> = {
  admin: (await v.aktor('aAdmin')).aktor,
  member: (await v.aktor('aLasare')).aktor,
  chef: (await v.aktor('scout')).aktor,
  utvecklare: (await v.aktor('scout', 'utvecklare')).aktor,
};
const ALLA = Object.keys(AKTORER) as Vem[];

const FACIT: Readonly<Record<Vem, readonly Ratt[]>> = {
  admin: [
    'oversikt.lasa', 'rapport.lasa', 'journal.lasa', 'publiceringar.lasa', 'team.lasa', 'team.bjud_in', 'team.lage', 'bolag.lasa',
    'spel.lasa', 'spel.skapa', 'spel.publicera', 'spel.lage', 'spel.adress', 'scen.lasa', 'spelare.lasa', 'skobevis.lasa',
  ],
  member: [
    'oversikt.lasa', 'rapport.lasa', 'publiceringar.lasa', 'team.lasa', 'bolag.lasa', 'spel.lasa', 'scen.lasa', 'spelare.lasa',
    'skobevis.lasa',
  ],
  chef: [
    'oversikt.lasa', 'rapport.lasa', 'rapport.lasa_alla', 'journal.lasa', 'publiceringar.lasa', 'team.lasa', 'team.bjud_in',
    'team.roll', 'team.lage', 'team.administrator', 'bolag.lasa', 'bolag.skapa', 'bolag.andra', 'bolag.lage', 'bolag.tabort',
    'spel.lasa', 'spel.lasa_alla', 'spel.lage', 'spel.tabort', 'scen.lasa', 'scen.tilldela', 'konto.lasa', 'konto.bjud_in',
    'konto.roll', 'konto.tabort', 'spelare.lasa', 'spelare.losenord', 'spelare.sparra', 'skobevis.lasa',
  ],
  utvecklare: [
    'publiceringar.lasa', 'bolag.lasa', 'spel.lasa', 'spel.lasa_alla', 'spel.skapa', 'spel.publicera', 'spel.adress', 'scen.lasa',
    'scen.tilldela', 'innehall.lasa', 'innehall.skriva', 'jobb.kopa', 'person.radera',
  ],
};

test('varje rätt mot varje roll och vy: 144 svar genom kravBehorighet', async () => {
  let provade = 0;
  for (const vem of ALLA) {
    await laser(v, async (tx) => {
      for (const ratt of RATTER) {
        const svaret = await utfall(() => kravBehorighet(tx, AKTORER[vem], A, ratt));
        assert.equal(svaret, FACIT[vem].includes(ratt) ? 'ja' : 'nekad', `${vem}: ${ratt}`);
        provade += 1;
      }
    });
  }
  assert.equal(provade, 144);
});

// Läsningarna ----------------------------------------------------------------------------------------------------

type Funktion = { gor(tx: Tx, aktor: Aktor): Promise<unknown>; far: readonly Vem[] };
const LASNINGAR: Readonly<Record<string, Funktion>> = {
  'teamet': { far: ['admin', 'member', 'chef'], gor: (tx, aktor) => lasTeam(tx, aktor, A) },
  'hela journalen': { far: ['admin', 'chef'], gor: (tx, aktor) => lasJournal(tx, aktor, { operatorId: A, urval: 'allt' }) },
  'publiceringarna': { far: ALLA, gor: (tx, aktor) => lasJournal(tx, aktor, { operatorId: A, urval: 'publiceringar' }) },
  'alla bolag': {
    far: ['chef', 'utvecklare'],
    async gor(tx, aktor) {
      await kravBehorighet(tx, aktor, A, 'bolag.lasa');
      // Listan över alla bolag är den enda som får nämna bolag B.
      assert.match(JSON.stringify(await lasBolagen(tx, aktor as ScoutAktor)), BOLAG_B);
    },
  },
};

// partner-permission-matrix:230
test('varje roll får exakt sina läsningar, och läsningen bär bara det egna bolaget och det rollen får se', async () => {
  await v.admin.query(
    `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id, detail)
     SELECT o.id, $1, h.action, 'game', 'spel', jsonb_build_object('namn', o.name)
     FROM identity.operators o, (VALUES ('game.published'), ('game.renamed')) h (action) WHERE NOT o.is_house`,
    [ID.konton.scout],
  );
  for (const [namn, { gor, far }] of Object.entries(LASNINGAR)) {
    for (const vem of ALLA) {
      let ut: unknown;
      const svaret = await laser(v, (tx) => utfall(async () => { ut = await gor(tx, AKTORER[vem]); }));
      assert.equal(svaret, far.includes(vem) ? 'ja' : 'nekad', `${vem}: ${namn}`);
      assert.doesNotMatch(JSON.stringify(ut) ?? '', BOLAG_B, `${vem}: ${namn}`);
      if (namn === 'publiceringarna') {
        const { rader } = ut as Awaited<ReturnType<typeof lasJournal>>;
        assert.deepEqual(rader.map(({ handling, detalj }) => [handling, detalj]), [['game.published', {}]], vem);
      }
    }
  }
  // Knapparna i listan följer samma karta som skrivningarna.
  const knappar = (vem: Vem): Promise<Record<string, readonly string[]>> => laser(v, async (tx) =>
    Object.fromEntries((await lasTeam(tx, AKTORER[vem], A)).map(({ kontoId, far }) => [kontoId, far])));
  const { aAdmin, aLasare, avstangtMedlemskap } = ID.konton;
  assert.deepEqual(await knappar('member'), { [aAdmin]: [], [aLasare]: [], [avstangtMedlemskap]: [] });
  assert.deepEqual(await knappar('admin'), { [aAdmin]: [], [aLasare]: ['avstang'], [avstangtMedlemskap]: ['slapp_in'] });
  assert.deepEqual(await knappar('chef'), {
    [aAdmin]: ['roll', 'avstang'], [aLasare]: ['roll', 'avstang'], [avstangtMedlemskap]: ['slapp_in'],
  });
});

// Skrivningarna --------------------------------------------------------------------------------------------------

const bolag = { operatorId: A, expectedRevision: 1, requestId };
const lasare = { ...bolag, kontoId: ID.konton.aLasare };
const somScout = (aktor: Aktor): ScoutAktor => aktor as ScoutAktor;
const SKRIVNINGAR: Readonly<Record<string, Funktion>> = {
  'bjud in en läsare': {
    far: ['admin', 'chef'], gor: (tx, aktor) => bjudIn(tx, aktor, { operatorId: A, epost: 'ny@bolag.example', roll: 'member', requestId }),
  },
  'bjud in en administratör': {
    far: ['chef'], gor: (tx, aktor) => bjudIn(tx, aktor, { operatorId: A, epost: 'ny@bolag.example', roll: 'admin', requestId }),
  },
  'byt roll': { far: ['chef'], gor: (tx, aktor) => bytMedlemsroll(tx, aktor, { ...lasare, roll: 'admin' }) },
  'stäng av en läsare': { far: ['admin', 'chef'], gor: (tx, aktor) => sattMedlemslage(tx, aktor, { ...lasare, lage: 'suspended' }) },
  'släpp in en läsare': {
    far: ['admin', 'chef'],
    gor: (tx, aktor) => sattMedlemslage(tx, aktor, { ...lasare, kontoId: ID.konton.avstangtMedlemskap, lage: 'active' }),
  },
  'skapa ett bolag': {
    far: ['chef'], gor: (tx, aktor) => skapaBolag(tx, somScout(aktor), { slug: 'bolag-ny', namn: 'Bolag Ny', valuta: 'SEK', requestId }),
  },
  'ändra bolaget': { far: ['chef'], gor: (tx, aktor) => andraBolag(tx, somScout(aktor), { ...bolag, namn: 'Nytt namn' }) },
  'stäng av bolaget': { far: ['chef'], gor: (tx, aktor) => sattBolagslage(tx, somScout(aktor), { ...bolag, lage: 'suspended' }) },
  'ta bort bolaget': { far: ['chef'], gor: (tx, aktor) => taBortBolag(tx, somScout(aktor), { ...bolag, namn: 'Bolag A' }) },
};

// partner-permission-matrix:261
test('varje roll får exakt sina skrivningar, och en nekad skrivning ändrar ingenting', async () => {
  const antal = async (tx: Tx): Promise<number> =>
    (await tx.query<{ antal: number }>('SELECT count(*)::int AS antal FROM identity.journal')).rows[0]!.antal;
  for (const [namn, { gor, far }] of Object.entries(SKRIVNINGAR)) {
    for (const vem of ALLA) {
      if (!far.includes(vem)) {
        // Felet fångas och transaktionen sparas. Något som skrevs före nejet hade alltså synts.
        const fore = await avtryck(v);
        assert.equal(await skriver(v, (tx) => utfall(() => gor(tx, AKTORER[vem]))), 'nekad', `${vem}: ${namn}`);
        assert.deepEqual(await avtryck(v), fore, `${vem}: ${namn}`);
        continue;
      }
      // Varje roll provar samma utgångsläge: den lyckade skrivningen rullas tillbaka.
      const klart = new Error('Rullas tillbaka.');
      await assert.rejects(skriver(v, async (tx) => {
        const fore = await antal(tx);
        await gor(tx, AKTORER[vem]);
        assert.equal(await antal(tx), fore + 1, `${vem}: ${namn}`);
        throw klart;
      }), klart);
    }
  }
});

// partner-permission-matrix:292
test('bolag B och ett okänt bolag ger samma nej för varje roll och rätt', async () => {
  for (const vem of ['admin', 'member'] as const) {
    await laser(v, async (tx) => {
      for (const annat of [B, OKANT]) {
        for (const ratt of RATTER) {
          assert.equal(await utfall(() => kravBehorighet(tx, AKTORER[vem], annat, ratt)), 'saknas', `${vem}: ${ratt} i ${annat}`);
        }
      }
    });
  }
});

// partner-permission-matrix:314
test('en teamändring som pekar på bolag B:s medlem: saknas för den som får ändra teamet, annars nekad', async () => {
  const fore = await avtryck(v);
  const annans = { ...bolag, kontoId: ID.konton.bLasare };
  const forsok: readonly [string, Funktion][] = [
    ['byt roll', { far: ['chef'], gor: (tx, aktor) => bytMedlemsroll(tx, aktor, { ...annans, roll: 'admin' }) }],
    ['stäng av', { far: ['admin', 'chef'], gor: (tx, aktor) => sattMedlemslage(tx, aktor, { ...annans, lage: 'suspended' }) }],
  ];
  for (const [namn, { gor, far }] of forsok) {
    for (const vem of ALLA) {
      const vantat = far.includes(vem) ? 'saknas' : 'nekad';
      assert.equal(await skriver(v, (tx) => utfall(() => gor(tx, AKTORER[vem]))), vantat, `${vem}: ${namn}`);
    }
  }
  assert.equal(await skriver(v, (tx) => utfall(() => sattMedlemslage(tx, AKTORER.admin, { ...annans, kontoId: 'x', lage: 'suspended' }))), 'saknas');
  assert.deepEqual(await avtryck(v), fore);
});
