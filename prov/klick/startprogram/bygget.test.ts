// Två startprogram i samma arbetskopia: ett bygge i taget, samma bygge när koden är densamma, och aldrig ett nytt under någon som kör.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { kodensAvtryck, lasadress, taBygget, taNamnet } from './bygget.ts';

const MASTE_BYGGAS_OM = /måste byggas om, men ett annat startprogram kör dem/;

/** Ett litet repo med två ytor. bygg skriver ett nytt id i var och en, som Next, och räknar hur många som bygger samtidigt. */
function provrepo(t: TestContext) {
  const rot = mkdtempSync(join(tmpdir(), 'scout-prov-bygget-'));
  t.after(() => rmSync(rot, { recursive: true, force: true }));
  const skriv = (fil: string, text: string): void => {
    mkdirSync(join(rot, fil, '..'), { recursive: true });
    writeFileSync(join(rot, fil), text);
  };
  for (const fil of ['package.json', 'package-lock.json', 'tsconfig.bas.json']) skriv(fil, '{}');
  skriv('granser.json', '{"lager":["ytor","grund"]}');
  for (const fil of ['ytor/webb/sida.ts', 'ytor/studio/sida.ts', 'grund/regler.ts']) skriv(fil, 'ett');
  const byggen = { antal: 0, samtidigt: 0, flest: 0 };
  const byggAllt = async (): Promise<void> => {
    byggen.antal += 1;
    byggen.samtidigt += 1;
    byggen.flest = Math.max(byggen.flest, byggen.samtidigt);
    await new Promise((klar) => setTimeout(klar, 100));
    for (const yta of ['webb', 'studio']) skriv(`ytor/${yta}/.next/BUILD_ID`, randomUUID());
    byggen.samtidigt -= 1;
  };
  return { rot, skriv, byggen, ta: (val: Partial<Parameters<typeof taBygget>[0]> = {}) => taBygget({ bygg: true, rot, byggen: [byggAllt], ...val }) };
}

test('tre som startar samtidigt ger ett bygge, och nästa start med samma kod använder det', async (t) => {
  const { byggen, ta } = provrepo(t);
  const lamna = await Promise.all([ta(), ta(), ta()]);
  assert.deepEqual([byggen.antal, byggen.flest], [1, 1]);
  for (const ett of lamna) await ett();
  await (await ta())();
  assert.equal(byggen.antal, 1);
});

test('ändrad kod byggs om, men aldrig medan någon kör det gamla bygget', async (t) => {
  const { rot, byggen, ta, skriv } = provrepo(t);
  const forsta = await ta();
  skriv('grund/regler.ts', 'två');
  await assert.rejects(ta(), MASTE_BYGGAS_OM);
  assert.equal(byggen.antal, 1);
  // Den som bara vill ha det som är byggt får det, och räknas också som någon som kör.
  const andra = await ta({ bygg: false });
  await forsta();
  await assert.rejects(ta(), MASTE_BYGGAS_OM);
  await andra();
  await (await ta())();
  assert.equal(byggen.antal, 2);

  // Ett bygge som någon annan har gjort i mappen är inte det som märket gäller.
  writeFileSync(join(rot, 'ytor/studio/.next/BUILD_ID'), 'ett annat');
  await (await ta())();
  assert.equal(byggen.antal, 3);
});

test('faller bygget, eller ändras koden medan det pågår, bygger nästa om', async (t) => {
  const { byggen, ta, skriv } = provrepo(t);
  await assert.rejects(ta({ byggen: [() => Promise.reject(new Error('gick inte att bygga'))] }), /gick inte att bygga/);
  const medan = async (): Promise<void> => {
    for (const yta of ['webb', 'studio']) skriv(`ytor/${yta}/.next/BUILD_ID`, 'halvt');
    skriv('ytor/webb/sida.ts', 'två');
  };
  await (await ta({ byggen: [medan] }))();
  await (await ta())();
  assert.equal(byggen.antal, 1);
});

