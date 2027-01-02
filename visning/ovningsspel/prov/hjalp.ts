// Hjälp åt proven: korten som text, händelserna som text, frysta lägen och en räkning av alla kort i en runda.
import assert from 'node:assert/strict';
import { type Kort, type Korthandelse, KORTLEKEN, type Spellage } from '../motor/index.ts';

/** Kort i den ordning de ska delas ut, till exempel `korten('♥A 10 K')`. Utan färg blir det spader. */
export function korten(text: string): readonly Kort[] {
  return text.split(' ').map((ett) => {
    const kort = KORTLEKEN.find(({ r, s }) => ett === s + r || ett === r);
    assert.ok(kort, `Det finns inget kort som heter ${ett}.`);
    return kort;
  });
}

const namn = ({ r, s }: Kort): string => (s === '♠' ? r : s + r);

/** Händelserna som korta rader: `spelare 0: A`, `dealer 1: dolt`, `dealer 1 vänds: K`, `insats 200` och `vinst ger 400`. */
export function berattelse(handelser: readonly Korthandelse[]): readonly string[] {
  return handelser.map((handelse) => {
    switch (handelse.slag) {
      case 'kort': return `${handelse.till} ${handelse.nr}: ${handelse.kort ? namn(handelse.kort) : 'dolt'}`;
      case 'vand': return `${handelse.till} ${handelse.nr} vänds: ${namn(handelse.kort)}`;
      case 'hojning': return `insats ${handelse.insats}`;
      case 'utfall': return `${handelse.utfall} ger ${handelse.utbetalt}`;
    }
  });
}

/** Fryser värdet hela vägen ner. Den som sedan försöker ändra något får ett fel. */
export function fryst<T>(varde: T): T {
  if (typeof varde === 'object' && varde !== null && !Object.isFrozen(varde)) {
    Object.freeze(varde);
    Object.values(varde).forEach(fryst);
  }
  return varde;
}

/** Alla kort i läget, på bordet, dolda och kvar i skon, är precis lekarna som skon blandades av. */
export function provaAllaKort(lage: Spellage<string, string>, lekar: number): void {
  const antal = new Map<string, number>();
  const alla = [...Object.values(lage.kort).flat(), ...lage.dolda.map(({ kort }) => kort), ...lage.sko];
  for (const kort of alla) antal.set(namn(kort), (antal.get(namn(kort)) ?? 0) + 1);
  assert.equal(alla.length, 52 * lekar);
  for (const kort of KORTLEKEN) assert.equal(antal.get(namn(kort)), lekar, `${namn(kort)} ska finnas ${lekar} gånger`);
}
