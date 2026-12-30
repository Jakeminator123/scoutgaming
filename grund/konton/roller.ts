// Rollerna, Scouts två vyer och vilken vy som har vilken rätt. Okänd roll, vy eller rätt ger ingenting.
// Ren kod: filen går ut genom ./regler och får nå webbläsaren.

/** Samma ord som i sessions.surface. */
export type Yta = 'scout' | 'operator' | 'player';
export type Roll = 'admin' | 'chief' | 'developer' | 'operator' | 'player';
export type Vy = 'chef' | 'utvecklare';
export type Sprak = 'en' | 'sv';

export type Ratt =
  | 'oversikt.lasa' | 'rapport.lasa' | 'rapport.lasa_alla' | 'journal.lasa' | 'publiceringar.lasa'
  | 'team.lasa' | 'team.bjud_in' | 'team.roll' | 'team.lage' | 'team.administrator'
  | 'bolag.lasa' | 'bolag.skapa' | 'bolag.andra' | 'bolag.lage' | 'bolag.tabort'
  | 'spel.lasa' | 'spel.lasa_alla' | 'spel.skapa' | 'spel.publicera' | 'spel.lage' | 'spel.adress' | 'spel.tabort'
  | 'scen.lasa' | 'scen.tilldela' | 'innehall.lasa' | 'innehall.skriva' | 'jobb.kopa' | 'person.radera'
  | 'konto.lasa' | 'konto.bjud_in' | 'konto.roll' | 'konto.tabort'
  | 'spelare.lasa' | 'spelare.losenord' | 'spelare.sparra'
  | 'skobevis.lasa';

const INGEN_VY: readonly Vy[] = Object.freeze([]);
const CHEF: readonly Vy[] = Object.freeze(['chef']);
const UTVECKLARE: readonly Vy[] = Object.freeze(['utvecklare']);
const BADA: readonly Vy[] = Object.freeze(['chef', 'utvecklare']);

/** Vyernas ordning räknas: vyn valfri betyder kontots första. */
const ROLLER: Readonly<Record<Roll, { readonly yta: Yta; readonly vyer: readonly Vy[] }>> = {
  admin: { yta: 'scout', vyer: BADA },
  chief: { yta: 'scout', vyer: CHEF },
  developer: { yta: 'scout', vyer: UTVECKLARE },
  operator: { yta: 'operator', vyer: INGEN_VY },
  player: { yta: 'player', vyer: INGEN_VY },
};

/** Scouts matris. Bolagets roller står i grund/bolag. En ny rätt utan rad är ett typfel. */
const VYER_MED_RATT: Readonly<Record<Ratt, readonly Vy[]>> = {
  'oversikt.lasa': CHEF,
  'rapport.lasa': CHEF,
  'rapport.lasa_alla': CHEF,
  'journal.lasa': CHEF,
  'publiceringar.lasa': BADA,
  'team.lasa': CHEF,
  'team.bjud_in': CHEF,
  'team.roll': CHEF,
  'team.lage': CHEF,
  'team.administrator': CHEF,
  'bolag.lasa': BADA,
  'bolag.skapa': CHEF,
  'bolag.andra': CHEF,
  'bolag.lage': CHEF,
  'bolag.tabort': CHEF,
  'spel.lasa': BADA,
  'spel.lasa_alla': BADA,
  'spel.skapa': UTVECKLARE,
  'spel.publicera': UTVECKLARE,
  'spel.lage': CHEF,
  'spel.adress': UTVECKLARE,
  'spel.tabort': CHEF,
  'scen.lasa': BADA,
  'scen.tilldela': BADA,
  'innehall.lasa': UTVECKLARE,
  'innehall.skriva': UTVECKLARE,
  'jobb.kopa': UTVECKLARE,
  'person.radera': UTVECKLARE,
  'konto.lasa': CHEF,
  'konto.bjud_in': CHEF,
  'konto.roll': CHEF,
  'konto.tabort': CHEF,
  'spelare.lasa': CHEF,
  'spelare.losenord': CHEF,
  'spelare.sparra': CHEF,
  'skobevis.lasa': CHEF,
};

/**
 * Rätter som bara rollen admin får, fast vyn har dem. Den enda roll som går att dela ut är admin, så en chief med
 * konto.bjud_in eller konto.roll hade kunnat göra en administratör. Går chief att dela ut ses listan över.
 * jobb.kopa står här för att ett köp kostar riktiga pengar hos en leverantör.
 */
const BARA_ADMIN: ReadonlySet<Ratt> = new Set<Ratt>(['konto.bjud_in', 'konto.roll', 'jobb.kopa']);

export const RATTER: readonly Ratt[] = Object.freeze(Object.keys(VYER_MED_RATT) as Ratt[]);

// Bara egna nycklar räknas, så att ett ord som toString aldrig träffar något.
const arRoll = (varde: unknown): varde is Roll => typeof varde === 'string' && Object.hasOwn(ROLLER, varde);
const arRatt = (varde: unknown): varde is Ratt => typeof varde === 'string' && Object.hasOwn(VYER_MED_RATT, varde);

/** Ytan som rollen loggar in på, eller null för en okänd roll. */
export function ytaFor(roll: unknown): Yta | null {
  return arRoll(roll) ? ROLLER[roll].yta : null;
}

/** Vyerna som rollen får välja mellan. Tom för alla utom Scouts roller. */
export function vyerFor(roll: unknown): readonly Vy[] {
  return arRoll(roll) ? ROLLER[roll].vyer : INGEN_VY;
}

/** Sant bara när rollen har vyn, vyn har rätten och rätten inte är förbehållen admin. */
export function scoutHarRatt(roll: unknown, vy: unknown, ratt: unknown): boolean {
  if (!arRatt(ratt) || (roll !== 'admin' && BARA_ADMIN.has(ratt))) return false;
  return vyerFor(roll).some((egen) => egen === vy && VYER_MED_RATT[ratt].includes(egen));
}
