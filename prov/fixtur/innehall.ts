// Raderna i fixturen, i den ordning de läggs in. Kolumnerna heter som i grund/databas/schema.
// Beloppen är hela ören. Alla beteckningar är neutrala, och en ny ska in i listan i innehall.test.ts.
import { createHash } from 'node:crypto';
import type { Losenordshash, Rad } from '@scout/grund-databas';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { ID } from './id.ts';
import { NU } from './klocka.ts';
import type { Fixturid } from './typer.ts';

/** Gäller alla konton i fixturen. Bara ett provvärde: laggInFixtur() nekar allt utom en provdatabas. */
export const PROVLOSENORD = 'fixturens provord 1';

/** Inloggningsnamnet för varje konto, med samma nycklar som ID.konton och ID.spelare. */
export const INLOGGNING: Readonly<Record<keyof Fixturid['konton'] | keyof Fixturid['spelare'], string>> = {
  scout: 'scout-admin',
  aAdmin: 'a-admin',
  aLasare: 'a-lasare',
  bAdmin: 'b-admin',
  bLasare: 'b-lasare',
  avstangtMedlemskap: 'a-avstangd',
  scout1: 'spelare-scout-1',
  scout2: 'spelare-scout-2',
  a1: 'spelare-a1',
  a2: 'spelare-a2',
  b1: 'spelare-b1',
  b2: 'spelare-b2',
  avstangt1: 'spelare-c1',
  avstangt2: 'spelare-c2',
};

export interface Tabellrader {
  readonly tabell: string;
  readonly rader: readonly Rad[];
}

const TIMME = 3_600_000;
const forNu = (timmar: number): string => new Date(NU.getTime() - timmar * TIMME).toISOString();
const SKAPAD = forNu(24);

const STARTKREDIT = 100_000;

// Kedjan bakom scenerna. Proven når delarna genom scenversionen, så id:na behövs bara här.
const del = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const FIL = {
  rigg: del(601),
  docka1: del(602),
  docka1Dator: del(603),
  docka1Telefon: del(604),
  docka2: del(605),
  docka2Dator: del(606),
  docka2Telefon: del(607),
  sparVila: del(608),
  sparKort: del(609),
  bakad1Vila: del(610),
  bakad1Kort: del(611),
  bakad2Vila: del(612),
  bakad2Kort: del(613),
  bakgrund1: del(614),
  bakgrund2: del(615),
  stol: del(616),
  stillbild1: del(617),
  stillbild2: del(618),
};
const RIGG = del(701);
const DEALER = { d1: del(702), d2: del(703) };
const RORELSE = { vila: del(704), kort: del(705) };
const SCHEMA = del(706);
const BORDSUTSEENDE = del(707);
const BAKGRUND = { b1: del(708), b2: del(709) };
const TILLBEHOR = { sko: del(710), slask: del(711), stol: del(712) };

/** Riggens namn, som också är versionen som scenerna bär. */
const RIGGVERSION = 'rigg-1';

/** Bordets form i innehall/bord/matt.ts. format.test.ts prövar att det är samma. */
const BORDSFORM = 'halvcirkel';

/** Rörelsen som ger det första kortet till plats 1. Schemats rad har samma handling och mål. */
const GE_KORT = { action: 'ge-kort', seat: 1, hand: 1, card: 1 };

/** En påhittad fil: raden finns i registret, men ingen fil finns någonstans. */
function fil(id: string, kind: string, path: string, content_type: string, store = 'blob'): Rad {
  const sha256 = createHash('sha256').update(path).digest('hex');
  return { id, kind, store, path, sha256, bytes: 1024, content_type, created_at: SKAPAD };
}

const GLB = 'model/gltf-binary';
const JSONFIL = 'application/json';
const BILD = 'image/webp';

const konto = (id: string, role: string, display_name: string, losenord: Losenordshash): Rad => ({
  id,
  role,
  display_name,
  locale: 'sv',
  status: 'active',
  password_salt: losenord.salt,
  password_hash: losenord.hash,
  created_at: SKAPAD,
});

