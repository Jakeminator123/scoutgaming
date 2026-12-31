// Allt utanför verktyget är påhittat: inget prov når nätet, Git eller en databas.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { inspect } from 'node:util';
import {
  FRAGA_VAR_MS, TALDA_FEL, UtrullningsFel, VANTA_HOGST_MS, VERSIONSFORSOK,
  felrad, rullaUt, skapaDatabasfraga, skapaGit, skapaKor, tolkaKommando,
} from './utrullning.ts';
import type { Miljo, Omvarld, Utfall } from './utrullning.ts';

const COMMIT = 'a'.repeat(40);
const ANNAN = 'b'.repeat(40);
const NYCKEL = 'prov-nyckel-'.repeat(2);
const TJANST = 'srv-' + 'a'.repeat(20);
const ARBETSYTA = 'tea-' + 'b'.repeat(20);
const VARD = 'motor.example.test';
const ADRESS = `https://${VARD}`;
const DATABASVARD = 'databas.example.test';
const DATABASNAMN = 'provbasen';
const NY = 'dep-' + 'c'.repeat(20);
const GAMMAL = 'dep-' + 'd'.repeat(20);
// Uppgifter i en adress, delade så att de inte liknar en riktig inloggning.
const UPPGIFTER = ['namn', 'ord'].join(':') + '@';
const KROPP = 'KROPPEN_FAR_INTE_SYNAS';
const POST = `https://api.render.com/v1/services/${TJANST}`;
const MILJO: Miljo = {
  RENDER_API_KEY: NYCKEL, RENDER_ARBETSYTA_ID: ARBETSYTA, RENDER_SPELSERVER_ID: TJANST, SPELSERVER_ADRESS: ADRESS,
  SPELSERVER_DATABAS_VARD: DATABASVARD, SPELSERVER_DATABAS_NAMN: DATABASNAMN,
};
const RATT = ['--tjanst', 'spelserver', '--commit', COMMIT, '--produktion'];

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const utrullning = (status: string, commit = COMMIT, id = NY) => ({ id, status, commit: { id: commit, message: KROPP } });

type Val = {
  miljo?: Miljo; tjanst?: object; fore?: object[]; skapad?: () => Response; statusar?: string[]; fragefel?: (number | 'nat')[];
  versioner?: string[]; halsa?: number; klar?: unknown[]; paMain?: boolean; hamtningFaller?: boolean; sammaFiler?: boolean; databasenKlar?: boolean;
  repo?: string; lista?: () => Response;
  /** Så många gånger listan saknar den nya utrullningen efter att den skapats. */
  synsSent?: number;
};

