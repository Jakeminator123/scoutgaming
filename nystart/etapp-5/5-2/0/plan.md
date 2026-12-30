# 5.2 PR 0: bordsklientens rena filer

**Slutsats:** sju filer i `spel/blackjack/klient/` med sina prov, i två delar. Omkring 1 100 rader med prov (skattat; förplanen sade 600, skillnaden är pengaproven). Ingen webbläsare, inget nät och ingen egen klocka: `fetch`, tid, timer och nya nummer skickas in. Inget nytt beroende, ingen ändring i `granser.json` eller någon `package.json`.

## 1. Innehåll

| Fil i `spel/blackjack/klient/` | Vad | Del |
|---|---|---|
| `avbryt.ts` | Slår ihop avbrottssignaler och lägger på en tidsgräns. Typen `Tidtagare` | kommandon |
| `kommandon.ts` | Ett kommando i taget. Samma nummer och samma byte vid omförsök, ett automatiskt omförsök, sedan `forsokIgen` | kommandon |
| `vanta.ts` | Förnyar köplatsen vid fullt bord var tionde sekund, med en egen kommandoklient. Skickar bara `wait` | kommandon |
| `klocka.ts` | Serverns tid. När ett kort, en tur och ett utfall får synas | regler |
| `regler.ts` | Summor som text, markstaplar, utfall per plats, lediga rutor, möjliga knappar | regler |
| `netto.ts` | Rundans netto ur `me.lastSettlement`, och ingenting annat | regler |
| `genvagar.ts` | H, S, D och P till ett drag. Ren funktion: React sätter lyssnaren i 4a | regler |
| `prov/*.test.ts`, `prov/lage.ts` | En provfil per fil, och en hjälpfil som bygger ett `Bordslage` | båda |
| `LAS-MIG.md` | En rad per fil och de tre reglerna för pengar | regler |

**Lämnas medvetet**

| Vad | Till |
|---|---|
| Anslutningen, `bordslage`, `bordsvy`, `uppstart`, `texter` (också *Väntar på plats*), allt som ritas | PR 3 |
| De 17 kommandofallen mot den riktiga spelservern, och `FELKODER` ur kontraktet | PR 4a |
| Moment och val av rörelse | 5.1 PR 6a, som läser `klocka` och `regler` |
| Dörrar i `exports`. Ingen utanför paketet läser filerna än | Den PR som behöver dem |

## 2. Det ägaren ser

Inget på skärmen. Det går att köra: `node verktyg/prov.ts spel/blackjack/klient`. Bordet syns i PR 3 och första handen i PR 4a.

## 3. Signaturer

De två delarna bygger mot det här och ändrar det inte utan att skriva det i kvittot.

