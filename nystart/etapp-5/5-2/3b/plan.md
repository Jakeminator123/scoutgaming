# 5.2 PR 3b: bordet syns

**Slutsats:** bordssidan på servern, det platta bordet ovanpå logiken ur 3a, och ett klickprov där en annan spelare spelar. Tre delar, omkring 1 480 rader med prov (skattat). Ingen 3D, inga knappar för insats eller spel. Går det över 1 500 ritas insatsen bara som belopp, och markstapeln (omkring 40 rader) flyttas till 4a.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `ytor/webb/app/[bolag]/[spel]/[spelbord]/page.tsx` | `skyddadSida` med stegen nedan. Ritar bordet, beskedet eller 404, och upplysningen: dealern är ingen människa, demo utan riktiga pengar, 18+ | `bordssidan` |
| `…/[spelbord]/bordsstart.ts` | Steg 1, 3, 4 och 5. Källorna skickas in, så att varje nej går att pröva i Node | `bordssidan` |
| `…/[spelbord]/bordet.tsx` | `'use client'`. Väljer klienten ur `spelklienter.ts` och ger den `scen: null` och en `hamtaScen` som svarar `null`: en funktion kan inte skickas från servern | `bordssidan` |
| `…/[spelbord]/not-found.tsx` | *Spelbordet finns inte eller är stängt just nu*, 404, med *Till lobbyn*. Samma för okänt, pausat, borttaget och fel form | `bordssidan` |
| `ytor/webb/spelklienter.ts` | En rad per speltyp, med `lazy(() => import(…))`: Node kan läsa filen utan att nå `.tsx` | `bordssidan` |
| `ytor/webb/texter/spelare/bordet.ts` | Sidans ord på två språk | `bordssidan` |
| `ytor/webb/sida.ts` | Fjärde argumentet `fore`, som körs före kontots prövning | `bordssidan` |
| `ytor/webb/sidor.ts` | `kommer` stryks på bordets rad. Då öppnas *Spela* i lobbyn av sig självt | `bordssidan` |
| `ytor/webb/proxy.ts` | Bordets adress får `bord` i säkerhetsregeln (`wss:` till värden i `PUBLIK_ADRESS`). Äldre Safari räknar inte in WebSocket i `'self'` | `bordssidan` |
| `ytor/webb/app/logga-in/registrera/vag.ts` | Ett spelbord ger *Skapa konto* hos bordets bolag. I dag visas ingen länk därifrån, och då finns ingen väg för ett nytt konto | `bordssidan` |
| `visning/utseende/stil.css`, `ytor/webb/prov/byggd-css.ts` | En `@source`-rad för `spel/*/klient/*.tsx`. Annars saknas bordets klasser i bygget, och bygget ska säga till | `bordssidan` |
| `klient/Spelbord.tsx` | Öppnar bordet i en effekt, läser det, och ritar raden högst upp (saldo, *Till lobbyn*), läget och `PlattBord` | `ritar` |
| `klient/PlattBord.tsx`, `klient/Kortbild.tsx` | Filten (SVG), rutorna (HTML), korten, summorna, insatsen | `ritar` |
| `klient/skarm.ts` | Ren: vilken text som gäller, vilken väg ut, och vilken hand som visas stort | `ritar` |
| `klient/matt.ts` | Ren: de sju platsernas läge, 44 och 50 px, brytpunkterna 860 och 376 | `ritar` |
| `klient/texter.ts`, `tsconfig.json`, `LAS-MIG.md` | Nya ord: *Du tittar på*, *Vänt kort*, *Dealern*, kortens namn. `jsx` och Reacts typer | `ritar` |
| `prov/klick/medspelaren.ts` | En annan spelare, genom kommandovägen: registrerar sig, tar plats, satsar, *Redo*, stannar | `klickprov` |
| `prov/klick/startat/sidan/{bordet,start.test}.ts`, `startprogram/matris.ts`, `LAS-MIG.md` | Klickproven, och ett exempel för `[spel]` och `[spelbord]` | `klickprov` |

