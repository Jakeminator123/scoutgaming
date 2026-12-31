// Prövningen av rätten till ett bolag: vem som får vad, vad ett nej säger och vad beviset gäller. Allt går som rollen webb.
// Vilken roll som har vilken rätt provas i matris.test.ts.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import * as borttagning from '@scout/grund-bolag/borttagning';
import { kravLasbevis, type Lasbevis, type Tx } from '@scout/grund-databas';
import { type Aktor, type BolagsAktor, kontonamn, type Ratt, type Rutt, type ScoutAktor, skyddad, svar } from '@scout/grund-konton';
import { RATTER } from '@scout/grund-konton/regler';
import { ID } from '@scout/prov-fixtur';
import { kravBolagslas } from '../bolag.ts';
import * as huvud from '../index.ts';
import { anropa, avtryck, laser, skriver, utfall as utfallet, varld } from './hjalp.ts';

const {
  andraBolag, bjudIn, bolagBakom, bytMedlemsroll, kravBehorighet, lasBolagDelat, lasBolagEnsam, lasBolagen, lasJournal, lasTeam,
  minaBolag, sattBolagslage, sattMedlemslage,
} = huvud;
const BEGARAN = '00000000-0000-4000-8000-0000000000be';
const { a: A, b: B, avstangt: C } = ID.bolag;
const BORTTAGET = '00000000-0000-4000-8000-00000000000d';
const EGET = '00000000-0000-4000-8000-00000000000e';
const OKANT = '00000000-0000-4000-8000-0000000000ff';

const v = await varld({ after } as unknown as TestContext);
await v.admin.query(
  `INSERT INTO identity.operators (id, slug, name, status, default_currency)
   VALUES ($1, 'bolag-d', 'Bolag D', 'removed', 'SEK'), ($2, 'bolag-e', 'Bolag E', 'active', 'SEK')`,
  [BORTTAGET, EGET],
);
const inloggad = await v.aktor('aAdmin');
const aAdmin = inloggad.aktor as BolagsAktor;
const aLasare = (await v.aktor('aLasare')).aktor as BolagsAktor;
const bAdmin = (await v.aktor('bAdmin')).aktor as BolagsAktor;
const avstangd = (await v.aktor('avstangtMedlemskap')).aktor as BolagsAktor;
const spelare = (await v.aktor('a1')).aktor;
const chef = (await v.aktor('scout')).aktor as ScoutAktor;
const utvecklare = (await v.aktor('scout', 'utvecklare')).aktor as ScoutAktor;

/** ja, eller nejets status och kod. */
const utfall = (arbete: () => Promise<unknown>): Promise<string> => utfallet(arbete, ({ status, kod }) => `${status} ${kod}`);
const SAKNAS = '404 saknas';
const NEKAD = '403 nekad';
const LAGRING = '503 lagring';

const far = (aktor: Aktor, operatorId: string | null, ratt: Ratt): Promise<string> =>
  laser(v, (tx) => utfall(() => kravBehorighet(tx, aktor, operatorId, ratt)));

/** Svaret för varje rätt, i ordningen RATTER och i samma ögonblicksbild. */
const farAllt = (aktor: Aktor, operatorId: string | null): Promise<(readonly [Ratt, string])[]> => laser(v, async (tx) => {
  const ut: (readonly [Ratt, string])[] = [];
  for (const ratt of RATTER) ut.push([ratt, await utfall(() => kravBehorighet(tx, aktor, operatorId, ratt))]);
  return ut;
});
const allaSvar = (rader: readonly (readonly [Ratt, string])[]): string[] => [...new Set(rader.map(([, svaret]) => svaret))];
const jaTill = (rader: readonly (readonly [Ratt, string])[]): Ratt[] => rader.flatMap(([ratt, svaret]) => (svaret === 'ja' ? [ratt] : []));

/** En skrivning som alltid rullas tillbaka. */
async function angra(arbete: (tx: Tx) => Promise<string>): Promise<string> {
  const klart = new Error('Rullas tillbaka.');
  let ut = '';
  await assert.rejects(skriver(v, async (tx) => { ut = await arbete(tx); throw klart; }), klart);
  return ut;
}

// Bolagsgränsen --------------------------------------------------------------------------------------------------