test('avtrycket gäller kod, paket och miljöfilens tid, men aldrig dess innehåll eller det som bygget skriver', (t) => {
  const { rot, skriv } = provrepo(t);
  const fran = kodensAvtryck(rot);
  for (const fil of ['ytor/webb/.next/BUILD_ID', 'ytor/webb/next-env.d.ts', 'ytor/webb/tsconfig.tsbuildinfo', 'grund/node_modules/ett/index.js', 'prov/ett.ts']) skriv(fil, 'nytt');
  assert.equal(kodensAvtryck(rot), fran);
  const sedda = new Set([fran]);
  for (const fil of ['package-lock.json', 'grund/regler.ts', 'grund/ny.ts']) {
    skriv(fil, 'nytt');
    sedda.add(kodensAvtryck(rot));
  }
  assert.equal(sedda.size, 4);
  const miljofilen = (text: string, tid: number): string => {
    skriv('ytor/studio/.env.local', text);
    utimesSync(join(rot, 'ytor/studio/.env.local'), tid, tid);
    return kodensAvtryck(rot);
  };
  const forst = miljofilen('ett', 1_000);
  assert.equal(miljofilen('två', 1_000), forst);
  assert.notEqual(miljofilen('två', 2_000), forst);
});

test('den som väntar på bygget går att avbryta', async (t) => {
  const { byggen, ta } = provrepo(t);
  let slapp = (): void => {};
  const bygger = ta({
    byggen: [() => new Promise<void>((klar) => {
      slapp = klar;
    })],
  });
  const avbrott = new AbortController();
  const vantar = ta({ avbryt: avbrott.signal });
  avbrott.abort(new Error('avbrutet'));
  await assert.rejects(vantar, /avbrutet/);
  assert.equal(byggen.antal, 0);
  slapp();
  // Det här bygget skrev ingenting, så det räknas inte som ett bygge.
  await assert.rejects(bygger, /BUILD_ID/);
});

test('den dödade processens namn blir ledigt, och är låset en fil sägs vilken som blev kvar', async (t) => {
  // Windows har bara namn utan fil, Mac bara filen, och Linux båda.
  const varianter = process.platform === 'win32' ? [false] : process.platform === 'linux' ? [false, true] : [true];
  for (const fil of varianter) {
    const namn = `scout-prov-${randomUUID()}`;
    const kod = `const { taNamnet } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'bygget.ts')).href)});
      if (await taNamnet(${JSON.stringify(namn)}, ${fil})) process.send('har det');
      setInterval(() => {}, 1_000);`;
    const barn = spawn(process.execPath, ['--input-type=module', '-e', kod], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true });
    t.after(() => barn.kill('SIGKILL'));
    await once(barn, 'message');
    assert.equal(await taNamnet(namn, fil), null);
    const slut = once(barn, 'exit');
    barn.kill('SIGKILL');
    await slut;
    if (fil) {
      // Filen tas aldrig bort av koden: två som gör det samtidigt kan båda få namnet.
      await assert.rejects(taNamnet(namn, fil), (fel: Error) => {
        assert.match(fel.message, /blev kvar efter ett startprogram som dödades/);
        // Filens namn räcker. Mappen är datorns egen och får inte stå i ett fel, inte heller i felets orsak.
        assert.ok(fel.message.includes(`${namn}.sock`) && !fel.message.includes(tmpdir()), 'felet bär en lokal sökväg');
        assert.equal(fel.cause, undefined);
        return true;
      });
      rmSync(lasadress(namn, fil));
    }
    const lamna = await taNamnet(namn, fil);
    assert.ok(lamna, 'namnet är kvar hos en död process');
    await lamna();
  }
});

test('åtta som tar samma namn samtidigt: bara en får det, och nästa får det när det är lämnat', async () => {
  const namn = `scout-prov-${randomUUID()}`;
  const svar = await Promise.all(Array.from({ length: 8 }, () => taNamnet(namn)));
  const fick = svar.filter((lamna) => lamna !== null);
  assert.equal(fick.length, 1);
  await fick[0]!();
  const igen = await taNamnet(namn);
  assert.ok(igen, 'namnet blev inte ledigt');
  await igen();
});

test('faller ett bygge medan det andra pågår väntar nästa start tills båda är klara', async (t) => {
  const { byggen, ta } = provrepo(t);
  let slapp = (): void => {};
  const oppet = new Promise<void>((klar) => {
    slapp = klar;
  });
  const forsta = ta({ byggen: [() => Promise.reject(new Error('studion föll')), () => oppet] });
  forsta.catch(() => {});
  let framme = false;
  const nasta = ta().then((lamna) => {
    framme = true;
    return lamna;
  });
  // Längre än pausen mellan två försök att ta låset.
  await new Promise((klar) => setTimeout(klar, 700));
  assert.equal(framme, false, 'nästa start gick förbi ett bygge som pågår');
  slapp();
  await assert.rejects(forsta, /studion föll/);
  await (await nasta)();
  assert.equal(byggen.antal, 1);
});
