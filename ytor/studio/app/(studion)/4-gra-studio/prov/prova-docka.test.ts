// Rutan Prova egen docka som servern ritar den, med läget som egenskap. Det som händer i webbläsaren prövas i egen-docka.test.ts och i
// prov/klick/startat/studion/egna-filer.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Docka } from '@scout/visning-scen3d';
import { type ComponentType, createElement } from 'react';
import { rita } from '../../../../prov/rita.ts';
import { dockbesked } from '../../../../texter/dockbesked.ts';
import { egenDocka as ord, graStudio } from '../../../../texter/gra-studio.ts';
import type { Egenlage, Egetsvar } from '../egen-docka.ts';
import { STORSTA_EGNA } from '../egen-fil.ts';

type Delen = ComponentType<{ lage: Egenlage; bilderPerSekund: number | null; harScen: boolean; onValj(): void; onAvbryt(): void; onTaBort(): void }>;
const { ProvaDocka } = (await import(new URL('../prova-docka.tsx', import.meta.url).href)) as { ProvaDocka: Delen };

const SVAR: Egetsvar = {
  filnamn: 'pahittad.glb', besked: 'delar', saknas: [], matt: { byte: 12.5 * 1024 * 1024, trianglar: 61_234, leder: 64, rorelser: 2 }, hojd: 1.734, skal: null, still: null,
};
const TOMT: Egenlage = { laser: false, svar: null, framme: false, docka: null };
const rutan = (lage: Partial<Egenlage>, { bilderPerSekund = null, harScen = true }: { bilderPerSekund?: number | null; harScen?: boolean } = {}): string =>
  rita(createElement(ProvaDocka, { lage: { ...TOMT, ...lage }, bilderPerSekund, harScen, onValj() {}, onAvbryt() {}, onTaBort() {} })).replaceAll('\u00a0', ' ');
/** Det som skärmläsaren läser upp när det ändras. */
const upplast = (html: string): string => /<div aria-live="polite"[^>]*>(.*?)<\/div>(?:<div class="min-w-0"><button|<\/section>)/s.exec(html)?.[1] ?? assert.fail('ingen yta med aria-live');
const knappar = (html: string): string[] => [...html.matchAll(/<button[^>]*>([^<]*)/g)].map(([, namn]) => namn!);

test('varje besked står ordagrant i ytan som läses upp, med vad dockan gör och det som saknas', () => {
  const FALL: readonly [Partial<Egetsvar>, mening: string, raden: string, ...string[]][] = [
    [{}, 'Klar att dela kort', ord.gor.delar],
    [{ still: 'passar-inte' }, 'Klar att dela kort', ord.still['passar-inte']],
    [{ still: 'finns-inte' }, 'Klar att dela kort', ord.still['finns-inte']],
    [{ besked: 'handprofil', saknas: ['handstorlek'] }, 'Handprofil saknas', ord.gor.handprofil, ord.delar.handstorlek],
    [{ besked: 'ror-sig', saknas: ['ogon-mun'] }, 'Kan röra sig, men inte dela kort', ord.gor['ror-sig'], dockbesked['ogon-mun']],
    [{ besked: 'star', saknas: ['skelett', 'hud'] }, 'Kan bara stå här', ord.gor.star, ord.delar.skelett, ord.delar.hud],
  ];
  for (const [svar, mening, raden, ...saknas] of FALL) {
    const html = rutan({ framme: true, svar: { ...SVAR, ...svar } });
    const text = upplast(html);
    for (const ett of [mening, raden, 'pahittad.glb', ...saknas]) assert.ok(text.includes(`>${ett}<`), `${mening}: ${ett}`);
    assert.equal(text.includes(ord.saknas), saknas.length > 0, mening);
    assert.ok(!text.includes(ord.kvar) && !text.includes(ord.vanligKvar), mening);
    assert.match(html, new RegExp(`data-egen="${svar.besked ?? 'delar'}" data-framme="egen" data-laser="false"`));
    assert.deepEqual(knappar(html), [ord.valj, ord.taBort, ord.mer], mening);
  }
  // Bara en docka som delar säger att den gör det.
  assert.ok(!upplast(rutan({ framme: true, svar: { ...SVAR, still: 'passar-inte' } })).includes(ord.gor.delar));

  const nekad = { ...SVAR, besked: 'oppnas-inte', matt: null, hojd: null } as const;
  for (const skal of Object.keys(ord.skal) as (keyof typeof ord.skal)[]) {
    for (const framme of [true, false]) {
      const html = rutan({ framme, svar: { ...nekad, skal } });
      const text = upplast(html);
      for (const ett of ['Filen går inte att öppna', ord.skal[skal], framme ? ord.kvar : ord.vanligKvar]) assert.ok(text.includes(`>${ett}<`), `${skal}: ${ett}`);
      assert.match(html, new RegExp(`data-egen="oppnas-inte" data-framme="${framme ? 'egen' : 'vanlig'}"`));
      assert.deepEqual(knappar(html), framme ? [ord.valj, ord.taBort] : [ord.valj], skal);
    }
  }
});