const PERSONAL = [
  { id: ID.konton.scout, role: 'admin', namn: 'Scout administratör', inloggning: INLOGGNING.scout },
  { id: ID.konton.aAdmin, role: 'operator', namn: 'Administratör A', inloggning: INLOGGNING.aAdmin },
  { id: ID.konton.aLasare, role: 'operator', namn: 'Läsare A', inloggning: INLOGGNING.aLasare },
  { id: ID.konton.bAdmin, role: 'operator', namn: 'Administratör B', inloggning: INLOGGNING.bAdmin },
  { id: ID.konton.bLasare, role: 'operator', namn: 'Läsare B', inloggning: INLOGGNING.bLasare },
  { id: ID.konton.avstangtMedlemskap, role: 'operator', namn: 'Avstängd medlem A', inloggning: INLOGGNING.avstangtMedlemskap },
];

const SPELARE = [
  { id: ID.spelare.scout1, bolag: ID.bolag.scout, valuta: 'SEK', namn: 'Spelare Scout 1', inloggning: INLOGGNING.scout1 },
  { id: ID.spelare.scout2, bolag: ID.bolag.scout, valuta: 'EUR', namn: 'Spelare Scout 2', inloggning: INLOGGNING.scout2 },
  { id: ID.spelare.a1, bolag: ID.bolag.a, valuta: 'SEK', namn: 'Spelare A1', inloggning: INLOGGNING.a1 },
  { id: ID.spelare.a2, bolag: ID.bolag.a, valuta: 'SEK', namn: 'Spelare A2', inloggning: INLOGGNING.a2 },
  { id: ID.spelare.b1, bolag: ID.bolag.b, valuta: 'EUR', namn: 'Spelare B1', inloggning: INLOGGNING.b1 },
  { id: ID.spelare.b2, bolag: ID.bolag.b, valuta: 'EUR', namn: 'Spelare B2', inloggning: INLOGGNING.b2 },
  { id: ID.spelare.avstangt1, bolag: ID.bolag.avstangt, valuta: 'SEK', namn: 'Spelare C1', inloggning: INLOGGNING.avstangt1 },
  { id: ID.spelare.avstangt2, bolag: ID.bolag.avstangt, valuta: 'SEK', namn: 'Spelare C2', inloggning: INLOGGNING.avstangt2 },
];

function kontorader(losenord: Losenordshash): Tabellrader[] {
  const medlem = (operator_id: string, account_id: string, role: string, status: string): Rad => ({
    operator_id,
    account_id,
    role,
    status,
    created_at: SKAPAD,
  });
  return [
    {
      // Scout finns redan: grundschemat lägger in den raden.
      tabell: 'identity.operators',
      rader: [
        { id: ID.bolag.a, slug: 'bolag-a', name: 'Bolag A', status: 'active', is_house: false, default_currency: 'SEK', created_at: SKAPAD },
        { id: ID.bolag.b, slug: 'bolag-b', name: 'Bolag B', status: 'active', is_house: false, default_currency: 'EUR', created_at: SKAPAD },
        { id: ID.bolag.avstangt, slug: 'bolag-c', name: 'Bolag C', status: 'suspended', is_house: false, default_currency: 'SEK', created_at: SKAPAD },
      ],
    },
    {
      tabell: 'identity.accounts',
      rader: [
        ...PERSONAL.map(({ id, role, namn }) => konto(id, role, namn, losenord)),
        ...SPELARE.map(({ id, namn }) => konto(id, 'player', namn, losenord)),
      ],
    },
    {
      tabell: 'identity.account_logins',
      rader: [...PERSONAL, ...SPELARE].map(({ id, inloggning }) => ({ name_key: inloggning, account_id: id, kind: 'name' })),
    },
    {
      tabell: 'identity.operator_memberships',
      rader: [
        medlem(ID.bolag.a, ID.konton.aAdmin, 'admin', 'active'),
        medlem(ID.bolag.a, ID.konton.aLasare, 'member', 'active'),
        medlem(ID.bolag.b, ID.konton.bAdmin, 'admin', 'active'),
        medlem(ID.bolag.b, ID.konton.bLasare, 'member', 'active'),
        medlem(ID.bolag.a, ID.konton.avstangtMedlemskap, 'member', 'suspended'),
      ],
    },
    {
      tabell: 'play.players',
      rader: SPELARE.map(({ id, bolag, valuta }) => ({
        id,
        operator_id: bolag,
        currency: valuta,
        balance_minor: STARTKREDIT,
        status: 'active',
        created_at: SKAPAD,
      })),
    },
    {
      tabell: 'play.ledger',
      rader: SPELARE.map(({ id, valuta }) => ({
        player_id: id,
        kind: 'start_credit',
        amount_minor: STARTKREDIT,
        balance_after_minor: STARTKREDIT,
        currency: valuta,
        source_key: `start_credit:${id}`,
        source_fingerprint: createHash('sha256').update(`start_credit:${id}:${STARTKREDIT}`).digest('hex'),
        at: SKAPAD,
      })),
    },
  ];
}

