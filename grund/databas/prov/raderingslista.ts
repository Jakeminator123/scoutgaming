// Raderingens lista: varje kolumn som pekar på en person, en dealer eller en fil, och vad som händer med den när en person
// raderas. Provet läser kolumnerna ur databasen, också genom sammansatta nycklar, så en ny kolumn utan rad är rött.
//
// vyn: filen, eller vägen till den, läses av studio.dealer_files eller studio.person_files, och filen raderas.
// töms: studio.erase_person tömmer eller byter det som en människa har skrivit i raden, eller i scenen den visar.
// följer: utlösaren person_texts_erased tömmer raden, med studio.erase_clip_texts, när erase_person sätter personen till erased.
// räknas: raden stoppar tömningen så länge den inte är klar.
// kvar: raden och filen den pekar på ligger kvar.
export type Satt = 'vyn' | 'töms' | 'följer' | 'räknas' | 'kvar';
export interface Raderingspost {
  readonly satt: readonly [Satt, ...Satt[]];
  readonly skal: string;
}
const post = (skal: string, ...satt: [Satt, ...Satt[]]): Raderingspost => ({ satt, skal });

const DELAS = 'delas av alla och visar aldrig en person';
const DOCKANS = 'dockans fil är gjord av personen';
const FILMENS = 'filmen och dess underlag visar personen';

export const TILL_PERSON: Readonly<Record<string, Raderingspost>> = {
  'studio.assets.person_id': post('märket säger vems filen är', 'vyn'),
  'studio.dealers.person_id': post('vägen till dealerns filer, och dealern heter ofta som personen', 'vyn', 'töms'),
  'studio.doll_builds.person_id': post('raden har bara koder, och byggets filer hittas genom dealern', 'kvar'),
  'studio.jobs.person_id': post('ett jobb som pågår kan skapa en fil till, och dess mapp kan ha filer', 'räknas'),
  'studio.orders.person_id': post('anteckningen är fri text', 'töms'),
  'studio.person_consents.person_id': post('samtycket dras tillbaka och dokumentet raderas', 'vyn', 'töms'),
  'studio.person_inputs.person_id': post('underlaget är bilder på personen', 'vyn'),
  'studio.purchases.person_id': post('leverantören ska ha raderat det köpta, och beloppet ligger kvar', 'räknas'),
  'studio.upload_permits.person_id': post('ett tillstånd som gäller kan lägga upp en fil till', 'räknas'),
};

export const TILL_DEALER: Readonly<Record<string, Raderingspost>> = {
  'studio.clip_cards.dealer_id': post('klippkortets beskrivning och stämning är fri text', 'följer'),
  'studio.clip_choices.dealer_id': post('valets beskrivning, stämning och slutord är fri text', 'följer'),
  'studio.dealer_version_checks.dealer_id': post('raden har bara delens kod och vem som godkände', 'kvar'),
  'studio.dealer_versions.dealer_id': post('vägen till dockans filer', 'vyn'),
  'studio.doll_build_files.dealer_id': post('vägen till byggets filer. Raden har ingen fri text', 'vyn'),
  'studio.doll_builds.dealer_id': post('raden har bara källan, riggen, handprofilen och tiderna', 'kvar'),
  'studio.film_anchor_images.dealer_id': post('vägen till ankarbildens två filer. Raden har ingen fri text', 'vyn'),
  'studio.film_clips.dealer_id': post('vägen till filmens filer, och anmärkningen är fri text', 'vyn', 'töms'),
  'studio.film_dealer_clips.dealer_id': post('beskrivningen, stämningen och slutordet är fri text', 'töms', 'följer'),
  'studio.film_dealer_versions.dealer_id': post('raden har bara kamera, bordsform och schema', 'kvar'),
  'studio.film_take_cuts.dealer_id': post('raden har bara snittens rutor, handlingar och ankare', 'kvar'),
  'studio.film_take_stills.dealer_id': post('vägen till stillbilderna. Raden har ingen fri text', 'vyn'),
  'studio.film_takes.dealer_id': post('vägen till tagningens filer. Raden har ingen fri text', 'vyn'),
  'studio.motion_bakes.dealer_id': post('vägen till de bakade rörelserna', 'vyn'),
  'studio.motions.dealer_id': post('vägen till dealerns egna rörelser, med ett namn och en anmärkning', 'vyn', 'töms'),
  'studio.orders.dealer_id': post('en beställning som skrevs innan dealern fick sin person', 'töms'),
  'studio.purchases.dealer_id': post('ett köp som skrevs innan dealern fick sin person', 'räknas'),
  'studio.scene_versions.dealer_id': post('vägen till stillbilden, och scenen heter ofta som dealern', 'vyn', 'töms'),
  'studio.scene_versions.film_dealer_id': post('vägen till stillbilden, och scenen heter ofta som dealern', 'vyn', 'töms'),
};

export const TILL_FIL: Readonly<Record<string, Raderingspost>> = {
  'studio.backgrounds.asset_id': post(DELAS, 'kvar'),
  'studio.backgrounds.mobile_asset_id': post(DELAS, 'kvar'),
  'studio.dealer_versions.play_desktop_asset_id': post(DOCKANS, 'vyn'),
  'studio.dealer_versions.play_mobile_asset_id': post(DOCKANS, 'vyn'),
  'studio.dealer_versions.source_asset_id': post(DOCKANS, 'vyn'),
  'studio.doll_build_files.asset_id': post('den köpta vyn, ytan och mätningen är gjorda av personen', 'vyn'),
  'studio.film_anchor_images.dock_asset_id': post('rutan visar personens docka', 'vyn'),
  'studio.film_anchor_images.image_asset_id': post('ankarbilden visar personen', 'vyn'),
  'studio.film_clips.film_asset_id': post(FILMENS, 'vyn'),
  'studio.film_clips.original_asset_id': post(FILMENS, 'vyn'),
  'studio.film_clips.processed_asset_id': post(FILMENS, 'vyn'),
  'studio.film_clips.reference_asset_id': post(FILMENS, 'vyn'),
  'studio.film_clips.track_asset_id': post(FILMENS, 'vyn'),
  'studio.film_take_stills.asset_id': post('stillbilden ur tagningen kan visa personens ansikte', 'vyn'),
  'studio.film_takes.original_asset_id': post(FILMENS, 'vyn'),
  'studio.film_takes.processed_asset_id': post(FILMENS, 'vyn'),
  'studio.motion_bakes.asset_id': post('rörelsen är bakad för personens docka', 'vyn'),
  'studio.motion_versions.asset_id': post('dealerns egen rörelse. Paketets rörelser delas av alla och ligger kvar', 'vyn'),
  'studio.motion_versions.reference_asset_id': post('inspelningen bakom dealerns egen rörelse', 'vyn'),
  'studio.person_consents.document_asset_id': post('dokumentet bär personens namn', 'vyn'),
  'studio.person_inputs.asset_id': post('underlaget är bilder på personen', 'vyn'),
  'studio.rigs.definition_asset_id': post(DELAS, 'kvar'),
  'studio.scene_versions.chair_asset_id': post(DELAS, 'kvar'),
  'studio.scene_versions.still_asset_id': post('bilden visar dealern', 'vyn'),
  'studio.table_designs.asset_id': post(DELAS, 'kvar'),
  'studio.table_props.asset_id': post(DELAS, 'kvar'),
};