/** En påhittad omvärld: Render, spelserverns två vägar, Git, databasen och en klocka. */
function varld(val: Val = {}) {
  const anrop: { metod: string; adress: string; kropp: unknown; nyckel: string | null }[] = [];
  const steg: string[] = [];
  const logg: string[] = [];
  const statusar = val.statusar ?? ['build_in_progress', 'live'];
  const versioner = val.versioner ?? [COMMIT];
  const fore = val.fore ?? [utrullning('live', ANNAN, GAMMAL)];
  let [klocka, fragor, lasta, versionsfragor, halsofragor, skrivet] = [0, 0, 0, 0, 0, false];
  let synsSent = val.synsSent ?? 0;
  const nasta = <T>(rad: T[], i: number): T => rad[Math.min(i, rad.length - 1)]!;

  const hamta: typeof fetch = async (mal, installning) => {
    const adress = String(mal);
    const metod = installning?.method ?? 'GET';
    const kropp = typeof installning?.body === 'string' ? JSON.parse(installning.body) : undefined;
    anrop.push({ metod, adress, kropp, nyckel: new Headers(installning?.headers).get('authorization') });
    steg.push(`${metod} ${adress.replace(POST, 'render').replace(ADRESS, 'spelservern')}`);
    assert.equal(installning?.redirect, 'error');
    assert.ok(installning.signal);
    if (metod === 'POST' && adress === `${POST}/deploys`) {
      skrivet = true;
      return val.skapad ? val.skapad() : json(utrullning('created'), 201);
    }
    assert.equal(metod, 'GET');
    if (adress === POST) {
      return json({
        id: TJANST, name: 'spelserver', type: 'web_service', ownerId: ARBETSYTA, repo: 'https://github.com/exempel/repo', branch: 'main',
        suspended: 'not_suspended', autoDeploy: 'no', autoDeployTrigger: 'off', envVars: KROPP, ...val.tjanst,
      });
    }
    if (adress === `${POST}/deploys?limit=20`) {
      return val.lista?.() ?? json([...(skrivet && synsSent-- <= 0 ? [utrullning('created')] : []), ...fore].map((deploy) => ({ cursor: KROPP, deploy })));
    }
    if (adress === `${POST}/deploys/${NY}`) {
      const fel = val.fragefel?.[fragor++];
      if (fel === 'nat') throw new TypeError(`${KROPP} ${NYCKEL} ${adress}`);
      return fel ? new Response(KROPP, { status: fel }) : json(utrullning(nasta(statusar, lasta++)));
    }
    if (adress === `${ADRESS}/version`) return json({ schemaVersion: 1, commitSha: nasta(versioner, versionsfragor++) });
    if (adress === `${ADRESS}/halsa`) {
      const klar = nasta(val.klar ?? [true], halsofragor++);
      // 'olasligt' är ett svar som inte är JSON. Kroppen bär alltid något som aldrig får synas.
      return klar === 'olasligt' ? new Response(KROPP, { status: val.halsa ?? 200 }) : json({ lever: true, klar, commit: KROPP }, val.halsa ?? 200);
    }
    return assert.fail(`Oväntat anrop: ${metod} ${adress}`);
  };
  const omvarld: Omvarld = {
    miljo: val.miljo ?? MILJO,
    hamta,
    git: {
      async hamtaMain() {
        steg.push('hämta main');
        if (val.hamtningFaller) throw new UtrullningsFel('git_foll', 1, 'Git kunde inte hämta main.');
      },
      async liggerPaMain(commit) {
        steg.push(`ligger ${commit} på main`);
        return val.paMain ?? true;
      },
      repoadress: async () => val.repo ?? 'git@github.com:exempel/repo.git',
      async sammaDatabasfiler(commit) {
        steg.push(`databasfiler ${commit}`);
        return val.sammaFiler ?? true;
      },
    },
    async databasenKlar({ vard, databas }) {
      steg.push(`databasen ${databas} på ${vard}`);
      return val.databasenKlar ?? true;
    },
    async vantaMs(ms) {
      klocka += ms;
    },
    nu: () => klocka,
    logga: (rad) => void logg.push(rad),
  };
  return {
    anrop, steg, logg, omvarld,
    skrivande: () => anrop.filter(({ metod }) => metod !== 'GET'),
    till: (adress: string) => anrop.filter((ett) => ett.adress === adress).length,
    kor: (...flaggor: string[]) => rullaUt([...RATT, ...flaggor], omvarld),
  };
}

const nekas = (utfall: Promise<unknown>, kod: string, slutkod: 1 | 2, text = /./) =>
  assert.rejects(utfall, (fel) => {
    assert.ok(fel instanceof UtrullningsFel, inspect(fel));
    assert.deepEqual([fel.kod, fel.slutkod], [kod, slutkod]);
    assert.match(fel.message, text);
    return true;
  });

// De 16 fallen ur den gamla provfilen, i samma ordning ------------------------------------------------------------

