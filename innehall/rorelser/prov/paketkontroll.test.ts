import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { provaPaket } from '../paket/kontroll.ts';
import { lasPaket, Paketfel } from '../paket/las.ts';
import { Filmfel, lasFilmhuvud } from '../paket/mp4.ts';
import { byggFilm, FILMER, minipaket, type Andring, type Kallfilm, type Lador } from './minipaket.ts';

const prova = async (mapp: string) => provaPaket(await lasPaket(mapp));

/** Felet ska säga vad som är fel, peka ut filmen med sitt avtryck, och aldrig bära ett id, ett filnamn eller mappen. */
async function nekas(mapp: string, mening: RegExp, film?: string): Promise<void> {
  const manifest = JSON.parse(readFileSync(join(mapp, 'manifest.json'), 'utf8')) as { filmer: { fil: string; id?: string; sha256: string; kategori: string }[] };
  await assert.rejects(prova(mapp), (fel) => {
    assert.ok(fel instanceof Paketfel, String(fel));
    assert.match(fel.message, mening);
    const rad = manifest.filmer.find(({ fil }) => fil === film);
    assert.equal(fel.film?.sha256, rad?.sha256);
    assert.equal(fel.film?.kategori, rad?.kategori);
    if (rad) assert.ok(fel.message.includes(rad.sha256.slice(0, 12)));
    const allt = `${fel.message} ${fel.film ? Object.values({ ...fel.film, sha256: '' }).join(' ') : ''}`;
    assert.ok(!allt.includes(mapp));
    for (const { fil, id } of manifest.filmer) assert.ok(!allt.includes(fil) && !(id && allt.split(/[\s:]/).includes(id)));
    return true;
  });
}
const iFilmen = (fil: string, lador: Partial<Lador>): Andring => ({ lador: (film: Kallfilm) => (film.fil === fil ? lador : {}) });

test('ett helt paket går igenom och ger kodningen och färgmärkningen', async (t) => {
  assert.deepEqual(await prova(minipaket(t)), {
    kodning: { profil: 100, niva: 40 },
    farg: { primarer: 1, overforing: 1, matris: 1, fulltOmfang: false },
  });
});

test('ett paket med annan storlek, bildfrekvens och kodning, och ett okänt antal, går igenom', async (t) => {
  const farg = { primarer: 9, overforing: 16, matris: 9, fulltOmfang: true };
  const mapp = minipaket(t, {
    kalla: (kalla) => Object.assign(kalla, { bild: { bredd: 640, hojd: 480 }, bilderPerSekund: 24, antal: { nytt: 7, constructor: 1 } }),
    lador: () => ({ profil: 77, niva: 31, farg }),
  });
  assert.deepEqual(await prova(mapp), { kodning: { profil: 77, niva: 31 }, farg });
});

test('en film med ett annat avtryck än manifestets nekas', async (t) => {
  const mapp = minipaket(t);
  // En enda byte bland bilderna: huvudet är detsamma.
  const bytes = readFileSync(join(mapp, FILMER.dela));
  bytes[bytes.length - 1]! ^= 1;
  writeFileSync(join(mapp, FILMER.dela), bytes);
  await nekas(mapp, /annat avtryck/, FILMER.dela);
});

const LADFEL: [string, Partial<Lador>, RegExp][] = [
  ['annat omfång i färgmärkningen', { farg: { primarer: 1, overforing: 1, matris: 1, fulltOmfang: true } }, /annan färgmärkning/],
  ['annan matris i färgmärkningen', { farg: { primarer: 1, overforing: 1, matris: 6, fulltOmfang: false } }, /annan färgmärkning/],
  ['annan kodning', { niva: 41 }, /kodad på ett annat sätt/],
  ['annan bredd', { bredd: 640 }, /den är 640 × /],
  ['annan höjd', { hojd: 480 }, / × 480, men/],
  ['en låda stss', { stss: true }, /nyckelruta/],
  ['en låda ctts', { ctts: true }, /annan ordning/],
  ['en redigeringslista som börjar senare', { redigering: 512 }, /första ruta/],
  ['fel antal bilder', { storlekar: 3 }, /den har 3 bilder/],
  ['fel antal tider', { tider: 3 }, /och 3 tider/],
  ['fel bildfrekvens', { bilderPerSekund: 25 }, /inte 30 bilder per sekund/],
];
for (const [namn, lador, mening] of LADFEL) {
  test(`en film nekas: ${namn}`, async (t) => nekas(minipaket(t, iFilmen(FILMER.vantan, lador)), mening, FILMER.vantan));
}

