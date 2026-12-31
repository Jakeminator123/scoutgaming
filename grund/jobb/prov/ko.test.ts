// Kön sedd från dealerworkern, som rollen dealerworker i PGlite. Avbrott begärs som rollen studio. Lås prövas i ko-samtidigt.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { farRullasUt, hamta, klart, livstecken, vanta } from '../ko.ts';
import { lasJobb } from '../las.ts';
import type { Hamtat, Jobblage, Jobbtyp, Koplage, Utfall } from '../typer.ts';
import {
  ARBETARE, begarForbi, efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, medKod, nyttId, radenFor, SKAPARE,
} from './hjalp.ts';

const TYPER: readonly Jobbtyp[] = ['baka-rorelser', 'radera-person'];
const OMTAG: Utfall = { lage: 'misslyckat', kod: 'lagring', omtag: true };
const ANNAN = 'arbetare-2';
/** En typ som bara en nyare version av koden känner. */
const OKAND = 'ny-betald-typ';

type Varld = { admin: Databaspool; studio: Databaspool; worker: Databaspool };
async function varld(t: TestContext): Promise<Varld> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  return { admin: pool, studio: som('studio'), worker: som('dealerworker') };
}
const ta = (v: Varld, nu: Date = NU, arbetare = ARBETARE): Promise<Hamtat | null> => hamta(v.worker, { typer: TYPER, arbetare, nu });
async function taSakert(v: Varld, nu: Date = NU, arbetare = ARBETARE): Promise<Hamtat> {
  const hamtat = await ta(v, nu, arbetare);
  assert.ok(hamtat, 'inget jobb gick att hämta');
  return hamtat;
}
const avsluta = (v: Varld, hamtat: Hamtat, utfall: Utfall, nu: Date = NU): Promise<Jobblage> =>
  transaktion(v.worker, (tx) => klart(tx, hamtat, utfall, nu));

/** Läge, försök, kod, och sekunderna från NU till nästa försök och till slutet. */
async function laget(v: Varld, id: string): Promise<unknown[]> {
  const { status, attempts, last_error, available_at, finished_at } = await radenFor(v.admin, id);
  const fran = (tid: unknown): number | null => (tid === null ? null : ((tid as Date).getTime() - NU.getTime()) / 1000);
  return [status, attempts, last_error, fran(available_at), fran(finished_at)];
}

/** Ett pågående jobb av en typ som hamta inte tar. Beviset skrivs för hand ur raden. */
async function pagaende(v: Varld, nr: number, kind: string): Promise<Hamtat> {
  const id = await laggInJobb(v.admin, nr, { kind });
  await flyttaJobb(v.admin, id, 'running');
  return { id, typ: kind as Jobbtyp, payload: {}, mal: null, bestallningId: null, personId: null, skapadAv: SKAPARE, arbetare: ARBETARE, forsok: 1, hogstForsok: 3, startad: NU, tidsgransS: 60 };
}

/** Resultatets rad: en fil, skriven efter klart i samma transaktion. */
const medResultat = (v: Varld, hamtat: Hamtat, utfall: Utfall = { lage: 'klart' }): Promise<Jobblage> =>
  transaktion(v.worker, async (tx) => {
    const lage = await klart(tx, hamtat, utfall, NU);
    await tx.query("INSERT INTO studio.assets (kind, store, path, sha256, bytes, content_type) VALUES ('rorelser', 'blob', $1, $2, 1, 'application/json')",
      [`prov/${hamtat.id}`, 'ab'.repeat(32)]);
    return lage;
  });
const harResultat = async (v: Varld, id: string): Promise<boolean> =>
  (await v.admin.query('SELECT FROM studio.assets WHERE path = $1', [`prov/${id}`])).rows.length === 1;

