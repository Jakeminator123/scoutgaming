# 6.2-3, dörrarna: kortets krav, Ångra i ett steg och förvalet som skärmen visade

**Slutsats:** Tre dörrar som skärmen för flytten behöver. Kortets krav räknas på ett ställe, en flytt ångras helt eller inte alls, och ett nyare förval skrivs aldrig över av en gammal skärm. Ingen skärm, inga texter, ingen databasfil, inget nytt beroende. Skattning: 560 rader med prov, i två delar.

## 1. Innehåll

**Finns och byggs inte om:** `passar`, `nyttVal`, `hogstMs`, `sparaKlippval` med `kort`, `sparaDirektiv` och rutten med slagen `val`, `flytt` och `direktiv`.

| Fil | Vad | Rader |
|---|---|---:|
| `innehall/rorelsescheman/format.ts` | `Visatforval` och `Aterstalld` | 15 |
| `innehall/rorelsescheman/lagring.ts` | `kortkravet`, `aterstallKlippval` och `visatForval` i `sparaKlippval` | 120 |
| `innehall/filmklipp/lagring.ts` | `lasFilmuppgift` svarar också med `kanSpelas` | 15 |
| `ytor/studio/klippvalsrutter.ts` | Slaget `aterstall`, och `visatForval` i stället för `baraLedigt` | 15 |
| `ytor/studio/app/api/klippval/indata.ts`, `route.ts` | Formen på det nya. `togPlatsen` stryks: regeln flyttar in i lagringen | 20 |
| `ytor/studio/delar/klippforsok.ts` | Byter `baraLedigt` mot `visatForval: null`, inget annat | 5 |
| `LAS-MIG.md` i `innehall/rorelsescheman` och `ytor/studio`, och ett ord i `prov/klick` (*de tre slagen*) | | 30 |
| Proven, avsnitt 4 | | 340 |

**Dörr 1, kortets krav.** `kortkravet` är ren: den får kortet, klippet och kortets klipp, aldrig en anslutning. Dockans ankarversioner kommer ur `LISTANS_KORT`. Finns kortet inte där, och för film, kommer de och kameran ur det andra klippet på kortet som är förval och har en egen rad. `sparaKlippval`, `aterstallKlippval` och kartan använder den. Den ligger i `lagring.ts`, som redan är spärrad för webbläsaren. I 6.2-3 räknar `underlag.ts` `passar(uppgift, kortkravet(…))` på servern och skickar bara rutornas id och beskeden.

**Samma förval på servern som på kartan.** I dag räknar servern ett förval som gällande fast kartan visar det som bortvalt: när källan är utbytt (ett nytt rörelsepaket), och när ett filmklipp är spärrat eller har en annan kamera eller bordsform än dealerns version. Med dörr 3 hade varje tryck på ett sådant kort blivit en krock, hur ofta sidan än lästes om. Därför gäller ett förval bara när raden är kvar, inte vilar, har källans avtryck och, för film, har `kanSpelas`.

**Klipp som inte går att välja** (tillagt efter granskningen). `passar` ser inte att klippets egen rad är tillbakadragen, att källan är utbytt eller att filmklippet är underkänt, men servern nekar det på varje kort. `Kartklipp` får därför `garAttValja`, räknat med samma funktion som i `sparaKlippval`. 6.2-3 tänder kort bara för ett klipp där det är sant.

**Dörr 2, Ångra som allt eller inget.** `aterstallKlippval` tar en eller två rader, med varje fält utskrivet och revisionen som raden fick av trycket.

- Allt prövas under dealerns lås före första skrivningen. Ett nej på en rad är ett nej för båda.
- Är varje rad redan som begärt blir svaret `oforandrat`. Annars ska varje revision stämma, annars `inaktuell`.
- Kortet ska vara känt och klippet dealerns eget. Förval och variant prövas igen med `passar`, mot kortet som det blir. Ett underkänt klipp kan bara bli bortvalt.
- Har ett klipp utanför begäran blivit förval på kortet blir det `inaktuell`. Återställningen ändrar bara raderna i begäran.
- **Hade klippet ingen rad** är `fore` null, till exempel första gången ett av listans klipp flyttas. Då bär begäran kortet och valet som kartan visade, och tomma fält. Raden finns kvar, så ett ogranskat klipp blir bortvalt och inte ogranskat igen.
- **Den väcker inget.** `vilande`, `lage` och avtrycket ändras aldrig. En raderad rad ger `inaktuell`. En rad som vilar, är tillbakadragen eller har en utbytt källa kan bara få tillbaka förvalet som trycket tog, med samma kort och fält. Det är motsatsen till det `sparaKlippval` själv gör med ett sådant förval. Utan det hade *Ångra* alltid nekats där.
- Raden som lämnar platsen skrivs före den som tar den. Samma klipp två gånger, eller två förval som byter plats med varandra, ger `ogiltigt`: det kan inte komma ur ett tryck.