test('en film med ett ljudspår, två bildspår eller en tom rad först i redigeringslistan nekas', async (t) => {
  const dubblera = (film: Buffer, typ: string, byt: (kopia: Buffer) => void): Buffer => {
    const [ftyp, moov, ...resten] = toppen(film) as [Buffer, Buffer, ...Buffer[]];
    const fran = moov.indexOf(typ) - 4;
    const kopia = Buffer.from(moov.subarray(fran, fran + moov.readUInt32BE(fran)));
    byt(kopia);
    const ny = Buffer.concat([moov, kopia]);
    ny.writeUInt32BE(ny.length, 0);
    return Buffer.concat([ftyp, ny, ...resten]);
  };
  const tomRad = (film: Buffer): Buffer => {
    const ny = Buffer.from(film);
    ny.writeInt32BE(-1, ny.indexOf('elst') + 16);
    return ny;
  };
  const fall: [(film: Buffer) => Buffer, RegExp][] = [
    [(film) => dubblera(film, 'trak', (kopia) => kopia.write('soun', kopia.indexOf('vide'), 'latin1')), /har 2 spår/],
    [(film) => dubblera(film, 'trak', () => {}), /ska ha ett bildspår/],
    [tomRad, /första ruta/],
  ];
  for (const [byt, mening] of fall) {
    const mapp = minipaket(t);
    const bytes = byt(readFileSync(join(mapp, FILMER.vantan)));
    writeFileSync(join(mapp, FILMER.vantan), bytes);
    const manifest = JSON.parse(readFileSync(join(mapp, 'manifest.json'), 'utf8'));
    manifest.filmer.find((f: any) => f.fil === FILMER.vantan).sha256 = createHash('sha256').update(bytes).digest('hex');
    writeFileSync(join(mapp, 'manifest.json'), JSON.stringify(manifest));
    await nekas(mapp, mening, FILMER.vantan);
  }
});

test('fel längd på en lista som manifestet räknar nekas', async (t) => {
  await nekas(minipaket(t, { filer: ({ manifest }) => (manifest.antal.filmer += 1) }), /en lista har/);
  await nekas(minipaket(t, { filer: ({ manifest }) => manifest.bilder.pop() }), /en lista har/);
});

test('ett paket utan filmer nekas', async (t) => {
  await nekas(minipaket(t, { filer: ({ manifest }) => Object.assign(manifest, { filmer: [], antal: {} }) }), /inga filmer/);
});

test('fel antal poster i spåret nekas', async (t) => {
  await nekas(minipaket(t, { filer: ({ rorelser }) => (rorelser.antal += 1) }), /Spåret ska ha/);
});

test('en bild utan post i spåret nekas', async (t) => {
  let bild = 0;
  const mapp = minipaket(t, {
    kalla: ({ filmer, poster }) => {
      bild = filmer.find(({ fil }) => fil === FILMER.parkerad)!.bilder[2]!;
      poster.splice(poster.findIndex(({ id }) => id === bild), 1);
    },
  });
  await nekas(mapp, /saknas i spåret/, FILMER.parkerad);
});