```ts
// avbryt.ts
export type Tidtagare = Readonly<{ satt(gor: () => void, ms: number): unknown; rensa(id: unknown): void }>;
export function slaIhopSignaler(signaler: readonly (AbortSignal | null | undefined)[]): AbortSignal;
export function medTidsgrans(signaler: readonly (AbortSignal | null | undefined)[], ms: number, tid: Tidtagare): { signal: AbortSignal; slapp(): void };

// kommandon.ts
type Utan<T> = T extends unknown ? Omit<T, 'roomId' | 'commandId'> : never;
export type Avsikt = Utan<Bordskommando>;
export type Kommandoresultat = { op: Exclude<Bordskommando['op'], 'pause'>; version: number } | { op: 'pause'; pausedUntil: number };
export type Kommandoutfall =
  | { status: 'ok'; commandId: string; replay: boolean; resultat: Kommandoresultat }
  | { status: 'nekat'; commandId: string; http: number; kod: string }
  | { status: 'osakert'; commandId: string; http?: 401 | 403; kod?: string }   // numret är kvar
  | { status: 'upptagen' } | { status: 'stoppad' };                            // inget skickat, inget nytt nummer
export interface Kommandoklient {
  readonly lage: 'ledig' | 'skickar' | 'osaker' | 'stoppad';
  skicka(avsikt: Avsikt, val?: { signal?: AbortSignal }): Promise<Kommandoutfall>;
  forsokIgen(val?: { signal?: AbortSignal }): Promise<Kommandoutfall>;
  stoppa(): void;
}
export function skapaKommandoklient(p: {
  bordId: string; hamta: (adress: string, val: RequestInit) => Promise<Response>; nyttId: () => string; tid: Tidtagare;
  felkoder: Readonly<Record<string, number>>; tidsgransMs?: number; omforsokEfterMs?: number; langstaSvar?: number;
}): Kommandoklient;   // förval 10 000 ms, 500 ms och 256 KiB

// vanta.ts
export const FORNYA_MS = 10_000;
export function vantarPaPlats(lage: Bordslage | null, nu: number): boolean;      // nu är serverns tid, aldrig lägets serverNow
export function skapaVantan(p: {
  nyKlient: () => Kommandoklient; bord: () => { lage: Bordslage | null; ansluten: boolean }; nu: () => number; tid: Tidtagare;
}): { uppdatera(): void; stoppa(): void };

// klocka.ts
export function skapaKlocka(lokalt: () => number): { stall(serverNow: number, mottaget: number): void; borjaOm(): void; nu(): number };
export type Korttid = { shoeDraw: number; vand: boolean; syns: number };       // vand: dealerns dolda kort vänds
export function korttider(plan: Presentation): readonly Korttid[];
export function turOppen(lage: Bordslage, nu: number): boolean;
export function utfallSyns(lage: Bordslage, nu: number): boolean;
export function nastaTid(lage: Bordslage, plan: Presentation | null, nu: number): number | null;

// regler.ts
export type Utfall = 'vinst' | 'lika' | 'forlust';
export function handtext(kort: readonly Kort[]): string;                       // '14', '7/17', '' utan kort
export function markstapel(belopp: number, marker: readonly number[]): number[];
export function vinststapel(insats: number, ater: number, marker: readonly number[]): number[];
export function platsutfall(lage: Bordslage, nu: number): readonly { box: number; insats: number; ater: number; utfall: Utfall }[];
export function sidoutfall(lage: Bordslage, synliga: ReadonlySet<number>): readonly { box: number; falt: 'pp' | 'tp'; insats: number; ater: number; utfall: Utfall }[];
export function ledigRuta(lage: Bordslage, box: number): boolean;
export function insatsruta(lage: Bordslage, vald: number | null): number | null;
export type Knappar = Readonly<{ drag: readonly Atgard[]; forsakraJa: boolean; forsakraNej: boolean; satsa: boolean; angra: boolean; rensa: boolean;
  dubbla: boolean; allaRutor: boolean; upprepa: boolean; redo: boolean; nasta: boolean; lamna: boolean; pafyllning: boolean; paus: boolean }>;
export function mojligaKnappar(lage: Bordslage, nu: number): Knappar;

// netto.ts
export function rundansNetto(lage: Bordslage, nu: number): { roundId: string; insats: number; ater: number; netto: number; utfall: Utfall } | null;

// genvagar.ts
export const TANGENTER: Readonly<Record<Atgard, 'H' | 'S' | 'D' | 'P'>>;
export type Tangenttryck = Pick<KeyboardEvent, 'key' | 'code' | 'repeat' | 'isComposing' | 'defaultPrevented' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;
export function dragForTangent(tryck: Tangenttryck, u: { iPanelen: boolean; tillatna: readonly Atgard[] }): Atgard | null;
```

**Reglerna bakom dem**

| Regel | Följd |
|---|---|
| Ett tryck är ett nummer | Numret och kroppen skapas en gång och fryses. Medan läget är `skickar` eller `osaker` ger ett nytt tryck `upptagen` |
| Bara ett svar som går att lita på släpper numret | Ett 200 för rätt `op` och bord, eller en kod i `felkoder` med just den statusen. 5xx, 429, HTML, avbruten kropp och tidsgräns är `osakert` |
| Ett 401 eller 403 efter ett osäkert försök är fortfarande `osakert` | Bordet prövar behörigheten före kvittot (läst i `koordinator.ts`), så svaret säger inget om första försöket |
| Ett sent svar från ett äldre försök ändrar inget | Bara det pågående försöket får avsluta |
| Klienten ger aldrig svarets läge vidare | Läget kommer bara från anslutningen. Okända fält hoppas över |
| Inget belopp och utfall före `plan.endAt` | Läget bär händernas `result` redan medan dealerns sista kort delas. Därför tar `platsutfall` och `rundansNetto` tiden |
| Ett belopp som saknas är inget | `null` blir aldrig 0 eller förlust. Bara hela, säkra ören räknas |

## 4. Prov