test('miljön pekar ut tjänsten, arbetsytan och adressen, och trasiga värden nekas', async () => {
  const andra = { RENDER_ARBETSYTA_ID: 'tea-' + 'e'.repeat(20), RENDER_SPELSERVER_ID: 'srv-' + 'f'.repeat(20) };
  const annanTjanst = varld({ miljo: { ...MILJO, RENDER_SPELSERVER_ID: andra.RENDER_SPELSERVER_ID } });
  await nekas(annanTjanst.kor(), 'render_nas_inte', 1);
  assert.equal(annanTjanst.anrop[0]?.adress, `https://api.render.com/v1/services/${andra.RENDER_SPELSERVER_ID}`);
  await nekas(varld({ miljo: { ...MILJO, RENDER_ARBETSYTA_ID: andra.RENDER_ARBETSYTA_ID } }).kor(), 'fel_tjanst', 2, /arbetsyta/);
  for (const trasig of [
    { RENDER_SPELSERVER_ID: 'srv-kort' }, { RENDER_SPELSERVER_ID: `${TJANST}/deploys` }, { RENDER_ARBETSYTA_ID: TJANST },
    { SPELSERVER_ADRESS: `http://${VARD}` }, { SPELSERVER_ADRESS: `${ADRESS}/` }, { SPELSERVER_ADRESS: `https://${UPPGIFTER}${VARD}` },
    { SPELSERVER_ADRESS: 'https://localhost' }, { SPELSERVER_ADRESS: 'https://127.0.0.1' }, { SPELSERVER_ADRESS: 'https://[::1]' },
    { SPELSERVER_ADRESS: VARD }, { SPELSERVER_DATABAS_VARD: `${DATABASVARD}:5432` }, { SPELSERVER_DATABAS_VARD: '--kor' },
    { SPELSERVER_DATABAS_VARD: `postgresql://${UPPGIFTER}${DATABASVARD}` }, { SPELSERVER_DATABAS_NAMN: '--kor' },
  ]) {
    await nekas(varld({ miljo: { ...MILJO, ...trasig } }).kor(), 'variabel_ogiltig', 2);
  }
});

test('argumenten kräver tjänst och hel commit, och okända flaggor nekas', () => {
  assert.deepEqual(tolkaKommando([...RATT, '--vanta', '--prova']), { commit: COMMIT, vanta: true, prova: true, rensaCache: false });
  assert.deepEqual(tolkaKommando([...RATT, '--rensa-cache']), { commit: COMMIT, vanta: false, prova: false, rensaCache: true });
  for (const [argument, kod] of [
    [[], 'okand_tjanst'],
    [['--commit', COMMIT, '--produktion'], 'okand_tjanst'],
    [['--tjanst', 'spelserver', '--produktion'], 'ogiltig_commit'],
    [['--tjanst', 'spelserver', '--commit', 'abc123', '--produktion'], 'ogiltig_commit'],
    [['--tjanst', 'spelserver', '--commit', COMMIT.toUpperCase(), '--produktion'], 'ogiltig_commit'],
    [['--tjanst', 'spelserver', '--commit', `${COMMIT}\n`, '--produktion'], 'ogiltig_commit'],
    [[...RATT, '--tvinga'], 'ogiltiga_argument'],
    [[...RATT, 'extra'], 'ogiltiga_argument'],
  ] as const) {
    assert.throws(() => tolkaKommando(argument), { kod, slutkod: 2 }, argument.join(' '));
  }
});

test('--produktion krävs och bara spelserver går att rulla ut, före Git och Render', async () => {
  const { omvarld, steg } = varld();
  await nekas(rullaUt(RATT.slice(0, -1), omvarld), 'produktion_saknas', 2);
  await nekas(rullaUt([...RATT.slice(0, -1), '--prova'], omvarld), 'produktion_saknas', 2);
  for (const tjanst of ['dealerworker', 'preview', TJANST, '']) {
    await nekas(rullaUt(['--tjanst', tjanst, '--commit', COMMIT, '--produktion'], omvarld), 'okand_tjanst', 2);
  }
  assert.deepEqual(steg, []);
});

test('en commit som inte ligger på nyss hämtade main nekas före Render, och en hämtning som faller är ett fel', async () => {
  const utanfor = varld({ paMain: false });
  await nekas(utanfor.kor(), 'inte_pa_main', 2);
  assert.deepEqual(utanfor.steg, ['hämta main', `ligger ${COMMIT} på main`]);
  const utanNat = varld({ hamtningFaller: true });
  await nekas(utanNat.kor(), 'git_foll', 1);
  assert.deepEqual(utanNat.steg, ['hämta main']);
});

test('--prova läser allt, skriver inget och säger vad som skulle hända', async () => {
  const prov = varld();
  assert.deepEqual(await prov.kor('--prova', '--vanta', '--rensa-cache'), { resultat: 'prova', commit: COMMIT, utrullning: null });
  assert.deepEqual(prov.steg, [
    'hämta main', `ligger ${COMMIT} på main`, 'GET render', 'GET render/deploys?limit=20', `databasfiler ${COMMIT}`,
    `databasen ${DATABASNAMN} på ${DATABASVARD}`,
  ]);
  assert.match(prov.logg.at(-1)!, new RegExp(`skulle rulla ut commit ${COMMIT} med rensad cache`));
});

