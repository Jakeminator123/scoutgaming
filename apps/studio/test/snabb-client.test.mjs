// Snabbjobbets klient på /studio/snabb (lib/snabb/client.mjs): anropen går till Studios jobbväg på samma ursprung
// med sessionens kaka, fotot skickas som rå bild, felkoderna blir svenska meningar, ett stegs fel (kod: text) blir en
// mening för sidan och länkarna till Admin pekar på dealerns sidor i nya Admin.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNABB_OMFATTNINGAR, SnabbRequestError, cancelSnabbChain, createSnabbChain, listSnabbChains, omgorSnabbKlipp, pafyllSnabbKedja, paidCredits, proceedSnabbChain, readSnabbChain,
  readSnabbPlan, snabbAdminLinks, snabbArtifactUrl, snabbNivaPris, snabbStepError, tillbordSaknas, uploadSnabbPhoto,
} from '../lib/snabb/client.mjs';

const K = '6f1c2b3a-4d5e-4f60-8a71-000000000601';
function stub(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, ...init });
    const [status, body] = responses.shift() ?? [200, {}];
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { calls, fetchImpl };
}

test('the client calls the Studio jobs route on the same origin, with the photo as a raw image', async () => {
  const chain = { kedja: K, lage: 'kontroll', steg: [] };
  const f = stub([[201, { foto: { jobb: K, sha256: 'a'.repeat(64), size: 3, typ: 'jpg' } }], [201, { kedja: chain }], [200, { kedja: chain }], [202, { kedja: chain }], [202, { kedja: chain }],
    [200, { kedjor: [chain], riktigOppen: false, takMinst: 2500 }], [200, { schema: 'snabb-plan/1' }]]);
  const photo = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
  const foto = await uploadSnabbPhoto(photo, { fetchImpl: f.fetchImpl });
  assert.equal(foto.jobb, K);
  await createSnabbChain({ etikett: 'Anna', beskrivning: '', foto, prov: true, omfattning: 'grund' }, { fetchImpl: f.fetchImpl });
  await readSnabbChain(K, { fetchImpl: f.fetchImpl });
  await proceedSnabbChain(K, { omfattning: 'grund' }, { fetchImpl: f.fetchImpl });
  await cancelSnabbChain(K, { fetchImpl: f.fetchImpl });
  assert.deepEqual(await listSnabbChains({ fetchImpl: f.fetchImpl }), { kedjor: [chain], riktigOppen: false, takMinst: 2500 });
  await readSnabbPlan(K, { fetchImpl: f.fetchImpl });
  assert.deepEqual(f.calls.map(call => [call.method, call.url]), [
    ['POST', '/admin-app/api/jobs/snabb/foto'], ['POST', '/admin-app/api/jobs/snabb'], ['GET', `/admin-app/api/jobs/snabb/${K}`],
    ['POST', `/admin-app/api/jobs/snabb/${K}/fortsatt`], ['POST', `/admin-app/api/jobs/snabb/${K}/cancel`], ['GET', '/admin-app/api/jobs/snabb'],
    ['GET', `/admin-app/api/jobs/${K}/files/artifacts/snabb-plan.json`]]);
  assert.ok(f.calls.every(call => call.credentials === 'same-origin' && call.cache === 'no-store' && call.redirect === 'error'));
  assert.equal(f.calls[0].headers['Content-Type'], 'image/jpeg'); assert.equal(f.calls[0].body, photo);
  assert.deepEqual(JSON.parse(f.calls[1].body), { etikett: 'Anna', prov: true, omfattning: 'grund', foto }, 'an empty description is left out');
  assert.deepEqual(JSON.parse(f.calls[3].body), { omfattning: 'grund' }, 'Skapa dealern sends the chosen scope');
  assert.equal(snabbArtifactUrl(K, 'portratt.png'), `/admin-app/api/jobs/${K}/files/artifacts/portratt.png`);
  await assert.rejects(readSnabbChain('x', { fetchImpl: f.fetchImpl }), error => error instanceof SnabbRequestError && error.status === 404);
});

