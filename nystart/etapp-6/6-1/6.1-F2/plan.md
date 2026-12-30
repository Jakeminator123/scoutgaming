# 6.1-F2: förarbete före transaktionen i `skyddad`

**Slutsats:** ett ändrat kontrakt i ett paket, `grund/konton`. `skyddad` för rutter får ett frivilligt förarbete, till exempel att pröva och spara en bild, som körs efter behörigheten men utan öppen transaktion. Två delar, omkring 500 rader med prov (skattat). Ingen databasfil, inget nytt beroende, ingen ändring i ytorna. Befintliga anrop och prov rörs inte.

Underlag: [plan-6-1](../../plan-6-1.md) avsnitt 3, 5 och 7, och [dorrar-6](../../dorrar-6.md) avsnitt 1, som går före.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `grund/konton/typer.ts` | `Forarbetat`, `Forarbetsanrop` och `KravMedForarbete`, i ett eget stycke | kontraktet |
| `grund/konton/index.ts` | De tre typerna. Inget nytt värde, så `prov/dorr.test.ts` rörs inte | kontraktet |
| `grund/konton/forarbete.ts` (ny) | Det inre: prövar det som förarbetet lämnar, avgör om det får städas och städar. Läses bara av `skydd.ts` | kontraktet |
| `grund/konton/skydd.ts` | Den nya signaturen, tre anrop till `forarbete.ts`, spärren i `fastKrav` och ordningen i filens huvud | kontraktet |
| `grund/konton/LAS-MIG.md` | Eget stycke om förarbetet, och `forarbete` före `skydd` i importernas ordning | kontraktet |
| `grund/konton/prov/forarbete.test.ts` (ny) | Alla prov av förarbetet, med en egen liten värld ovanpå `hjalp.ts` | proven |

**Lämnas:** uppladdningens rutter (6.3-F5), stillbilden (6.1-4) och publiceringen (6.1-F3). Spelserverns `skyddad` i `kanal.ts` och `oppen()` får inget förarbete.

## 2. Det ägaren kan se

Inget på skärmen. Från repots rot visar `node verktyg/prov.ts grund/konton` löftena som egna prov, till exempel *en nekad startar aldrig förarbetet*.

## 3. Dörren

```ts
/** stada tar bort det som förarbetet lade upp. null: det lade inte upp något. */
export type Forarbetat<F> = { readonly varde: F; readonly stada: (() => Promise<void>) | null };
/** Samma anrop som gor får, utan transaktion. */
export type Forarbetsanrop<A, I> = Omit<Anrop<A, I>, 'tx'>;
export type KravMedForarbete<Y extends Yta, I, F> = Krav<Y, I> & {
  slag: 'skriv';
  /** Letar i en läsande transaktion efter svaret på samma begäran. null som värde: rutten har inget att leta efter. */
  redan: ((a: Anrop<AktorFor<Y>, I>) => Promise<Svar | null>) | null;
  forarbete: (a: Forarbetsanrop<AktorFor<Y>, I>) => Promise<Forarbetat<F>>;
};

// Den nya formen står först. Den gamla står sist, med dagens typer.
export function skyddad<Y extends Yta, F, I = undefined>(app: App, krav: KravMedForarbete<Y, I, F>,
  gor: (a: Anrop<AktorFor<Y>, I> & { readonly forarbetat: F }) => Promise<Svar | Efter>): Rutt;
export function skyddad<Y extends Yta, I = undefined>(app: App, krav: Krav<Y, I> & { forarbete?: never; redan?: never },
  gor: (a: Anrop<AktorFor<Y>, I>) => Promise<Svar | Efter>): Rutt;
```

Formen är provad mot TypeScript: `aktor`, `indata` och `forarbetat` får rätt typ av sig själva, och ett anrop utan `stada` eller `redan` är ett typfel. Inget anrop i repot skriver ut typerna (`skyddad<…>`), så ordningen på dem är fri.