**Lämnas:** ta plats, insats, drag, utfall per hand, kortens rörelse och `Konsol.tsx` till 4a. Steg 6 (scenen i en egen transaktion), `Dealerbild.tsx` och provet *Scenen går inte att läsa* till PR 6. *Mer* till 4b. **Avviker från förplanen:** inga tomma filer för `Konsol` och `Dealerbild`. `PlattBord` har i stället platsen `konsol` och valet `onRuta`, så 4a skriver sin fil och ändrar två rader i `Spelbord.tsx`.

**Stegen på servern**

| Steg | När | Nej ger |
|---:|---|---|
| 1 | `fore`: `slaUppAdress`, utan konto | 404. Ett gammalt namn: 308 till det nya. Saknas databasens inställning: 404, som bolagets lobby |
| 2 | `skyddadSida`, ytan `player` | Inloggningen, och tillbaka hit |
| 3 | I sidans egen läsning: adressen igen, sedan `lasSpelstart` | 404. Spelet kan ha stängts sedan steg 1 |
| 4 | `provaSpelartilltrade`, med läget ur `lasAktuellVersion`, bolagen ur `lasBolag` och kontot ur `spelarkonto(tx, egetBevis(tx, aktor))` | `spelare_stangd`: egen text. `spel_stangt`: 404. Resten: *Ditt konto gäller inte vid det här bordet* och *Till lobbyn*. Aldrig bordets id i svaret |
| 5 | `lasBordForSpel` ur `grund-spelbord/uppslag` | 404 |

Bara `PubliceringsFel` med koden `saknas` blir 404 i steg 3. Allt annat kastas vidare till felsidan. Bordets språk är spelversionens, beskedens är besökarens. `vagar.lobby` är `lobbyadress(bolag)`, `vagar.loggaIn` är `/logga-in?till=<bordets adress>`.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4780`, sedan `http://localhost:4780/provbolaget`: välj *Kvällsbordet*, *Spela*, *Skapa konto*. Du är vid bordet och ser sju rutor. I ett annat fönster: `node prov/klick/medspelaren.ts http://localhost:4780/provbolaget/blackjack/kvallsbordet`. Den spelar en runda i taget tills den stängs med Ctrl+C: insatsen, korten ett i taget, summorna och sekunderna syns hos dig. Skärmbilder i 1280 och 390 px av lobbyn, bordet mitt i given och bordet efter rundan, utanför repot.

## 3. Dörrar

```ts
// @scout/spel-blackjack-klient/spelbord. En egen dörr: rotens typprövning läser "." och klarar ingen .tsx
export type Spelbordsval = { bordId: string; spelareId: string; sprak: 'sv' | 'en'; scen: Bordsscen | null;
  hamtaScen(configVersion: number): Promise<Bordsscen | null>; vagar: { loggaIn: string; lobby: string; historik: string } };
export function Spelbord(p: Spelbordsval): ReactElement;
// PlattBord.tsx, inne i paketet. Utan onRuta är rutorna ingen knapp
export function PlattBord(p: { bild: Bordsbild | null; skarm: Skarm; ord: Bordstexter; onRuta?: (ruta: number) => void; konsol?: ReactNode }): ReactElement;
// skarm.ts
export type Utvag = 'ateranslut' | 'laddaOm' | 'loggaIn' | 'lobby';
export type Skarm = Readonly<{ rad: string; orsak: string | null; larm: boolean; knapp: Readonly<{ val: Utvag; text: string }> | null;
  stor: Readonly<{ ruta: number; hand: Handbild }> | null }>;
export function skarmen(p: { oppning: Oppning | null; tryck: number; ord: Bordstexter }): Skarm;
// matt.ts
export const MINSTA_RUTA = 44, RUTMITT = 50, TELEFON = 860, TVA_RADER_UNDER = 376;
export function platslage(ruta: number): Readonly<{ x: number; y: number }>;   // procent av bordets yta på dator

// ytor/webb/sida.ts: nytt sista argument
fore?: (p: Sidindata) => Promise<void>;
// ytor/webb/spelklienter.ts
export const SPELKLIENTER: Readonly<Record<Speltyp, ComponentType<Spelbordsval>>>;
// bordsstart.ts
export type Bordsstart = { lage: 'oppen'; bordId: string; spelareId: string; spel: Speltyp; sprak: 'sv' | 'en' }
  | { lage: 'finns_inte' } | { lage: 'nekad'; skal: 'konto' | 'spelare_stangd' };
export function provaAdressen(vag: string, slaUpp: (vag: string) => ReturnType<typeof slaUppAdress>): Promise<'finns' | 'finns_inte' | { flyttad: string }>;
export function lasBordsstart(tx: Tx, aktor: SpelarAktor, vag: string, kalla?: Bordskalla): Promise<Bordsstart>;
// prov/klick/medspelaren.ts. Nekar varje annan värd än localhost. Lösenordet finns bara i minnet
export type Medspelare = { bordId: string; taPlats(): Promise<Bordslage>; satsa(): Promise<Bordslage>; redo(): Promise<Bordslage>; stanna(lage: Bordslage): Promise<Bordslage>; lamna(): Promise<void> };
export function nyMedspelare(bordsadress: string): Promise<Medspelare>;
```

