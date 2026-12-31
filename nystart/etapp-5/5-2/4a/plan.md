# 5.2 PR 4a: första handen

**Slutsats:** spelaren tar plats, satsar, tar kort, stannar, ser utfallet och lämnar, på dator och telefon och utan 3D. Tre delar, omkring 1 450 rader med prov (skattat). Ingen ny rutt och ingen ändring i `grund/`. Går det över 1 500 flyttas först *Upprepa* (omkring 40 rader) till 4b, sedan byggspärren (omkring 70) till en egen PR.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `klient/tryck.ts` (ny) | Ren: vilka rutor, marker och knappar som går att trycka på, och vilket kommando ett tryck blir | `logiken` |
| `klient/spela.ts` (ny) | Kopplar trycken till `kommandon.ts`: ett i taget, det osäkra, nejet och vägen ut | `logiken` |
| `klient/bordslage.ts`, `uppstart.ts` | Bordet får `tryck` och `forsokIgen`, och öppningen får `kommando` | `logiken` |
| `klient/bordsvy.ts` | `avgjord()` fylls. Kvittots händer och dealer ritas som en runda, med utfall per hand | `logiken` |
| `klient/regler.ts` | *Upprepa* läser kvittots händer. Inget annat ändras | `logiken` |
| `klient/skarm.ts`, `texter.ts` | Raden för osäkert, nej och resultat. En text per felkod på två språk | `logiken` |
| `klient/package.json`, `index.ts`, `LAS-MIG.md`, `prov/hand/package.json`, `package-lock.json` | Dörren `./kommandon`, och provmappens beroende | `logiken` |
| `klient/Konsol.tsx` (ny) | Marker, *Ångra*, *Upprepa*, *Redo*, *Ta kort*, *Stanna*, *Nästa runda*, *Lämna bordet* | `ritar` |
| `klient/fokus.ts` (ny) | Ren: vart fokus går när en knapp försvinner, och spärren mot dubbeltryck | `ritar` |
| `klient/Spelbord.tsx`, `PlattBord.tsx`, `Kortbild.tsx` | Kopplar konsolen och rutorna. Utfallet i ord, tecken och färg | `ritar` |
| `ytor/webb/byggkrav.ts` (ny), `next.config.ts`, `LAS-MIG.md` | Byggspärren | `ritar` |
| `prov/hand/klientens-kommandon.test.ts` (ny), `kedja.ts`, `LAS-MIG.md` | Den riktiga klienten mot den riktiga spelservern | `proven` |
| `prov/klick/startat/sidan/handen.ts` (ny), `start.test.ts`, `prov/klick/LAS-MIG.md` | Klickproven | `proven` |

**Lämnas:** dela, dubbla, försäkra, sidoinsats, paus, påfyllning, fullt bord och `kanAngra` till 4b. Historik till PR 5. Proven med 3D-filen till PR 6. Inget av det visas som en knapp.

**Regler för pengar och tryck**

- Klienten räknar aldrig ut ett saldo. Den visar `me.available` ur läget.
- Ett tryck ger ett nummer. Knapparna väntar tills svaret är känt **och** läget har nått svarets `version`. Ett osäkert svar ger *Vi vet inte om det gick fram* och *Försök igen*, som skickar samma byte. Ingen ny insats går att lägga innan dess.
- 401 ger alltid *Logga in*, 403 och 404 alltid *Till lobbyn*, också när numret är osäkert. Undantag: `NOT_YOUR_BOX` är ett vanligt nej. Efter ett säkert nej öppnas knapparna igen, och texten ligger kvar till nästa tryck eller tills fönstret, rundan eller turen byts. `NEJ_EFTER_KVITTOT` ändras inte.
- Knappar finns bara när anslutningen är `ansluten`. Radens ordning: stängt, bruten, osäkert, nej, resultat, fas.
- En mark läggs direkt på rutan med ett tryck. Den går att välja när den inte är under bordets lägsta insats, inte för rutan över den högsta och inte är större än `me.available`.
- Ett tryck på en ledig ruta tar plats. Den som redan sitter väljer med trycket sin egen eller en ledig ruta, och nästa mark hamnar där. Under en runda är rutorna ingen knapp för den som sitter.
- *Ångra* visas när spelaren har en insats i fönstret (`angra && rensa`). *Upprepa* visas när inget är satsat och en av förra rundans händer låg på en ruta som spelaren har nu.
- *Lämna bordet* finns när spelaren sitter, men inte medan den egna handen är i tur. Den som lämnar mitt i en runda ser *Du lämnar bordet när handen är klar*.
- Ett ess hos dealern: *Dealern har ett ess. Rundan fortsätter strax*, med sekunderna. Ingen fråga ställs förrän 4b, och servern svarar nej åt spelaren efter 15 s.

**Avräkningen** ritas ur kvittot när `round` är null, `lastSettlement.roundId` är lägets `roundId` och `endAt` har passerat, med samma kod som en pågående runda. Dealern och de egna händerna kommer ur kvittot. Andras händer ligger kvar om de syntes, utan utfall. Varje egen hand får *Vinst*, *Lika* eller *Förlust* med tecken och färg, och raden säger resultatet med belopp.