test('en tjänst hos Render som inte stämmer eller är pausad stoppar utrullningen', async () => {
  for (const [tjanst, kod, text] of [
    [{ id: 'srv-' + 'x'.repeat(20) }, 'fel_tjanst', /: id\./],
    // En annan tjänst i samma arbetsyta, repo och gren, när id:t i miljön pekar fel.
    [{ name: 'dealerworker' }, 'fel_tjanst', /: namn\./],
    [{ name: undefined }, 'fel_tjanst', /: namn\./],
    [{ type: 'background_worker' }, 'fel_tjanst', /: typ\./],
    [{ ownerId: 'tea-' + 'x'.repeat(20) }, 'fel_tjanst', /: arbetsyta\./],
    [{ repo: 'https://github.com/annan/repo' }, 'fel_tjanst', /: repo\./],
    [{ repo: null }, 'fel_tjanst', /: repo\./],
    [{ branch: 'preview' }, 'fel_tjanst', /: gren\./],
    [{ suspended: 'suspended' }, 'tjansten_pausad', /pausad/],
    [{ suspended: undefined }, 'tjansten_pausad', /pausad/],
  ] as const) {
    const prov = varld({ tjanst });
    await nekas(prov.kor(), kod, 2, text);
    assert.deepEqual(prov.skrivande(), []);
  }
  // En okänd adress på båda sidor är inte samma repo.
  await nekas(varld({ repo: 'C:/kopia', tjanst: { repo: 'C:/kopia' } }).kor(), 'fel_tjanst', 2, /: repo\./);
});

test('en pågående utrullning av samma commit stoppar en till, och samma repo känns igen i alla former', async () => {
  for (const status of ['created', 'queued', 'build_in_progress', 'update_in_progress']) {
    const prov = varld({ fore: [utrullning('live', ANNAN, GAMMAL), utrullning(status)] });
    await nekas(prov.kor('--prova'), 'pagar_redan', 2);
    assert.deepEqual(prov.skrivande(), []);
  }
  const olaslig = varld({ lista: () => json({}) });
  await nekas(olaslig.kor(), 'render_svar_olasligt', 1);
  assert.deepEqual(olaslig.skrivande(), []);
  for (const status of ['live', 'build_failed', 'canceled']) {
    assert.equal((await varld({ fore: [utrullning(status, COMMIT, GAMMAL)] }).kor()).resultat, 'skapad');
  }
  for (const repo of ['https://github.com/Exempel/Repo.git', `https://${UPPGIFTER}github.com/exempel/repo`, 'ssh://git@github.com/exempel/repo.git']) {
    assert.equal((await varld({ repo, tjanst: { repo: 'https://github.com/Exempel/repo.git' } }).kor()).resultat, 'skapad');
  }
});

test('--vanta låser commiten, frågar var 30:e sekund tills den lever och prövar sedan version och hälsa', async () => {
  const prov = varld({ statusar: ['build_in_progress', 'update_in_progress', 'live'], versioner: [ANNAN, COMMIT.toUpperCase()] });
  assert.deepEqual(await prov.kor('--vanta'), { resultat: 'lever', commit: COMMIT, utrullning: NY });
  assert.deepEqual(prov.skrivande(), [
    { metod: 'POST', adress: `${POST}/deploys`, kropp: { commitId: COMMIT, clearCache: 'do_not_clear' }, nyckel: `Bearer ${NYCKEL}` },
  ]);
  assert.equal(prov.till(`${POST}/deploys/${NY}`), 3);
  assert.equal(prov.omvarld.nu(), 4 * FRAGA_VAR_MS);
  // Renders nyckel går aldrig till spelservern.
  assert.deepEqual(prov.anrop.slice(-4).map(({ adress, nyckel }) => [adress, nyckel]), [
    [`${ADRESS}/version`, null], [`${ADRESS}/halsa`, null], [`${ADRESS}/version`, null], [`${ADRESS}/halsa`, null],
  ]);
});

