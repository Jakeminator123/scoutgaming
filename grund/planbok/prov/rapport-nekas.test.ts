// Ingen läsning utan rätt bevis. Varje funktion i dörren ./rapport har en rad här, och en ny funktion utan rad fäller provet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Lasbevis, type Lasomfang, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import * as dorren from '@scout/grund-planbok/rapport';
import { ID, NU } from '@scout/prov-fixtur';
import { avraknad, lasbevis, rigga } from './hjalp.ts';

const { a1, a2, b1, b2 } = ID.spelare;
const PERIOD = { period: { fran: new Date(NU.getTime() - 86_400_000), till: NU } };
const I_PERIODEN = new Date(NU.getTime() - 3_600_000);

/** Bolag A och spelare A1 först, sedan bolag B och spelare B1. */
const OMFANG: Readonly<Record<Lasomfang['slag'], readonly Lasomfang[]>> = {
  spelare: [a1, b1].map((spelarId) => ({ slag: 'spelare', spelarId })),
  bolag: [ID.bolag.a, ID.bolag.b].map((bolagId) => ({ slag: 'bolag', bolagId })),
  alla: [{ slag: 'alla' }],
};

const RATTER = ['egna_pengar.lasa', 'rapport.lasa', 'rapport.lasa_alla', 'spelare.lasa', 'journal.lasa', ''];

/** ser är vad varje bevis i OMFANG får se. Ett omfång som inte står där nekas. */
type Rad = {
  ratt: string;
  ser: Partial<Record<Lasomfang['slag'], readonly unknown[]>>;
  las: (tx: Tx, bevis: Lasbevis) => Promise<unknown>;
};

// A1 har satsat 1 111 och B1 2 222 i var sitt bolags spel. Bolag A har en spelare mer än B.
const RADER: Readonly<Record<string, Rad>> = {
  spelarhistorik: {
    ratt: 'egna_pengar.lasa', ser: { spelare: [1_111, 2_222] },
    las: async (tx, bevis) => (await dorren.spelarhistorik(tx, bevis))?.insats,
  },
  spelarrundor: {
    ratt: 'egna_pengar.lasa', ser: { spelare: [[1_111], [2_222]] },
    las: async (tx, bevis) => (await dorren.spelarrundor(tx, bevis)).map((rad) => rad.insats),
  },
  spelarkonto: {
    ratt: 'egna_pengar.lasa', ser: { spelare: [a1, b1] },
    las: async (tx, bevis) => (await dorren.spelarkonto(tx, bevis))?.id,
  },
  bolagsrapport: {
    ratt: 'rapport.lasa', ser: { bolag: [[[ID.spel.oppet, 1_111]], [[ID.spel.bOppet, 2_222]]] },
    las: async (tx, bevis) => (await dorren.bolagsrapport(tx, bevis, PERIOD)).map((rad) => [rad.spelId, rad.insats]),
  },
  chefsrapport: {
    ratt: 'rapport.lasa_alla', ser: { alla: [[[ID.bolag.a, 1_111], [ID.bolag.b, 2_222]]] },
    las: async (tx, bevis) => (await dorren.chefsrapport(tx, bevis, PERIOD)).map((rad) => [rad.bolagId, rad.insats]),
  },
  aktivaSpelare: {
    ratt: 'rapport.lasa_alla', ser: { alla: [[{ valuta: 'EUR', aktiva: 1 }, { valuta: 'SEK', aktiva: 1 }]] },
    las: (tx, bevis) => dorren.aktivaSpelare(tx, bevis, PERIOD),
  },
  spelarlista: {
    ratt: 'spelare.lasa', ser: { bolag: [[a1], [b1]], alla: [[a1, b1]] },
    las: async (tx, bevis) => (await dorren.spelarlista(tx, bevis, { spelarIds: [a1, b1] })).rader.map((rad) => rad.id).sort(),
  },
  antalSpelare: {
    ratt: 'spelare.lasa', ser: { bolag: [3, 2], alla: [9] },
    las: (tx, bevis) => dorren.antalSpelare(tx, bevis),
  },
  pengajournal: {
    ratt: 'spelare.lasa', ser: { bolag: [[a1, a2], [b1, b2]], alla: [Object.values(ID.spelare).sort()] },
    las: async (tx, bevis) => (await dorren.pengajournal(tx, bevis)).rader.map((rad) => rad.spelarId).sort(),
  },
};

