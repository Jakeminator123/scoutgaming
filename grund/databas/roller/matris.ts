// Samma rättigheter som i 03-rattigheter.sql, skrivna för sig. Provet jämför dem med databasen, så en ändring görs på
// båda ställena. En tabell utan rad är stängd för alla utom migrator, som äger allt och inte står med.
// Varje steg i etapp 4 skriver sina rader under sin egen rubrik, här och i SQL-filen.
import type { Funktionsratter, Matris, Roll } from '../typer.ts';

export const ROLLER: readonly Roll[] = ['migrator', 'spelserver', 'webb', 'studio', 'dealerworker', 'lasning'];
export const SCHEMAN: readonly string[] = ['identity', 'play', 'publish', 'studio', 'ops'];

export const MATRIS: Matris = {
  // ==== Steg 1: baslinjen (001 till 009) ====

  'identity.accounts': {
    // Delat radlås på kontot kräver UPDATE på en kolumn, därav last_seen_at.
    spelserver: { SELECT: ['id', 'role', 'display_name', 'locale', 'status', 'epoch'], UPDATE: ['last_seen_at'] },
    webb: {
      SELECT: true,
      INSERT: true,
      UPDATE: ['role', 'display_name', 'locale', 'status', 'password_salt', 'password_hash', 'last_seen_at', 'closed_at'],
    },
    // Samma kolumner som spelservern: sessionen läses om med samma fråga i alla tjänster.
    studio: { SELECT: ['id', 'role', 'display_name', 'locale', 'status', 'epoch'], UPDATE: ['last_seen_at'] },
  },
  'identity.account_logins': { webb: { SELECT: true, INSERT: true, DELETE: true } },
  'identity.account_tokens': { webb: { SELECT: true, INSERT: true, DELETE: true } },
  'identity.sessions': {
    spelserver: { SELECT: true, UPDATE: ['last_used_at'] },
    webb: { SELECT: true, INSERT: true, UPDATE: ['last_used_at'], DELETE: true },
    studio: { SELECT: true, UPDATE: ['last_used_at'] },
  },
  'identity.login_attempts': { webb: { SELECT: true, INSERT: true, UPDATE: true, DELETE: true } },
  'identity.operators': {
    spelserver: { SELECT: true },
    webb: { SELECT: true, INSERT: true, UPDATE: ['slug', 'name', 'status', 'default_currency', 'revision'] },
    studio: { SELECT: true },
  },
  'identity.operator_memberships': {
    // Bolaget läser beviset för sina egna bord, och spelservern prövar medlemskapet. Aldrig created_at.
    spelserver: { SELECT: ['operator_id', 'account_id', 'role', 'status', 'revision'] },
    webb: { SELECT: true, INSERT: true, UPDATE: ['role', 'status', 'revision'] },
  },
  'identity.journal': { webb: { SELECT: true, INSERT: true }, studio: { INSERT: true }, lasning: { SELECT: true } },

  'play.players': { spelserver: { SELECT: true, UPDATE: ['balance_minor', 'wallet_gen'] }, webb: { SELECT: true } },
  'play.ledger': { spelserver: { SELECT: true, INSERT: true }, webb: { SELECT: true } },
  'play.wallet_reservations': { spelserver: { SELECT: true, INSERT: true, UPDATE: true, DELETE: true } },
  'play.wallet_hands': { spelserver: { SELECT: true, INSERT: true, DELETE: true } },
  'play.settlements': { spelserver: { SELECT: true, INSERT: true }, webb: { SELECT: true }, lasning: { SELECT: true } },

  'play.tables': {
    // Ingen INSERT: databasen skapar bordet när spelet får sin första version, från 040 i steg 6.
    spelserver: { SELECT: true, UPDATE: true },
    // Aldrig state: där ligger den oöppnade skon.
    webb: { SELECT: ['id', 'operator_id', 'game_id', 'table_no', 'game_version', 'phase', 'updated_at'] },
  },
  'play.rounds': { spelserver: { SELECT: true, INSERT: true, UPDATE: ['settled_at'] } },
  'play.shoes': { spelserver: { SELECT: true, INSERT: true, UPDATE: ['closed_at', 'proof'] } },
  'play.table_members': { spelserver: { SELECT: true, INSERT: true, UPDATE: true } },
  'play.table_presence': { spelserver: { SELECT: true, INSERT: true, UPDATE: true } },
  'play.table_receipts': { spelserver: { SELECT: true, INSERT: true } },
  'play.table_ticks': { spelserver: { SELECT: true, INSERT: true } },
  'play.table_audit': { spelserver: { SELECT: true, INSERT: true } },
  'play.player_breaks': { spelserver: { SELECT: true, INSERT: true, UPDATE: ['until_at'] } },
  // Utkorgen tas bort i steg 8.
  'play.presentation_outbox': { spelserver: { SELECT: true, INSERT: true, UPDATE: true } },
  'play.presentation_delivery': { spelserver: { SELECT: true, INSERT: true, UPDATE: true } },
  'play.presentation_receiver': { spelserver: { SELECT: true, INSERT: true, UPDATE: true } },

  'publish.operator_scenes': {
    spelserver: { SELECT: true },
    webb: { SELECT: true, INSERT: true, UPDATE: ['granted_by', 'granted_at', 'revoked_at'] },
    studio: { SELECT: true, INSERT: true, UPDATE: ['granted_by', 'granted_at', 'revoked_at'] },
    lasning: { SELECT: true },
  },
  'publish.games': {
    spelserver: { SELECT: true },
    webb: { SELECT: true, INSERT: true, UPDATE: true },
    studio: { SELECT: true, INSERT: true, UPDATE: true },
    lasning: { SELECT: true },
  },
  'publish.game_addresses': {
    webb: { SELECT: true, INSERT: true, UPDATE: ['state'] },
    studio: { SELECT: true, INSERT: true, UPDATE: ['state'] },
    lasning: { SELECT: true },
  },
  'publish.game_versions': {
    spelserver: { SELECT: true },
    webb: { SELECT: true, INSERT: true },
    studio: { SELECT: true, INSERT: true },
    lasning: { SELECT: true },
  },

  'studio.assets': {
    // person_id från 062: studion knyter en fil till en person.
    studio: { SELECT: true, INSERT: true, UPDATE: ['delete_requested_at', 'deleted_at', 'person_id'] },
    dealerworker: { SELECT: true, INSERT: true, UPDATE: ['delete_requested_at', 'deleted_at'] },
  },
  // Vyn visar bara filer i en låst scenversion. Webben läser den i stället för assets.
  'studio.scene_files': { webb: { SELECT: true }, studio: { SELECT: true } },
  'studio.persons': {
    // Aldrig erased_at: bara studio.erase_person avslutar en radering.
    studio: { SELECT: true, INSERT: true, UPDATE: ['label', 'status'] },
    dealerworker: { SELECT: true },
  },
  'studio.person_consents': {
    studio: { SELECT: true, INSERT: true, UPDATE: ['withdrawn_at'] },
    dealerworker: { SELECT: true },
  },
  'studio.person_inputs': {
    studio: { SELECT: true, INSERT: true, UPDATE: ['selected'] },
    // Från 062. Aldrig selected: en människa väljer underlaget i studion.
    dealerworker: { SELECT: true, INSERT: ['id', 'person_id', 'kind', 'asset_id', 'view', 'created_at'] },
  },
  'studio.rigs': { studio: { SELECT: true, INSERT: true }, dealerworker: { SELECT: true } },
  'studio.dealers': {
    webb: { SELECT: ['id', 'slug', 'label', 'status'] },
    studio: { SELECT: true, INSERT: true, UPDATE: ['label', 'status', 'person_id'] },
    dealerworker: { SELECT: true },
  },
  'studio.dealer_versions': {
    webb: { SELECT: ['dealer_id', 'version', 'review'] },
    studio: { SELECT: true, INSERT: true, UPDATE: ['review', 'reviewed_by', 'reviewed_at'] },
    dealerworker: {
      SELECT: true,
      // Aldrig review, reviewed_by eller reviewed_at: en person godkänner dockan i studion.
      INSERT: [
        'dealer_id',
        'version',
        'rig_id',
        'source_asset_id',
        'play_desktop_asset_id',
        'play_mobile_asset_id',
        'hand_profile',
        'hand_profile_version',
        'source_height_mm',
        'scene_height_mm',
        'footrest_mm',
        'profile_revision',
        'code_version',
        'created_at',
      ],
    },
  },
  'studio.motions': {
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true, UPDATE: ['label'] },
    dealerworker: { SELECT: true },
  },
  'studio.motion_versions': {
    webb: { SELECT: ['motion_id', 'version', 'rights', 'start_anchor', 'start_anchor_version', 'end_anchor', 'end_anchor_version', 'frames'] },
    studio: { SELECT: true, INSERT: true, UPDATE: ['rights', 'remarks'] },
    dealerworker: { SELECT: true },
  },
  'studio.motion_bakes': {
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true },
    dealerworker: { SELECT: true, INSERT: true },
  },
  'studio.motion_schedules': {
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true },
    dealerworker: { SELECT: true },
  },
  'studio.motion_schedule_items': {
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true },
    dealerworker: { SELECT: true },
  },
  'studio.table_designs': {
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true },
    dealerworker: { SELECT: true },
  },
  'studio.backgrounds': {
    webb: { SELECT: true },
    // licence från 073: en licens som saknas fylls i en gång.
    studio: { SELECT: true, INSERT: true, UPDATE: ['licence'] },
    dealerworker: { SELECT: true },
  },
  'studio.scenes': {
    webb: { SELECT: ['id', 'label', 'status'] },
    studio: { SELECT: true, INSERT: true, UPDATE: ['label', 'draft', 'revision', 'status', 'saved_at'] },
  },
  'studio.scene_versions': {
    // Spelserverns enda rad i studio: bordsbilden till Sprites säger vilken dealer en fryst spelversion visar. Den läser det
    // bara genom lasVersionensDealer i grund/publicering.
    spelserver: { SELECT: ['scene_id', 'version', 'dealer_id', 'film_dealer_id'] },
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true },
    // Spärren scene_locks_bake läser kolumnerna när dealerworkern lägger till en bakning.
    dealerworker: { SELECT: ['dealer_id', 'dealer_version', 'bake_version'] },
  },
  'studio.jobs': {
    studio: { SELECT: true, INSERT: true, UPDATE: ['cancel_requested_at', 'cancel_requested_by'] },
    dealerworker: {
      SELECT: true,
      UPDATE: [
        'status',
        'attempts',
        'available_at',
        'worker_id',
        'heartbeat_at',
        'progress',
        'last_error',
        'started_at',
        'finished_at',
      ],
    },
  },
  'studio.purchases': {
    // De två sista är beviset för radering hos leverantören, från 061.
    studio: { SELECT: true, INSERT: true, UPDATE: ['provider_erased_at', 'provider_erasure'] },
    dealerworker: {
      SELECT: true,
      UPDATE: ['state', 'credits_charged', 'provider_task_id', 'finished_at', 'provider_erased_at', 'provider_erasure'],
    },
  },
  // Ingen roll ändrar taket. revision är bara för att studion ska kunna låsa raden.
  'studio.purchase_limits': { studio: { SELECT: true, UPDATE: ['revision'] }, dealerworker: { SELECT: true } },

  'ops.schema_migrations': {
    spelserver: { SELECT: true },
    webb: { SELECT: true },
    studio: { SELECT: true },
    dealerworker: { SELECT: true },
    lasning: { SELECT: true },
  },

  // ==== Steg 3: plånboken (010 till 019) ====

  // ==== Steg 4: konton och bolag (020 till 029) ====

  // ==== Steg 5: publicering och filer (030 till 039) ====

  'studio.upload_permits': {
    studio: { SELECT: true, INSERT: true, UPDATE: ['finished_at'] },
    dealerworker: { SELECT: true },
  },

  // ==== Steg 6: spelbordet (040 till 049) ====

  // ==== Steg 7: spelservern (inga nummer, 050 till 059 är lediga) ====

  // Glömskans kö (076). Vem raden gäller går aldrig att ändra.
  'play.forget_requests': {
    spelserver: { SELECT: true, INSERT: true, UPDATE: ['requested_at', 'attempts', 'next_attempt_at', 'done_at'], DELETE: true },
  },

  // ==== Etapp 5: scenytan (060) ====

  'studio.table_props': {
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true },
    dealerworker: { SELECT: true },
  },
  'studio.film_dealer_versions': {
    // Aldrig vem som granskade.
    webb: { SELECT: ['dealer_id', 'version', 'table_shape', 'camera', 'schedule_id', 'schedule_version', 'review'] },
    studio: { SELECT: true, INSERT: true, UPDATE: ['review', 'reviewed_by', 'reviewed_at'] },
    dealerworker: { SELECT: true },
  },
  'studio.film_clips': {
    // Aldrig original, förlagor, anmärkning eller granskare. Filmen och kortspåret läses genom vyn scene_files.
    webb: {
      SELECT: [
        'id',
        'dealer_id',
        'action',
        'seat',
        'hand',
        'card',
        'direction',
        'start_anchor',
        'start_anchor_version',
        'end_anchor',
        'end_anchor_version',
        'handover_frame',
        'release_frame',
        'frames',
        'fps',
        'camera',
        'table_shape',
        'crop',
        'transparency',
        'generation',
        'rights',
        'review',
        // Från 077.
        'source_hand',
      ],
    },
    studio: { SELECT: true, INSERT: true, UPDATE: ['rights', 'remarks', 'review', 'reviewed_by', 'reviewed_at'] },
    dealerworker: {
      SELECT: true,
      // Från 061. Aldrig rights, remarks, review, reviewed_by eller reviewed_at: en person granskar klippet i studion.
      INSERT: [
        'id',
        'dealer_id',
        'dealer_kind',
        'action',
        'seat',
        'hand',
        'card',
        'direction',
        'start_anchor',
        'start_anchor_version',
        'end_anchor',
        'end_anchor_version',
        'original_asset_id',
        'first_frame',
        'last_frame',
        'motion_id',
        'motion_version',
        'motion_first_frame',
        'motion_last_frame',
        'handover_frame',
        'method',
        'quality',
        'derived_clip_id',
        'derived_by',
        'release_frame',
        'track_asset_id',
        'frames',
        'fps',
        'camera',
        'table_shape',
        'crop',
        'transparency',
        'generation',
        'reference_asset_id',
        'processed_asset_id',
        'film_asset_id',
        'created_at',
        'order_id',
        // Från 069.
        'take_id',
        'cut_version',
        'cut_position',
        // Från 077.
        'source_hand',
      ],
    },
  },
  'studio.film_dealer_clips': {
    webb: { SELECT: true },
    studio: { SELECT: true, INSERT: true },
    dealerworker: { SELECT: true },
  },

  // ==== Etapp 6: beställningen (061) ====

  'studio.orders': { studio: { SELECT: true, INSERT: true }, dealerworker: { SELECT: true } },
  // Bara arbetaren vet vad som ligger på dess disk.
  'studio.job_workdirs': {
    studio: { SELECT: true },
    dealerworker: { SELECT: true, INSERT: true, UPDATE: ['cleared_at'] },
  },

  // ==== Etapp 6: personen (062) ====

  'studio.dealer_files': { studio: { SELECT: true }, dealerworker: { SELECT: true } },
  'studio.person_files': { studio: { SELECT: true }, dealerworker: { SELECT: true } },
  'studio.dealer_version_checks': { studio: { SELECT: true, INSERT: true } },

  // ==== Etapp 6: klippval (064) ====

  'studio.clip_cards': { studio: { SELECT: true, INSERT: true, UPDATE: ['description', 'mood', 'calm', 'revision'] } },
  'studio.clip_choices': {
    studio: {
      SELECT: true,
      INSERT: true,
      // Aldrig klippet, avtrycket eller dealern. Platsen är med, eftersom ägaren flyttar klipp mellan kort.
      UPDATE: [
        'action',
        'seat',
        'hand',
        'card',
        'direction',
        'start_anchor',
        'end_anchor',
        'choice',
        'frequency',
        'steerable',
        'suffix',
        'description',
        'mood',
        'resting',
        'withdrawn_at',
        'withdrawn_by',
        'removed_at',
        'removed_by',
        'revision',
        // Från 077.
        'source_hand',
      ],
    },
  },

  // ==== Etapp 6: ankarbilder (065) ====

  'studio.film_anchor_images': {
    studio: { SELECT: true, UPDATE: ['review', 'reviewed_by', 'reviewed_at'] },
    dealerworker: {
      SELECT: true,
      // Aldrig review, reviewed_by eller reviewed_at: en person granskar bilden i studion.
      INSERT: [
        'id',
        'dealer_id',
        'dealer_kind',
        'anchor',
        'anchor_version',
        'seat',
        'hand',
        'card',
        'direction',
        'camera',
        'table_shape',
        'light',
        'motion_id',
        'motion_version',
        'motion_frame',
        'dock_asset_id',
        'image_asset_id',
        'job_id',
        'created_at',
      ],
    },
  },

  // ==== Etapp 6: raderingens spärr (066) ====

  // Vyn har också filerna som scene_files döljer. Bara den som låser scener och begär bort filer läser den.
  'studio.locked_scene_assets': { studio: { SELECT: true } },

  // ==== Etapp 6: raderingens spel (068) ====

  // Bara raderingen och vyn nedan läser den, med ägarens rätt.
  'studio.person_scenes': {},
  // Bolagens spelnamn, för rutan som bara Scouts utvecklare ser.
  'studio.person_games': { studio: { SELECT: true } },

  // ==== Etapp 6: tagningar (069) ====

  'studio.film_takes': {
    studio: { SELECT: true, UPDATE: ['removed_at', 'removed_by'] },
    dealerworker: {
      SELECT: true,
      // Aldrig removed_at eller removed_by: en person tar bort tagningen i studion.
      INSERT: [
        'id',
        'dealer_id',
        'dealer_kind',
        'order_id',
        'camera',
        'table_shape',
        'method',
        'quality',
        'original_asset_id',
        'processed_asset_id',
        'frames',
        'fps',
        'width',
        'height',
        'cards',
        'measured',
        'created_by',
        'created_at',
      ],
    },
  },
  // En stillbild kan visa ett ansikte. Webben når den aldrig.
  'studio.film_take_stills': { studio: { SELECT: true }, dealerworker: { SELECT: true, INSERT: true } },
  'studio.film_take_cuts': {
    studio: { SELECT: true, INSERT: true },
    dealerworker: { SELECT: true, INSERT: true },
  },

  // ==== Etapp 6: dockbyggen (070) ====

  'studio.doll_builds': { studio: { SELECT: true, INSERT: true, UPDATE: ['closed_at'] }, dealerworker: { SELECT: true } },
  // En fil kan visa ett ansikte. Webben når den aldrig.
  'studio.doll_build_files': {
    studio: { SELECT: true, INSERT: true, UPDATE: ['chosen_at', 'chosen_by'] },
    dealerworker: {
      SELECT: true,
      // Aldrig chosen_at eller chosen_by: en person väljer filen i studion.
      INSERT: ['id', 'build_id', 'dealer_id', 'kind', 'view', 'asset_id', 'job_id', 'created_at'],
    },
  },
};