test('cachen rensas bara med --rensa-cache, och utan --vanta slutar verktyget när utrullningen är skapad', async () => {
  const prov = varld();
  assert.deepEqual(await prov.kor('--rensa-cache'), { resultat: 'skapad', commit: COMMIT, utrullning: NY });
  assert.deepEqual(prov.skrivande().map(({ kropp }) => kropp), [{ commitId: COMMIT, clearCache: 'clear' }]);
  assert.equal(prov.steg.at(-1), 'POST render/deploys');
});

test('en utrullning som faller, gäller fel commit eller tar över 25 minuter är ett fel', async () => {
  for (const status of ['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated']) {
    await nekas(varld({ statusar: ['build_in_progress', status] }).kor('--vanta'), 'utrullningen_foll', 1, new RegExp(status));
  }
  const fel = varld({ skapad: () => json(utrullning('created', ANNAN), 201) });
  await nekas(fel.kor(), 'fel_commit', 1);
  assert.equal(fel.skrivande().length, 1);
  const seg = varld({ statusar: ['build_in_progress'] });
  await nekas(seg.kor('--vanta'), 'tog_for_lang_tid', 1, /build_in_progress/);
  assert.equal(seg.omvarld.nu(), 25 * 60_000);
  assert.equal(seg.till(`${POST}/deploys/${NY}`), VANTA_HOGST_MS / FRAGA_VAR_MS);
});

test('tre tillfälliga fel i rad tåls, fler gör det inte, och ett uteblivet svar skickas aldrig om', async () => {
  const blinkar = varld({ fragefel: [502, 'nat', 429, 0, 503, 503, 503], statusar: ['build_in_progress', 'live'] });
  assert.equal((await blinkar.kor('--vanta')).resultat, 'lever');
  const nere = varld({ fragefel: Array<number>(TALDA_FEL + 1).fill(503) });
  await nekas(nere.kor('--vanta'), 'render_tillfalligt_fel', 1, /503/);
  assert.equal(nere.till(`${POST}/deploys/${NY}`), 4);
  await nekas(varld({ fragefel: [401] }).kor('--vanta'), 'render_svarade_fel', 1, /401/);
  // Svaret kan ha försvunnit efter att utrullningen skapades: på vägen, i en mellanserver eller mitt i kroppen.
  const utanSvar = () => {
    throw new TypeError('fetch failed');
  };
  for (const skapad of [utanSvar, () => new Response(KROPP, { status: 502 }), () => new Response(KROPP, { status: 201 })]) {
    const borta = varld({ skapad });
    await nekas(borta.kor('--vanta'), 'utrullning_obekraftad', 1, /kan vara skapad/);
    assert.equal(borta.skrivande().length, 1);
    assert.equal(borta.steg.at(-1), 'POST render/deploys');
  }
});

test('att Render säger live räcker inte när versionen är fel eller hälsan inte är 200', async () => {
  for (const val of [{ versioner: [ANNAN] }, { versioner: [KROPP] }, { halsa: 503 }]) {
    const prov = varld(val);
    await nekas(prov.kor('--vanta'), 'svarar_inte_ratt', 1);
    assert.equal(prov.till(`${ADRESS}/version`), VERSIONSFORSOK);
    assert.equal(prov.till(`${ADRESS}/halsa`), 10);
  }
});

test('hälsan 200 räcker inte: utrullningen väntar tills spelservern säger klar, och ger upp om den aldrig gör det', async () => {
  // Bordens klocka kan stå stilla fast processen lever. Då är hälsan 200 med klar false, och inga kommandon tas emot.
  const sent = varld({ klar: [false, false, true] });
  assert.deepEqual(await sent.kor('--vanta'), { resultat: 'lever', commit: COMMIT, utrullning: NY });
  assert.equal(sent.till(`${ADRESS}/halsa`), 3);
  for (const klar of [[false], ['true'], [1], [null], ['olasligt']]) {
    const prov = varld({ klar });
    await nekas(prov.kor('--vanta'), 'svarar_inte_ratt', 1, /Hälsa: 200\. Klar: nej\./);
    assert.equal(prov.till(`${ADRESS}/halsa`), VERSIONSFORSOK);
  }
});

