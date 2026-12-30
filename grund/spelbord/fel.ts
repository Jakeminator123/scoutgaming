// Spelbordets fel. Ren kod: speltypen kastar och fångar samma klasser genom ./portar.

/** Bordet säger nej. code är en av bordets fasta koder, som spelservern översätter till ett svar. */
export class TableError extends Error {
  override readonly name = 'TableError';
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Enheten behövde ett lås utanför planen. Allt rullas tillbaka och görs om med en större plan: hållna lås utökas aldrig. */
export class LockSetExceeded extends Error {
  override readonly name = 'LockSetExceeded';
  readonly need: { rooms?: string[]; players?: string[] };

  constructor(need: { rooms?: string[]; players?: string[] }) {
    super('Ett lås utanför planen behövdes.');
    this.need = need;
  }
}

export type BordskorningsKod = 'inte_igang' | 'bordet_vilar';
/** Körningen tar inte emot kommandot just nu. Spelservern svarar 503 på båda. */
export class BordskorningsFel extends Error {
  override readonly name = 'BordskorningsFel';
  readonly kod: BordskorningsKod;

  constructor(kod: BordskorningsKod) {
    super(kod);
    this.kod = kod;
  }
}
