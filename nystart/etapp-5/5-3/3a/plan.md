# 5.3 PR 3a: bolaget lägger ut ett spel

**Slutsats:** bolagets administratör öppnar *Nytt spel*, väljer dealer, bakgrund och bord, trycker *Publicera* och ser spelet i sin lobby. En sida, en rutt och en väg in till `grund/publicering`. Bara en dealer med status `ready` går att välja nytt. Det är ett ändrat kontrakt och ligger i en egen del. Tre delar, omkring 1 300 rader med prov (skattat), och omkring 300 rader exempel tas bort.

## 1. Innehåll

Allt ligger i `ytor/webb/` om inget annat sägs.

| Fil | Vad | Del |
|---|---|---|
| `grund/publicering/lagring/publicera.ts` | `kravTillgang`: en docka eller filmdealer är fri bara när den är `ready` | kontrakt |
| `innehall/scener/{lagring,ur-rad}.ts` | `lasBolagsval`: en dealer som inte är `ready` utelämnas. Scenens bakgrund och bord står kvar, som för en spärrad scen | kontrakt |
| `granser.json` | `grund/publicering` blir läsare av `studio.dealers` | kontrakt |
| `LAS-MIG.md` och `prov/` i de två paketen | Raden om att status inte prövas ändras. Provens filmdealer får `ready` | kontrakt |
| `package.json`, rotens `package-lock.json` | Beroendet `@scout/spel-blackjack` | karna |
| `sidor.ts` | Raden `/visning/nytt-spel` bort, `/spelbolag/[bolag]/nytt` sist, och sökfrågan `utlagt` på `/spelbolag/[bolag]` | karna |
| `app/api/bolagskroppar.ts` | `lasNyttSpel`: exakt sina åtta fält, annars nej | karna |
| `app/api/spelbolag/[bolag]/spel/{route,rutt}.ts` | Rutten | karna |
| `app/spelbolag/publicera.ts` | Enda vägen till `skapaSpel` och `publiceraVersion` i webben. 3b använder `laggUt` | karna |
| `app/spelbolag/[bolag]/nytt/nytt.ts` | Sidans läsning och förvalen | karna |
| `delar/lager.ts` | Filens adress. Till dess lagrets värd finns: rätt form, men ingen bild | karna |
| `prov/klick/startprogram/egna-scener.ts`, `prov/klick/start.ts` | `--med-spel` ger Provbolaget tre scener som går att lägga ut | karna |
| `app/spelbolag/[bolag]/nytt/page.tsx` | Sidan | sidan |
| `app/spelbolag/{spelval.ts,spelval.tsx,valbild.tsx}` | Formulärets logik, formuläret, och bilden i ett val | sidan |
| `texter/spelbolag/{nytt,start}.ts`, `app/spelbolag/[bolag]/page.tsx` | Orden, och länken *Nytt spel* på *Era spel* | sidan |
| `app/visning/nytt-spel/`, `texter/visning/nytt-spel.ts` | **Tas bort.** Följder i `app/visning/{scen.ts,prov/scen.test.ts,studio/lagg-ut.tsx}` och `texter/visning/{start,studio}.ts` | sidan |
| `LAS-MIG.md`, `prov/klick/LAS-MIG.md` | Förlagan för `useOsparat` blir `app/spelbolag/spelval.tsx` | sidan |

**Så går en publicering**, i en transaktion under bolagets lås:

1. `skapaSpel` med `adress: null` och nyckeln ur formuläret.
2. Fanns nyckeln redan jämförs valen med spelets version 1. Lika ger 200 och samma adress. Olika ger `nyckel_anvand`.
3. Scenen, bakgrunden och bordet ska stå i `lasBolagsval` för bolaget. En okänd, främmande, återkallad och ej färdig dealer ger samma `scen_ej_tilldelad`.
4. `lasScenunderlag` tar dealerns lås. Sedan `provaRegler` och `provaScen`, med handlingarna där `kravs` är sant.
5. `publiceraVersion` med `oppna: true` och samma nyckel. Dörren prövar tilldelningen och `ready` en gång till, efter låset.