**Byggspärren:** `next.config.ts` blir en funktion av fasen. Bara i `PHASE_PRODUCTION_BUILD`, med `VERCEL_ENV=production`, krävs `SPELSERVER_ADRESS` och `INGRESS_HEMLIGHET`. Tom sträng räknas som saknad. Felet bär namnen, aldrig ett värde.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4780`, sedan `http://localhost:4780/provbolaget` (alltid `localhost`): *Kvällsbordet*, *Spela*, *Skapa konto* eller logga in som provspelaren. Tryck på en ruta, en mark och *Redo*. *Ta kort* eller *Stanna*. Se utfallet och saldot. *Lämna bordet*, *Till lobbyn*: samma saldo i huvudet. Med tangentbord: Tab och Enter, och H och S när det är din tur.

Skärmbilder av varje steg i 1280 och 390 px, utanför repot. Hopsättningens kvitto skriver exakt hur bordet startas. Spelservern i molnet går på en äldre commit, så allt provas på den egna datorn.

## 3. Dörrar

```ts
// klient/tryck.ts. konsolen och avsiktFor delar regel: det som inte går att trycka på ger null
export type Tryck = Readonly<{ slag: 'ruta'; ruta: number } | { slag: 'mark'; mark: number } | { slag: 'drag'; drag: 'hit' | 'stand' }
  | { slag: 'angra' | 'upprepa' | 'redo' | 'nasta' | 'lamna' }>;
export type Konsolbild = Readonly<{ rutor: readonly number[]; marker: readonly Readonly<{ mark: number; valbar: boolean }>[];
  drag: readonly ('hit' | 'stand')[]; angra: boolean; upprepa: boolean; redo: boolean; nasta: boolean; lamna: boolean }>;
export function konsolen(lage: Bordslage, nu: number, val: Val): Konsolbild;
export function avsiktFor(tryck: Tryck, lage: Bordslage, nu: number, val: Val): Avsikt | null;
// klient/spela.ts
export type Kommandolage = Readonly<{ lage: 'ledig'; nej: Readonly<{ kod: string; vag: Vag | null }> | null } | { lage: 'skickar'; tryck: Tryck }
  | { lage: 'osakert'; vag: Vag | null }>;
// klient/uppstart.ts: nya fält. oppnaBordet tar också hamta och nyttId, som skapaKommandoklient. stang() och slut stoppar klienten
export type Oppning = Bordsvisning & { readonly sen: boolean; readonly kommando: Kommandolage };
export type Bordet = Omit<Bordsvaljare, 'las' | 'valjRuta'> & { las(): Oppning; readonly sen: boolean; tryck(t: Tryck): void; forsokIgen(): void; ateranslut(): void; stang(): void };
// klient/bordsvy.ts: Bordsbild får konsol: Konsolbild och lamnar: boolean, Handbild får utfall: Utfall | null
// klient/skarm.ts: Utvag får 'forsokIgen'. Skarm får vag: { val: Vag; text: string } | null (vid sidan av knapp) och utfall: Utfall | null
// klient/texter.ts: Bordstexter får konsol, resultat, fel: Readonly<Record<keyof typeof FELKODER, string>> och okantFel
export function feltext(kod: string, sprak: Sprak): string;
// klient/Konsol.tsx och klient/fokus.ts
export function Konsol(p: { konsol: Konsolbild; kommando: Kommandolage; ansluten: boolean; bild: Bordsbild; ord: Bordstexter; vidTryck(t: Tryck): void }): ReactElement;
export const SPARR_MS = 400;
export function tarEmot(p: { pekare: boolean; bytt: number; nu: number }): boolean;
export function fokusEfter(forsvann: string, finns: readonly string[]): string | null;
// @scout/spel-blackjack-klient/kommandon: ny dörr till kommandon.ts, för prov/hand
// ytor/webb/byggkrav.ts
export function provaBygget(miljo: Readonly<Record<string, string | undefined>>): void;
```

**Det klickprovet läser:** knapparna på sina namn, `data-konsol`, `data-mark="<ören>"`, `data-utfall="vinst|lika|forlust"` på handen, och märkena från 3b.

**Regler för det som ritar:** en väntande knapp får `aria-disabled`, aldrig `disabled`, så att fokus stannar. En knapp som hamnar där en annan stod tar inget pektryck de första 400 ms; tangentbordet hålls inte tillbaka. Försvinner knappen med fokus går fokus till *Ta kort*, annars till första öppna knapp. Fokus flyttas aldrig om det ligger utanför konsolen. H och S går genom `genvagar.ts`. Varje yta är minst 44 px. Texterna är de färdiga i `3a/del-anslutning.json`.

## 4. Prov

**S** = ses falla en gång. Kvittot säger vad som bröts.

