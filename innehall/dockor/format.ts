// Dealerns format. Bara typer, så att det går att läsa i webbläsaren.

/** En docka ritas i 3D och en film spelas upp. Slaget väljs en gång och ändras aldrig. */
export type Dealerslag = 'docka' | 'film';

export type Dealer = {
  readonly namn: string;
  readonly slag: Dealerslag;
  /** Alltid null tills samtycket går att pröva. */
  readonly person: null;
  /** Alla dealrar är Scouts. Därför har databasen ingen kolumn för ägaren. */
  readonly agare: 'scout';
};

/** En filmdealer i en lista att välja ur. */
export type Filmdealer = { readonly id: string; readonly namn: string };
