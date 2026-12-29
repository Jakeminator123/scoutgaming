// Dörrens typer. Alla mått är meter. Filten är y = 0, +x är dealerns vänstra sida och +z är mot spelarna.

export type Punkt = readonly [x: number, y: number, z: number];

export type Vridning = readonly [x: number, y: number, z: number, w: number];

/**
 * En led i skelettet. Roten har föräldern -1, och en förälder står alltid före sina barn. `plats` är ledens plats i
 * världen när dockan står i grundläget: armarna rakt ut och handflatorna nedåt. Alla vridningar är då noll.
 */
export type Provled = { namn: string; foralder: number; plats: Punkt };

export type Provhand = {
  axel: Punkt;
  armbage: Punkt;
  handled: Punkt;
  /** 21 punkter: handleden, sedan fyra per finger från tummen. */
  punkter: readonly Punkt[];
};

export type Provruta = {
  hoger: Provhand;
  vanster: Provhand;
  /** Mitt emellan ögonen. */
  huvud: Punkt;
  /** Punkten hon tittar på. */
  blick: Punkt;
  kort: { mitt: Punkt; langs: Punkt; normal: Punkt } | null;
  /** Facit för bakningen: ledens egen vridning, per lednamn. */
  vridningar: Readonly<Record<string, Vridning>>;
};

export type SparId = 'vila' | 'ge-kort' | 'lag-hand';

export type Provspar = {
  id: SparId;
  bilderPerSekund: 30;
  fran: 'vila';
  till: 'vila';
  /** Den sista rutan med kort. Där ligger kortet på filten. Null när spåret inte har något kort. */
  slapp: number | null;
  hoft: Punkt;
  rutor: readonly Provruta[];
};