**Dörr 3, förvalet som skärmen visade.** `visatForval` går att skicka med `val` och `flytt`, och gäller kortet som klippet hamnar på.

| Begäran säger | Servern kräver, annars `inaktuell` |
|---|---|
| Utelämnat | Inget, som i dag |
| `null` | Inget annat klipp gäller som förval på kortet |
| Ett klipp och dess revision | Inget annat än det klippet gäller som förval, och dess rad har samma revision. Revision `null`: klippet har ingen rad, för förvalet är listans |

Ordningen är `oforandrat`, klippets revision, `visatForval` och sist `passar`. Ett omförsök från en gammal skärm är alltså ofarligt. Klippet självt räknas aldrig som ett annat förval.

**`baraLedigt` försvinner.** `baraLedigt: true` var detsamma som `visatForval: null`. Steg 3 och 4 gör som i dag: *Godkänn* skickar `null`, och *Ångra* gör det på den rad som blir förval igen, för bara där gjorde fältet något. Två skillnader: är det både en krock och ett klipp som inte passar sägs krocken först, och en flik som stod öppen vid utrullningen får *gick inte* på *Godkänn* och *Ångra* tills den läses om.

**Lämnas**

| Vad | Var |
|---|---|
| Dra, *Flytta till …*, korten som lyser, orden för beskeden, *Ångra* genom `aterstall` och *Förval* med `visatForval` i steg 3 och 4 | 6.2-3 |
| Dra tillbaka och radera | 6.2-4 |
| Göra en rad vilande igen vid *Ångra*, när trycket väckte den | 6.2-5 |

## 2. Det ägaren ser

Inget nytt. Kartan och Rundan ska vara som förut: `node prov/klick/start.ts --port 4800 --med-spel` från repots rot, sedan Studion och steg 3. Byt förval på *Kort 1 till plats 2* och ångra.

## 3. Dörrar

```ts
// @scout/innehall-rorelsescheman/format
type Visatforval = { readonly klipp: Klippref; readonly revision: number | null };
type Kartklipp = { /* som förut */ readonly garAttValja: boolean };
type Aterstalld = Valfalt & { readonly klipp: Klippref; readonly revision: number; readonly kort: Klippkort; readonly val: Klippval };

// @scout/innehall-rorelsescheman/lagring
kortkravet(kort: Klippkort, klipp: Klippref, pa: readonly Pick<Kartklipp, 'klipp' | 'uppgift' | 'val' | 'rad' | 'garAttValja'>[]): Kortkrav; // pa: kortets klipp
sparaKlippval(tx: Tx, ny: { /* som förut */ readonly visatForval?: Visatforval | null }, lasFilm: LasFilm): Promise<Valsvar>;
aterstallKlippval(tx: Tx, val: { readonly dealerId: string; readonly rader: readonly Aterstalld[] }, lasFilm: LasFilm): Promise<Valsvar>; // andrade i begärans ordning
type LasFilm = (db: Las, val: { id: string; dealerId: string }) =>
  Promise<{ uppgift: Klippuppgift; avtryck: string; underkant: boolean; kanSpelas: boolean } | null>;

// @scout/innehall-filmklipp/lagring: lasFilmuppgift är en LasFilm. kanSpelas: inte underkänt, och samma regel som `gar` i lasUnderlaget.

// ytor/studio/klippvalsrutter: PUT /studio/api/klippval, samma skydd som förut
type Klippvalsbegaran = { readonly dealerId: string } & (
  | ({ slag: 'val'; revision: number | null; klipp: Klippref; val: Klippval | null; visatForval?: Visatforval | null } & Partial<Valfalt>)
  | ({ slag: 'flytt'; revision: number | null; klipp: Klippref; kort: Klippkort; val: Klippval; visatForval?: Visatforval | null } & Partial<Valfalt>)
  | { slag: 'aterstall'; rader: readonly Aterstalld[] } // en eller två, alla fält med
  | ({ slag: 'direktiv'; revision: number | null } & Omit<Kortrad, 'revision'>));
```

