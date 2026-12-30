// Taken. För mycket är alltid ett fel, aldrig en kapad lista. Ren kod som inte går ut genom någon dörr.

/** Bolag i en lista och i en tilldelning. */
export const MAX_BOLAG = 1_000;
/** Spel som inte är borttagna, per bolag. */
export const MAX_SPEL = 128;
/** Ett svar till lobbyn, räknat i UTF-8. */
export const MAX_SVARSBYTE = 262_144;
/** Chefens lista, räknad i UTF-8. Bolagens och spelens egna tak hade tillåtit 128 000 spel i ett svar. */
export const MAX_CHEFSBYTE = 2_097_152;
/** Tecken i spelets adress, samma som databasens spärr. */
export const LANGSTA_ADRESS = 48;
/** Gamla namn per spel. */
export const MAX_GAMLA_NAMN = 10;
