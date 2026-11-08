// Formen på ett spelbords namn i adressen /{bolag}/{spel}/{spelbord} (operatörsvägen, P3), samma form som
// Studio 028:s CHECK. Den enda definitionen: packages/navigation/table-address.mjs (www) och lagret
// packages/operators/server/operator-portal-store.mjs läser den här. Ligger i packages/shared och inte i
// packages/navigation, eftersom Studio-workerns image kopierar packages/shared och packages/operators men inte
// packages/navigation (services/studio-worker/Dockerfile); lagret får inte dra in navigationens graf.
// Formen läses ordagrant, utan avkodning: ett procenttecken, en stor bokstav eller ett snedstreck faller.
export const TABLE_ADDRESS_MIN_LENGTH = 2;
export const TABLE_ADDRESS_MAX_LENGTH = 48;
const addressPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const isTableAddress = value => typeof value === 'string' && value.length >= TABLE_ADDRESS_MIN_LENGTH
  && value.length <= TABLE_ADDRESS_MAX_LENGTH && addressPattern.test(value);
