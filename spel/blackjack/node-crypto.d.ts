// Det enda ur node:crypto som ren kod får använda. Läses bara av tsconfig.ren.json.
// Filen ska vara en modul: med declare module ändras typerna för hela repot.
type Avtryck = { update(text: string, kodning?: 'utf8'): Avtryck; digest(form: 'hex'): string };
export function createHash(sort: 'sha256'): Avtryck;