type Mal = { id: string; slug: string; kontoId: string };
type Dorrad = {
  /** Svaret för ett bolag som inte är aktörens. Det egna bolaget ger egen, så att raden visar att anropet annars går. */
  annat: string;
  egen: string;
  /** Går också i en läsande transaktion. */
  las?: true;
  gor(tx: Tx, aktor: BolagsAktor, mal: Mal): Promise<unknown>;
};
/** Bara typen kräver Scout. Funktionen prövar själv. */
const somScout = (aktor: BolagsAktor): ScoutAktor => aktor as unknown as ScoutAktor;
const val = ({ id: operatorId }: Mal): { operatorId: string; expectedRevision: number; requestId: string } =>
  ({ operatorId, expectedRevision: 1, requestId: BEGARAN });

/** Varje funktion som tar ett bolags id, dess adress eller ett läsbevis. En ny funktion i dörren får en rad här. */
const TAR_BOLAG: Readonly<Record<string, Dorrad>> = {
  andraBolag: { annat: NEKAD, egen: NEKAD, gor: (tx, aktor, mal) => andraBolag(tx, somScout(aktor), { ...val(mal), namn: 'Nytt namn' }) },
  sattBolagslage: { annat: NEKAD, egen: NEKAD, gor: (tx, aktor, mal) => sattBolagslage(tx, somScout(aktor), { ...val(mal), lage: 'suspended' }) },
  taBortBolag: { annat: NEKAD, egen: NEKAD, gor: (tx, aktor, mal) => borttagning.taBortBolag(tx, somScout(aktor), { ...val(mal), namn: 'Bolag B' }) },
  bjudIn: {
    annat: SAKNAS, egen: 'ja',
    gor: (tx, aktor, { id: operatorId }) => bjudIn(tx, aktor, { operatorId, epost: 'ny@bolag.example', roll: 'member', requestId: BEGARAN }),
  },
  bytMedlemsroll: { annat: SAKNAS, egen: NEKAD, gor: (tx, aktor, mal) => bytMedlemsroll(tx, aktor, { ...val(mal), kontoId: mal.kontoId, roll: 'admin' }) },
  sattMedlemslage: { annat: SAKNAS, egen: 'ja', gor: (tx, aktor, mal) => sattMedlemslage(tx, aktor, { ...val(mal), kontoId: mal.kontoId, lage: 'suspended' }) },
  lasTeam: { annat: SAKNAS, egen: 'ja', las: true, gor: (tx, aktor, { id }) => lasTeam(tx, aktor, id) },
  lasJournal: { annat: SAKNAS, egen: 'ja', las: true, gor: (tx, aktor, { id: operatorId }) => lasJournal(tx, aktor, { operatorId, urval: 'publiceringar' }) },
  kravBehorighet: { annat: SAKNAS, egen: 'ja', las: true, gor: (tx, aktor, { id }) => kravBehorighet(tx, aktor, id, 'spel.lasa') },
  bolagBakom: { annat: SAKNAS, egen: 'ja', las: true, gor: (tx, aktor, { slug }) => bolagBakom(tx, aktor, slug, 'spel.lasa') },
  kontonamn: {
    annat: SAKNAS, egen: 'ja', las: true,
    gor: async (tx, aktor, { id, kontoId }) => kontonamn(tx, await kravBehorighet(tx, aktor, id, 'team.lasa'), [kontoId]),
  },
};
const TAR_INGET_BOLAG: Readonly<Record<string, string>> = {
  BORTTAGNING_BEHALLER: 'En lista.',
  BolagsFel: 'Felklassen.',
  JOURNALHANDLINGAR: 'En lista.',
  hittaBolag: 'Tar ingen aktör. Namn, adress och läge är inte hemliga.',
  lasBolag: 'Som hittaBolag.',
  lasBolagDelat: 'Bara låset. Rätten prövas efteråt.',
  lasBolagEnsam: 'Som lasBolagDelat.',
  lasBolagen: 'Ger alla bolag och kräver Scout, se provet av omfånget alla.',
  minaBolag: 'Ger aktörens egna bolag, se provet längre ner.',
  provaSpelartilltrade: 'En ren regel. Läser inget och tar ingen aktör, se spelartilltrade.test.ts.',
  skapaBolag: 'Bolaget finns inte än. Kräver Scout.',
  skrivJournal: 'Skriver bara, efter prövningen, se journal.test.ts.',
  valjLosenord: 'Länken är beviset. Tar varken aktör eller bolag.',
};
const ANDRAS: Readonly<Record<string, Mal>> = {
  'bolag B': { id: B, slug: 'bolag-b', kontoId: ID.konton.bLasare },
  'ett avstängt': { id: C, slug: 'bolag-c', kontoId: ID.konton.bLasare },
  'ett borttaget': { id: BORTTAGET, slug: 'bolag-d', kontoId: ID.konton.bLasare },
  'ett okänt': { id: OKANT, slug: 'okant-bolag', kontoId: ID.konton.bLasare },
  'fel form': { id: 'inte-ett-id', slug: 'Fel Form', kontoId: ID.konton.bLasare },
};