const dockversion = (dealer_id: string, tung: string, dator: string, telefon: string): Rad => ({
  dealer_id,
  version: 1,
  rig_id: RIGG,
  source_asset_id: tung,
  play_desktop_asset_id: dator,
  play_mobile_asset_id: telefon,
  hand_profile: 'hand-1',
  hand_profile_version: 1,
  source_height_mm: 1750,
  scene_height_mm: 1700,
  footrest_mm: 0,
  profile_revision: 1,
  code_version: 'kod-1',
  review: 'approved',
  reviewed_by: ID.konton.scout,
  reviewed_at: SKAPAD,
  created_at: SKAPAD,
});

const rorelseversion = (motion_id: string, asset_id: string, frames: number): Rad => ({
  motion_id,
  version: 1,
  asset_id,
  fps: 30,
  frames,
  start_anchor: 'vila',
  start_anchor_version: 'vila-1',
  end_anchor: 'vila',
  end_anchor_version: 'vila-1',
  table_shape: BORDSFORM,
  source: 'drawn',
  rights: 'cleared',
  created_at: SKAPAD,
});

const bakning = (dealer_id: string, motion_id: string, asset_id: string): Rad => ({
  dealer_id,
  dealer_version: 1,
  bake_version: 1,
  motion_id,
  motion_version: 1,
  hand_profile: 'hand-1',
  hand_profile_version: 1,
  scene_height_mm: 1700,
  footrest_mm: 0,
  profile_revision: 1,
  code_version: 'kod-1',
  asset_id,
  created_at: SKAPAD,
});

/** Scenens två versioner skiljer sig bara i bakgrunden, så att ett prov kan se vilken som används. */
const scenversion = (scene_id: string, version: number, dealer_id: string, still_asset_id: string): Rad => ({
  scene_id,
  version,
  dealer_kind: 'docka',
  dealer_id,
  dealer_version: 1,
  bake_version: 1,
  table_design_id: BORDSUTSEENDE,
  background_id: version === 1 ? BAKGRUND.b1 : BAKGRUND.b2,
  schedule_id: SCHEMA,
  schedule_version: 1,
  shoe_id: TILLBEHOR.sko,
  discard_id: TILLBEHOR.slask,
  chair_asset_id: FIL.stol,
  still_asset_id,
  // Måtten och kortens platser läses ur innehall/bord, så att de följer med när ett nytt bord tas in.
  placement: { riggversion: RIGGVERSION, mattversion: MATT.version, platsversion: PLATSVERSION },
  created_by: ID.konton.scout,
  created_at: SKAPAD,
});