// studio-job-queue-sql-checks.mjs: det äldsta jobbet av en känd typ
test('hamta tar det äldsta jobbet av de begärda typerna, när tiden är inne, och bara en gång', async (t) => {
  const v = await varld(t);
  const bestallning = await laggInBestallning(v.admin, 830);
  await laggInJobb(v.admin, 841, { available_at: efter(NU, 1) });
  await laggInJobb(v.admin, 842, { available_at: efter(NU, -5), order_id: bestallning, payload: '{"antal": 2}' });
  await laggInJobb(v.admin, 843, { available_at: efter(NU, -9), kind: 'filma-docka' });
  await laggInJobb(v.admin, 844, { available_at: efter(NU, -9), kind: OKAND });
  await laggInJobb(v.admin, 845);

  assert.deepEqual(await ta(v), {
    id: nyttId(842), typ: 'baka-rorelser', payload: { antal: 2 }, mal: 'mal-842', bestallningId: bestallning, personId: null, skapadAv: SKAPARE,
    arbetare: ARBETARE, forsok: 1, hogstForsok: 3, startad: NU, tidsgransS: 3600,
  });
  const rad = await radenFor(v.admin, nyttId(842));
  assert.deepEqual([rad.status, rad.attempts, rad.worker_id, rad.heartbeat_at], ['running', 1, ARBETARE, NU]);
  assert.equal((await ta(v, NU, ANNAN))?.id, nyttId(845));
  assert.equal(await ta(v), null, 'resten är för tidigt eller av en annan typ');
  assert.equal((await ta(v, efter(NU, 1)))?.id, nyttId(841), 'tiden gäller från och med available_at');
  for (const nr of [843, 844]) assert.equal((await radenFor(v.admin, nyttId(nr))).status, 'queued');
});

test('hamta nekar en okänd typ, en tom lista och en arbetare med fel form', async (t) => {
  const v = await varld(t);
  await laggInJobb(v.admin, 841, { kind: OKAND });
  const fel: readonly { typer?: readonly Jobbtyp[]; arbetare?: string }[] = [
    { typer: [] }, { typer: ['baka-rorelser', OKAND as Jobbtyp] }, { arbetare: '' }, { arbetare: 'två ord' },
  ];
  for (const val of fel) {
    await assert.rejects(hamta(v.worker, { typer: TYPER, arbetare: ARBETARE, nu: NU, ...val }), medKod('felformad'));
  }
  assert.equal((await radenFor(v.admin, nyttId(841))).status, 'queued');
});

// studio-job-queue-sql-checks.mjs och contract.test.mjs: livstecken och framsteg
test('livstecken svarar kvar, avbryt och forlorat, och skriver bara framsteg som går att godkänna', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841);
  const hamtat = await taSakert(v);
  const framsteg = { steg: 'bakar', tal: { klara: 2, alla: 7 } };
  const slag = (nu: Date, nytt: typeof framsteg | null = null) => livstecken(v.worker, hamtat, { framsteg: nytt, nu });
  const raden = async (): Promise<unknown[]> => {
    const rad = await radenFor(v.admin, id);
    return [rad.heartbeat_at, rad.progress];
  };

  assert.equal(await slag(efter(NU, 20), framsteg), 'kvar');
  assert.equal(await slag(efter(NU, 30)), 'kvar');
  assert.equal(await slag(efter(NU, 25)), 'kvar');
  assert.deepEqual(await raden(), [efter(NU, 30), framsteg], 'utan framsteg står det förra kvar, och tiden går aldrig bakåt');
  await assert.rejects(slag(efter(NU, 40), { steg: 'två ord', tal: { klara: 1, alla: 1 } }), medKod('felformad'));
  assert.deepEqual(await raden(), [efter(NU, 30), framsteg]);

  await begarForbi(v.studio, id);
  assert.equal(await slag(efter(NU, 50)), 'avbryt');
  assert.equal(await avsluta(v, hamtat, { lage: 'avbrutet' }), 'cancelled');
  assert.equal(await slag(efter(NU, 60)), 'forlorat');
  assert.deepEqual(await raden(), [efter(NU, 50), framsteg]);
});

