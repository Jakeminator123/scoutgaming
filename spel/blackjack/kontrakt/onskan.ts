// En regissörs önskan om dealerns stämning. Ett färdigt värde, aldrig ett löfte, så den kan inte försena något. Den ändrar bara
// hur ofta en variant väljs, och bara varianter som får styras utifrån. Den når aldrig utfallet, saldot eller skon.
// Ingen väg in finns än: i dag är den ett frivilligt argument i klient/valj-rorelse.ts.

export const STAMNINGAR = ['lugn', 'glad', 'lekfull', 'allvarlig'] as const;
export type Stamning = (typeof STAMNINGAR)[number];

export type Onskan = { readonly stamning: Stamning };