**Det klickprovet läser:** `data-bord` på bordets yttersta element (också i serverns HTML), `data-ruta="0"` till `"6"`, `data-dealer`, `data-kort="<nyckel>"` med `aria-label` (*Ruter 7*, *Vänt kort*), `data-summa`, och läget i `role="status"`. Sekunderna ligger utanför `status`, annars läses de upp varje sekund.

**Regler för det som ritar**

- `lokalt` är `() => performance.now()`, och timern egna funktioner runt `setTimeout` och `clearTimeout`. `oppnaBordet` i en effekt, `stang()` i städningen, `window` och `document` som `vackare`. Före effekten, och på servern, visas *Ansluter* och sju tomma rutor.
- `las()` bär numera `sen` och byter objekt när den ändras (rättat i 3a efter kvittot), så ett `useSyncExternalStore(bord.lyssna, bord.las)` räcker. Det egna anropet för `sen` i `for_3b` skadar inte men behövs inte.
- Anslutningens text går före fasens, och senaste bilden ligger kvar. `bruten`: första trycket kör `ateranslut()`, nästa laddar om sidan. Räkningen börjar om först vid `ansluten`. `slut`: texten i `stangt` och dess väg. `sen`: *Ladda om*.
- Utan egen ruta är texten *Du tittar på* i faserna `utan_plats`, `fullt` och `annans_tur`: *Tryck på en ruta* hade lovat något som kommer i 4a.
- Ett DOM, två ordningar i CSS. Över 860 px står rutorna runt filten med sina händer. Från 860 px: dealern, sju rutor på rad med summor, den stora handen, `konsol`. Under 376 px fyra och tre. Den stora handen är min, annars handen i tur, annars den första med kort.
- Belopp genom `visning-utseende/belopp`. Ett utfall räknas aldrig ut här.

## 4. Prov

**S** = ses falla en gång. Kvittot säger vad som bröts.

| Provfil | Flyttat | Nytt |
|---|---|---|
| `ytor/webb/prov/bordssida.test.ts` | 4 (`game-entry-contract` rad 27 och 195, `game-entry` rad 271, `platform-ui` rad 393) | **S** varje kod ur `provaSpelartilltrade`, stängt mellan steg 1 och 3, lagringsfel är aldrig 404, inget nej bär ett id |
| `ytor/webb/prov/bordsadress.test.ts` | 3 (`table-address` ett fall, `table-address-api` rad 79 och 186) | En fråga i adressen ändrar inget |
| `ytor/webb/prov/spelklienter.test.ts` | – | **S** raderna mot `SPELTYPER` och mot mapparna `spel/*/klient`, åt båda håll |
| `proxy.test.ts`, `registrera/prov/vag.test.ts` | – | `wss:` bara på bordets adress. **S** ett bord ger bolagets konto, fel form ger ingen länk |
| `klient/prov/skarm.test.ts` | 5 (`shared-room-app` rad 735, 756, 1986, 2017, 2037) | **S** `min_tur` ligger kvar när anslutningen bryts: anslutningens text visas. Andra trycket laddar om. Varje `slut` har en väg ut. Åskådaren lovas inget tryck |
| `klient/prov/matt.test.ts` | 1 (`shared-room-app` rad 1015) | Sju platser utan överlapp vid 861 px, sju på 344 px, fyra och tre på 320 px |
| `start.test.ts`, tre fall | – | Se nedan |