Faller ett steg finns inget spel, ingen adress och ingen version.

| Läge | Vad som händer |
|---|---|
| Förval | Dealern i den senast tilldelade scenen som går att lägga ut, scenens bakgrund, bord och namn, språket i bolagets senaste spel (annars svenska) och *Mellan* |
| Byter dealer | Bakgrund, bord och namn följer med tills bolaget har ändrat dem. Scenens egna skickas som `null` |
| Dealern klarar inte `provaScen` | Står under raden som *Går inte att lägga ut än*, och går inte att välja |
| Ingen dealer att välja | *Inga scener att välja än*, utan formulär |
| Säkert nej | Felets mening vid knappen. Tomt namn stoppas i fältet |
| Oklart svar | Fälten låses. *Försök igen* skickar samma nyckel och samma val, så det blir aldrig två spel |
| Ja | Sidan byts mot *Era spel*, där det överst står att spelet är öppet, med en länk till lobbyn. Bakåt leder inte till formuläret |
| Dealern är en stillbild | *Utan dealer än* under namnet |
| Lobbyn och bordet visar inte valen än | Det står vid kortet *Så ser det ut i lobbyn* |
| Osparat | Frågan före länk och utloggning, som i *Nytt bolag* |
| Läsare | Ingen länk, och sidan svarar *Du har inte tillgång*, som för ett okänt bolag |
| Bild saknas | Bordets filt och bakgrundens färg ritas i stället |

**Lämnas till senare**

| Vad | Till |
|---|---|
| Ändra, byta namn, pausa och öppna | 3b |
| Sko och slask | Fler val, efter 3b |
| Filmdealern, som `provaScen` alltid nekar än | 5.1 PR 8 |
| Bilderna ur lagret | När lagrets värd finns, se *Till ledaren* |

**Går det mot 1 500 rader** flyttas listan över dealers som inte går att lägga ut till 3b. Servern nekar dem ändå.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel` från repots rot. Öppna adressen som skrivs ut.

1. Logga in med `bolag-prov@provbolaget.test`, välj Provbolaget och *Nytt spel*. Tre dealers, tre bakgrunder och tre bord. Det är stillbilder utan person, för dockan är inte låst än.
2. Välj en annan dealer: bakgrund, bord och namn följer med. Byt bara bordet. Kortet bredvid är det som spelaren får se.
3. Tryck *Publicera*. *Era spel* säger att spelet är öppet, och kortet står i listan.
4. Öppna lobbyadressen på samma sida i ett privat fönster, skapa en spelare och ta plats vid bordet.
5. Tillbaka i *Nytt spel*: ändra namnet och tryck *Team*. Frågan om osparat kommer.

## 3. Dörrar

```ts
// app/spelbolag/publicera.ts, bara på servern
export type Spelinnehall = { sprak: Sprak; grans: Gransniva; scen: string; version: number; bakgrund: string | null; bord: string | null };
export type NyttSpel = Spelinnehall & { nyckel: string; namn: string };
export function publiceraNytt(p: Bolagslage, u: NyttSpel): Promise<{ adress: string }>;
export function laggUt(p: Bolagslage, spel: Spel, u: Spelinnehall & { nyckel: string }): Promise<Spel>;   // steg 3 till 5

// app/api/bolagskroppar.ts
export function lasNyttSpel(ra: unknown): NyttSpel | null;

