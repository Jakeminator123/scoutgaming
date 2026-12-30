// Klientpaketets dörr. Än så länge bara typer.
import type { Moment as Schemamoment } from '@scout/innehall-rorelsescheman/format';
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';

/** En sak dealern ska göra i blackjack. */
export type Moment = Schemamoment<Handling>;
export type { Handling, Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