**Klickproven**

1. **Sidan mot sju konton**, med vanliga hämtningar. Bordets rad tas ur det stora matrisprovet, som går innan spelen är utlagda, och prövas här med samma `vantadSida`. Dessutom: spelaren hos Bolag A får nejet och inget id, Scouts spelare kommer in, pausat och okänt ger samma 404 som utloggad, gammalt namn ger 308, stängt spelarkonto ger sin text. Allt som ändras återställs i `finally`.
2. **Från lobbyn med ett nytt konto** till samma bord. Kontot får en startkredit och ingen annan rad i bokföringen.
3. **En annan spelar.** Skon läggs som i `prov/hand/delat-bord.test.ts`. En `MutationObserver` noterar när varje `data-kort` blir synligt: **S** inget kort, ingen summa och inte dealerns vända kort före sin tid ur `korttider`. För sent prövas bara som att det kommer. En andra sida öppnas mitt i given och visar samma kort och summor vid turen. Där mäts 320, 390, 860 och 1280 px: sju rutor, minst 44 px, inget överlapp, ingen sidrullning. Efter `endAt` är dealerns summa 18 och raden *Rundan är klar*. Konsolen är tom.

Provet spelar en enda runda, omkring 15 s på riktig klocka. Hela filen får högst 45 s till (skattat).

## 5. Beroenden

Inget nytt yttre paket och ingen ändring i `granser.json`. Rader sist, och samma i låsfilen: `ytor/webb` får `@scout/grund-spelbord` och `@scout/spel-blackjack-klient`. Klienten får `react` 19.3.0 (samma som webben), `@scout/visning-utseende` (flyttas från utvecklingsberoendena) och `@scout/innehall-scener` (bara typen `Bordsscen`), och dörren `./spelbord`. `prov/klick/package.json` ändras inte.

**Till ledaren**

| Nr | Vad | Varför |
|---:|---|---|
| 1 | `start.test.ts` tog 209 till 249 s lokalt, och taket är 240 s | Följ `klick-sidan` på PR:en. Går det över behövs en delning, inte ett högre tak |
| 2 | `me.lastSettlement` bär nu händerna och dealerns kort. `avgjord()` läser dem inte än | Fylls på i 4a. En åskådare får dem ändå aldrig |
| 3 | Texten vid stängt spel säger *Se Historik*, som kommer i PR 5 | Här visas bara *Till lobbyn* |
| 4 | *Skapa konto* från ett bord ger bolagets konto, också för den som kom från Scouts lobby | Adressen säger inte vilken lobby det var. Sidan säger var kontot gäller |

## 6. Delar

| Del | Skriver bara i | Rader (skattat) |
|---|---|---:|
| `bordssidan` | `ytor/webb/`, `visning/utseende/stil.css`, `spel/blackjack/klient/package.json`, `package-lock.json` | 560 |
| `ritar` | `spel/blackjack/klient/` utom `package.json` | 620 |
| `klickprov` | `prov/klick/` | 300 |

Först av allt skriver `bordssidan` paketfilerna och låsfilen, och `ritar` typen `Spelbordsval` med en `Spelbord` som bara ritar `data-bord`. De andra läser dörrarna därifrån. `klickprov` skriver medspelaren och hjälpen mot avsnitt 3, och kör klickproven när de två andra är klara. Bara `klickprov` startar servrar.