// studio-job-queue-sql-checks.mjs: en arbetare vars jobb har tagits om
test('ett jobb utan livstecken tas om av en annan, och den sena arbetaren ändrar inget', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841);
  const gammalt = await taSakert(v);
  assert.equal(await livstecken(v.worker, gammalt, { framsteg: null, nu: efter(NU, 10) }), 'kvar');
  assert.equal(await ta(v, efter(NU, 310), ANNAN), null);
  assert.equal((await radenFor(v.admin, id)).status, 'running', 'leasen räknas från det senaste livstecknet och är inte slut än');
  assert.equal(await ta(v, efter(NU, 311), ANNAN), null, 'omtaget väntar 30 s');
  assert.deepEqual(await laget(v, id), ['queued', 1, 'forlorad', 341, null]);
  const nytt = await taSakert(v, efter(NU, 341), ANNAN);
  assert.deepEqual([nytt.id, nytt.forsok, nytt.arbetare], [id, 2, ANNAN]);

  const fore = await radenFor(v.admin, id);
  assert.equal(await livstecken(v.worker, gammalt, { framsteg: { steg: 'sen', tal: {} }, nu: efter(NU, 342) }), 'forlorat');
  await assert.rejects(vanta(v.worker, gammalt, efter(NU, 400)), medKod('forlorat'));
  for (const utfall of [{ lage: 'klart' }, { lage: 'avbrutet' }, OMTAG] as const) {
    await assert.rejects(avsluta(v, gammalt, utfall), medKod('forlorat'));
  }
  // Varje del av beviset för sig: arbetaren, försöket, starttiden och id:t.
  for (const fel of [{ arbetare: ARBETARE }, { forsok: 1 }, { startad: NU }, { id: nyttId(899) }]) {
    assert.equal(await livstecken(v.worker, { ...nytt, ...fel }, { framsteg: null, nu: efter(NU, 342) }), 'forlorat');
    await assert.rejects(vanta(v.worker, { ...nytt, ...fel }, NU), medKod('forlorat'));
    await assert.rejects(avsluta(v, { ...nytt, ...fel }, { lage: 'klart' }), medKod('forlorat'));
  }
  assert.deepEqual(await radenFor(v.admin, id), fore);
  assert.equal(await avsluta(v, nytt, { lage: 'klart' }, efter(NU, 350)), 'succeeded');
  assert.deepEqual(await laget(v, id), ['succeeded', 2, null, 341, 350], 'koden från det förra försöket är borta');
});

test('samma arbetare med ett gammalt hämtat jobb får forlorat efter vanta, också i samma millisekund', async (t) => {
  const v = await varld(t);
  await laggInJobb(v.admin, 841);
  const gammalt = await taSakert(v);
  await vanta(v.worker, gammalt, NU);
  await assert.rejects(vanta(v.worker, gammalt, NU), medKod('forlorat'), 'jobbet är köat');
  const nytt = await taSakert(v);
  assert.deepEqual([nytt.arbetare, nytt.forsok], [gammalt.arbetare, gammalt.forsok], 'bara starttiden skiljer');
  assert.equal(await livstecken(v.worker, gammalt, { framsteg: null, nu: NU }), 'forlorat');
  await assert.rejects(avsluta(v, gammalt, { lage: 'klart' }), medKod('forlorat'));
  assert.equal(await livstecken(v.worker, nytt, { framsteg: null, nu: NU }), 'kvar');
});

test('att vänta 25 gånger räknas inte som fel i ett jobb med 20 försök', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841, { kind: 'radera-person' });
  for (let varv = 0; varv < 25; varv += 1) {
    const hamtat = await taSakert(v, efter(NU, varv * 60));
    assert.deepEqual([hamtat.forsok, hamtat.hogstForsok], [1, 20]);
    await vanta(v.worker, hamtat, efter(NU, (varv + 1) * 60));
    assert.equal(await ta(v, efter(NU, varv * 60 + 59)), null, 'inte före tiden');
  }
  assert.deepEqual(await laget(v, id), ['queued', 0, null, 1500, null]);
});

