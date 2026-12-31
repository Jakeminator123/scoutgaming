# 5.3 PR 3b: bolaget ändrar, pausar och öppnar ett spel

**Slutsats:** på *Era spel* får varje kort *Ändra* och *Pausa* eller *Öppna*. *Ändra* är samma formulär som *Nytt spel*, ifyllt med spelets val. En sida, två rutter och inga ändringar i `grund/`, `innehall/`, `spel/` eller `tjanster/`. Tre delar, omkring 1 200 rader med prov (skattat). Förplanens 520 räknade inte det som ett spel har kvar, databasproven eller handprovet.

## 1. Innehåll

Sökvägarna räknas från `ytor/webb/`, utom `prov/klick/` och `prov/hand/` som ligger i roten.

| Fil | Vad | Del |
|---|---|---|
| `sidor.ts` | `/spelbolag/[bolag]/spel/[spel]` sist, och sökfrågan `sparat` på `/spelbolag/[bolag]` | karna |
| `delar/med-bolag.ts` | `Bolagslage` bär `delar`, så att läsningen vet vilket spel adressen gäller | karna |
| `app/spelbolag/bolagsval.ts` | `EGET`, `speletsSida` och `sparatAdress` | karna |
| `app/api/bolagskroppar.ts` | `lasSpelandring` och `lasSpellage`, sist | karna |
| `app/api/spelbolag/[bolag]/spel/[spel]/{route,rutt}.ts` och `…/lage/{route,rutt}.ts` | De två rutterna | karna |
| `app/spelbolag/publicera.ts` | `andraSpel` och `bytLage`. `laggUt` släpper igenom det som spelet redan visar | karna |
| `app/spelbolag/[bolag]/nytt/nytt.ts` | `lasValen` lyfts ut ur `lasNyttSpelsidan`. Typerna får `kvar` | karna |
| `app/spelbolag/[bolag]/spel/[spel]/spelet.ts` | Sidans läsning | karna |
| `prov/klick/startprogram/matris.ts` | Den nya sidan ger 404 för bolagets konto, för där finns inget spel än | karna |
| `app/spelbolag/[bolag]/spel/[spel]/page.tsx` | Sidan *Ändra spel* | formularet |
| `app/spelbolag/{spelval.ts,spelval.tsx}` | `Andringsformular` bredvid `Spelformular`, med samma fält | formularet |
| `texter/spelbolag/andra.ts` | Formulärets ord | formularet |
| `app/spelbolag/[bolag]/{page.tsx,spelen.ts}`, `app/spelbolag/bolagsspel.tsx` | Knapparna på korten, och beskedet efter *Spara* | listan |
| `app/spelbolag/lagesknapp.tsx` | *Pausa* med en fråga, *Öppna* med ett tryck | listan |
| `texter/spelbolag/start.ts` | Knapparnas, frågans och beskedets ord | listan |
| `prov/hand/{pausen.test.ts,package.json,LAS-MIG.md}`, rotens `package-lock.json` | Pausen mitt i en hand | listan |
| `prov/klick/startat/sidan/{andra-spel.ts,start.test.ts,bolagen.ts}` | Klickprovet | listan |
| `LAS-MIG.md`, `prov/klick/LAS-MIG.md` | Avsnittet *Ändra ett spel*, rutterna och provet | listan |

**Så går en ändring**, i en transaktion under bolagets lås:

1. Kroppen prövas inne i `medBolag`, före spelet. Annars svarar en trasig kropp olika för ett spel som finns och ett som inte finns.
2. Spelet söks på sin adress i `lasBolagetsSpel`. Ett okänt, ett borttaget och ett annat bolags spel ger samma `saknas`.
3. `bytNamn` med sidans `revision`. Är den gammal blir svaret `inaktuell`. Ett oförändrat namn skriver inget.
4. Skiljer sig något annat än namnet kör `laggUt` samma prövning som i 3a och skriver **en ny version**. Den gamla står orörd, och bordet byter vid nästa runda.

Faller steg 4 är också namnet som förut.