test('från början säger rutan att filen stannar på datorn, medan den läses går det att avbryta, och Mer om filen är hopfällt', () => {
  const tom = rutan({});
  assert.ok(tom.includes(ord.stannar));
  for (const mening of [ord.rad, ord.skal['for-stor']]) assert.ok(mening.includes(` ${STORSTA_EGNA / 1024 / 1024} MB`), mening);
  assert.match(tom, /data-egen="" data-framme="vanlig" data-laser="false"/);
  assert.equal(upplast(tom), '', 'ytan ska finnas innan något står i den');
  assert.deepEqual(knappar(tom), [ord.valj]);
  // Utan scenen går det inte att välja, och rutan säger varför.
  const utan = rutan({}, { harScen: false });
  assert.match(utan, /<button[^>]* disabled=""[^>]*>Prova egen docka/);
  assert.ok(upplast(utan).includes(ord.vantar));

  // Den förra dockan står kvar medan nästa fil läses, men dess besked gäller inte längre.
  const laser = rutan({ laser: true, framme: true, docka: {} as Docka, svar: SVAR });
  assert.match(laser, /data-framme="egen" data-laser="true"/);
  assert.ok(upplast(laser).includes(ord.laser) && !laser.includes(ord.besked.delar));
  assert.deepEqual(knappar(laser), [ord.valj, ord.avbryt]);

  const klar = rutan({ framme: true, svar: SVAR }, { bilderPerSekund: 58 });
  const [, id] = /<button[^>]*aria-expanded="false" aria-controls="([^"]+)"[^>]*>Mer om filen/.exec(klar) ?? assert.fail('Mer om filen är inte hopfällt');
  const mer = klar.slice(klar.indexOf(`<div id="${id}" hidden="">`));
  const tal = [...mer.matchAll(/<dt[^>]*>([^<]*)<\/dt><dd[^>]*>([^<]*)/g)].map(([, namn, varde]) => [namn, varde]);
  assert.deepEqual(tal, [
    ['Storlek', '12,5 MB'], ['Trianglar', '61 234'], ['Höjd i filen', '1,73 m'], ['Leder', '64'], ['Egna rörelser', '2'], ['Bilder per sekund', '58'],
  ]);
  assert.ok(rutan({ framme: true, svar: SVAR }).includes(ord.ingenTakt));
});

test('kan dockan som står framme inte dela är Korten avstängda, och meningen säger varför', async () => {
  const { Korten } = (await import(new URL('../korten.tsx', import.meta.url).href)) as { Korten: ComponentType<Record<string, unknown>> };
  const korten = (hinder: string | null): string =>
    rita(createElement(Korten, { rutor: [], dockan: { lage: { slag: 'tom' }, varv: 0, spela: null }, dockaVald: true, harDockfiler: true, hinder }));
  const [gar, hindrad] = [korten(null), korten(graStudio.handenEgenDocka)];
  assert.deepEqual([gar.includes(graStudio.valjHand), gar.includes(graStudio.handenEgenDocka)], [true, false]);
  assert.deepEqual([hindrad.includes(graStudio.valjHand), hindrad.includes(graStudio.handenEgenDocka)], [false, true]);
});