const STUDIORADER: readonly Tabellrader[] = [
  {
    tabell: 'studio.assets',
    rader: [
      fil(FIL.rigg, 'rigg', 'prov/rigg-1.json', JSONFIL, 'repo'),
      fil(FIL.docka1, 'dockor', 'prov/dealer-1/tung.glb', GLB),
      fil(FIL.docka1Dator, 'dockor', 'prov/dealer-1/dator.glb', GLB),
      fil(FIL.docka1Telefon, 'dockor', 'prov/dealer-1/telefon.glb', GLB),
      fil(FIL.docka2, 'dockor', 'prov/dealer-2/tung.glb', GLB),
      fil(FIL.docka2Dator, 'dockor', 'prov/dealer-2/dator.glb', GLB),
      fil(FIL.docka2Telefon, 'dockor', 'prov/dealer-2/telefon.glb', GLB),
      fil(FIL.sparVila, 'rorelser', 'prov/vila.json', JSONFIL),
      fil(FIL.sparKort, 'rorelser', 'prov/kort-1.json', JSONFIL),
      fil(FIL.bakad1Vila, 'rorelser', 'prov/dealer-1/vila.glb', GLB),
      fil(FIL.bakad1Kort, 'rorelser', 'prov/dealer-1/kort-1.glb', GLB),
      fil(FIL.bakad2Vila, 'rorelser', 'prov/dealer-2/vila.glb', GLB),
      fil(FIL.bakad2Kort, 'rorelser', 'prov/dealer-2/kort-1.glb', GLB),
      fil(FIL.bakgrund1, 'bakgrunder', 'prov/bakgrund-1.webp', BILD),
      fil(FIL.bakgrund2, 'bakgrunder', 'prov/bakgrund-2.webp', BILD),
      fil(FIL.stol, 'bord', 'prov/stol-1.glb', GLB),
      fil(FIL.stillbild1, 'scener', 'prov/scen-1.webp', BILD, 'public'),
      fil(FIL.stillbild2, 'scener', 'prov/scen-2.webp', BILD, 'public'),
    ],
  },
  { tabell: 'studio.rigs', rader: [{ id: RIGG, name: RIGGVERSION, joints: 114, morphs: 57, definition_asset_id: FIL.rigg, created_at: SKAPAD }] },
  {
    tabell: 'studio.dealers',
    rader: [
      { id: DEALER.d1, kind: 'docka', slug: 'dealer-1', label: 'Dealer 1', status: 'ready', created_at: SKAPAD },
      { id: DEALER.d2, kind: 'docka', slug: 'dealer-2', label: 'Dealer 2', status: 'ready', created_at: SKAPAD },
    ],
  },
  {
    tabell: 'studio.dealer_versions',
    rader: [
      dockversion(DEALER.d1, FIL.docka1, FIL.docka1Dator, FIL.docka1Telefon),
      dockversion(DEALER.d2, FIL.docka2, FIL.docka2Dator, FIL.docka2Telefon),
    ],
  },
  {
    tabell: 'studio.motions',
    rader: [
      { id: RORELSE.vila, slug: 'vila', label: 'Vila', action: 'vila' },
      { id: RORELSE.kort, slug: 'kort-1', label: 'Kort 1', ...GE_KORT },
    ],
  },
  { tabell: 'studio.motion_versions', rader: [rorelseversion(RORELSE.vila, FIL.sparVila, 90), rorelseversion(RORELSE.kort, FIL.sparKort, 45)] },
  {
    tabell: 'studio.motion_bakes',
    rader: [
      bakning(DEALER.d1, RORELSE.vila, FIL.bakad1Vila),
      bakning(DEALER.d1, RORELSE.kort, FIL.bakad1Kort),
      bakning(DEALER.d2, RORELSE.vila, FIL.bakad2Vila),
      bakning(DEALER.d2, RORELSE.kort, FIL.bakad2Kort),
    ],
  },
  {
    tabell: 'studio.motion_schedules',
    rader: [{ id: SCHEMA, version: 1, game_kind: 'blackjack', label: 'Standard 1', table_shape: BORDSFORM, created_at: SKAPAD }],
  },
  {
    tabell: 'studio.motion_schedule_items',
    rader: [
      { schedule_id: SCHEMA, schedule_version: 1, position: 1, level: 1, action: 'vila', required: true, motion_id: RORELSE.vila, motion_version: 1 },
      { schedule_id: SCHEMA, schedule_version: 1, position: 2, level: 1, ...GE_KORT, required: true, motion_id: RORELSE.kort, motion_version: 1 },
    ],
  },
  {
    tabell: 'studio.table_designs',
    rader: [
      {
        id: BORDSUTSEENDE,
        label: 'Bord 1',
        table_shape: BORDSFORM,
        felt: '#0f5540',
        print: '#e9dcb4',
        surface: '#5a5f63',
        measures: {},
        created_at: SKAPAD,
      },
    ],
  },
  {
    tabell: 'studio.table_props',
    rader: [
      { id: TILLBEHOR.sko, kind: 'sko', label: 'Sko 1', table_shape: BORDSFORM, cameras: ['kamera-1'], created_at: SKAPAD },
      { id: TILLBEHOR.slask, kind: 'slask', label: 'Slask 1', table_shape: BORDSFORM, cameras: ['kamera-1'], created_at: SKAPAD },
      // Samma fil som scenernas stol: det är så den som läser scenen hittar raden.
      { id: TILLBEHOR.stol, kind: 'stol', label: 'Stol 1', table_shape: BORDSFORM, cameras: ['kamera-1'], asset_id: FIL.stol, created_at: SKAPAD },
    ],
  },
  {
    // Bakgrund 2 har ett eget tal i varje fält, så att den som läser raderna kan se om två fält har bytt plats.
    tabell: 'studio.backgrounds',
    rader: [
      {
        id: BAKGRUND.b1,
        label: 'Bakgrund 1',
        kind: 'rum',
        asset_id: FIL.bakgrund1,
        licence: 'licens-1',
        source: 'källa-1',
        light: null,
        horizon: 0,
        brightness: 1,
        blur: 0,
        rotation: 0,
        mirrored: false,
        created_at: SKAPAD,
      },
      {
        id: BAKGRUND.b2,
        label: 'Bakgrund 2',
        kind: 'rum',
        asset_id: FIL.bakgrund2,
        licence: 'licens-1',
        source: 'källa-1',
        light: null,
        horizon: -5,
        brightness: 2,
        blur: 4,
        rotation: 90,
        mirrored: true,
        created_at: SKAPAD,
      },
    ],
  },
  {
    tabell: 'studio.scenes',
    rader: [
      { id: ID.scener.scen1, label: 'scen-1', draft: {}, status: 'active', created_by: ID.konton.scout, created_at: SKAPAD },
      { id: ID.scener.scen2, label: 'scen-2', draft: {}, status: 'active', created_by: ID.konton.scout, created_at: SKAPAD },
    ],
  },
  {
    tabell: 'studio.scene_versions',
    rader: [
      scenversion(ID.scener.scen1, 1, DEALER.d1, FIL.stillbild1),
      scenversion(ID.scener.scen1, 2, DEALER.d1, FIL.stillbild1),
      scenversion(ID.scener.scen2, 1, DEALER.d2, FIL.stillbild2),
      scenversion(ID.scener.scen2, 2, DEALER.d2, FIL.stillbild2),
    ],
  },
];