test('en utrullning i kö (202) är den nya av samma commit, inte den gamla', async () => {
  const prov = varld({ skapad: () => new Response(null, { status: 202 }), fore: [utrullning('live', COMMIT, GAMMAL)], synsSent: 1 });
  assert.deepEqual(await prov.kor('--vanta'), { resultat: 'lever', commit: COMMIT, utrullning: NY });
  assert.equal(prov.till(`${POST}/deploys?limit=20`), 3);
  assert.equal(prov.till(`${POST}/deploys/${GAMMAL}`), 0);
  const utanVantan = varld({ skapad: () => new Response(null, { status: 202 }) });
  assert.deepEqual(await utanVantan.kor(), { resultat: 'skapad', commit: COMMIT, utrullning: null });
});

test('Renders svarskropp läses aldrig vid fel, och felet bär bara statusen', async () => {
  for (const status of [400, 429, 500]) {
    const lacker = json({ message: KROPP, key: NYCKEL }, status);
    const fel = await varld({ skapad: () => lacker }).kor().then(() => assert.fail('Skulle ha nekats.'), (ett: unknown) => ett);
    assert.equal((fel as UtrullningsFel).slutkod, 1);
    assert.equal(lacker.bodyUsed, false);
    assert.doesNotMatch(inspect(fel), new RegExp(`${KROPP}|${NYCKEL}`));
  }
  await nekas(varld({ skapad: () => new Response(KROPP, { status: 400 }) }).kor(), 'render_svarade_fel', 1, /400/);
});

test('nyckeln läses ur miljön, och en som saknas eller har fel form nekas', async () => {
  const prov = varld();
  await prov.kor('--prova');
  assert.deepEqual(prov.anrop.map(({ nyckel }) => nyckel), [`Bearer ${NYCKEL}`, `Bearer ${NYCKEL}`]);
  for (const [nyckel, kod] of [
    [undefined, 'variabel_saknas'], ['', 'variabel_saknas'], ['har blanksteg i sig', 'variabel_ogiltig'], [`${NYCKEL}\n`, 'variabel_ogiltig'],
    ['kort', 'variabel_ogiltig'],
  ] as const) {
    await nekas(varld({ miljo: { ...MILJO, RENDER_API_KEY: nyckel } }).kor(), kod, 2, /RENDER_API_KEY/);
  }
});

test('kommandot slutar med 2 och en kod, utan att nå Git, för en okänd tjänst och för en tom miljö', () => {
  const kor = (argument: string[]) =>
    spawnSync(process.execPath, [join(import.meta.dirname, 'utrullning.ts'), ...argument], {
      encoding: 'utf8', windowsHide: true, timeout: 15_000, env: { PATH: '' },
    });
  for (const [argument, text] of [
    [['--tjanst', 'dealerworker', '--commit', COMMIT, '--produktion'], /nekad \(okand_tjanst\)/],
    [RATT, /nekad \(variabel_saknas\): Miljövariabeln RENDER_API_KEY saknas/],
  ] as const) {
    const { status, stdout, stderr } = kor([...argument]);
    assert.deepEqual([status, stdout], [2, ''], stderr);
    assert.match(stderr, text);
  }
});

// Nya ------------------------------------------------------------------------------------------------------------

test('är databasen inte klar, eller filerna andra än commitens, görs inget skrivande anrop', async () => {
  for (const flagga of [[], ['--prova']]) {
    const andraFiler = varld({ sammaFiler: false });
    await nekas(andraFiler.kor(...flagga), 'andra_databasfiler', 2);
    // Kommandot ur arbetskopian startas inte när filerna är andra.
    assert.equal(andraFiler.steg.at(-1), `databasfiler ${COMMIT}`);
    const inteKlar = varld({ databasenKlar: false });
    await nekas(inteKlar.kor(...flagga), 'databasen_inte_klar', 2);
    assert.equal(inteKlar.steg.at(-1), `databasen ${DATABASNAMN} på ${DATABASVARD}`);
    assert.deepEqual([...andraFiler.skrivande(), ...inteKlar.skrivande()], []);
  }
});

test('en tjänst som rullar ut sig själv nekas', async () => {
  for (const tjanst of [{ autoDeploy: 'yes' }, { autoDeploy: undefined }, { autoDeployTrigger: 'commit' }, { autoDeployTrigger: 'checksPass' }]) {
    const prov = varld({ tjanst });
    await nekas(prov.kor(), 'rullar_ut_sig_sjalv', 2);
    assert.deepEqual(prov.skrivande(), []);
  }
  assert.equal((await varld({ tjanst: { autoDeployTrigger: undefined } }).kor()).resultat, 'skapad');
});