/** Databasens funktioner. EXECUTE är borttaget från PUBLIC, så en funktion utan rad är stängd. En tom lista säger det rent ut. */
export const FUNKTIONER: Funktionsratter = {
  // ==== Steg 1: baslinjen (001 till 009) ====

  // Bara migrator, genom kommandot i installera.ts.
  'identity.create_first_scout_account': [],

  // ==== Steg 3: plånboken (010 till 019) ====

  'play.create_player': ['webb'],
  'play.set_player_status': ['webb'],

  // ==== Steg 4: konton och bolag (020 till 029) ====

  // ==== Steg 5: publicering och filer (030 till 039) ====

  // ==== Steg 6: spelbordet (040 till 049) ====

  // ==== Steg 7: spelservern (inga nummer, 050 till 059 är lediga) ====

  // ==== Etapp 6: personen (062) ====

  'studio.erase_person': ['dealerworker'],

  // ==== Etapp 6: klippval (064) ====

  'publish.older_versions_in_use': ['studio'],

  // ==== Etapp 6: bibliotekets namn (074) ====

  // Raderingen och spärrarna räknar tvätten med dem, med ägarens rätt. Spärrarna prövar dem aldrig för en roll.
  'studio.person_name_patterns': [],
  'studio.other_name_patterns': [],
  'studio.library_row_without': [],
};

/**
 * Funktioner som kör med ägarens rätt (SECURITY DEFINER) och därför går förbi rollernas rättigheter. En ny rad är ett
 * beslut som står i målbilden, avsnitt 7. Steget som lägger till funktionen skriver raden i samma ändring.
 */
export const MED_AGARENS_RATT: readonly string[] = [
  // ==== Steg 3: plånboken (010 till 019) ====
  'play.create_player',
  'play.set_player_status',
  // ==== Steg 6: spelbordet (040 till 049) ====
  'play.create_first_table',

  // ==== Etapp 6: personen (062) ====
  'studio.erase_person',

  // ==== Etapp 6: klippval (064) ====
  'publish.older_versions_in_use',
];