test('en film som inte börjar eller slutar i sin ställning nekas', async (t) => {
  const film = (filmer: { fil: string }[]): any => filmer.find(({ fil }) => fil === FILMER.vantan);
  await nekas(minipaket(t, { kalla: ({ filmer }) => (film(filmer).fran = 'A1.2') }), /börjar inte/, FILMER.vantan);
  await nekas(minipaket(t, { kalla: ({ filmer }) => (film(filmer).till = 'A1.2') }), /slutar inte/, FILMER.vantan);
  // Bara underlaget säger en annan bild, och sedan bara manifestet.
  const iUnderlaget = (rorelser: any): number[] => rorelser.filmer.find(({ path }: any) => path === FILMER.vantan).ids;
  await nekas(minipaket(t, { filer: ({ rorelser }) => (iUnderlaget(rorelser)[0] = iUnderlaget(rorelser)[1]!) }), /börjar inte/, FILMER.vantan);
  await nekas(minipaket(t, { filer: ({ rorelser }) => iUnderlaget(rorelser).splice(-1, 1, iUnderlaget(rorelser)[1]!) }), /slutar inte/, FILMER.vantan);
  await nekas(minipaket(t, { filer: ({ manifest }) => (film(manifest.filmer).franId += 1) }), /börjar inte/, FILMER.vantan);
  await nekas(minipaket(t, { filer: ({ manifest }) => (film(manifest.filmer).tillId += 1) }), /slutar inte/, FILMER.vantan);
});

/** Minipaketets delning med ett annat id, och en till när `fler` finns. */
const delning = (id: string, fler?: string): Andring => ({
  kalla: ({ filmer }) => {
    const film = filmer.find(({ fil }) => fil === FILMER.dela)!;
    film.id = id;
    if (fler) filmer.push({ ...film, fil: TILL, id: fler });
  },
});
const TILL = 'L2/prov/film-13.mp4';
/** Manifestets uppgift om källhanden på en av filmerna. */
const sager = (fil: string, franHand: unknown, andring: Andring = {}): Andring => ({
  ...andring, filer: ({ manifest }) => { manifest.filmer.find((film: { fil: string }) => film.fil === fil).franHand = franHand; },
});

test('delningar från olika händer går igenom, också när manifestet säger källhanden', async (t) => {
  for (const andring of [
    delning('split-P2H2-fran-H1'), delning('split-P2H3', 'split-P2H3-fran-H1'), delning('split-P2H4-fran-H2', 'split-P2H4-fran-H1'),
    sager(FILMER.dela, 1), sager(FILMER.dela, null), sager(FILMER.drag, null), sager(FILMER.dela, 1, delning('split-P2H3-fran-H1')),
  ]) assert.equal((await prova(minipaket(t, andring))).kodning.profil, 100);
});

test('en delning vars källhand inte duger, och två med samma väg, nekas', async (t) => {
  for (const id of ['split-P2H2-fran-H2', 'split-P2H3-fran-H4', 'split-P2H3-fran-H0', 'split-P2H1']) await nekas(minipaket(t, delning(id)), /ska vara lägre än handen som får det/, FILMER.dela);
  for (const [id, fler] of [['split-P2H2', 'split-P2H2'], ['split-P2H3', 'split-P2H3-fran-H2'], ['split-P2H3-fran-H1', 'split-P2H3-fran-H1']] as const) {
    await nekas(minipaket(t, delning(id, fler)), /en annan delning har samma plats/, TILL);
  }
});

test('säger manifestet en annan källhand än id:t, eller en på något annat än en delning, nekas paketet', async (t) => {
  await nekas(minipaket(t, sager(FILMER.dela, 2)), /inte samma hand/, FILMER.dela);
  await nekas(minipaket(t, sager(FILMER.dela, 2, delning('split-P2H3-fran-H1'))), /inte samma hand/, FILMER.dela);
  for (const fil of [FILMER.drag, FILMER.giv, FILMER.okand, FILMER.serie]) await nekas(minipaket(t, sager(fil, 1)), /ingen delning/, fil);
  for (const fel of ['1', 0, 1.5, [1]]) await nekas(minipaket(t, sager(FILMER.dela, fel)), /handen som kortet tas från har fel form/, FILMER.dela);
});