**Ordningen med förarbete.** Steg märkta *ny* körs bara då.

1. Begäran prövas. Aktören läses och rätten prövas på poolen. Kroppen läses och prövas. *Som i dag.*
2. *Ny:* `redan` körs i en läsande transaktion, efter `lasOmAktor`. Ett svar går ut direkt: inget försök räknas och inget förarbete körs.
3. Försöket räknas, om rutten har ett tak. *Som i dag.*
4. *Ny:* förarbetet körs, utan transaktion. Lämnar det något annat än `Forarbetat` blir svaret `lagring` (503). Kastar det går felet ut som ett fel i `gor`, och försöket lämnas tillbaka.
5. Transaktionen öppnas. *Ny:* aktören läses om innan `gor`. Har något ändrats blir svaret `ej_inloggad` (401) och `gor` körs aldrig.
6. `gor` körs, och `lasOmAktor` under lås krävs fortfarande där. *Som i dag.*
7. *Ny:* rullas transaktionen tillbaka städas det, av vilket skäl det än var: ett kast, ett returnerat nej, en glömd omläsning eller ett fel vid commit. Faller städningen blir det en egen rad i loggen, och svaret är det första felet.
8. Efter commit städas aldrig något, inte heller när funktionen efter commit faller.

**Fyra val, med skäl:**

- **Städningen lämnas tillbaka tillsammans med värdet, och fältet är obligatoriskt.** En egen städfunktion i kravet går att glömma och vet inte vad som lades upp. Den som inte lägger upp något skriver `stada: null`, och det syns i granskningen. Kastar förarbetet halvvägs finns inget att lämna, så då städar det själv.
- **`redan` är nytt mot förplanen.** Dagens `skyddad` minns inga svar: `begaran` är ett nytt id per anrop, och nyckeln som gör ett omförsök ofarligt ligger i kroppen och prövas av domänen inne i transaktionen. Bara rutten vet var svaret finns. Därför skickar den in frågan, och `skyddad` håller ordningen. Två *samtidiga* anrop kan ändå båda göra förarbetet, och då avgör domänens nyckel.
- **Omläsningen i steg 5 tar inga lås:** `lasOmAktor({ query: tx.query }, aktor)`. Med lås hade kontot låsts före domänens egna lås, tvärtemot låsordningen i `LAS-MIG.md`. Den räknas inte som `gor`:s egen omläsning, så en glömd sådan fälls som förut.
- **Är det okänt om commit gick igenom städas inget.** Bryts anslutningen under COMMIT kan raden vara sparad, och då hade städningen tagit en fil som databasen pekar på. Det städas när felet kom innan arbetet var klart, vid ett `Lagringsfel`, och vid en felkod ur databasen utom klass 08 och 57 och koden 40003. Annars loggas *ostädat*. En fil för mycket är ofarligare än en fil som saknas.

**Regler i dörrens kommentar och i `LAS-MIG.md`:** Förarbetet rör aldrig pengar och skriver aldrig i databasen. Behöver det läsa en rad gör rutten det på ytans egen pool, och söker på kontot. `redan` söker på kontot och nyckeln, aldrig bara på nyckeln. Det som läggs upp får en egen adress per anrop, så att städningen aldrig tar någon annans fil. Förarbete och städning har egna tidsgränser. Dör processen städas inget.

**Tillagt efter granskningen:** gäller rutten ett bolag prövar `redan` först rätten i bolaget, och söker på bolaget, kontot och nyckeln. Den som förlorar på nyckeln måste få ett nej ur `gor`. Taket räknar bara det som lyckas. `gor` får tiden efter förarbetet, inte tiden då begäran kom.

**Spärren vid start:** förarbete i en läsande rutt eller i `oppen()`, förarbete utan `redan` (en funktion eller `null`), och `redan` utan förarbete kastar när rutten skapas.

## 4. Prov

**Ur facit:** tre fall i `studio-admin-api.test.mjs`, omskrivna (rad 285, 302 och 316). De gamla namnen följer inte med. Facit svarade 403 när identiteten hade ändrats. Här blir det 401, som resten av `skyddad`.

