// En påhittad person med allt som kan höra till en: samtycke, underlag, docka, dockbygge, egen rörelse, film, beställning, jobb, köp,
// låsta scener och spel. Person B är grannen, med samma saker. Fixturens rörelser, bord och bakgrunder delas av båda.
//
// Allt är klart från början utom filerna, så ett prov lägger till det enda som ska stoppa raderingen. Personens namn står i
// varje fält som människor skriver. Slug och sökväg bär aldrig ett namn, som i studion.
import { createHash } from 'node:crypto';
import { ID } from '@scout/prov-fixtur';
import type { Databaspool, Fragare, Rad } from '../typer.ts';
import { bestallning, jobb, KORS, kop, LEVERANTOR } from './hjalp-bestallning.ts';
import { FILMDEALER, KLIPP, kopiera, laggIn, laggInFilm, scenversion, SOM_STILLBILD, somFilm } from './hjalp-film.ts';

const { a: bolagA, b: bolagB, scout } = ID.bolag;
const { scen1 } = ID.scener;
const av = ID.konton.scout;

/** Samtyckets text och hur det lämnades. */
export const SAMTYCKE = { text_version: 'samtycke-1', how: 'skriftligt' };

/** Filerna: nummer, slag, lager och ändelse. En fil i det publika lagret kan aldrig bära en person. */
const FILER = {
  samtycke: [101, 'personer', 'blob', 'pdf'],
  skanning: [102, 'personer', 'blob', 'webm'],
  bild: [103, 'personer', 'blob', 'webp'],
  /** Bara märkt med personen. Ingen rad pekar på den. */
  original: [104, 'personer', 'blob', 'png'],
  docka: [105, 'dockor', 'blob', 'glb'],
  dator: [106, 'dockor', 'public', 'glb'],
  telefon: [107, 'dockor', 'public', 'glb'],
  bakadVila: [108, 'rorelser', 'public', 'glb'],
  bakadKort: [109, 'rorelser', 'public', 'glb'],
  bakadEgen: [110, 'rorelser', 'blob', 'glb'],
  egen: [111, 'rorelser', 'blob', 'json'],
  egenReferens: [112, 'rorelser', 'blob', 'mp4'],
  stillbild: [113, 'scener', 'public', 'webp'],
  filmstillbild: [114, 'scener', 'public', 'webp'],
  tagning: [115, 'filmklipp', 'blob', 'mp4'],
  referens: [116, 'filmklipp', 'blob', 'mp4'],
  bearbetad: [117, 'filmklipp', 'blob', 'mp4'],
  film: [118, 'filmklipp', 'public', 'mp4'],
  spar: [119, 'filmklipp', 'public', 'json'],
  dockruta: [120, 'filmklipp', 'blob', 'png'],
  ankarbild: [121, 'filmklipp', 'blob', 'png'],
  /** Stillbilden ur tagningen. Scenens heter stillbild. */
  tagningsbild: [122, 'filmklipp', 'blob', 'png'],
  /** Dockbyggets tre: en färdig yta, en köpt vy och mätningen. */
  byggyta: [123, 'dockor', 'blob', 'glb'],
  byggvy: [124, 'personer', 'blob', 'png'],
  matning: [125, 'personer', 'blob', 'json'],
} as const;
export type Filnamn = keyof typeof FILER;
export const FILNAMN = Object.keys(FILER) as Filnamn[];

const SPEL = {
  /** Scouts öppna spel, döpt efter scenen, med en gammal adress. */
  scout: 201,
  film: 202,
  /** Visar personen bara genom scenens stillbild. */
  stillbild: 203,
  /** Ett utkast som har en version. */
  utkast: 204,
  /** Visade dealern i version 1. Version 2 är fixturens scen. */
  harVisat: 205,
  borttaget: 206,
  /** Två andra bolags spel: ett öppet, och ett som bolaget självt har pausat. */
  bolagA: 207,
  bolagB: 208,
} as const;
export type Spelnamn = keyof typeof SPEL;
export const SPELNAMN = Object.keys(SPEL) as Spelnamn[];