// Spelen. Version 2 av det öppna spelet har andra gränser och scenens andra version, så att ett byte syns.
const GRANSER = {
  casual: { min_minor: 100, max_minor: 50_000, side_max_minor: 5_000, refill_minor: 50_000, chips_minor: [100, 500, 1_000, 2_500, 5_000, 10_000] },
  prive: { min_minor: 500, max_minor: 200_000, side_max_minor: 20_000, refill_minor: 100_000, chips_minor: [500, 1_000, 2_500, 5_000, 10_000, 50_000] },
};

const spelversion = (
  nr: number,
  val: { spel: string; version: number; bolag: string; scen: string; scenversion: number; sprak: string; granser: keyof typeof GRANSER; av: string; timmarForNu: number },
): Rad => ({
  game_id: val.spel,
  version: val.version,
  operator_id: val.bolag,
  scene_id: val.scen,
  scene_version: val.scenversion,
  language: val.sprak,
  limit_preset: val.granser,
  ...GRANSER[val.granser],
  bet_ms: 20_000,
  action_ms: 15_000,
  lead_ms: 2_000,
  card_ms: 1_500,
  request_id: del(800 + nr),
  published_by: val.av,
  published_at: forNu(val.timmarForNu),
});

const spel = (nr: number, id: string, bolag: string, valuta: string, namn: string, resten: Rad): Rad => ({
  id,
  operator_id: bolag,
  kind: 'blackjack',
  name: namn,
  currency: valuta,
  status: 'live',
  current_version: 1,
  create_request_id: del(850 + nr),
  created_at: SKAPAD,
  ...resten,
});