// studio-job-queue-sql-checks.mjs: omtag medan försök finns kvar
test('omtag väntar 30 s, 60 s, 120 s och högst 15 min, och det sista försöket misslyckas', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841, { kind: 'radera-person' });
  const vantan: number[] = [];
  for (let nu = NU; ; ) {
    const hamtat = await taSakert(v, nu);
    if ((await avsluta(v, hamtat, OMTAG, nu)) !== 'queued') break;
    const tidigast = (await radenFor(v.admin, id)).available_at as Date;
    vantan.push((tidigast.getTime() - nu.getTime()) / 1000);
    nu = tidigast;
  }
  assert.deepEqual(vantan, [30, 60, 120, 240, 480, ...Array.from({ length: 14 }, () => 900)]);
  assert.deepEqual((await laget(v, id)).slice(0, 3), ['failed', 20, 'lagring']);

  const utan = await laggInJobb(v.admin, 842);
  assert.equal(await avsluta(v, await taSakert(v), { ...OMTAG, omtag: false }, efter(NU, 5)), 'failed');
  assert.deepEqual(await laget(v, utan), ['failed', 1, 'lagring', 0, 5]);

  const sista = await laggInJobb(v.admin, 843, { max_attempts: 1 });
  await taSakert(v);
  assert.equal(await ta(v, efter(NU, 301)), null);
  assert.deepEqual(await laget(v, sista), ['failed', 1, 'forlorad', 0, 301], 'ett uteblivet livstecken i sista försöket');
});

test('ett nytt försök börjar utan det förra försökets framsteg och felkod', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841);
  const forsta = await taSakert(v);
  await livstecken(v.worker, forsta, { framsteg: { steg: 'bakar', tal: { klara: 70, alla: 71 } }, nu: NU });
  assert.equal(await avsluta(v, forsta, OMTAG), 'queued');
  const synligt = async (): Promise<unknown[]> => {
    const [jobb] = await lasJobb(v.studio, { id });
    return [jobb!.lage, jobb!.forsok, jobb!.framsteg, jobb!.fel];
  };
  assert.deepEqual(await synligt(), ['queued', 1, { steg: 'bakar', tal: { klara: 70, alla: 71 } }, 'lagring'], 'medan det väntar syns varför');
  await taSakert(v, efter(NU, 30));
  assert.deepEqual(await synligt(), ['running', 2, null, null]);
});

test('klart nekar en felkod som inte finns i listan, och jobbet står kvar', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841);
  const hamtat = await taSakert(v);
  await assert.rejects(avsluta(v, hamtat, { lage: 'misslyckat', kod: 'fri text' as 'okant', omtag: false }), medKod('felformad'));
  assert.equal((await radenFor(v.admin, id)).status, 'running');
});

// studio-job-queue-sql-checks.mjs: avbrott före start och under gång
test('ett begärt avbrott är slutgiltigt: jobbet startas inte, köas inte och sparar inget', async (t) => {
  const v = await varld(t);
  const koat = await laggInJobb(v.admin, 841);
  await begarForbi(v.studio, koat);
  assert.equal(await ta(v, efter(NU, 1)), null);
  assert.deepEqual(await laget(v, koat), ['cancelled', 0, 'avbruten', 0, 1]);

  const nekat = await laggInJobb(v.admin, 842);
  const hamtat = await taSakert(v);
  await assert.rejects(avsluta(v, hamtat, { lage: 'avbrutet' }), medKod('felformad'), 'ingen har begärt avbrott');
  await begarForbi(v.studio, nekat);
  await assert.rejects(medResultat(v, hamtat), medKod('avbrutet'));
  assert.deepEqual([(await radenFor(v.admin, nekat)).status, await harResultat(v, nekat)], ['running', false]);
  assert.equal(await avsluta(v, hamtat, { lage: 'avbrutet' }, efter(NU, 2)), 'cancelled');
  assert.deepEqual(await laget(v, nekat), ['cancelled', 1, 'avbruten', 0, 2]);

  const omtaget = await laggInJobb(v.admin, 843);
  const andra = await taSakert(v);
  await begarForbi(v.studio, omtaget);
  assert.equal(await avsluta(v, andra, OMTAG), 'cancelled', 'ett fel efter begäran köar aldrig om');

  const tyst = await laggInJobb(v.admin, 844);
  await taSakert(v);
  await begarForbi(v.studio, tyst);
  assert.equal(await ta(v, efter(NU, 301)), null);
  assert.deepEqual(await laget(v, tyst), ['cancelled', 1, 'avbruten', 0, 301]);

  const vantar = await laggInJobb(v.admin, 845);
  const femte = await taSakert(v);
  await begarForbi(v.studio, vantar);
  await vanta(v.worker, femte, efter(NU, 900));
  assert.equal(await ta(v, efter(NU, 3)), null);
  assert.deepEqual((await laget(v, vantar)).slice(0, 3), ['cancelled', 0, 'avbruten'], 'nästa städning stänger det, utan att vänta på tiden');
});

