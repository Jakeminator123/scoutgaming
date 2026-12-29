// Typerna för den neutrala fixturen.

/** Fasta id:n för allt i fixturen. */
export interface Fixturid {
  readonly bolag: { readonly scout: string; readonly a: string; readonly b: string; readonly avstangt: string };
  readonly konton: {
    readonly scout: string;
    readonly aAdmin: string;
    readonly aLasare: string;
    readonly bAdmin: string;
    readonly bLasare: string;
    readonly avstangtMedlemskap: string;
  };
  readonly spelare: {
    readonly scout1: string;
    readonly scout2: string;
    readonly a1: string;
    readonly a2: string;
    readonly b1: string;
    readonly b2: string;
    readonly avstangt1: string;
    readonly avstangt2: string;
  };
  readonly scener: { readonly scen1: string; readonly scen2: string };
  readonly spel: { readonly oppet: string; readonly pausat: string; readonly borttaget: string; readonly bOppet: string };
  /** Ett bord för varje spel, med samma namn som spelet. */
  readonly bord: { readonly oppet: string; readonly pausat: string; readonly borttaget: string; readonly bOppet: string };
}

/** En klocka som bara går när provet stegar den. */
export interface Provklocka {
  nu(): Date;
  ms(): number;
  stega(ms: number): void;
}

export interface Rundval {
  bord: string;
  id: string;
  avgjord?: boolean;
}
