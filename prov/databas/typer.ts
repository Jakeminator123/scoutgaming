// Typerna som provdatabasens filer och andra mappars prov delar.
import type { Databaspool, Roll } from '@scout/grund-databas';

export interface Databasval {
  /** Bara roller och ägare, inget schema. För proven av installationen. */
  tom?: boolean;
}

export interface Provdatabas {
  readonly namn: string;
  readonly ca: string;
  /** Superanvändaren: bara för att ordna data och läsa facit, aldrig som bevis för en rättighet. */
  readonly admin: Databaspool;
  /** Riktig inloggning med TLS och lösenord. Flera anrop ger flera pooler. */
  som(roll: Roll, val?: { max?: number }): Databaspool;
  /** Adressen till en barnprocess. Skrivs aldrig i utdata. */
  adress(roll: Roll): string;
  stang(): Promise<void>;
}

export interface Provkluster {
  nyDatabas(val?: Databasval): Promise<Provdatabas>;
}

export interface EgetKluster extends Provkluster {
  startaOm(satt?: 'snallt' | 'hart'): Promise<void>;
  stang(): Promise<void>;
}

export interface Pgliteprov {
  readonly pool: Databaspool;
  som(roll: Roll): Databaspool;
  stang(): Promise<void>;
}

export interface Barn {
  /** Väntar på en rad i barnets utdata. */
  rad(monster: RegExp, valMs?: number): Promise<string>;
  doda(): Promise<void>;
}