function nyPerson(bokstav: 'a' | 'b') {
  const id = (nr: number): string => `00000000-0000-4000-8000-0000000${bokstav}0${nr}`;
  const alla = <N extends string>(nummer: Record<N, number>): Record<N, string> =>
    Object.fromEntries(Object.entries<number>(nummer).map(([namn, nr]) => [namn, id(nr)])) as Record<N, string>;
  return {
    /** Ett eget id i personens serie. Numren 100 till 399 är tagna, 900 till 999 är provens egna. */
    id,
    person: id(301),
    namn: `Person ${bokstav.toUpperCase()}`,
    /** Namnet som det blir i en adress. */
    adress: `person-${bokstav}`,
    /** Början på varje slug. Den säger inget om vem det är. */
    slug: `q7${bokstav}`,
    dealer: id(302),
    filmdealer: id(303),
    rorelse: id(304),
    schema: id(305),
    klipp: id(306),
    bestallning: id(307),
    ankarbild: id(308),
    tagning: id(309),
    /** utkast har ingen låst version. Bara dess utkast nämner dealern. */
    scen: alla({ docka: 311, film: 312, stillbild: 313, utkast: 314 }),
    /** Bygget, och jobbet radera-person, som borjaRadera skapar. */
    jobb: alla({ bygge: 321, radera: 322 }),
    kop: alla({ klart: 331, utanNummer: 332 }),
    samtycke: id(341),
    underlag: alla({ skanning: 342, bild: 343 }),
    /** Dockans bygge, som är stängt, och raderna om dess filer. */
    dockbygge: id(351),
    byggrad: alla({ yta: 352, vy: 353, matning: 354 }),
    fil: Object.fromEntries(FILNAMN.map((namn) => [namn, id(FILER[namn][0])])) as Record<Filnamn, string>,
    spel: alla(SPEL),
  };
}
export type Person = ReturnType<typeof nyPerson>;
export const A = nyPerson('a');
export const B = nyPerson('b');

const summa = (text: string): string => createHash('sha256').update(text).digest('hex');
const TYP = { pdf: 'application/pdf', webm: 'video/webm', mp4: 'video/mp4', webp: 'image/webp', png: 'image/png', glb: 'model/gltf-binary', json: 'application/json' };
const forr = (minuter: number): string => new Date(Date.now() - minuter * 60_000).toISOString();

/** Flera satser i en transaktion som sparas. */
export async function iTransaktion(pool: Databaspool, arbete: (tx: Fragare) => Promise<unknown>): Promise<void> {
  const klient = await pool.connect();
  try {
    await klient.query('BEGIN');
    await arbete(klient);
    await klient.query('COMMIT');
  } catch (fel) {
    await klient.query('ROLLBACK');
    throw fel;
  } finally {
    klient.release();
  }
}

/** En ny fil. Personens märke följer lagret om inget annat sägs. */
export const nyFil = (fragare: Fragare, id: string, slag: string, person_id: string | null, andrat: Rad = {}): Promise<void> => {
  const sha256 = summa(id);
  return laggIn(fragare, 'studio.assets', {
    id, kind: slag, store: 'blob', path: `${slag}/${id}/${sha256}.bin`, sha256, bytes: 1024, content_type: 'application/octet-stream', person_id, ...andrat,
  });
};

/** En dealer utan person, med ett omärkt original och två publika varianter. Tar fyra id:n från nr. */
export async function dealerUtanPerson(fragare: Fragare, p: Person, nr: number, label = 'Utan person') {
  const ny = { dealer: p.id(nr), original: p.id(nr + 1), dator: p.id(nr + 2), telefon: p.id(nr + 3) };
  await laggIn(fragare, 'studio.dealers', { id: ny.dealer, slug: `${p.slug}-u${nr}`, label });
  await nyFil(fragare, ny.original, 'dockor', null);
  for (const fil of [ny.dator, ny.telefon]) await nyFil(fragare, fil, 'dockor', null, { store: 'public' });
  await kopiera(fragare, 'studio.dealer_versions', `r.dealer_id = '${p.dealer}' AND r.version = 1`, {
    dealer_id: ny.dealer, source_asset_id: ny.original, play_desktop_asset_id: ny.dator, play_mobile_asset_id: ny.telefon,
  });
  return ny;
}