/** Lägger uppgifter till manifestets rad för en film. `id` byter filmens id först, också i underlaget. */
const medUppgifter = (fil: string, uppgifter: Record<string, unknown>, id?: string): Andring => ({
  kalla: ({ filmer }) => { if (id) filmer.find((film) => film.fil === fil)!.id = id; },
  filer: ({ manifest }) => { Object.assign(manifest.filmer.find((film: { fil: string }) => film.fil === fil), uppgifter); },
});
const MARKER = 'marker-prov-ut-p2';
/** Hela raden av uppgifter, som ett paket med egna fält skriver dem: tomma fält är null. */
const TOMMA = { handling: null, plats: null, hand: null, kort: null, riktning: null, variant: null };

test('uppgifter som säger samma sak som id:t går igenom, och null är detsamma som ingen uppgift', async (t) => {
  for (const [fil, uppgifter, id] of [
    [FILMER.giv, { handling: 'ge-kort', plats: 2, hand: 1, kort: 1, variant: 'original' }],
    [FILMER.hem, { handling: 'hand-hem', plats: 2, hand: 1, kort: 1 }],
    [FILMER.dela, { handling: 'dela', plats: 2, hand: 2, franHand: 1 }],
    [FILMER.drag, { handling: 'dra-kort' }],
    [FILMER.parkerad, { handling: 'marker', plats: 2, riktning: 'ut' }, MARKER],
    [FILMER.giv, {}],
    [FILMER.okand, {}],
  ] as const) assert.equal((await prova(minipaket(t, medUppgifter(fil, { ...TOMMA, ...uppgifter }, id)))).kodning.profil, 100, fil);
});

test('varje uppgift som skiljer från id:t nekar paketet, och felet säger fältet men inte värdet', async (t) => {
  for (const [falt, varde, fil, id] of [
    ['handling', 'provord', FILMER.giv], ['plats', 7, FILMER.giv], ['hand', 4, FILMER.giv], ['kort', 97, FILMER.giv], ['riktning', 'in', FILMER.parkerad, MARKER],
    // Handen på väg hem är ingen giv, fast id:t är kortets.
    ['handling', 'ge-kort', FILMER.hem],
    // Id:t säger inget mål alls, så varje uppgift om ett mål skiljer.
    ['plats', 7, FILMER.drag], ['riktning', 'ut', FILMER.drag],
  ] as const) {
    const mapp = minipaket(t, medUppgifter(fil, { [falt]: varde }, id));
    await nekas(mapp, new RegExp(`: fältet ${falt} i manifestet säger inte samma sak som filmens id och ställningar\\.$`), fil);
    await assert.rejects(prova(mapp), (fel: Error) => !fel.message.split(/[\s:.]+/).includes(String(varde)));
  }
});

test('en otolkad film nekas inte av sina uppgifter', async (t) => {
  const uppgifter = { handling: 'provord', plats: 7, hand: 4, kort: 97, riktning: 'ut', variant: 'original' };
  for (const fil of [FILMER.okand, FILMER.serie]) assert.equal((await prova(minipaket(t, medUppgifter(fil, uppgifter)))).kodning.profil, 100);
});

test('en annan variant än originalet nekas, också på en otolkad film', async (t) => {
  for (const fil of [FILMER.giv, FILMER.okand]) await nekas(minipaket(t, medUppgifter(fil, { variant: 'provord' })), /: den är en variant, och listan tar inte emot varianter ännu\.$/, fil);
});

test('en uppgift med fel form nekas, också på en otolkad film', async (t) => {
  for (const [falt, varden] of Object.entries({
    handling: ['fri text', 7, ''], plats: ['2', 0, 1.5, [2]], hand: ['1', 0, true], kort: ['1', 0, -1], riktning: [1, 'fri text'], variant: [false, 'fri text'],
  })) for (const varde of varden) await nekas(minipaket(t, medUppgifter(FILMER.okand, { [falt]: varde })), new RegExp(`: fältet ${falt} i manifestet har fel form\\.$`), FILMER.okand);
});

test('en del med andra bilder än källans utsnitt nekas', async (t) => {
  const mapp = minipaket(t, { filer: ({ manifest }) => (manifest.filmer.find((f: any) => f.fil === FILMER.byte).start -= 1) });
  await nekas(mapp, /andra bilder/, FILMER.byte);
});