| Läge | Vad som händer |
|---|---|
| Nytt namn | Adressen är densamma, så delade länkar fungerar. Det står under fältet. `bytAdress` används inte |
| Dealern byts | Bakgrund och bord följer med, men aldrig namnet: spelet har redan ett |
| Dealern, bakgrunden eller bordet går inte att välja längre | Står först i raden som *Samma som nu*, och går att behålla. Efter ett byte går det inte att få tillbaka |
| Dealerns egen bakgrund och eget bord är okända för sidan | Står som *Dealerns egen* och skickas som `null` |
| Dealern som spelet har klarar inte `provaScen` | Namnet går att byta. För resten säger raden att dealern måste bytas |
| Spelet är pausat | Går att ändra, och förblir pausat. *Spara* öppnar aldrig något |
| *Pausa* | En fråga: spelet försvinner ur lobbyn. Insatser före given går tillbaka. En runda som pågår avgörs och betalas, men spelarna kan inte göra fler val i den |
| *Öppna* | Ett tryck. Samma spel och samma adress |
| Scout har pausat, eller en person tas bort | Ingen knapp för läget. Märket säger varför |
| Två tryck, eller två flikar | Den första gäller. Den andra får *Någon annan hann ändra spelet* |
| Oklart svar | Låst, med knappen *Läs in igen*. Sidan visar då det som är sparat |
| Efter *Spara* | *Era spel*, där det överst står att spelet är sparat och gäller från nästa runda, eller att det fortfarande är pausat |
| Läsare | Inga knappar, och sidan svarar *Du har inte tillgång*, som för ett okänt bolag |

**Lämnas till senare:** chefens knappar (PR 6), sko och slask (*Fler val*), text och väg ut när en person har raderats (etapp 6), namnet på det som bara är kvar (se *Till ledaren*).

**Går det mot 1 500 rader** stryks raden som i förväg säger att dealern måste bytas. Felet säger det ändå.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel` från repots rot. Öppna adressen som skrivs ut, och Provbolagets lobby i ett privat fönster.

1. Logga in med `bolag-prov@provbolaget.test`, välj Provbolaget och lägg ut ett spel med *Nytt spel*.
2. Tryck *Ändra* på kortet. Byt namn och gräns, och tryck *Spara*. Lobbyn visar det nya namnet på samma adress.
3. Tryck *Pausa* och svara på frågan. Kortet säger *Pausat*, och spelet är borta ur lobbyn. Bordets adress säger att sidan inte finns.
4. Tryck *Öppna*. Spelet är tillbaka i lobbyn.
5. *Ändra* på *Kvällsbordet* visar *Samma som nu*: dess scen finns bara i provet och går inte att välja. Namnet går att byta.

## 3. Dörrar

```ts
// app/spelbolag/bolagsval.ts, ren kod
export const EGET = 'eget';                                        // dealerns egen bakgrund eller eget bord, när id:t är okänt
export const speletsSida: (slug: string, spel: string) => string;  // /spelbolag/<bolag>/spel/<spelets adress>
export const sparatAdress: (slug: string, spel: string) => string; // Era spel med ?sparat=

// delar/med-bolag.ts
export type Bolagslage = { tx: Tx; aktor: BolagsAktor; bolag: Bolag; bevis: Lasbevis; delar: Readonly<Record<string, string>> };

// app/spelbolag/[bolag]/nytt/nytt.ts
export type Dealerrad = { /* som i 3a */ kvar?: 'gar' | 'maste_bytas' };   // bara raden som spelet har kvar
export type Kvarval = { id: string; slag: 'eget' | 'nu' };                  // orden står i texterna
export type Valen = { /* som i 3a */ kvar?: { bakgrunder: readonly Kvarval[]; bord: readonly Kvarval[] } };
export function lasValen(p: Bolagslage): Promise<{ valen: Valen; klara: readonly Dealerval[]; tilldelade: readonly Tilldelning[] }>;

// app/spelbolag/[bolag]/spel/[spel]/spelet.ts
export type Speletssida = {
  bolag: Bolag; harFlera: boolean; spel: { adress: string; namn: string; revision: number; lage: Lagesord }; valen: Valen; nu: Spelval;
};
export function lasSpeletssida(p: Bolagslage): Promise<Speletssida | null>;   // null ger 404