test('klart och resultatets rad sparas tillsammans eller inte alls', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841);
  const hamtat = await taSakert(v);
  await assert.rejects(transaktion(v.worker, async (tx) => {
    await klart(tx, hamtat, { lage: 'klart' }, NU);
    throw new Error('resultatet gick inte att spara');
  }), /resultatet/);
  assert.equal((await radenFor(v.admin, id)).status, 'running');
  assert.equal(await medResultat(v, hamtat), 'succeeded');
  assert.equal(await harResultat(v, id), true);
  await assert.rejects(avsluta(v, hamtat, { lage: 'klart' }), medKod('forlorat'), 'klart går bara en gång');
});

test('kedjan: nästa jobb väntar på det förra, och hela kedjan stängs i ett varv när ett led inte lyckas', async (t) => {
  const v = await varld(t);
  const kedja = async (forsta: number, andrat = {}): Promise<string[]> => {
    const led: string[] = [];
    for (let nr = 0; nr < 4; nr += 1) {
      led.push(await laggInJobb(v.admin, forsta + nr, { available_at: efter(NU, -nr), after_job_id: led.at(-1) ?? null, ...(nr === 0 && andrat) }));
    }
    return led;
  };
  const lagen = async (led: readonly string[]): Promise<unknown[]> =>
    Promise.all(led.map(async (id) => (await laget(v, id)).slice(0, 3)));
  const STANGT = ['cancelled', 0, 'foregaende'];

  // Leden efter är äldre i kön, och hämtas ändå inte före det första.
  const ett = await kedja(841);
  const forsta = await taSakert(v);
  assert.equal(forsta.id, ett[0]);
  assert.equal(await ta(v), null, 'det förra pågår');
  await avsluta(v, forsta, { lage: 'klart' });
  const andra = await taSakert(v);
  assert.equal(andra.id, ett[1]);
  await avsluta(v, andra, OMTAG);
  assert.equal(await ta(v), null, 'ett led som köas om stänger ingenting');
  assert.deepEqual((await lagen(ett)).slice(2), [['queued', 0, null], ['queued', 0, null]]);
  await avsluta(v, await taSakert(v, efter(NU, 30)), { ...OMTAG, omtag: false });
  assert.equal(await ta(v), null);
  assert.deepEqual(await lagen(ett), [['succeeded', 1, null], ['failed', 2, 'lagring'], STANGT, STANGT]);

  // Samma varv stänger jobbet utan livstecken, det avbrutna och allt efter dem.
  const tva = await kedja(851, { max_attempts: 1 });
  await taSakert(v);
  const tre = await kedja(861);
  await begarForbi(v.studio, tre[0]!);
  assert.equal(await ta(v, efter(NU, 301)), null);
  assert.deepEqual(await lagen(tva), [['failed', 1, 'forlorad'], STANGT, STANGT, STANGT]);
  assert.deepEqual(await lagen(tre), [['cancelled', 0, 'avbruten'], STANGT, STANGT, STANGT]);
});

test('ett betalt jobb köas aldrig om: inte av vanta, inte av omtag och inte av ett uteblivet livstecken', async (t) => {
  const v = await varld(t);
  const medKop = async (nr: number, lage: Koplage): Promise<Hamtat> => {
    const hamtat = await pagaende(v, nr, 'baka-rorelser');
    await laggInKop(v.admin, nr + 40, hamtat.id, lage);
    return hamtat;
  };
  const fall = [
    ['köprad', await medKop(841, 'approved'), await medKop(842, 'approved')],
    ['avslutat köp', await medKop(843, 'failed'), await medKop(844, 'succeeded')],
    ['okänd typ', await pagaende(v, 845, OKAND), await pagaende(v, 846, OKAND)],
  ] as const;
  const fritt = await pagaende(v, 847, 'baka-rorelser');
  for (const [namn, omtag] of fall) {
    await assert.rejects(vanta(v.worker, omtag, NU), medKod('felformad'), namn);
    assert.equal((await radenFor(v.admin, omtag.id)).status, 'running', namn);
    assert.equal(await avsluta(v, omtag, OMTAG), 'failed', namn);
  }
  assert.equal(await ta(v, efter(NU, 301)), null);
  for (const [namn, , tyst] of fall) assert.deepEqual(await laget(v, tyst.id), ['failed', 1, 'forlorad', 0, 301], namn);
  assert.equal((await radenFor(v.admin, fritt.id)).status, 'queued', 'ett kostnadsfritt jobb i samma varv köas om');
});