test('ett klipp i taget: utan send bara kostnaden, med send kedjan; en okänd felkod visar serverns mening', async () => {
  const chain = { kedja: K, lage: 'pagar', steg: [] }, kostnad = { hogst: 58, forvantat: 56, rader: [] };
  const f = stub([[200, { klipp: ['pos5'], kostnad }], [202, { kedja: chain, klipp: ['pos5'], kostnad }], [409, { error: 'snabb_inte_klar' }], [409, { error: 'okand_kod', message: 'Serverns mening.' }]]);
  assert.deepEqual(await omgorSnabbKlipp(K, { klipp: ['pos5'] }, { fetchImpl: f.fetchImpl }), { klipp: ['pos5'], kostnad });
  assert.equal((await omgorSnabbKlipp(K, { klipp: ['pos5'], send: true }, { fetchImpl: f.fetchImpl })).kedja.lage, 'pagar');
  assert.deepEqual(f.calls.map(call => [call.method, call.url, JSON.parse(call.body)]), [
    ['POST', `/admin-app/api/jobs/snabb/${K}/omgor`, { klipp: ['pos5'], send: false }], ['POST', `/admin-app/api/jobs/snabb/${K}/omgor`, { klipp: ['pos5'], send: true }]]);
  await assert.rejects(omgorSnabbKlipp(K, { klipp: ['pos5'] }, { fetchImpl: f.fetchImpl }), error => error instanceof SnabbRequestError && /dealern är klar/.test(error.message));
  await assert.rejects(omgorSnabbKlipp(K, { klipp: ['pos5'] }, { fetchImpl: f.fetchImpl }), error => error.message === 'Serverns mening.');
});

test('error codes become Swedish sentences and a step error becomes one line for the page', async () => {
  for (const [status, code, text] of [[422, 'snabb_riktig_stangd', /provkörningen/], [409, 'snabb_pagar', /körs redan/], [401, null, /Logga in i Admin/], [413, null, /högst 4 MB/], [500, null, /\(500\)/]]) {
    const f = stub([[status, code ? { error: code } : {}]]);
    await assert.rejects(createSnabbChain({ etikett: 'A', beskrivning: 'x', prov: true, omfattning: 'grund' }, { fetchImpl: f.fetchImpl }), error => error.status === status && text.test(error.message), String(code));
  }
  assert.match(snabbStepError('snabb_kostnadstak: planen kostar högst 1900 credits men det godkända taket är 1883'), /mer än det godkända/);
  assert.match(snabbStepError('studio_job_stale: inget livstecken från workern'), /utan ny kostnad för det som redan är klart/);
  assert.match(snabbStepError('studio_worker_shutdown'), /startades om/);
  assert.match(snabbStepError('snabb_steg_ej_klart: Dealerns klipp: Dealersteget stannade: nyckelprov underkänt'), /Prova ett annat foto/);
  assert.equal(snabbStepError('snabblage_requirements_missing: saknas: ffmpeg, headless Chromium'), 'Något som steget behöver saknas i jobbtjänsten: ffmpeg, headless Chromium.');
  assert.match(snabbStepError('studio_bank_missing: paow'), /Filmbanken saknas/);
  assert.equal(snabbStepError(null), null);
  assert.equal(paidCredits([{ entries: [{ type: 'PLAN', credits: 8 }, { type: 'BETALT', credits: 8 }, { type: 'BETALT', credits: null }] }, null, { entries: [{ type: 'BETALT', credits: 252 }] }]), 260);
  assert.deepEqual({ ...snabbAdminLinks('anna-2') }, { dealer: '/admin/dealers/anna-2', spelbord: '/admin/dealers/anna-2/anvands' });
});

// Klippnivåerna (2026-11-08): sidan skickar alltid omfattningen, så att servern aldrig gör Utökad av misstag.
test('omfattning is always sent: the chain and Skapa dealern carry it, and a missing or unknown value never reaches the server', async () => {
  const chain = { kedja: K, lage: 'kontroll', steg: [] };
  const f = stub([[201, { kedja: chain }], [202, { kedja: chain }], [202, { kedja: chain }]]);
  await createSnabbChain({ etikett: 'Anna', beskrivning: 'kvinna', prov: false, omfattning: 'utokad' }, { fetchImpl: f.fetchImpl });
  await proceedSnabbChain(K, { omfattning: 'grund' }, { fetchImpl: f.fetchImpl });
  await proceedSnabbChain(K, { omfattning: 'utokad' }, { fetchImpl: f.fetchImpl });
  assert.deepEqual(f.calls.map(call => JSON.parse(call.body).omfattning), ['utokad', 'grund', 'utokad']);
  for (const omfattning of [undefined, null, 'ultra', '']) {
    await assert.rejects(createSnabbChain({ etikett: 'A', beskrivning: 'x', prov: true, omfattning }, { fetchImpl: f.fetchImpl }), error => error.code === 'snabb_omfattning_ogiltig' && error.message === 'Välj Grund eller Utökad.');
    await assert.rejects(proceedSnabbChain(K, { omfattning }, { fetchImpl: f.fetchImpl }), error => error.code === 'snabb_omfattning_ogiltig');
  }
  assert.equal(f.calls.length, 3, 'no request without a valid scope');
});