test('varje funktion i dörren som tar ett bolag har en rad i tabellen', () => {
  const dorren = [...new Set([...Object.keys(huvud), ...Object.keys(borttagning), 'kontonamn'])].sort();
  assert.deepEqual([...Object.keys(TAR_BOLAG), ...Object.keys(TAR_INGET_BOLAG)].sort(), dorren);
});

// partner-session:221, partner-access-policy:31, partner-team-postgres: fel bolag
for (const [namn, rad] of Object.entries(TAR_BOLAG)) {
  test(`${namn}: ett annat bolag ger samma svar som ett okänt, och inget skrivs`, async () => {
    const fore = await avtryck(v);
    for (const [vilket, mal] of Object.entries(ANDRAS)) {
      for (const aktor of [aAdmin, aLasare]) {
        // Felet fångas i transaktionen, som sedan sparas. Något som skrevs före nejet hade alltså synts.
        const skrivet = await skriver(v, async (tx) => {
          if (rad.las) await lasBolagEnsam(tx, mal.id);
          return utfall(() => rad.gor(tx, aktor, mal));
        });
        assert.equal(skrivet, rad.annat, `${vilket}, i en skrivning`);
        if (rad.las) assert.equal(await laser(v, (tx) => utfall(() => rad.gor(tx, aktor, mal))), rad.annat, `${vilket}, i en läsning`);
      }
    }
    assert.deepEqual(await avtryck(v), fore);
    const eget: Mal = { id: A, slug: 'bolag-a', kontoId: ID.konton.aLasare };
    assert.equal(await angra(async (tx) => {
      if (rad.las) await lasBolagEnsam(tx, A);
      return utfall(() => rad.gor(tx, aAdmin, eget));
    }), rad.egen);
  });
}

// partner-access-policy:31
test('två bolag är stängda för varandra åt båda håll', async () => {
  const [aiA, biB] = [await farAllt(aAdmin, A), await farAllt(bAdmin, B)];
  assert.deepEqual(aiA, biB);
  assert.equal(jaTill(aiA).length, 16);
  assert.deepEqual(allaSvar(await farAllt(aAdmin, B)), [SAKNAS]);
  assert.deepEqual(allaSvar(await farAllt(bAdmin, A)), [SAKNAS]);
});

// partner-access-policy:55
test('medlemsraden räknas bara för just det kontot i just det bolaget, och en hemgjord aktör prövas aldrig', async () => {
  assert.equal(await far(aLasare, A, 'journal.lasa'), NEKAD);
  // aAdmin är läsare i bolag E. Rollen i det ena bolaget följer inte med till det andra.
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'member', 'active')", [EGET, aAdmin.kontoId]);
  assert.deepEqual([await far(aAdmin, A, 'journal.lasa'), await far(aAdmin, EGET, 'journal.lasa'), await far(aAdmin, EGET, 'team.lasa')], ['ja', NEKAD, 'ja']);
  await v.admin.query('DELETE FROM identity.operator_memberships WHERE operator_id = $1', [EGET]);
  for (const hemgjord of [{ ...aLasare, kontoId: aAdmin.kontoId }, { ...aAdmin }, { ...aAdmin, slag: 'scout', roll: 'admin', vy: 'chef' }]) {
    assert.equal(await far(hemgjord as Aktor, A, 'team.lasa'), LAGRING);
  }
});