test('en variabel i taget saknas eller har fel form: namnet syns, värdet aldrig, och varken Git eller nätet används', async () => {
  for (const namn of Object.keys(MILJO)) {
    for (const [varde, kod] of [[undefined, 'variabel_saknas'], ['', 'variabel_saknas'], ['fel värde', 'variabel_ogiltig']] as const) {
      const prov = varld({ miljo: { ...MILJO, [namn]: varde } });
      const fel = await prov.kor().then(() => assert.fail('Skulle ha nekats.'), (ett: unknown) => ett);
      assert.ok(fel instanceof UtrullningsFel);
      assert.deepEqual([fel.kod, fel.slutkod], [kod, 2]);
      assert.match(fel.message, new RegExp(`\\b${namn}\\b`));
      assert.doesNotMatch(inspect(fel), /fel värde/);
      assert.deepEqual([prov.steg, prov.logg], [[], []]);
    }
  }
});

test('nyckel, id ur miljön, adress och svarskropp syns aldrig i loggen, felet eller utfallet', async () => {
  const hemligt = [NYCKEL, TJANST, ARBETSYTA, VARD, DATABASVARD, DATABASNAMN, 'github.com', KROPP];
  const slutat = new Set<string>();
  const fall: Val[] = [
    {}, { fragefel: ['nat', 502] }, { fragefel: ['nat', 'nat', 'nat', 'nat'] }, { fragefel: [400] }, { statusar: [KROPP, 'live'] },
    { statusar: [KROPP] }, { statusar: ['build_failed'] }, { versioner: [KROPP] }, { halsa: 500 }, { paMain: false },
    { tjanst: { id: KROPP, name: KROPP, type: KROPP, ownerId: KROPP, repo: KROPP, branch: KROPP } }, { tjanst: { suspended: KROPP } }, { tjanst: { autoDeploy: KROPP } },
    { fore: [utrullning(KROPP)] }, { lista: () => new Response(KROPP) }, { sammaFiler: false }, { databasenKlar: false },
    { skapad: () => json(utrullning('created', KROPP), 201) }, { skapad: () => json({ id: KROPP, status: KROPP }, 201) },
    { skapad: () => { throw new TypeError(`${KROPP} ${NYCKEL} ${POST}`); } },
  ];
  for (const val of fall) {
    const prov = varld(val);
    const slut: Utfall | Error = await prov.kor('--vanta').catch((fel: Error) => fel);
    slutat.add(slut instanceof UtrullningsFel ? slut.kod : 'resultat' in slut ? slut.resultat : 'ovantat');
    const synligt = [inspect(slut, { depth: null, showHidden: true }), ...(slut instanceof Error ? [felrad(slut)] : []), ...prov.logg].join('\n');
    for (const varde of hemligt) assert.ok(!synligt.includes(varde), `${varde} syns i:\n${synligt}`);
  }
  assert.deepEqual([...slutat].sort(), [
    'andra_databasfiler', 'databasen_inte_klar', 'fel_commit', 'fel_tjanst', 'inte_pa_main', 'lever', 'pagar_redan', 'render_nas_inte',
    'render_svar_olasligt', 'render_svarade_fel', 'rullar_ut_sig_sjalv', 'svarar_inte_ratt', 'tjansten_pausad', 'tog_for_lang_tid',
    'utrullning_obekraftad', 'utrullningen_foll',
  ]);
  assert.equal(felrad(new Error(hemligt.join())), 'Utrullning misslyckad (ovantat_fel).');
});