| Provfil | Flyttade fall | Nya fall (S = ses falla en gång) |
|---|---:|---|
| `avbryt` | 3 av 4. Webbläsarens egen tidsgräns stryks, för tiden skickas in | `slapp` tar bort timer och lyssnare |
| `kommandon` | 0. De 17 går till 4a | **S** svaret försvinner: samma nummer och byte. **S** två snabba tryck: ett anrop, ett nummer. **S** svar på försök 1 kommer efter försök 2, och efter ett nytt tryck. **S** 403 efter osäkert behåller numret. **S** en påhittad server som sparar kvitton drar insatsen en gång. 503, 429, HTML, fel `op`, fel bord, för stort svar. Avbrott och stopp mitt i pausen. Alla 15 kommandon har rätt fält och aldrig ett extra |
| `vanta` | 7 av 7 | Skickar aldrig något annat än `wait`. Ett 403 efter osäkert avslutar väntan |
| `klocka` | 1 (när ett utfall syns, delas med `regler`) | **S** strax före och på `turnAt` och `endAt`. Sista kortet senast vid `endAt`, för 0 till 12 kort. Vändningen före extrakorten. Klockan går aldrig bakåt inom en anslutning |
| `regler` | 5 av 33: stapel, vinststapel, utfall, summor, knappar. Resten är film, geometri och vy | **S** `result: null` ger inget utfall. Försäkringen räknas bort från huvudinsatsen. Paus lämnar *Stanna* och *Nej*. Ledig ruta |
| `netto` | 4 av 9 | **S** vunnen hand med större förlorad sidoinsats är förlust. **S** fel runda, före tiden eller trasigt belopp ger `null` |
| `genvagar` | 3 av 4. Det fjärde är DOM som React sköter | Ett drag som inte är tillåtet ger `null` |

## 5. Beroenden och till ledaren

Inga nya beroenden. `spel/*/klient` får redan läsa `kontrakt`.

| Nr | Skillnad mot förplanen, läst i koden | Så byggs det nu | Det som önskas |
|---:|---|---|---|
| 1 | `FELKODER`, `Stangningsskal`, `Kommandosvar`, `synligtSvar`, `synligtLage` och `synligPresentation` saknas i `kontrakt/` (steg 7 del A) | `felkoder` skickas in och svaret prövas på `op` och `version` | Del A före PR 3 |
| 2 | `me.lastSettlement` har inga händer, så klienten vet inte om det finns något att upprepa på spelarens nuvarande rutor | *Upprepa* visas efter en avgjord runda. Servern kan svara `NO_REPEAT` | `kanUpprepa: boolean` i `Bordslage['me']` |
| 3 | `settings` saknar `leadMs` och `cardMs` | Planens längd delas i samma förhållande som `RORELSETIDER`. Sista kortet hamnar alltid på `endAt` | `leadMs: number; cardMs: number` i `Bordslage['settings']` |
| 4 | Väntans tider (30 000 och 5 000 ms) står i `koordinator.ts`, som klienten inte får läsa | Provet bär talen som konstanter och märker inte om servern ändras | `VANTETIDER = { gallerMs: 30_000, skrivsEfterMs: 5_000 }` i `kontrakt/tider.ts` |
| 5 | Knapparnas regler skulle ligga i `bordslage.ts` | Den rena halvan ligger i `regler.ts`. PR 3 och 4a lägger till anslutning och pågående kommando | – |
| 6 | `node verktyg/prov.ts spel/blackjack` tar också med databasproven | Delarna kör `spel/blackjack/klient`. CI kör resten | – |
| 7 | Läget säger inte om bordet har något sparat att ångra. Bordet sparar varje insatskommando i fönstret, också *Rensa* | *Ångra* gäller för den som har en ruta i ett öppet insatsfönster. Utan något att ångra ändrar servern ingen insats | `kanAngra: boolean` i `Bordslage['me']` |

## 6. Delar

| Del | Skriver bara i | Rader (skattat) |
|---|---|---:|
| `kommandon` | `avbryt.ts`, `kommandon.ts`, `vanta.ts` och deras prov | 600 |
| `regler` | `klocka.ts`, `regler.ts`, `netto.ts`, `genvagar.ts`, deras prov, `prov/lage.ts`, `LAS-MIG.md` | 500 |

De läser inte varandras filer. `regler` skriver `prov/lage.ts` först av allt, och `vanta.test.ts` får använda den. Allt ryms under 1 500 rader. Går det över flyttas `genvagar.ts` till PR 4a.
