// Det som Dina dealrar läser. Bara för servern. Sidan läser det i samma ögonblicksbild som prövningen av kontot.
import type { Tx } from '@scout/grund-databas';
import type { AktorFor } from '@scout/grund-konton';
import { scoutHarRatt } from '@scout/grund-konton/regler';
import { lasAnvandning } from '@scout/grund-publicering';
import type { Dealerpost, Dealerrest } from '@scout/innehall-dockor/format';
import { lasDealerposter, lasDealerrester } from '@scout/innehall-dockor/lagring';
import { STANDARDDEALERN } from '@scout/innehall-scener/lagring';

/** Ett spel som visar dealern, eller som spelar klart en äldre scen med den. `namn` och `bolag` är skrivna av ett bolag. */
export type Dealerspel = { readonly id: string; readonly namn: string; readonly bolag: string };

export type Dealerunderlag = {
  /**
   * Den nyaste först. `spel` är tom när kontot inte får radera, så fråga `farRadera` innan antalet visas. `laggsUt` är sant för den enda
   * dealern som steg 5 lägger ut, vilket läge den än har.
   */
  readonly dealrar: readonly (Dealerpost & { readonly spel: readonly Dealerspel[]; readonly laggsUt: boolean })[];
  /** De raderade vars filer inte är borta än, den senaste först. */
  readonly raderas: readonly Dealerrest[];
  readonly farRadera: boolean;
};

/** Spelens namn är andra bolags. De läses bara för den som får radera, samma regel som i rutten foljd för en person. */
export async function lasDealrarna(tx: Tx, aktor: AktorFor<'scout'>): Promise<Dealerunderlag> {
  const farRadera = scoutHarRatt(aktor.roll, aktor.vy, 'person.radera');
  const [poster, raderas] = [await lasDealerposter(tx), await lasDealerrester(tx)];
  // En låst version har en enda dealer, så varje version hör till en post.
  const versionerna = poster.flatMap(({ id, scener }) =>
    scener.flatMap(({ id: sceneId, versioner }) => versioner.map((sceneVersion) => ({ dealer: id, sceneId, sceneVersion }))));
  const dealernI = new Map(versionerna.map(({ dealer, sceneId, sceneVersion }) => [`${sceneId} ${sceneVersion}`, dealer]));
  const anvands = farRadera ? await lasAnvandning(tx, aktor, versionerna.map(({ sceneId, sceneVersion }) => ({ sceneId, sceneVersion }))) : [];
  const spelen = new Map<string, Dealerspel[]>();
  for (const { bolag, spel, versioner } of anvands) {
    for (const dealer of new Set(versioner.map(({ sceneId, sceneVersion }) => dealernI.get(`${sceneId} ${sceneVersion}`)!))) {
      spelen.set(dealer, [...(spelen.get(dealer) ?? []), { id: spel.id, namn: spel.namn, bolag: bolag.namn }]);
    }
  }
  return { dealrar: poster.map((post) => ({ ...post, spel: spelen.get(post.id) ?? [], laggsUt: post.id === STANDARDDEALERN })), raderas, farRadera };
}