// partner-access-policy:76, partner-admin-workspace:217
test('bara Scout och bolagets folk kommer in, och bara Scout får alla bolag', async () => {
  for (const [aktor, bolag] of [[spelare, A], [spelare, null], [aAdmin, null], [aLasare, null]] as const) {
    assert.deepEqual(allaSvar(await farAllt(aktor, bolag)), [NEKAD], `${aktor.namn}, ${bolag}`);
  }
  assert.equal(await far(aAdmin, undefined as unknown as null, 'team.lasa'), SAKNAS, 'ett id som saknas betyder aldrig alla');
  assert.equal(await laser(v, (tx) => utfall(() => bolagBakom(tx, spelare, 'bolag-a', 'spel.lasa'))), NEKAD);
  assert.equal(await laser(v, (tx) => utfall(() => bolagBakom(tx, spelare, 'okant-bolag', 'spel.lasa'))), NEKAD);
  await laser(v, async (tx) => {
    assert.deepEqual(kravLasbevis(tx, await kravBehorighet(tx, chef, null, 'rapport.lasa_alla'), ['rapport.lasa_alla']), { slag: 'alla' });
    assert.equal(await utfall(() => kravBehorighet(tx, chef, null, 'spel.publicera')), NEKAD);
    assert.equal(await utfall(() => kravBehorighet(tx, chef, null, 'hittepa.lasa' as 'team.lasa')), NEKAD);
    assert.equal(await utfall(() => kravBehorighet(tx, chef, A, 'hittepa.lasa' as 'team.lasa')), NEKAD);
    assert.equal(await utfall(() => lasBolagen(tx, somScout(aAdmin))), LAGRING, 'aktören är inte läst här än');
    await kravBehorighet(tx, aAdmin, A, 'bolag.lasa');
    assert.equal(await utfall(() => lasBolagen(tx, somScout(aAdmin))), NEKAD);
  });
});

test('beviset gäller bara bolaget, rätten och transaktionen som det gavs för', async () => {
  const givna: Lasbevis[] = [];
  await laser(v, async (tx) => {
    const bevis = await kravBehorighet(tx, aAdmin, A.toUpperCase(), 'team.lasa');
    const bakom = await bolagBakom(tx, aAdmin, 'bolag-a', 'team.lasa');
    assert.deepEqual([bakom.bolag.id, bakom.bolag.namn], [A, 'Bolag A']);
    for (const ett of [bevis, bakom.bevis]) {
      assert.deepEqual(kravLasbevis(tx, ett, ['team.lasa']), { slag: 'bolag', bolagId: A });
      assert.throws(() => kravLasbevis(tx, ett, RATTER.filter((ratt) => ratt !== 'team.lasa')), { kod: 'nekad' });
      givna.push(ett);
    }
  });
  await laser(v, async (tx) => {
    await kravBehorighet(tx, aAdmin, A, 'team.lasa');
    for (const ett of givna) assert.throws(() => kravLasbevis(tx, ett, ['team.lasa']), { kod: 'nekad' });
  });
});

// partner-session:221, partner-admin-workspace:157, partner-access-policy:55
test('en ändring av medlemskapet eller bolaget gäller vid nästa anrop, utan ny inloggning', async () => {
  const rutt = skyddad(v.app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
    const { bolag } = await bolagBakom(tx, aktor, delar.bolag!, 'team.bjud_in');
    return svar(200, { id: bolag.id });
  });
  const nasta = async (): Promise<[number, unknown]> => {
    const { status, kod } = await anropa(rutt, { huvuden: inloggad.huvuden, delar: { bolag: 'bolag-e' } });
    return [status, kod];
  };
  const medlem = (roll: string, status: string): Promise<unknown> => v.admin.query(
    `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, $3, $4)
     ON CONFLICT (operator_id, account_id) DO UPDATE SET role = $3, status = $4`, [EGET, aAdmin.kontoId, roll, status]);
  const bolaget = (status: string): Promise<unknown> => v.admin.query('UPDATE identity.operators SET status = $2 WHERE id = $1', [EGET, status]);
  const [ja, saknas, nekad] = [[200, undefined], [404, 'saknas'], [403, 'nekad']];

  assert.deepEqual(await nasta(), saknas, 'inte medlem');
  await medlem('admin', 'invited');
  assert.deepEqual(await nasta(), saknas, 'bara inbjuden');
  await medlem('admin', 'active');
  assert.deepEqual(await nasta(), ja);
  await medlem('member', 'active');
  assert.deepEqual(await nasta(), nekad, 'rollen är sänkt');
  await medlem('admin', 'suspended');
  assert.deepEqual(await nasta(), saknas, 'medlemskapet är avstängt');
  await medlem('admin', 'active');
  await bolaget('suspended');
  assert.deepEqual(await nasta(), saknas, 'bolaget är avstängt');
  await bolaget('active');
  assert.deepEqual(await nasta(), ja);
  await bolaget('removed');
  assert.deepEqual(await nasta(), saknas, 'bolaget är borttaget');
  assert.equal(await far(avstangd, A, 'team.lasa'), SAKNAS);
});