test('the server codes for scope become sentences for the page', async () => {
  const f = stub([[409, { error: 'snabb_omfattning_last', message: 'Serverns text.' }], [400, { error: 'snabb_omfattning_ogiltig' }]]);
  await assert.rejects(proceedSnabbChain(K, { omfattning: 'utokad' }, { fetchImpl: f.fetchImpl }),
    error => error.status === 409 && error.code === 'snabb_omfattning_last' && /går inte att byta längre/.test(error.message) && /fylla på Grund till Utökad/.test(error.message));
  await assert.rejects(createSnabbChain({ etikett: 'A', beskrivning: 'x', prov: true, omfattning: 'grund' }, { fetchImpl: f.fetchImpl }),
    error => error.status === 400 && error.message === 'Välj Grund eller Utökad.');
});

test('the price per scope is read from the plan, and nothing without the levels', () => {
  const plan = { nivaer: { grund: { rubrik: 'Grund', fack: 16, hogst: 2006, forvantat: 1800 }, utokad: { rubrik: 'Utökad', fack: 22, hogst: 3514, forvantat: 3100 } } };
  assert.deepEqual(snabbNivaPris(plan), { grund: { hogst: 2006, forvantat: 1800, fack: 16 }, utokad: { hogst: 3514, forvantat: 3100, fack: 22 } });
  assert.equal(snabbNivaPris(null), null, 'no plan yet');
  assert.equal(snabbNivaPris({ kostnad: { hogst: 3514, forvantat: 3100 } }), null, 'a plan from before the levels');
  assert.equal(snabbNivaPris({ nivaer: { grund: plan.nivaer.grund } }), null, 'both levels or none');
  assert.deepEqual(SNABB_OMFATTNINGAR, ['grund', 'utokad']);
});

test('påfyllningen: utan bekräftelse bara priset (send false); send true först med bekraftad; ingen begäran när den inte kan göras', async () => {
  const kostnad = { hogst: 900, forvantat: 880, rader: [] };
  const grund = { kedja: K, lage: 'klar', omfattning: 'grund', pafyllning: { till: 'utokad', klipp: ['niva:utokad'], delar: [], kostnad, kan: true } };
  const f = stub([[200, { klipp: ['niva:utokad'], kostnad }], [202, { kedja: { ...grund, lage: 'pagar' }, klipp: ['niva:utokad'], kostnad }], [200, { klipp: ['niva:utokad'], kostnad }]]);
  assert.deepEqual(await pafyllSnabbKedja(grund, {}, { fetchImpl: f.fetchImpl }), { klipp: ['niva:utokad'], kostnad });
  assert.equal(f.calls.length, 1);
  assert.deepEqual(JSON.parse(f.calls[0].body), { klipp: ['niva:utokad'], send: false });
  assert.equal((await pafyllSnabbKedja(grund, { bekraftad: true }, { fetchImpl: f.fetchImpl })).kedja.lage, 'pagar');
  assert.deepEqual(f.calls.map(call => [call.url, JSON.parse(call.body).send]), [[`/admin-app/api/jobs/snabb/${K}/omgor`, false], [`/admin-app/api/jobs/snabb/${K}/omgor`, true]]);
  for (const chain of [{ ...grund, pafyllning: { ...grund.pafyllning, kan: false } }, { ...grund, pafyllning: null }, { kedja: K, lage: 'klar', omfattning: 'utokad' }]) {
    await assert.rejects(pafyllSnabbKedja(chain, { bekraftad: true }, { fetchImpl: f.fetchImpl }), error => error.code === 'snabb_pafyllning_saknas');
  }
  assert.equal(f.calls.length, 2, 'nothing is sent for a chain that cannot be filled');
  // Bara true räknas som bekräftat.
  await pafyllSnabbKedja(grund, { bekraftad: 'ja' }, { fetchImpl: f.fetchImpl });
  assert.equal(JSON.parse(f.calls[2].body).send, false);
});

// Dealer kommer in / går ut är alltid med (2026-11-07); ett par som dealersteget inte levererade visas som saknat på sidan.
test('the page reads which of Dealer kommer in / går ut is missing from the previews of the dealer step', () => {
  const journal = names => ({ artifacts: names.map(name => ({ name, size: 1, sha256: 'x', contentType: 'video/mp4' })) });
  assert.equal(tillbordSaknas(null), null);
  assert.equal(tillbordSaknas(journal(['referensbild.png'])), null, 'before the dealer step has its previews');
  assert.deepEqual(tillbordSaknas(journal(['vila.mp4', 'till-bord.mp4', 'fran-bord.mp4'])), []);
  assert.deepEqual(tillbordSaknas(journal(['vila.mp4', 'till-bord.mp4'])), ['från bord']);
  assert.deepEqual(tillbordSaknas(journal(['vila.mp4'])), ['till bord', 'från bord']);
});
