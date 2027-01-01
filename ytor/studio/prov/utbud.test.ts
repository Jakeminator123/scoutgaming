// Det som sidan i steg 4 skickar till webbläsaren, och var filerna ligger.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { RUMMEN, UTAN_BILD } from '@scout/innehall-bakgrunder/rummen';
import { lasFiler, lasSparen } from '../filer.ts';
import { byggUtbud } from '../utbud.ts';

const STUDION = join(import.meta.dirname, '..');

test('Grön och Studio ligger först, sedan de åtta huvudrummen, och alla rum är med en gång', () => {
  const { bakgrunder } = byggUtbud('/rum/');
  assert.deepEqual(
    bakgrunder.filter(({ huvud }) => huvud).map(({ id }) => id),
    ['gron', 'studio', 'malat-rum', 'takvaning', 'brasrum', 'akvarium', 'monaco-natt', 'spelhalan', 'venedig', 'dimskog'],
  );
  assert.ok(bakgrunder.slice(0, 10).every(({ huvud }) => huvud));
  assert.deepEqual(bakgrunder.slice(2).map(({ id }) => id).sort(), RUMMEN.map(({ id }) => id).sort());
  assert.ok(UTAN_BILD.every(({ namn }) => bakgrunder.every((rad) => rad.namn !== namn)));
});

test('ett rum visas med sina egna tal och bilden på sin plats, och utan bilder går det inte att visa', () => {
  const venedig = RUMMEN.find(({ id }) => id === 'venedig')!;
  const hitta = (rum: string | null) => byggUtbud(rum).bakgrunder.find(({ id }) => id === 'venedig')!;
  assert.deepEqual(hitta('/lokala-filer/rum/').visning, { ...venedig.visning, bild: '/lokala-filer/rum/venedig', telefonbild: null });
  assert.deepEqual(byggUtbud(null).bakgrunder.filter(({ visning }) => visning !== null).map(({ id }) => id), ['gron', 'studio']);
});

test('källa, licens, filnamn och avtryck når aldrig webbläsaren', () => {
  const skickat = JSON.stringify(byggUtbud('/rum/'));
  assert.doesNotMatch(skickat, /licens|kalla|sha256|"fil"|https?:|\.jpg/i);
  for (const { fil, sha256, ursprung } of RUMMEN) {
    for (const hemligt of [fil, sha256, ursprung.kalla]) assert.ok(!skickat.includes(hemligt), fil);
  }
  // En fil i webbläsaren som läser listan tar med allt, oavsett vad den skickar vidare. Bara fyra sidor på servern får läsa den.
  const mappar = ['app', 'delar'].flatMap((mapp) => readdirSync(join(STUDION, mapp), { recursive: true, encoding: 'utf8' }).map((fil) => join(mapp, fil)));
  const laser = [...mappar.filter((fil) => /\.tsx?$/.test(fil) && !/[\\/]prov[\\/]/.test(fil)), 'valen.ts']
    .filter((fil) => /^import (?!type )[^;]*(?:\/utbud\.ts|bakgrunder\/rummen)'/m.test(readFileSync(join(STUDION, fil), 'utf8')));
  assert.deepEqual(laser.map((fil) => fil.split(/[\\/]/).slice(-2).join('/')).sort(), ['3-rorelser/page.tsx', '4-gra-studio/page.tsx', '5-lagg-ut/page.tsx', 'app/page.tsx', 'scener/page.tsx']);
});

test('bordets fil får ligga på lagrets värd, men ingen annanstans, och rummens och dockans början bara på den egna adressen. Filmerna har båda', () => {
  const FILVARD = 'lagret.example.test';
  const bord = `https://${FILVARD}/bord/fil.glb`;
  assert.deepEqual(lasFiler({ FILVARD, BORDSFIL: bord, RUMSBILDER: bord, DOCKFILER: bord }), { bord, rum: null, docka: null, film: `https://${FILVARD}` });
  // Filens väg i lagret läggs till efter ett snedstreck. Den egna vägen går före värden, och en trasig gör det inte.
  for (const vag of ['/lokala-filer/publikt', '/lokala-filer/publikt/']) assert.equal(lasFiler({ FILVARD, FILMFILER: vag }).film, '/lokala-filer/publikt');
  for (const varde of [bord, '//ond.exempel.invalid/a', '']) assert.equal(lasFiler({ FILVARD, FILMFILER: varde }).film, `https://${FILVARD}`, varde);
  assert.equal(lasFiler({ BORDSFIL: bord }).bord, null);
  assert.equal(lasFiler({ FILVARD, BORDSFIL: '/lokala-filer/bord.glb' }).bord, '/lokala-filer/bord.glb');
  for (const varde of [`http://${FILVARD}/a`, `https://${FILVARD}.ond.exempel.invalid/a`, `https://${FILVARD}@ond.exempel.invalid/a`, `https://${FILVARD}//a`, `https://${FILVARD}/`, `https://${FILVARD}/a?b`, 'https://null/a']) {
    assert.equal(lasFiler({ FILVARD, BORDSFIL: varde }).bord, null, varde);
  }
  assert.equal(lasFiler({ BORDSFIL: 'https://null/a' }).bord, null);
});

test('utan lagrets värd hämtas filerna bara från den egna adressen, och en tom eller trasig inställning ger null', () => {
  assert.deepEqual(lasFiler({ BORDSFIL: '/lokala-filer/bord.glb', RUMSBILDER: '/lokala-filer/rum/', DOCKFILER: '/lokala-filer/docka/', FILMFILER: '/lokala-filer/film' }),
    { bord: '/lokala-filer/bord.glb', rum: '/lokala-filer/rum/', docka: '/lokala-filer/docka/', film: '/lokala-filer/film' });
  const inga = { bord: null, rum: null, docka: null, film: null };
  assert.deepEqual(lasFiler({}), inga);
  for (const varde of ['', '/', '//ond.exempel.invalid/a', '/\\ond.exempel.invalid', 'https://ond.exempel.invalid/a', 'bord.glb', '/a b', '/a?b', '/a#b', '/a\n']) {
    assert.deepEqual(lasFiler({ BORDSFIL: varde, RUMSBILDER: varde, DOCKFILER: varde, FILMFILER: varde }), inga, JSON.stringify(varde));
  }
});

test('bara rörelserna i inställningen har ett spår, och utan den har ingen det', () => {
  assert.deepEqual(lasSparen({ DOCKSPAR: 'vila.A1-A1 ge-kort.p2.h1.k3.A2.3-A2.3' }), ['vila.A1-A1', 'ge-kort.p2.h1.k3.A2.3-A2.3']);
  for (const miljo of [{}, { DOCKSPAR: '' }, { DOCKSPAR: ' ../hemligt /rot https://ond.exempel.invalid/a ' }]) assert.deepEqual(lasSparen(miljo), [], JSON.stringify(miljo));
});