test('två filmer med samma avtryck nekas', async (t) => {
  const mapp = minipaket(t, { filer: ({ manifest }) => (manifest.filmer.at(-1).sha256 = manifest.filmer[0].sha256) });
  await assert.rejects(prova(mapp), /samma avtryck/);
});

test('ett okänt schema nekas', async (t) => {
  await assert.rejects(prova(minipaket(t, { filer: ({ manifest }) => (manifest.schema = 2) })), /schema är okänt/);
});

test('en kategori, en mapp och en ställning med otillåtna tecken nekas utan att skrivas ut', async (t) => {
  const andringar: Andring[] = [
    { kalla: ({ filmer }) => (filmer.at(-1)!.kategori = 'fri text') },
    { kalla: ({ filmer }) => (filmer.at(-1)!.fil = 'fri text/prov-11.mp4') },
    { kalla: ({ poser }) => (poser['fri text'] = poser['A1']!) },
  ];
  for (const andring of andringar) {
    await assert.rejects(prova(minipaket(t, andring)), (fel) => fel instanceof Paketfel && !/fri text/.test(JSON.stringify([fel.message, fel.film])));
  }
});

test('en sökväg ut ur mappen nekas', async (t) => {
  const mapp = minipaket(t, { filer: ({ manifest }) => (manifest.filmer.at(-1).fil = 'L1/../../utanfor.mp4') });
  await assert.rejects(prova(mapp), (fel) => fel instanceof Paketfel && !/utanfor/.test(fel.message));
});

// Lådläsaren för sig.

const LADOR: Lador = {
  bredd: 640, hojd: 480, bilderPerSekund: 24, tider: 5, storlekar: 5, profil: 100, niva: 40,
  farg: { primarer: 1, overforing: 1, matris: 1, fulltOmfang: false }, stss: false, ctts: false, redigering: 0,
};
function skrivFilm(t: TestContext, bytes: Buffer): string {
  const mapp = mkdtempSync(join(tmpdir(), 'mp4-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  writeFileSync(join(mapp, 'film.mp4'), bytes);
  return join(mapp, 'film.mp4');
}
/** Filmens lådor på översta nivån, i filens ordning. */
function toppen(film: Buffer): Buffer[] {
  const lador: Buffer[] = [];
  for (let fran = 0; fran < film.length; fran += lador.at(-1)!.length) lador.push(film.subarray(fran, fran + film.readUInt32BE(fran)));
  return lador;
}

test('lådan moov hittas före och efter mdat, och storlekar i 64 bitar och till filens slut går att läsa', async (t) => {
  const film = byggFilm(LADOR, 'film');
  const vantat = await lasFilmhuvud(skrivFilm(t, film));
  assert.equal(vantat.bilder, 5);
  assert.deepEqual(vantat.redigering, [0]);
  const [ftyp, moov, , mdat] = toppen(film) as [Buffer, Buffer, Buffer, Buffer];
  const lang = Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from('mdat'), Buffer.alloc(8), mdat.subarray(8)]);
  lang.writeBigUInt64BE(BigInt(lang.length), 8);
  const tillSlutet = Buffer.concat([Buffer.alloc(4), mdat.subarray(4)]);
  for (const lador of [[ftyp, mdat, moov], [ftyp, lang, moov], [ftyp, moov, tillSlutet]]) {
    assert.deepEqual(await lasFilmhuvud(skrivFilm(t, Buffer.concat(lador))), vantat);
  }
});

test('en avhuggen film, en film utan moov och en med fel storlek på en låda ger en mening och inget annat', async (t) => {
  const film = byggFilm(LADOR, 'film');
  const [ftyp, moov, , mdat] = toppen(film) as [Buffer, Buffer, Buffer, Buffer];
  const kort = Buffer.from(film);
  kort.writeUInt32BE(4, 0);
  for (const bytes of [film.subarray(0, film.length - 1), film.subarray(0, ftyp.length + 5), Buffer.concat([ftyp, mdat]), Buffer.concat([ftyp, moov, moov]), kort, Buffer.alloc(0)]) {
    await assert.rejects(lasFilmhuvud(skrivFilm(t, bytes)), Filmfel);
  }
});