// partner-session:262
test('bolagets folk ser bara sina egna bolag', async () => {
  const mina = (aktor: BolagsAktor): Promise<string[]> => laser(v, async (tx) => {
    await utfall(() => kravBehorighet(tx, aktor, A, 'bolag.lasa'));
    return (await minaBolag(tx, aktor)).map(({ slug, roll }) => `${slug} ${roll}`);
  });
  assert.deepEqual(await mina(aAdmin), ['bolag-a admin']);
  assert.deepEqual(await mina(aLasare), ['bolag-a member']);
  assert.deepEqual(await mina(bAdmin), ['bolag-b admin']);
  assert.deepEqual(await mina(avstangd), []);
});

// partner-team-postgres: läsarens och administratörens rätt
test('läsaren ser teamet men inte journalen, och administratören ser båda', async () => {
  const [team, journal] = [
    (aktor: Aktor) => laser(v, (tx) => utfall(() => lasTeam(tx, aktor, A))),
    (aktor: Aktor) => laser(v, (tx) => utfall(() => lasJournal(tx, aktor, { operatorId: A, urval: 'allt' }))),
  ];
  assert.deepEqual([await team(aLasare), await journal(aLasare)], ['ja', NEKAD]);
  assert.deepEqual([await team(aAdmin), await journal(aAdmin)], ['ja', 'ja']);
  const fore = await avtryck(v);
  const andring = { operatorId: A, kontoId: ID.konton.avstangtMedlemskap, expectedRevision: 1, requestId: BEGARAN };
  assert.equal(await skriver(v, (tx) => utfall(() => sattMedlemslage(tx, aLasare, { ...andring, lage: 'active' }))), NEKAD);
  assert.deepEqual(await avtryck(v), fore);
});

// Scout ----------------------------------------------------------------------------------------------------------

// partner-admin-workspace:94
test('Scout ser alla bolag och kommer in i vart och ett utan att bli medlem', async () => {
  const fore = await avtryck(v);
  await laser(v, async (tx) => {
    await kravBehorighet(tx, chef, null, 'bolag.lasa');
    const bolagen = await lasBolagen(tx, chef);
    assert.deepEqual(bolagen.map(({ slug }) => slug).filter((slug) => slug !== 'bolag-e').slice(1), ['bolag-a', 'bolag-b', 'bolag-c']);
    assert.equal(bolagen[0]!.hus, true);
    for (const { id } of bolagen) assert.equal(await utfall(() => kravBehorighet(tx, chef, id, 'team.lasa')), 'ja', id);
  });
  assert.deepEqual(await avtryck(v), fore);
});

const I_AVSTANGT: Readonly<Record<'chef' | 'utvecklare', readonly string[]>> = {
  chef: [
    'oversikt.lasa', 'rapport.lasa', 'journal.lasa', 'publiceringar.lasa', 'team.lasa', 'bolag.lasa', 'bolag.andra', 'bolag.lage',
    'bolag.tabort', 'spel.lasa', 'spel.tabort', 'scen.lasa', 'konto.lasa', 'spelare.lasa', 'skobevis.lasa',
  ],
  utvecklare: ['publiceringar.lasa', 'bolag.lasa', 'spel.lasa', 'scen.lasa', 'innehall.lasa'],
};