// app/spelbolag/publicera.ts, bara på servern
export type Publicerat = NonNullable<Bolagetsspel['publicerat']>;
export type Spelandring = Spelinnehall & { revision: number; namn: string };
export function andraSpel(p: Bolagslage, u: Spelandring & { begaran: string }): Promise<{ adress: string }>;
export function bytLage(p: Bolagslage, u: { revision: number; lage: 'live' | 'paused'; begaran: string }): Promise<void>;
export function laggUt(p: Bolagslage, spel: Spel, u: Spelinnehall & { nyckel: string }, nu: Publicerat | null): Promise<Spel>;
// nu är det spelet visar, och får vara kvar. null är ett nytt spel, och bara det öppnas.

// app/spelbolag/spelval.ts, utan React
export function andringskropp(val: Spelval, valen: Valen, revision: number): Spelandring;
export function skapaAndringsforsok(p: { spel: string; revision: number; visa(lage: Forsokslage): void; ga(vag: string): void; hamta?: typeof fetch }): Spelforsok;

// app/spelbolag/[bolag]/spelen.ts
export function knapparna(spel: Bolagetsspel, bolag: string, farSkapa: boolean): { andra: string; lage: { till: 'live' | 'paused'; revision: number } | null } | null;
export function sparat(spelen: readonly Bolagetsspel[], adress: string | null): { namn: string; pausat: boolean } | null;
```

| Rutt, båda `POST` | Rätt | Kropp | Svar |
|---|---|---|---|
| `/api/spelbolag/[bolag]/spel/[spel]` | `medBolag('spel.publicera')`, och `bytNamn` prövar `spel.adress` | `revision`, `namn`, `sprak`, `grans`, `scen`, `version`, `bakgrund`, `bord` | `{ adress }` |
| `/api/spelbolag/[bolag]/spel/[spel]/lage` | `medBolag('spel.lage')` | `revision`, `lage` | `{ ok: true }` |

- Sidan går genom `medBolag('spel.publicera', lasSpeletssida)`. `[spel]` är spelets adress, aldrig ett id.
- Raden som spelet har kvar: finns dealern i valen med en annan scen byter raden scen men behåller namn och bild. Annars läggs den först med `kvar`. I båda fallen är bakgrund och bord `EGET`.
- `spelnamn` är tomt på varje rad i *Ändra*. Då lämnar `bytDealer` namnet i fred, utan ändring.
- Dörren i `grund/publicering` avgör till sist, under låset: den godtar det kvarvarande bara för spelet som redan visar det.

## 4. Prov

| Prov | Ur | Fall | Prövar |
|---|---|---:|---|
| `prov/klick/startat/sidan/bolagsskrivning.test.ts` | nytt | 4 | Rutterna mot databasen, se nedan. Båda läggs i `VAGAR` och `KROPPAR`, så att de två första fallen prövar varje konto och bolag |
| `prov/klick/startat/sidan/bolagsgrans.test.ts` | `partner-room-selection`, 1 av 15 | 1 | Sidans läsning: spelets egna val, det som är kvar, `null` för ett okänt, borttaget och främmande spel, och nej för läsare, annat bolag, Scout och utloggad |
| `app/spelbolag/prov/{spelval,spelen}.test.ts` | nytt | 5 | Kroppen med `EGET`, namnet som står kvar, låset efter ett oklart svar, knapparna per läge och roll, och beskedet |
| `prov/{bolagskroppar,spelbolag-atkomst}.test.ts` | nytt | utökas | Ett fält för mycket är ett nej. Bara `publicera.ts` byter namn |
| `prov/hand/pausen.test.ts` | nytt | 1 | Genom hela kedjan: bolaget pausar mitt i en hand, draget nekas, anslutningen stängs med `spelet_stangt`, klockan avgör handen och den betalas en gång. Ingen ny runda börjar förrän spelet öppnas, vid samma bord |
| `prov/klick/startat/sidan/start.test.ts`, med stegen i `andra-spel.ts` | nytt | 1 | I Chrome med 3a:s spel: byt namn och gräns, pausa, borta ur lobbyn och 404 vid bordet, öppna, tillbaka på samma adress. 390 och 1280 punkter, under tio sekunder |

**De fyra fallen i `bolagsskrivning.test.ts`** (S ska ses falla en gång)

1. **S** Ett nytt namn ger ingen ny version och samma adress. En ny gräns ger en version till, och den gamla är orörd. Samma val igen ändrar inget. Två samtidiga tryck ger en ändring och ett `inaktuell`. Ett nytt namn med en scen som nekas ändrar inget alls.
2. **S** Bolag B:s spel, ett borttaget och ett okänt ger bolag A samma svar i båda rutterna, och B:s rader är orörda.
3. Hela varvet: publicera, pausa, ändra under pausen, öppna. Lobbyn, `slaUppAdress` och `lasAktuellVersion` följer med. Bolaget häver aldrig Scouts paus.
4. **S** Ett spel vars scen är återkallad får en ny gräns. Ett annat spel får inte välja scenen, och det första får inte tillbaka den efter ett byte.

Av de 15 gamla fallen blir ett kvar som eget prov. Länken till ett spel som inte finns prövas också av kontomatrisen. De två om osparat är samma formulär som 3a:s klickprov redan prövar, och resten gäller det gamla utkastet. Att en runda går klart på sin version prövas redan i `spel/blackjack/prov/spelversion-databas.test.ts`.

## 5. Beroenden och gränser

`@scout/grund-publicering` läggs bland utvecklingsberoendena i `prov/hand/package.json`. Paketet finns i repot. `granser.json` ändras inte, och ingen databasfil behövs.

**Till ledaren**

- **En paus stannar spelarnas val direkt.** Spelservern nekar varje kommando så fort spelet är pausat, också ett drag i en pågående hand. Klockan stannar på handen och betalar. Frågan före pausen säger det rakt. Ska den som sitter i en hand få spela klart själv är det en ändring i `tjanster/spelserver`.
- **Önskad dörr för det som bara är kvar,** i `innehall/scener/lagring.ts`: `export function lasVisatVal(db: Las, val: { sceneId: string; version: number; bakgrund: string | null; bord: string | null }, adress: Filadress): Promise<{ dealer: string | null; bakgrund: Bakgrundsval; bord: Bordsval } | null>;`. Till dess står det *Samma som nu* och *Dealerns egen*.
- **Avvikelser från förplanen:** knappen heter *Spara*, för spelet är redan ute. *Pausa* och *Öppna* ligger på korten, så att de aldrig kastar det som är osparat i formuläret. Efter ett oklart svar läses sidan in igen i stället för att skicka samma nyckel: revisionen stoppar redan en andra ändring.
- **PR 6** kan flytta `lagesknapp.tsx` till `delar/` när chefen får samma knapp.
- **Delade filer, varje ändrad rad i kvittot:** `sidor.ts`, `bolagskroppar.ts`, `med-bolag.ts`, `matris.ts`, `start.test.ts`, `bolagsgrans.test.ts`, `bolagen.ts`, `package-lock.json` och de tre `LAS-MIG.md`. Ledet med ekonomin och kontona ändrar flera av dem.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `karna` | Rutterna, skrivningen, läsningen och databasproven. **Skriver först av allt** `sidor.ts`, `bolagsval.ts`, `med-bolag.ts`, `rutt.ts`-filerna, typerna i `nytt.ts` och signaturerna i `publicera.ts` och `spelet.ts` | 450 |
| `formularet` | Sidan *Ändra spel*, formuläret och dess ord | 300 |
| `listan` | Korten på *Era spel*, pausen, handprovet, klickprovet och båda webbens `LAS-MIG.md` | 450 |

De två andra läser dörrarna i avsnitt 3 och väntar inte på koden bakom dem. `prov/sidor.test.ts` är rött tills sidan finns. `start.test.ts` körs i CI. Stegen i `andra-spel.ts` och skärmbilderna körs en gång i hopsättningen.