test('efter ett sent avbrott säger livstecken och klart samma sak: är köpet skickat sparas resultatet, annars inte', async (t) => {
  const v = await varld(t);
  const lagen: readonly Koplage[] = ['approved', 'submitted', 'unknown', 'succeeded', 'failed'];
  for (const [nr, lage] of lagen.entries()) {
    const hamtat = await pagaende(v, 841 + nr, 'baka-rorelser');
    await laggInKop(v.admin, 881 + nr, hamtat.id, lage);
    await begarForbi(v.studio, hamtat.id);
    const skickat = lage !== 'approved';
    assert.equal(await livstecken(v.worker, hamtat, { framsteg: null, nu: NU }), skickat ? 'kvar' : 'avbryt', lage);
    if (skickat) {
      await assert.rejects(avsluta(v, hamtat, { lage: 'avbrutet' }), medKod('felformad'), lage);
      assert.equal(await medResultat(v, hamtat), 'succeeded', lage);
    } else {
      await assert.rejects(medResultat(v, hamtat), medKod('avbrutet'));
      assert.equal(await avsluta(v, hamtat, { lage: 'avbrutet' }), 'cancelled');
    }
    assert.equal(await harResultat(v, hamtat.id), skickat, lage);
  }
});

test('ett skickat köp som inte lyckas eller tystnar blir failed med sin kod, inte avbruten', async (t) => {
  const v = await varld(t);
  const medKop = async (nr: number, lage: Koplage): Promise<Hamtat> => {
    const hamtat = await pagaende(v, nr, 'baka-rorelser');
    await laggInKop(v.admin, nr + 40, hamtat.id, lage);
    await begarForbi(v.studio, hamtat.id);
    return hamtat;
  };
  const [nekat, tyst, godkant] = [await medKop(841, 'failed'), await medKop(842, 'submitted'), await medKop(843, 'approved')];
  assert.equal(await avsluta(v, nekat, OMTAG), 'failed');
  assert.deepEqual((await laget(v, nekat.id)).slice(0, 3), ['failed', 1, 'lagring']);
  assert.equal(await ta(v, efter(NU, 301)), null);
  assert.deepEqual((await laget(v, tyst.id)).slice(0, 3), ['failed', 1, 'forlorad']);
  assert.deepEqual((await laget(v, godkant.id)).slice(0, 3), ['cancelled', 1, 'avbruten']);
});

test('farRullasUt säger nej så länge ett betalt jobb är köat eller pågår', async (t) => {
  const v = await varld(t);
  const ja = { ja: true, skal: null };
  const svar = () => farRullasUt(v.worker);
  await laggInJobb(v.admin, 841);
  await pagaende(v, 842, 'radera-person');
  assert.deepEqual(await svar(), ja, 'kostnadsfria jobb körs om efter utrullningen');

  const medKop = await laggInJobb(v.admin, 843);
  await laggInKop(v.admin, 883, medKop);
  const okand = await laggInJobb(v.admin, 844, { kind: OKAND });
  for (const id of [medKop, okand]) {
    for (const lage of ['queued', 'running'] as const) {
      await flyttaJobb(v.admin, id, lage);
      const skal = lage === 'running'
        ? 'Ett betalt jobb pågår. Försök igen när det är klart.'
        : 'Ett betalt jobb väntar i kön. Försök igen när det är klart, eller avbryt det först.';
      assert.deepEqual(await svar(), { ja: false, skal }, `${id} ${lage}`);
    }
    await flyttaJobb(v.admin, id, 'succeeded');
    // Det andra jobbet är köat tills det är dess tur, så svaret blir ja först när båda är klara.
    assert.equal((await svar()).ja, id === okand);
  }
  assert.deepEqual(await svar(), ja);

  // En typ som arbetaren inte känner blir aldrig klar. Avbryts den stoppar den inte längre, men ett som pågår gör det ändå.
  const fast = await laggInJobb(v.admin, 845, { kind: OKAND });
  assert.equal((await svar()).ja, false);
  await begarForbi(v.studio, fast);
  assert.deepEqual(await svar(), ja);
  await begarForbi(v.studio, (await pagaende(v, 846, OKAND)).id);
  assert.equal((await svar()).ja, false);
});