test('Git: rätt kommandon, varje slutkod tolkas, och Gits egen text syns aldrig', async () => {
  const adress = `https://${UPPGIFTER}github.com/exempel/repo.git`;
  const git = (svar: Record<string, { kod: number | null; ut?: string }>) => {
    const kommandon: string[] = [];
    return {
      kommandon,
      git: skapaGit(async (argument) => {
        kommandon.push(argument.join(' '));
        return { ut: adress, ...(svar[argument[0]!] ?? { kod: 0 }) };
      }),
    };
  };
  const foll = (utfall: Promise<unknown>) =>
    assert.rejects(utfall, (fel) => fel instanceof UtrullningsFel && fel.kod === 'git_foll' && fel.slutkod === 1 && !inspect(fel).includes(UPPGIFTER));

  const ren = git({ 'ls-files': { kod: 0, ut: '' } });
  await ren.git.hamtaMain();
  assert.equal(await ren.git.liggerPaMain(COMMIT), true);
  assert.equal(await ren.git.repoadress(), adress);
  assert.equal(await ren.git.sammaDatabasfiler(COMMIT), true);
  assert.deepEqual(ren.kommandon, [
    'fetch --quiet --no-tags origin +refs/heads/main:refs/remotes/origin/main',
    `cat-file -e ${COMMIT}^{commit}`,
    `merge-base --is-ancestor ${COMMIT} refs/remotes/origin/main`,
    'remote get-url origin',
    `diff --quiet --no-ext-diff ${COMMIT} -- grund/databas`,
    'ls-files --others --exclude-standard -- grund/databas',
  ]);
  assert.equal(await git({ 'cat-file': { kod: 128 } }).git.liggerPaMain(COMMIT), false);
  assert.equal(await git({ 'merge-base': { kod: 1 } }).git.liggerPaMain(COMMIT), false);
  assert.equal(await git({ diff: { kod: 1 } }).git.sammaDatabasfiler(COMMIT), false);
  assert.equal(await git({ 'ls-files': { kod: 0, ut: 'grund/databas/ny.ts\n' } }).git.sammaDatabasfiler(COMMIT), false);
  for (const kod of [128, null]) {
    await foll(git({ fetch: { kod } }).git.hamtaMain());
    await foll(git({ 'merge-base': { kod } }).git.liggerPaMain(COMMIT));
    await foll(git({ remote: { kod } }).git.repoadress());
    await foll(git({ diff: { kod } }).git.sammaDatabasfiler(COMMIT));
    await foll(git({ 'ls-files': { kod } }).git.sammaDatabasfiler(COMMIT));
  }
});

test('databasen är klar bara när kommandot finns, får det väntade målet, bara läser och slutar med 0', async () => {
  const fil = 'grund/databas/installera.ts';
  const startade: (readonly string[])[] = [];
  const fraga = (finns: boolean, kod: number | null) =>
    skapaDatabasfraga(fil, () => finns, async (argument) => {
      startade.push(argument);
      return { kod, ut: '' };
    })({ vard: DATABASVARD, databas: DATABASNAMN });
  assert.equal(await fraga(false, 0), false);
  assert.deepEqual(startade, []);
  assert.equal(await fraga(true, 0), true);
  assert.deepEqual(startade, [[fil, '--vard', DATABASVARD, '--databas', DATABASNAMN, '--roll', 'migrator']]);
  for (const kod of [1, 2, null]) assert.equal(await fraga(true, kod), false);
});

test('ett startat program ser ingen hemlighet, utom den som det behöver', async () => {
  const hemliga = { RENDER_API_KEY: 'h1', SCOUT_MIGRATOR_ADRESS: 'h2', SPELSERVER_DATABAS_URL: 'h3', INGRESS_HEMLIGHET: 'h4' };
  // Namnet kan stå med små bokstäver i Windows, och läses ändå.
  const miljo = { ...hemliga, render_api_key: 'h5', PROV_VANLIG: 'syns' };
  const ser = async (far?: string) => {
    const { kod, ut } = await skapaKor(process.execPath, miljo, far)(['-p', 'JSON.stringify(process.env)']);
    assert.equal(kod, 0);
    const { PROV_VANLIG, GIT_TERMINAL_PROMPT, ...ovrigt } = JSON.parse(ut) as Record<string, string>;
    assert.deepEqual([PROV_VANLIG, GIT_TERMINAL_PROMPT], ['syns', '0']);
    return Object.entries(ovrigt).filter(([namn]) => Object.hasOwn(hemliga, namn.toUpperCase()));
  };
  assert.deepEqual(await ser(), []);
  assert.deepEqual(await ser('SCOUT_MIGRATOR_ADRESS'), [['SCOUT_MIGRATOR_ADRESS', 'h2']]);
  assert.equal((await skapaKor(process.execPath, {})(['-e', 'process.exit(3)'])).kod, 3);
  assert.equal((await skapaKor('finns-inte-alls', {})([])).kod, null);
});