| Provfil | Flyttat | Nytt |
|---|---|---|
| `prov/hand/klientens-kommandon.test.ts` | 17 (`shared-room-command-client`): 8 här, 9 finns redan i `klient/prov/kommandon.test.ts` | Se nedan |
| `klient/prov/tryck.test.ts` | Högst 16 ur `shared-room-app` (rad 79, 101, 111, 153, 174, 186, 651, 693, 713, 838, 845, 1647, 1669, 1747, 1890, 1909), i den här raden och de två nästa. Det som redan står i `regler.test.ts` stryks | **S** ett tryck som inte syns ger `null`, i varje fas. **S** mark under lägsta, över högsta, över saldot. Varje kommando godtas av kontraktets tolk |
| `klient/prov/spela.test.ts` | – | **S** två tryck i samma ögonblick ger ett anrop. **S** knapparna väntar på lägets version. **S** osäkert ger samma byte, och ingen insats går emellan. 401 och 403 har alltid en väg ut |
| `bordsvy.test.ts`, `skarm.test.ts` | – | **S** inget utfall före `endAt`. Ett kvitto från en annan runda ritas inte. Delade händer får var sitt utfall. Radens ordning |
| `texter.test.ts` | – | **S** varje kod i `FELKODER` har text på båda språken. En okänd kod ger `okantFel`, aldrig koden |
| `spel/blackjack/prov/klientens-bord.test.ts` | – | Ändras: den som ansluter efter avräkningen ser nu sina händer och dealerns kort. I dag kräver provet motsatsen |
| `klient/prov/fokus.test.ts` | – | **S** spärren. Vart fokus går |
| `ytor/webb/prov/byggkrav.test.ts` | – | **S** `production` utan en av dem stannar. Preview, lokalt och utvecklingsservern går. Värdet syns aldrig i felet |

**Mot den riktiga spelservern** (fall 1, 2, 3, 4, 5, 6, 12 och 13): adressen, alla 15 kommandon genom tolken, **S** dubbeltryck, **S** svaret tappat efter att servern sparat, **S** 503 före och efter, tydligt nej, tidsgräns, avbrott. Varje fall räknar i databasen: ett kvitto per `commandId` och en reservation per insats. Kvittot listar var de nio andra står.

**Klickproven:** två spelare i samma runda vid *Kvällsbordet*, för tidens skull.

1. **Tryck, 390 px:** hela handen. Sidan laddas om mitt i rundan: samma kort, samma insats, inget nytt kommando.
2. **Bara tangentbord, 1280 px:** hela handen, med 10 s utan nät mitt i rundan. Fokus är kvar när bordet ritas om. Provet visar att anslutningen verkligen bröts.
3. **Efter rundan:** utfallet syns aldrig före `endAt` (**S**). Saldot vid bordet och i lobbyns huvud är databasens, före och efter handen. Båda lämnar.
4. **Mått** i 320, 390, 860 och 1280 px, med konsolen i insatsfönstret och i turen: minst 44 px, inget överlapp, ingen sidrullning. Konsolen är tom på fel.

Mappen `sidan` får ta 240 s och tog 126 till 162 s i CI före 3b. De nya fallen får högst 45 s (skattat).

## 5. Beroenden

Inget nytt yttre paket och ingen ändring i `granser.json`. `prov/hand/package.json` får `@scout/spel-blackjack-klient` sist, och samma rad i låsfilen.

**Till ledaren**

| Nr | Vad | Varför |
|---:|---|---|
| 1 | Spelservern måste rullas ut före webben | En äldre spelserver skickar ett kvitto utan händer. Då visas bara resultatraden |
| 2 | Vid dealerns ess väntar bordet 15 s | Frågan om försäkring kommer i 4b |
| 3 | Tomt saldo har ingen väg vidare | Påfyllningen kommer i 4b |
| 4 | En mark under lägsta insatsen är alltid stängd, som beslutat | Servern hade godtagit den ovanpå en insats som redan når lägsta |
| 5 | Den som laddar om med ett osäkert tryck tappar numret | Läget säger sedan vad som hände. Inget skickas om |
| 6 | Riktig telefon, samtal, låst skärm och byte av nät | Provas av ägaren efter utrullning. Lokalt går bordet bara på `localhost` |
| 7 | Tiden för `klick-sidan` mot 240 s | Går den över behövs en delning, inte ett högre tak |

## 6. Delar

| Del | Skriver bara i | Rader (skattat) |
|---|---|---:|
| `logiken` | `klient/*.ts` utom `fokus.ts` och `matt.ts`, med prov. `klient/package.json`, `klient/LAS-MIG.md`, `spel/blackjack/prov/klientens-bord.test.ts`, `prov/hand/package.json`, `package-lock.json` | 720 |
| `ritar` | `klient/*.tsx`, `klient/fokus.ts`, `klient/matt.ts`, med prov. De fyra filerna för byggspärren i `ytor/webb/` | 380 |
| `proven` | `prov/hand/` utom `package.json`, `prov/klick/startat/sidan/`, `prov/klick/LAS-MIG.md` | 350 |

`klient` är `spel/blackjack/klient`. Först av allt skriver `logiken` typerna i avsnitt 3 med tomma svar, dörren och paketfilerna. De andra läser dörrarna därifrån. `proven` börjar med `prov/hand`, som bara behöver dörren, och kör klickproven när de två andra är klara. Bara `proven` startar servrar. Varje del har en egen tillfällig undermapp och raderar bara den.