const { a, b, scout } = ID.bolag;
const { scen1, scen2 } = ID.scener;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const { aAdmin, bAdmin } = ID.konton;

const SPELRADER: readonly Tabellrader[] = [
  {
    // A har inte scen-2 och B har inte scen-1, så att fel val går att prova åt båda håll.
    tabell: 'publish.operator_scenes',
    rader: [
      { operator_id: scout, scene_id: scen1, granted_by: ID.konton.scout, granted_at: SKAPAD },
      { operator_id: a, scene_id: scen1, granted_by: ID.konton.scout, granted_at: SKAPAD },
      { operator_id: b, scene_id: scen2, granted_by: ID.konton.scout, granted_at: SKAPAD },
    ],
  },
  {
    tabell: 'publish.games',
    rader: [
      spel(1, oppet, a, 'SEK', 'Spel A1', { current_version: 2 }),
      spel(2, pausat, a, 'SEK', 'Spel A2', { status: 'paused', paused_by: 'operator' }),
      spel(3, borttaget, a, 'SEK', 'Spel A3', { status: 'removed', removed_at: forNu(1) }),
      spel(4, bOppet, b, 'EUR', 'Spel B1', {}),
    ],
  },
  {
    tabell: 'publish.game_addresses',
    rader: [
      { operator_id: a, address: 'spel-a1', game_id: oppet, state: 'current', created_at: SKAPAD },
      { operator_id: a, address: 'spel-a2', game_id: pausat, state: 'current', created_at: SKAPAD },
      // Det borttagna spelets namn är fortfarande upptaget.
      { operator_id: a, address: 'spel-a3', game_id: borttaget, state: 'previous', created_at: SKAPAD },
      { operator_id: b, address: 'spel-b1', game_id: bOppet, state: 'current', created_at: SKAPAD },
    ],
  },
  {
    tabell: 'publish.game_versions',
    rader: [
      spelversion(1, { spel: oppet, version: 1, bolag: a, scen: scen1, scenversion: 1, sprak: 'sv', granser: 'casual', av: aAdmin, timmarForNu: 20 }),
      spelversion(2, { spel: oppet, version: 2, bolag: a, scen: scen1, scenversion: 2, sprak: 'sv', granser: 'prive', av: aAdmin, timmarForNu: 10 }),
      spelversion(3, { spel: pausat, version: 1, bolag: a, scen: scen1, scenversion: 1, sprak: 'sv', granser: 'casual', av: aAdmin, timmarForNu: 20 }),
      spelversion(4, { spel: borttaget, version: 1, bolag: a, scen: scen1, scenversion: 1, sprak: 'sv', granser: 'casual', av: aAdmin, timmarForNu: 20 }),
      spelversion(5, { spel: bOppet, version: 1, bolag: b, scen: scen2, scenversion: 1, sprak: 'en', granser: 'casual', av: bAdmin, timmarForNu: 20 }),
    ],
  },
  {
    // Bord som ingen har öppnat: state är JSON-värdet null. Det skickas som text, annars blir det SQL:s NULL.
    tabell: 'play.tables',
    rader: [
      { id: ID.bord.oppet, operator_id: a, game_id: oppet, game_version: 2 },
      { id: ID.bord.pausat, operator_id: a, game_id: pausat, game_version: 1 },
      { id: ID.bord.borttaget, operator_id: a, game_id: borttaget, game_version: 1 },
      { id: ID.bord.bOppet, operator_id: b, game_id: bOppet, game_version: 1 },
    ].map((bord) => ({ ...bord, table_no: 1, phase: 'open', version: 0, state: 'null', presentation_ver: 0, updated_at: SKAPAD })),
  },
];

/** Allt i fixturen, i den ordning främmande nycklar kräver. */
export function fixturrader(losenord: Losenordshash): readonly Tabellrader[] {
  return [...kontorader(losenord), ...STUDIORADER, ...SPELRADER];
}