| Löfte | Prov som kan falla | Slag |
|---|---|---|
| 1. Rätten först | Utan kaka, fel ytas kaka, fel roll, främmande ursprung och trasig kropp: förarbetet och `redan` körs 0 gånger. Nått tak: förarbetet 0 gånger. Rätt roll: en gång | rad 316 och nytt |
| 1. Kravet är låst | De otillåtna kraven kastar vid start. Byts funktionen i kravet efteråt används den första | rad 316 |
| 2. Utanför transaktionen | Ingen anslutning är öppen under förarbetet, och anropet saknar `tx`. Värdet når `gor` som samma objekt. Ett fält `forarbetat` i kroppen blir aldrig värdet | rad 285 |
| 3. Rätten igen | Under förarbetet ändras sessionen, rollen, spärren, lösenordet eller kontot bakom sessionen, var för sig: 401, `gor` 0 gånger, inget skrivet, städat en gång | rad 302 |
| 3. Låsordningen | När `gor` börjar håller transaktionen inget lås på kontot. En glömd `lasOmAktor` i `gor` ger fortfarande 503, och det städas | nytt |
| 4. Städningen | Kast, returnerat 409, fel vid commit: städat en gång, efter att transaktionen är stängd, och försöket är tillbaka. Lyckat, och fel i funktionen efter commit: aldrig städat | nytt |
| 4. Okänd commit | Klienten sparar och tappar sedan anslutningen: 503, inget städat, en rad i loggen | nytt |
| 5. Städningen faller | Den kastar direkt eller lovar och faller: samma status och kod som utan, och en extra rad utan adress eller namn | nytt |
| 6. Två gånger | Samma nyckel igen ger samma svar, förarbetet har körts en gång och försöket är räknat en gång. En återkallad session får 401 och inte svaret | nytt |
| Bolagsgränsen | Konton i bolag A och B skickar samma nyckel: B får aldrig A:s svar eller värde. Scouts och spelarens kaka nekas i bolagets rutt | nytt |
| Förarbetet faller | Ett säkert fel går ut med sin kod, ett annat blir 503. `gor` körs aldrig. Fel form tillbaka ger 503 | nytt |

Orört och grönt: alla befintliga prov i `grund/konton`, `grund/bolag` och `ytor/webb`.

## 5. Beroenden och granser.json

Inget nytt beroende och ingen rad i `granser.json`. `forarbete.ts` nås bara genom `skydd.ts`, och `index.ts` står redan i `aldrig_i_webblasaren`.

## 6. Delarna

Två delar, samtidigt. **kontraktet** skriver typerna och signaturen först av allt. **proven** läser dem och skriver bara `prov/forarbete.test.ts`.

**Hopsättningen** ser varje löfte falla: den bryter ett led i taget i koden, ser rätt prov bli rött och återställer. Sedan typer, lint, granser och form, `node verktyg/repo.ts`, `node verktyg/prov.ts` för `grund/konton`, `grund/bolag` och `ytor/webb`, en i taget, `node prov/databas/kor.ts grund/konton grund/bolag grund/databas`, och `npm run bygg` en gång.

## Till ledaren

- **Signaturen i plan-6-1 avsnitt 5 behöver rättas.** Där står `forarbete: (a) => Promise<F>`. Här lämnar det `{ varde, stada }`, och `redan` är nytt.
- **Uppladdningen i 6.3-F5:** webbläsaren lägger upp filen och förarbetet prövar den bara, så där är `stada: null`. En fil som laddats upp men aldrig registrerats städas inte av `skyddad`.
- **Två slags filer kan bli kvar:** de efter en död process och de efter en okänd commit. De saknar rad i `studio.assets`. Raderingen i 6.3 behöver veta om det.
- `etapp-4/dorrar.md` lägger förarbetet i etapp 5, steg 1. Det gäller inte längre.