`aterstall` svarar som ett val: 200 med raderna, 422 `passar_inte` med besked, 409 `inaktuell`, 404 `saknas`.

## 4. Prov

0 flyttas: de gamla repona har ingen flytt. Nya eller ändrade, omkring 16. **S** ska ses falla en gång.

| Prov | Fall |
|---|---|
| `rorelsescheman/prov/kortkravet.test.ts` (ny) | **S** För varje klipp och kort ger `passar` med `kortkravet` samma besked som `sparaKlippval`. Klippen på kartan räknas med `urvalet`. För långt, annan ankarversion, annan kamera, spärrat, fel mål, ett hål, och ett förval som vilar, är underkänt eller har en utbytt källa |
| `rorelsescheman/prov/aterstall.test.ts` (ny), i PostgreSQL | **S** En flytt som tog ett förvals plats ångras helt, och en gång till är `oforandrat` utan skrivning. **S** Ett avbrott mellan de två skrivningarna ändrar inget. **S** En gammal revision på den ena raden, eller ett nyare förval på kortet, ändrar ingen av dem. En raderad rad nekas, och en tillbakadragen och en vilande får förvalet men väcks inte. Klippet passar inte längre. En annan dealers klipp och ett okänt kort ger `saknas`. Ett låst dealerschema och fixturens låsta scenversion är lika före och efter. Rollen `webb` nekas |
| `rorelsescheman/prov/klippval-lagring.test.ts` (ändrad) | **S** `visatForval`: `null`, rätt klipp, annat klipp, gammal revision och listans förval utan rad, för val och flytt. **S** Ett förval med utbytt källa låser inte kortet. Samma flytt två gånger ger en ändring |
| `rorelsescheman/prov/klippval-person.test.ts` (ändrad) | **S** Två anslutningar flyttar till samma tomma kort: ett förval och en krock. Återställningen nekas medan personen raderas och efteråt |
| `filmklipp/prov/lagring.test.ts` (ändrad) | **S** `kanSpelas` är falskt för ett klipp som är underkänt, spärrat eller har en annan kamera eller bordsform än versionen |
| `ytor/studio/delar/prov/klippforsok.test.ts` (ändrad) | De tre fallen som läser `baraLedigt` läser `visatForval` |
| `prov/klick/startat/studion/klippvalen.test.ts` (ändrad) | `aterstall` in i fallen som finns: utloggad, spelare och bolagskonto 401, chefen 403, två gånger samtidigt ger en ändring, ett fält för mycket eller för lite, 0 och 3 rader. Fallet om `baraLedigt` skrivs om till `visatForval`. Fallen om två flikar står kvar oändrade: de visar att steg 3 och 4 gör som förut |

Filen ligger redan i jobbet `klick-studion-2`, så CI ändras inte. Byggaren mäter dess tid före och efter och skriver skillnaden i kvittot.

## 5. Beroenden och `granser.json`

Inga. Ingen ny rad i någon `package.json`, i `exports` eller i låsfilen.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `lagringen` | `innehall/rorelsescheman`, och `lagring.ts` och `prov/lagring.test.ts` i `innehall/filmklipp`. Typerna och signaturerna i avsnitt 3 **först av allt** | Inget |
| `rutten` | I `ytor/studio`: `klippvalsrutter.ts`, `app/api/klippval/`, `delar/klippforsok.ts` med sitt prov och `LAS-MIG.md`. I `prov/klick`: `klippvalen.test.ts` och ett ord i `LAS-MIG.md` | Typerna. Ruttprovet blir grönt när lagringen är klar |

## Till ledaren

1. **`innehall/filmklipp/lagring.ts` ändras på ett ställe,** i `lasFilmuppgift`. Ledet för spelarens film skriver i samma mapp.
2. **Filmdealerns förval ur versionen ställer inget krav förrän det har en egen rad,** som i dag. Ett filmklipp med en annan kamera går därför att välja, men spelas aldrig, och kartan säger *inte valt än*. Kartan och servern säger samma sak efter leveransen, men regeln bör skärpas i 6.5.
3. **6.2-4 måste höja radens revision** när ett klipp dras tillbaka eller raderas. Annars ser varken *Ångra* eller en gammal skärm att något har hänt.