test('städningen stänger köpet när jobbet är slut: ett godkänt skickades aldrig, och ett skickat utan nummer är oklart', async (t) => {
  const v = await varld(t);
  const kopen = async (): Promise<unknown[]> =>
    (await v.admin.query('SELECT state, provider_task_id, credits_charged, finished_at FROM studio.purchases ORDER BY id')).rows.map((rad) => Object.values(rad));
  const lagen: readonly [Koplage, string | null][] = [
    ['approved', null], ['submitted', null], ['submitted', 'uppgift-1'], ['unknown', null], ['unknown', 'uppgift-2'], ['succeeded', 'uppgift-3'], ['failed', null],
  ];
  const slut = efter(NU, 5);
  const OROTT = [null, null];
  const efterat = [
    ['failed', null, 0, slut], ['unknown', null, ...OROTT], ['submitted', 'uppgift-1', ...OROTT], ['unknown', null, ...OROTT], ['unknown', 'uppgift-2', ...OROTT],
    ['succeeded', 'uppgift-3', 30, NU], ['failed', null, null, NU],
  ];
  const jobben: string[] = [];
  for (const [nr, [lage, uppgift]] of lagen.entries()) {
    const { id } = await pagaende(v, 841 + nr, 'baka-rorelser');
    await laggInKop(v.admin, 881 + nr, id, lage, { provider_task_id: uppgift });
    jobben.push(id);
  }
  const fore = await kopen();
  assert.equal(await ta(v, slut), null);
  assert.deepEqual(await kopen(), fore, 'medan jobbet pågår rörs inget');
  for (const id of jobben) await flyttaJobb(v.admin, id, 'failed');
  assert.equal(await ta(v, slut), null);
  assert.deepEqual(await kopen(), efterat);
  await ta(v, efter(NU, 60));
  assert.deepEqual(await kopen(), efterat, 'en gång till ändrar inget');

  // Avbryts jobbet i kön, eller tappas det, stängs köpet i samma varv.
  const avbrutet = await laggInJobb(v.admin, 851);
  await laggInKop(v.admin, 891, avbrutet);
  await begarForbi(v.studio, avbrutet);
  await laggInKop(v.admin, 892, (await pagaende(v, 852, 'baka-rorelser')).id, 'submitted');
  assert.equal(await ta(v, efter(NU, 301)), null);
  assert.deepEqual((await kopen()).slice(-2), [['failed', null, 0, efter(NU, 301)], ['unknown', null, ...OROTT]]);
});

test('farRullasUt säger nej från det att köpet är godkänt tills jobbet är slut, och ja också när köpet är oklart', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 841);
  assert.equal((await farRullasUt(v.worker)).ja, true, 'utan köp är jobbet kostnadsfritt');
  await laggInKop(v.admin, 881, id, 'approved');
  assert.equal((await farRullasUt(v.worker)).ja, false);
  const hamtat = await taSakert(v);
  for (const lage of ['approved', 'submitted', 'unknown']) {
    await v.admin.query('UPDATE studio.purchases SET state = $1', [lage]);
    assert.equal((await farRullasUt(v.worker)).ja, false, lage);
  }
  await avsluta(v, hamtat, { lage: 'misslyckat', kod: 'leverantor', omtag: false });
  assert.deepEqual(await farRullasUt(v.worker), { ja: true, skal: null });
});