// app/spelbolag/[bolag]/nytt/nytt.ts. Bilden är null tills lagrets värd finns
export type Dealerrad = { scen: string; version: number; slag: Dealerslag; namn: string; spelnamn: string; bild: string | null; bakgrund: string; bord: string };
export type Valen = { dealers: readonly Dealerrad[]; ejKlara: readonly string[]; bakgrunder: readonly Bakgrundsval[]; bord: readonly Bordsval[] };
export type Forval = { scen: string; sprak: Sprak; grans: Gransniva };
export type NyttSpelsidan = { bolag: Bolag; harFlera: boolean; valen: Valen; forval: Forval | null };   // null: inget att välja
export function lasNyttSpelsidan(p: Bolagslage): Promise<NyttSpelsidan>;

// delar/lager.ts
export const lageradress: Filadress;                              // null för en fil utanför det publika lagret: då syns inte scenen
export function bildadress(adress: string | null): string | null; // bara https, annars null

// app/spelbolag/spelval.ts, utan React
export type Spelval = { scen: string; bakgrund: string; bord: string; namn: string; sprak: Sprak; grans: Gransniva };
export function forvalt(valen: Valen, forval: Forval): Spelval;
export function bytDealer(val: Spelval, till: Dealerrad, valen: Valen): Spelval;
export function kropp(val: Spelval, valen: Valen, nyckel: string): NyttSpel;
export function skapaSpelforsok(p: { visa(lage: Forsokslage): void; ga(vag: string): void; hamta?: typeof fetch }): Spelforsok;

