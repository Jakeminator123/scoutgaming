// Vägen från dockans första rader till det som bakas, med ett påhittat paket: rutorna är gjorda här, och bara listan i repot är
// den riktiga. Själva bakningen, namnlistan och docka.json provas i innehall/dockor/prov, som har en docka gjord i kod.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { Nekat } from '@scout/innehall-dockor/prova-docka';
import type { Arm, Ruta, Spelkort } from '@scout/innehall-rorelser/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Paketspar } from '@scout/innehall-rorelser/paket/spar';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { provenUr } from './gor-docka.ts';

const PUNKT = [0, 0, 0];
const ARM: Arm = { s: PUNKT, e: PUNKT, w: PUNKT, p: Array.from({ length: 21 }, () => PUNKT) };
const ruta = (card: Spelkort | null): Ruta => ({ R: ARM, L: ARM, h: PUNKT, g: PUNKT, card });
const { mitt, lang, ut } = skomynning(MATT);
const I_SKON: Spelkort = { c: [...mitt], l: [...lang], n: ut.map((x) => -x) };
const LAGT: Spelkort = { ...I_SKON, c: [0, 0, 0] };
const film = (avtryck: string) => LISTA.rader.find((en) => en.avtryck === avtryck)!;
const filmerna = (rad: Schemarad): string[] => [...new Set(rad.kedja.map(({ avtryck }) => avtryck))];

/** Ett paket med rätt antal rutor. Kortet ligger i skon utom i en ruta mitt i, och i `slutar` i den sista. */
function paketet(slutar: Spelkort = I_SKON): Paketspar & { readonly givar: (readonly string[])[] } {
  const givar: (readonly string[])[] = [];
  return {
    givar,
    // Kortet syns i listans kortföljder. Slutar en enda av dem innan filmen gör det är det `rests`, som i lasSpar.
    klipp(avtryck) {
      const { rutor, kort = [] } = film(avtryck);
      const synligt = Array.from({ length: rutor }, (_, n) => kort.some(({ rutor: [forsta, sista] }) => n >= forsta && n <= sista));
      const [rests, ...fler] = kort.map(({ rutor: [, sista] }) => sista).filter((sista) => sista < rutor - 1);
      return { hip: PUNKT, frames: synligt.map((syns) => ruta(syns ? LAGT : null)), synligt, ...(rests === undefined || fler.length ? {} : { rests }) };
    },
    helGiv(kedja, ny) {
      givar.push(kedja);
      const { fran, till, rutor } = FORSTA_RADERNA.find((rad) => rad.handling === 'ge-kort' && filmerna(rad).join() === kedja.join())!;
      const { plats = null, hand = null, kort = null } = kedja.map(film).find(({ handling }) => handling === 'ge-kort')!.mal ?? {};
      const landning = Math.floor(rutor / 2);
      const frames = Array.from({ length: rutor }, (_, n) => ruta(n === landning ? LAGT : n === rutor - 1 ? slutar : I_SKON));
      return {
        ...ny, handling: 'ge-kort', plats, hand, kort, riktning: null, bordsform: MATT.form, fran, till, bilderPerSekund: LISTA.bilderPerSekund,
        landning, handbyte: null, gjordUr: null, spar: { hip: PUNKT, frames, rests: landning },
      };
    },
  };
}

test('varje rad blir en rörelse med radens handling, mål, ankare och rutor, och varje film i en giv används en gång', () => {
  const paket = paketet();
  const proven = provenUr(FORSTA_RADERNA, LISTA, paket);
  const blev = proven.map(({ rorelse: { handling, plats, hand, kort, riktning, fran, till, spar } }) => ({ handling, plats, hand, kort, riktning, fran, till, rutor: spar.frames.length }));
  assert.deepEqual(blev, FORSTA_RADERNA.map(({ handling, mal, fran, till, rutor }) => (
    { handling, plats: mal.plats ?? null, hand: mal.hand ?? null, kort: mal.kort ?? null, riktning: mal.riktning ?? null, fran, till, rutor })));
  assert.deepEqual(paket.givar, FORSTA_RADERNA.filter(({ handling }) => handling === 'ge-kort').map(filmerna));
  // Filmen som vänder dealerns kort lägger ett kort, men rörelsen har inget kortnummer och får ingen landning.
  const vand = proven.find(({ rorelse }) => rorelse.handling === 'vand-kort')!;
  assert.notEqual(paket.klipp(vand.avtryck).rests, undefined);
  assert.deepEqual([vand.rorelse.landning, vand.rorelse.spar.rests], [null, undefined]);
  // Filens nyckel börjar med filmen som lägger kortet, aldrig med draget: annars delar korten nyckel.
  for (const { avtryck, rorelse } of proven) assert.ok(film(avtryck).handling === rorelse.handling && rorelse.id.startsWith(`${avtryck.slice(0, 12)}-${rorelse.handling}-`));
  assert.equal(new Set(proven.map(({ rorelse: { id, plats, kort } }) => `${id} ${plats} ${kort}`)).size, FORSTA_RADERNA.length);
});

test('en rörelse som inte är radens nekas, och felet säger vilken väg det är', () => {
  const [hem, giv] = [FORSTA_RADERNA.find(({ handling }) => handling === 'fran-skon')!, FORSTA_RADERNA.find(({ handling }) => handling === 'ge-kort')!];
  const nekas = (rad: Schemarad, mening: RegExp, paket = paketet()): void =>
    assert.throws(() => provenUr([rad], LISTA, paket), (fel: unknown) => fel instanceof Nekat && mening.test(fel.message));
  const annan = /^fran-skon, från A2\.3 till A1: rörelsen är inte den som raden beskriver\.$/;
  nekas({ ...hem, rutor: hem.rutor + 1 }, annan);
  nekas({ ...hem, till: { ...hem.till, version: 'en annan' } }, annan);
  nekas({ ...hem, mal: { plats: 1 } }, /^fran-skon, plats 1, .* raden beskriver\.$/);
  nekas({ ...hem, kedja: [{ ...hem.kedja[0]!, avtryck: 'f'.repeat(64) }] }, /filmen finns inte i listan\.$/);
  nekas(giv, /^ge-kort, .*, från A2\.3 till A2\.3: Given slutar inte med kortet i skon\.$/, paketet(LAGT));
});

test('kommandot nekar en dockmapp i en arbetskopia, utan att skriva något', (t) => {
  const mapp = mkdtempSync(join(tmpdir(), 'gor-docka-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const [namnlista, dockmapp] = [join(mapp, 'namn.txt'), join(import.meta.dirname, 'dockmapp')];
  writeFileSync(namnlista, 'provnamnet');
  const kor = (...ord: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, 'gor-docka.ts'), ...ord], { encoding: 'utf8' });
  const { status, stdout, stderr } = kor(join(mapp, 'docka.glb'), join(mapp, 'paket'), dockmapp, '--namnlista', namnlista);
  assert.deepEqual([status, stdout, stderr.trim().split('\n')], [2, '', ['Mappen för utdata ligger i en arbetskopia. Välj en plats utanför Git.', 'Inget är skrivet.']]);
  assert.equal(existsSync(dockmapp), false);
  assert.match(kor(dockmapp).stderr, /^Skriv: node tjanster\/dealerworker\/jobb\/gor-docka\.ts /);
});