/** Ett uppladdningstillstånd som har gått ut. Utan en fil med samma id är det en fil som kan ligga i lagret utan rad. */
export const nyttTillstand = (fragare: Fragare, p: Person, id: string, andrat: Rad = {}): Promise<void> => {
  const sha256 = summa(id);
  return laggIn(fragare, 'studio.upload_permits', {
    id, path: `personer/${id}/${sha256}.bin`, kind: 'personer', person_id: p.person, sha256, bytes: 1024, content_type: 'application/octet-stream',
    created_by: av, created_at: forr(60), expires_at: forr(45), ...andrat,
  });
};

/** Raden i journalen som grund/publicering skriver, med samma detaljer. */
export const spelhandelse = (fragare: Fragare, bolag: string, spel: string, action: string, detail: Rad): Promise<void> =>
  laggIn(fragare, 'identity.journal', {
    operator_id: bolag, actor_id: av, action, subject_kind: 'game', subject_id: spel, detail: JSON.stringify({ ...detail, av: { slag: 'scout' } }),
  });

const adressAv = (namn: string): string => namn.toLowerCase().replaceAll(' ', '-');

/** Ett spel med en version per scen i ordning, sin adress och en gammal, och raden i journalen. En scen utan version är dess första. */
export async function nyttSpel(
  fragare: Fragare, id: string, bolag: string, namn: string, scener: readonly (string | readonly [scen: string, version: number])[], andrat: Rad = {},
): Promise<void> {
  const lage = { status: 'live', ...andrat };
  await kopiera(fragare, 'publish.games', `r.id = '${ID.spel.oppet}'`, {
    id, operator_id: bolag, name: namn, status: 'draft', current_version: null, create_request_id: id, revision: 1,
  });
  for (const [nr, vald] of scener.entries()) {
    const [scen, version] = typeof vald === 'string' ? [vald, 1] : vald;
    await fragare.query(
      `INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [bolag, scen, av]);
    await kopiera(fragare, 'publish.game_versions', `r.game_id = '${ID.spel.oppet}' AND r.version = 1`, {
      game_id: id, version: nr + 1, operator_id: bolag, scene_id: scen, scene_version: version, request_id: id.replace('4000', `400${nr + 1}`),
    });
  }
  const kolumner = Object.entries({ current_version: scener.length, ...lage });
  await fragare.query(`UPDATE publish.games SET ${kolumner.map(([kolumn], nr) => `${kolumn} = $${nr + 2}`).join(', ')} WHERE id = $1`,
    [id, ...kolumner.map(([, varde]) => varde)]);
  const adress = adressAv(namn);
  for (const [address, state] of [[adress, lage.status === 'removed' ? 'previous' : 'current'], [`${adress}-forr`, 'previous']] as const) {
    await laggIn(fragare, 'publish.game_addresses', { operator_id: bolag, address, game_id: id, state });
  }
  await spelhandelse(fragare, bolag, id, 'game.created', { spel: 'blackjack', namn, adress: `${adress}-forr`, valuta: 'SEK' });
  await spelhandelse(fragare, bolag, id, 'game.address', { adress: { fran: `${adress}-forr`, till: adress } });
}

export interface Personval {
  /** false i en databas utan 069: då finns varken tagningen eller klippets pekare till den. */
  tagningar?: boolean;
  /** false i en databas utan 070: då finns inget dockbygge. Följer annars tagningar. */
  byggen?: boolean;
}

/** Filmen som personens klipp är kapat ur, med en stillbild och snitten i version 1. Snittens form prövas i innehall/filmklipp. */
async function laggInTagningen(fragare: Fragare, p: Person): Promise<void> {
  await fragare.query(
    `INSERT INTO studio.film_takes (id, dealer_id, order_id, camera, table_shape, method, original_asset_id, processed_asset_id,
       frames, fps, width, height, cards, measured, created_by)
     SELECT $1, v.dealer_id, $2, v.camera, v.table_shape, 'docka-filmad', $3, $4, 240, 24, 1920, 1080, 'syns-inte', '{"andel": 0.5}', $5
     FROM studio.film_dealer_versions v WHERE v.dealer_id = $6 AND v.version = 1`,
    [p.tagning, p.bestallning, p.fil.tagning, p.fil.bearbetad, av, p.filmdealer]);
  const tagningens = { take_id: p.tagning, dealer_id: p.filmdealer };
  await laggIn(fragare, 'studio.film_take_stills', { ...tagningens, frame: 10, asset_id: p.fil.tagningsbild });
  await laggIn(fragare, 'studio.film_take_cuts', { ...tagningens, version: 1, cuts: '{"form": 1, "led": []}', created_by: av });
}

/** Bygget som personens docka kom ur, med en rad per fil. Det är stängt, så ett prov kan öppna ett nytt hos samma dealer. */
async function laggInBygget(fragare: Fragare, p: Person): Promise<void> {
  await fragare.query(
    `INSERT INTO studio.doll_builds (id, dealer_id, person_id, source, rig_id, hand_profile, created_by, closed_at)
     SELECT $1, v.dealer_id, $2, 'inputs', v.rig_id, v.hand_profile, $3, now() FROM studio.dealer_versions v WHERE v.dealer_id = $4 AND v.version = 1`,
    [p.dockbygge, p.person, av, p.dealer]);
  const rader = [[p.byggrad.yta, 'yta', null, p.fil.byggyta], [p.byggrad.vy, 'vy', 'fram', p.fil.byggvy], [p.byggrad.matning, 'matning', null, p.fil.matning]] as const;
  for (const [id, kind, view, asset_id] of rader) await laggIn(fragare, 'studio.doll_build_files', { id, build_id: p.dockbygge, dealer_id: p.dealer, kind, view, asset_id });
}

async function laggInStudion(fragare: Fragare, p: Person, { tagningar = true, byggen = tagningar }: Personval): Promise<void> {
  const dockversion = `r.dealer_id = (SELECT s.dealer_id FROM studio.scene_versions s WHERE s.scene_id = '${scen1}' AND s.version = 1)`;
  await laggIn(fragare, 'studio.persons', { id: p.person, slug: `${p.slug}-p`, label: p.namn, created_by: av });
  for (const namn of FILNAMN) {
    const [, slag, store, andelse] = FILER[namn];
    await nyFil(fragare, p.fil[namn], slag, store === 'blob' ? p.person : null, {
      store, path: `${slag}/${p.fil[namn]}/${summa(p.fil[namn])}.${andelse}`, content_type: TYP[andelse],
    });
  }
  await nyttTillstand(fragare, p, p.fil.skanning, { finished_at: forr(50) });
  await laggIn(fragare, 'studio.person_consents', {
    id: p.samtycke, person_id: p.person, scope: 'docka-och-film', document_asset_id: p.fil.samtycke, given_at: forr(90), recorded_by: av, ...SAMTYCKE,
  });
  await laggIn(fragare, 'studio.person_inputs', { id: p.underlag.skanning, person_id: p.person, kind: 'scan', asset_id: p.fil.skanning });
  await laggIn(fragare, 'studio.person_inputs', { id: p.underlag.bild, person_id: p.person, kind: 'image', asset_id: p.fil.bild, view: 'fram', selected: true });

  await laggIn(fragare, 'studio.dealers', { id: p.dealer, kind: 'docka', slug: `${p.slug}-d`, label: p.namn, person_id: p.person, status: 'ready' });
  await laggIn(fragare, 'studio.dealers', { id: p.filmdealer, kind: 'film', slug: `${p.slug}-f`, label: `${p.namn} film`, person_id: p.person, status: 'ready' });
  await kopiera(fragare, 'studio.dealer_versions', `${dockversion} AND r.version = 1`, {
    dealer_id: p.dealer, source_asset_id: p.fil.docka, play_desktop_asset_id: p.fil.dator, play_mobile_asset_id: p.fil.telefon,
  });
  if (byggen) await laggInBygget(fragare, p);
  // Den egna rörelsen, och ett schema med den och paketets två.
  await laggIn(fragare, 'studio.motions', { id: p.rorelse, slug: `${p.slug}-r`, label: `${p.namn} vinkar`, action: 'vinka', dealer_id: p.dealer });
  await kopiera(fragare, 'studio.motion_versions', "r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = 'vila')", {
    motion_id: p.rorelse, asset_id: p.fil.egen, reference_asset_id: p.fil.egenReferens, source: 'film', remarks: `Filmad med ${p.namn}`,
  });
  const fixturschema = `(SELECT s.schedule_id FROM studio.scene_versions s WHERE s.scene_id = '${scen1}' AND s.version = 1)`;
  await kopiera(fragare, 'studio.motion_schedules', `r.id = ${fixturschema} AND r.version = 1`, { id: p.schema });
  await kopiera(fragare, 'studio.motion_schedule_items', `r.schedule_id = ${fixturschema} AND r.schedule_version = 1`, { schedule_id: p.schema });
  await laggIn(fragare, 'studio.motion_schedule_items', {
    schedule_id: p.schema, schedule_version: 1, position: 3, level: 2, action: 'vinka', required: false, motion_id: p.rorelse, motion_version: 1,
  });
  for (const [slug, fil] of [['vila', p.fil.bakadVila], ['kort-1', p.fil.bakadKort]] as const) {
    await kopiera(fragare, 'studio.motion_bakes', `${dockversion} AND r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = '${slug}')`,
      { dealer_id: p.dealer, asset_id: fil });
  }
  await kopiera(fragare, 'studio.motion_bakes', `r.dealer_id = '${p.dealer}' AND r.asset_id = '${p.fil.bakadVila}'`,
    { motion_id: p.rorelse, asset_id: p.fil.bakadEgen });

  // Beställningen, bygget och köpen. Allt är avslutat, och leverantören har raderat det köpta.
  await bestallning(fragare, 0, {
    id: p.bestallning, request_key: p.bestallning, dealer_id: p.filmdealer, person_id: p.person, note: `${p.namn} ska le mer`,
  });
  await jobb(fragare, 0, {
    id: p.jobb.bygge, order_id: p.bestallning, person_id: p.person, target_key: `klipp:${p.klipp}`, status: 'succeeded', attempts: 1,
    worker_id: 'arbetare-1', started_at: forr(40), heartbeat_at: forr(31), finished_at: forr(30),
  });
  await laggIn(fragare, 'studio.job_workdirs', { job_id: p.jobb.bygge, worker_id: 'arbetare-1', opened_at: forr(40), cleared_at: forr(29) });
  const kopet = { job_id: p.jobb.bygge, dealer_id: p.filmdealer, person_id: p.person, finished_at: forr(30) };
  await kop(fragare, 0, 0, {
    ...kopet, id: p.kop.klart, step: 'steg-1', state: 'succeeded', credits_max: 12, credits_charged: 11, provider_task_id: `uppgift-${p.slug}`,
    provider_erased_at: forr(20), provider_erasure: '{"svar": 204}',
  });
  // Föll innan leverantören svarade med ett nummer: där finns inget att radera.
  await kop(fragare, 0, 0, { ...kopet, id: p.kop.utanNummer, step: 'steg-2', state: 'failed' });

  await kopiera(fragare, 'studio.film_dealer_versions', `r.dealer_id = '${FILMDEALER}' AND r.version = 1`, { dealer_id: p.filmdealer });
  if (tagningar) await laggInTagningen(fragare, p);
  await kopiera(fragare, 'studio.film_clips', `r.id = '${KLIPP.forsta}'`, {
    ...(tagningar ? { take_id: p.tagning, cut_version: 1, cut_position: 1 } : {}),
    id: p.klipp, dealer_id: p.filmdealer, order_id: p.bestallning, remarks: `${p.namn} blinkar`, original_asset_id: p.fil.tagning,
    reference_asset_id: p.fil.referens, processed_asset_id: p.fil.bearbetad, film_asset_id: p.fil.film, track_asset_id: p.fil.spar,
  });
  await laggIn(fragare, 'studio.film_dealer_clips', {
    dealer_id: p.filmdealer, dealer_version: 1, position: 1, clip_id: p.klipp, choice: 'variant', description: `${p.namn} ger kortet`, mood: p.namn,
    suffix: p.adress,
  });
  // Dockans ruta ur paketets vila, och bilden av filmdealern som bygget gjorde ur den.
  await fragare.query(
    `INSERT INTO studio.film_anchor_images (id, dealer_id, anchor, anchor_version, seat, hand, card, camera, table_shape, light,
       motion_id, motion_version, motion_frame, dock_asset_id, image_asset_id, job_id)
     SELECT $1, c.dealer_id, c.start_anchor, c.start_anchor_version, c.seat, c.hand, c.card, c.camera, c.table_shape, 'ljus-1',
       m.id, 1, 12, $2, $3, $4
     FROM studio.film_clips c JOIN studio.motions m ON m.slug = 'vila' WHERE c.id = $5`,
    [p.ankarbild, p.fil.dockruta, p.fil.ankarbild, p.jobb.bygge, p.klipp]);
}

async function laggInScenerna(fragare: Fragare, p: Person): Promise<void> {
  const docka = { dealer_id: p.dealer, schedule_id: p.schema, still_asset_id: p.fil.stillbild };
  const scener: readonly (readonly [string, string, Rad])[] = [
    [p.scen.docka, p.namn, docka],
    [p.scen.film, `${p.namn} film`, { ...somFilm(1), film_dealer_id: p.filmdealer, still_asset_id: p.fil.filmstillbild }],
    // Scenen har ingen dealer, men bilden är av personen.
    [p.scen.stillbild, `${p.namn} bild`, { ...SOM_STILLBILD, still_asset_id: p.fil.stillbild }],
  ];
  for (const [id, label, andrat] of scener) {
    await laggIn(fragare, 'studio.scenes', { id, label, draft: JSON.stringify({ namn: label, dealerId: andrat.dealer_id ?? null }), created_by: av });
    await scenversion(fragare, 1, { scene_id: id, ...andrat });
  }
  await laggIn(fragare, 'studio.scenes', { id: p.scen.utkast, label: `${p.namn} sen`, draft: JSON.stringify({ dealerId: p.dealer }), created_by: av });
  const { namn } = p;
  await nyttSpel(fragare, p.spel.scout, scout, namn, [p.scen.docka]);
  await nyttSpel(fragare, p.spel.film, scout, `${namn} film`, [p.scen.film]);
  await nyttSpel(fragare, p.spel.stillbild, scout, `${namn} bild`, [p.scen.stillbild]);
  await nyttSpel(fragare, p.spel.utkast, scout, `${namn} utkast`, [p.scen.docka], { status: 'draft' });
  await nyttSpel(fragare, p.spel.harVisat, scout, `${namn} igen`, [p.scen.docka, scen1]);
  await nyttSpel(fragare, p.spel.borttaget, scout, `${namn} slut`, [p.scen.docka], { status: 'removed', removed_at: forr(5) });
  await nyttSpel(fragare, p.spel.bolagA, bolagA, `Bord med ${namn}`, [p.scen.docka]);
  await nyttSpel(fragare, p.spel.bolagB, bolagB, `Hos B med ${namn}`, [p.scen.docka], { status: 'paused', paused_by: 'operator' });
}

/** Person A och grannen, person B. Kräver fixturen. */
export async function laggInPersoner(fragare: Fragare, val: Personval = {}): Promise<void> {
  await laggInFilm(fragare);
  for (const p of [A, B]) {
    await laggInStudion(fragare, p, val);
    await laggInScenerna(fragare, p);
  }
}

/** Som studion börjar en radering, men jobbet är redan hämtat av en arbetare. Det bär inget: databasen hittar spelen själv. */
export async function borjaRadera(fragare: Fragare, p: Person, andrat: Rad = {}): Promise<void> {
  await fragare.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [p.person]);
  await jobb(fragare, 0, { id: p.jobb.radera, kind: 'radera-person', person_id: p.person, ...andrat });
  await fragare.query(`UPDATE studio.jobs SET ${KORS} WHERE id = $1 AND status = 'queued'`, [p.jobb.radera]);
}

/** Dealerworkerns steg mellan de två anropen: varje fil begärs bort och är sedan borta. Går efter listan här, inte vyn. */
export async function taBortFilerna(fragare: Fragare, p: Person, utom: readonly Filnamn[] = []): Promise<void> {
  const ids = FILNAMN.filter((namn) => !utom.includes(namn)).map((namn) => p.fil[namn]);
  await fragare.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = ANY ($1::uuid[]) AND delete_requested_at IS NULL', [ids]);
  await fragare.query('UPDATE studio.assets SET deleted_at = now() WHERE id = ANY ($1::uuid[]) AND deleted_at IS NULL', [ids]);
}

export interface Raderingsrad extends Rad {
  done: boolean;
  files_left: number;
  permits_left: number;
  purchases_left: number;
  jobs_left: number;
  workdirs_left: number;
}
export async function radera(fragare: Fragare, p: Person, jobbId: string = p.jobb.radera): Promise<Raderingsrad> {
  const { rows } = await fragare.query<Raderingsrad>('SELECT * FROM studio.erase_person($1, $2)', [p.person, jobbId]);
  if (rows.length !== 1) throw new Error(`erase_person svarade med ${rows.length} rader.`);
  return rows[0]!;
}

/** Ett köp till, i ett eget jobb. Leverantören har inte raderat det. */
export async function nyttKop(fragare: Fragare, p: Person, nr: number, andrat: Rad = {}): Promise<void> {
  await kop(fragare, 0, 0, {
    id: p.id(nr), job_id: p.jobb.bygge, step: `steg-${nr}`, dealer_id: p.filmdealer, person_id: p.person, provider: LEVERANTOR,
    state: 'succeeded', credits_charged: 5, provider_task_id: `uppgift-${nr}`, finished_at: forr(10), ...andrat,
  });
}

/** Allt i databasen: tabell och nyckel till raden. Räcker för att visa vad en ändring rörde, och vad den lät bli. */
export type Bild = ReadonlyMap<string, Rad>;
export async function bild(admin: Fragare): Promise<Bild> {
  const { rows: tabeller } = await admin.query<{ tabell: string; nyckel: string }>(
    `SELECT i.indrelid::regclass::text AS tabell,
       (SELECT string_agg(format('r.%I', a.attname), ', ' ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::smallint[])) AS nyckel
     FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE i.indisprimary AND n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops') ORDER BY 1`);
  const alla = new Map<string, Rad>();
  for (const { tabell, nyckel } of tabeller) {
    const { rows } = await admin.query<{ id: string; rad: Rad }>(`SELECT concat_ws(' ', ${nyckel}) AS id, to_jsonb(r) AS rad FROM ${tabell} r`);
    for (const { id, rad } of rows) alla.set(`${tabell} ${id}`, rad);
  }
  return alla;
}

/** Raderna som skiljer, med de ändrade kolumnerna, `ny` eller `borta`. */
export function skillnad(fore: Bild, efter: Bild): Record<string, string> {
  const skiljer: Record<string, string> = {};
  for (const [namn, rad] of efter) {
    const forr = fore.get(namn);
    const kolumner = Object.keys(rad).filter((kolumn) => forr && JSON.stringify(rad[kolumn]) !== JSON.stringify(forr[kolumn]));
    if (!forr) skiljer[namn] = 'ny';
    else if (kolumner.length > 0) skiljer[namn] = kolumner.sort().join(' ');
  }
  for (const namn of fore.keys()) if (!efter.has(namn)) skiljer[namn] = 'borta';
  return skiljer;
}