// prov/klick/startprogram/egna-scener.ts
export function geEgnaScener(p: Pick<Igang, 'databas'> & { bolag: string }): Promise<void>;   // bolagets slug
```

| Rutt | Rätt | Kropp | Svar |
|---|---|---|---|
| `POST /api/spelbolag/[bolag]/spel` | `medBolag('spel.skapa')`, och dörren prövar `spel.publicera` | `nyckel`, `namn`, `sprak`, `grans`, `scen`, `version`, `bakgrund`, `bord` | `{ adress }` |

- Sidan `/spelbolag/[bolag]/nytt` går genom `medBolag('spel.skapa', lasNyttSpelsidan)`.
- Formuläret skickar nivåns nyckel, aldrig ett belopp. Gränserna kommer ur `provaRegler` och valutan ur bolaget. Slag, form och rättighet kommer ur databasen.
- **Ändrat kontrakt, samma signaturer:** `lasBolagsval` och `publiceraVersion` prövar `ready`. Ett spel som redan använder dealern får nya versioner. Felkoden är `scen_ej_tilldelad`, som finns.
- **Låsen:** `medBolag` låser kontot före dealern, som demokommandot redan gör.

## 4. Prov

| Prov | Ur | Fall | Prövar |
|---|---|---:|---|
| `prov/klick/startat/sidan/bolagsskrivning.test.ts` | nytt | 4 | Rutten mot databasen, se nedan. Rutten läggs också i de två första fallen, med spelens tre tabeller |
| `prov/klick/startat/sidan/bolagsgrans.test.ts` | nytt | 1 | Sidans läsning: bara bolagets egna val, förvalen, och nej för läsare, annat bolag, Scout och utloggad |
| `app/spelbolag/prov/spelval.test.ts` | exemplets `spelval.test.ts`, 6 fall skrivs om. `room-limit-profiles`, 1 fall | 9 | Det som följer dealern, eget namn, `null` för scenens egna, nivåerna, och ett oklart svar följt av samma nyckel |
| `prov/bolagskroppar.test.ts`, `prov/spelbolag-atkomst.test.ts`, `delar/prov/lager.test.ts` | nytt | 3 | Ett fält för mycket är ett nej. Bara `publicera.ts` anropar de två dörrarna. Adressens form |
| `grund/publicering/prov/`, `innehall/scener/prov/` | nytt | 3 | `draft` och `retired` nekas som nytt val, ett spel som redan har dealern fortsätter, och en stillbild går |
| `prov/klick/startat/sidan/start.test.ts`, med stegen i `nytt-spel.ts` | nytt | 1 | I Chrome med bara tangentbord: från *Era spel* till kortet i lobbyn, 390 och 1280 punkter. Under tio sekunder |

**De fyra fallen i `bolagsskrivning.test.ts`**

1. **S** Två samtidiga tryck ger ett spel, en version och samma svar. Samma nyckel med andra val ger 409. Samma nyckel från ett annat bolag ger inget spel.
2. **S** En okänd, en främmande och en återkallad scen, bakgrund eller bord, och en dealer som är `draft` eller `retired`, ger samma svar. Efter varje nej är allt som förut, också när det sista steget faller.
3. Spelet står i bolagets lobby och inte i ett annat bolags. Gränserna är `spelgranser(niva)`, valutan är bolagets, och `null` följer scenen.
4. En scen med en nyare version och en med brister ger `scen_ej_godkand`.

S ska ses falla en gång. Kontomatrisen i `start.test.ts` prövar sidan och rutten mot sju konton av sig själv.

**Tas bort:** exemplets 6 fall, och fallen i `app/visning/prov/scen.test.ts` som bara gäller *Nytt spel*.

## 5. Beroenden och gränser

`@scout/spel-blackjack` läggs i `ytor/webb/package.json`. Paketet finns i repot, så inget nytt laddas ner. `./spelbord` läses bara av `publicera.ts`. Sidan och webbläsaren når bara `./kontrakt/`. I `granser.json` ändras en rad: läsarna av `studio.dealers`. Rollen `webb` får redan läsa kolumnen `status`, så ingen databasfil behövs.

**Till ledaren**

- **Kontraktet kan gå in först.** Delen `kontrakt` är hela filerna `granser.json`, `grund/publicering/{LAS-MIG.md,lagring/publicera.ts,prov/}` och `innehall/scener/{LAS-MIG.md,lagring.ts,ur-rad.ts,prov/}`. Det är den enda skrivningen i `innehall/`, och bara i `lasBolagsval` med dess rad.
- **Önskad dörr för bilderna,** i `ytor/webb/miljo.ts`: `export function lagervard(miljo?: Miljo): string | null;`. Den ger värden till det publika lagret. `proxy.ts` skickar den som `lager` till `csp()`. Sedan ändras bara `delar/lager.ts`.
- **Fixturens två scener syns inte i valen.** Deras filer ligger i det privata lagret, och rörelserna har luckor. Därför lägger `--med-spel` in startinnehållet och låser två stillbilder till med `frysStillbild`.
- **Avvikelser från förplanen:** `sattLage` anropas inte, för `oppna: true` gör samma sak i samma transaktion. Beviset bär inte bakgrundens filer, så de prövas genom `lasBolagsval`. Leveransen är större än de 950 raderna, som skattades före de tre raderna med bilder.
- **Visningens steg 5** förlorar knappen till *Nytt spel*, för den riktiga sidan kräver inloggning.
- **Delade filer, varje ändrad rad i kvittot:** `granser.json`, `package.json`, `package-lock.json`, `sidor.ts`, `bolagskroppar.ts`, `start.ts`, `start.test.ts` och båda `LAS-MIG.md`.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `kontrakt` | Villkoret `ready` i två paket, med prov | 110 |
| `karna` | Rutten, vägen, läsningen och databasproven. **Skriver först av allt** `sidor.ts`, beroendet, `delar/lager.ts` och signaturerna i `publicera.ts`, `nytt.ts` och `egna-scener.ts` | 560 |
| `sidan` | Formuläret, orden, klickprovet och borttagningen av exemplet | 640 |

`sidan` läser dörrarna i avsnitt 3 och väntar inte på koden bakom dem. Fallen om `draft` och `retired` i databasprovet är röda tills `kontrakt` är inne, och `prov/sidor.test.ts` tills sidan finns. `start.test.ts` körs i CI, inte lokalt. Startprogrammet och skärmbilderna körs en gång, i hopsättningen.