/** Samma pool, som också skriver upp varje sats. */
function avlyssnad(pool: Databaspool): { pool: Databaspool; satser: string[] } {
  const satser: string[] = [];
  return {
    satser,
    pool: {
      query: (sql, varden) => pool.query(sql, varden),
      end: () => pool.end(),
      async connect() {
        const klient = await pool.connect();
        return {
          release: (kasta) => klient.release(kasta),
          query(sql, varden) {
            satser.push(sql);
            return klient.query(sql, varden);
          },
        };
      },
    },
  };
}

const nekad = (fel: unknown): boolean => {
  assert.ok(fel instanceof SakertFel, String(fel));
  assert.deepEqual([fel.kod, fel.status], ['nekad', 403]);
  return true;
};

test('varje funktion i dörren har en rad här', () => {
  assert.deepEqual(Object.keys(RADER).sort(), Object.keys(dorren).sort());
  for (const [namn, { ser }] of Object.entries(RADER)) {
    assert.ok(Object.keys(ser).length > 0, namn);
    for (const [slag, svar] of Object.entries(ser)) assert.equal(svar.length, OMFANG[slag as Lasomfang['slag']].length, namn);
  }
});

for (const [namn, { ratt, ser, las }] of Object.entries(RADER)) {
  test(`${namn} nekar allt utom sitt eget bevis, och beviset avgör vad som syns`, async (t) => {
    const bas = await rigga(t);
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats: 1_111, ater: 0, vid: I_PERIODEN });
    await avraknad(bas.admin, { bord: ID.bord.bOppet, spelare: b1, insats: 2_222, ater: 0, vid: I_PERIODEN });
    await transaktion(bas.admin, async (tx) => {
      const { rows } = await tx.query<{ id: string }>("INSERT INTO identity.accounts (role, display_name) VALUES ('player', 'Spelare A3') RETURNING id");
      await tx.query("INSERT INTO play.players (id, operator_id, currency) VALUES ($1, $2, 'SEK')", [rows[0]!.id, ID.bolag.a]);
    });
    const { pool, satser } = avlyssnad(bas.som('webb'));
    const alla = Object.values(OMFANG).flat();

    // Ett riktigt bevis med rätt innehåll, ur en transaktion som är slut.
    const gamla = await transaktion(pool, async (tx) => alla.map((omfang) => lasbevis(tx, omfang, ratt)));
    satser.length = 0;
    await transaktion(pool, async (tx) => {
      const nekas = (bevis: unknown, varfor: string) => assert.rejects(las(tx, bevis as Lasbevis), nekad, varfor);
      for (const bevis of [undefined, null, {}, 'alla', { slag: 'alla' }]) await nekas(bevis, `utan bevis: ${JSON.stringify(bevis)}`);
      for (const bevis of gamla) await nekas(bevis, 'ur en annan transaktion');
      for (const omfang of alla) {
        for (const annan of RATTER.filter((en) => en !== ratt)) {
          await nekas(lasbevis(tx, omfang, annan), `fel rätt: ${annan} för ${omfang.slag}`);
        }
        if (!ser[omfang.slag]) await nekas(lasbevis(tx, omfang, ratt), `fel omfång: ${omfang.slag}`);
      }
    });
    assert.deepEqual([satser.length, satser.at(-1)], [2, 'COMMIT'], 'inget nej får komma efter en fråga');

    for (const [slag, svar] of Object.entries(ser)) {
      for (const [nr, omfang] of OMFANG[slag as Lasomfang['slag']].entries()) {
        const sett = await transaktion(pool, (tx) => las(tx, lasbevis(tx, omfang, ratt)), { lage: 'las' });
        assert.deepEqual(sett, svar[nr], `${slag} ${nr}`);
      }
    }
  });
}
