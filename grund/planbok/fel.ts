// Plånbokens två fel. Ren kod: speltypen fångar samma klasser genom ./regler.
import type { Nekandeskal, Planbokskod } from './typer.ts';

/** Plånboken säger nej till spelaren. Används aldrig för ett fel i databasen: det får inte bli ett nekat kvitto. */
export class WalletDenied extends Error {
  override readonly name = 'WalletDenied';
  readonly playerId: string;
  readonly reservationId: string | null;
  readonly walletGen: string;
  readonly reason: Nekandeskal;

  constructor(i: { playerId: string; reservationId?: string | null; walletGen: string; reason: Nekandeskal }) {
    super(`Wallet refused: ${i.reason}`);
    this.playerId = i.playerId;
    this.reservationId = i.reservationId ?? null;
    this.walletGen = i.walletGen;
    this.reason = i.reason;
  }
}

/** Bokföringen säger emot anropet. I en runda som redan är dragen är det ett driftfel, aldrig ett nej. */
export class PlanbokFel extends Error {
  override readonly name = 'PlanbokFel';
  readonly code: Planbokskod;

  constructor(code: Planbokskod, text: string) {
    super(text);
    this.code = code;
  }
}