// partner-admin-workspace:171
test('Scout i ett avstängt bolag får läsa, rätta, öppna och ta bort, och inget annat', async () => {
  for (const [aktor, facit] of [[chef, I_AVSTANGT.chef], [utvecklare, I_AVSTANGT.utvecklare]] as const) {
    const rader = await farAllt(aktor, C);
    assert.deepEqual([jaTill(rader), allaSvar(rader).sort()], [facit, [NEKAD, 'ja']], aktor.vy);
    for (const borta of [BORTTAGET, OKANT, 'x']) assert.deepEqual(allaSvar(await farAllt(aktor, borta)), [SAKNAS], borta);
  }
});

// I en egen värld: kontot byter roll, och den delade världen ska inte ändras.
test('en utvecklare får skriva innehåll men aldrig köpa, varken för ett bolag eller för alla', async (t) => {
  const egen = await varld(t);
  const svaren = async (): Promise<string[]> => {
    const { aktor } = await egen.aktor('scout', 'utvecklare');
    return laser(egen, async (tx) => {
      const ut: string[] = [(aktor as ScoutAktor).roll];
      for (const ratt of ['jobb.kopa', 'innehall.skriva'] as const) {
        for (const bolag of [A, null]) ut.push(await utfall(() => kravBehorighet(tx, aktor, bolag, ratt)));
      }
      return ut;
    });
  };
  assert.deepEqual(await svaren(), ['admin', 'ja', 'ja', 'ja', 'ja']);
  await egen.admin.query("UPDATE identity.accounts SET role = 'developer' WHERE id = $1", [ID.konton.scout]);
  assert.deepEqual(await svaren(), ['developer', NEKAD, NEKAD, 'ja', 'ja']);
});

// Låset ----------------------------------------------------------------------------------------------------------

test('en skrivning utan just det bolagets lås kastar, och det delade låset räcker', async () => {
  const provat = (forst: (tx: Tx) => Promise<unknown>, aktor: Aktor = aAdmin): Promise<string> => skriver(v, async (tx) => {
    await forst(tx);
    return utfall(() => kravBehorighet(tx, aktor, A, 'team.lasa'));
  });
  assert.equal(await provat(async () => {}), LAGRING);
  assert.equal(await provat(async () => {}, chef), LAGRING);
  assert.equal(await provat((tx) => lasBolagEnsam(tx, B)), LAGRING, 'ett annat bolags lås');
  assert.equal(await provat((tx) => lasBolagEnsam(tx, A)), 'ja');
  assert.equal(await provat((tx) => lasBolagDelat(tx, [B, A])), 'ja');
  // Låset i en annan transaktion är släppt och räknas inte.
  assert.equal(await provat(async () => {}), LAGRING);
  // Alla bolag är inget bolag att låsa.
  assert.equal(await skriver(v, (tx) => utfall(() => kravBehorighet(tx, chef, null, 'bolag.lasa'))), 'ja');
});

test('bolagBakom tar låset själv i en skrivande rutt och inget i en läsande', async () => {
  const sedda: unknown[] = [];
  const bygg = (slag: 'las' | 'skriv'): Rutt => skyddad(v.app, { slag, yta: 'operator' }, async ({ tx, aktor, delar, begaran }) => {
    const { bolag } = await bolagBakom(tx, aktor, delar.bolag!, 'team.lage');
    // Klass 1 är bolagens lås.
    const { rows } = await tx.query("SELECT mode FROM pg_locks WHERE locktype = 'advisory' AND classid = 1");
    sedda.push(rows);
    if (slag === 'skriv') {
      kravBolagslas(tx, bolag.id, true);
      // Funktionen efteråt tar samma lås igen utan att vänta.
      await sattMedlemslage(tx, aktor, { operatorId: bolag.id, kontoId: ID.konton.aLasare, expectedRevision: 1, lage: 'suspended', requestId: begaran });
      return svar(409, { kod: 'rullas_tillbaka' });
    }
    return svar(200, { id: bolag.id });
  });
  const u = { huvuden: inloggad.huvuden, delar: { bolag: 'bolag-a' } };
  assert.equal((await anropa(bygg('las'), u)).status, 200);
  assert.equal((await anropa(bygg('skriv'), { ...u, metod: 'POST' })).kod, 'rullas_tillbaka');
  assert.deepEqual(sedda, [[], [{ mode: 'ExclusiveLock' }]]);
  assert.equal((await anropa(bygg('skriv'), { ...u, metod: 'POST', delar: { bolag: 'bolag-b' } })).kod, 'saknas');
});
