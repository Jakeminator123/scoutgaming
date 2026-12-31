# 6.3-2-dorrar: raderingen byter namn på alla spel, dörrarna till rutan och samtyckets text

**Slutsats:** databasfil `068` och tre dörrar i `innehall/personer`, omkring 900 rader med prov (skattat). Inget yttre beroende, inget i `ytor/`. Förarbete till 6.3-2: ett ändrat kontrakt går in före koden som använder det.

**Avvikelse från förplanen:** plan-6-2 säger att bara de kryssade spelen hos bolagen byter namn. Ägaren sade 31 december ja till alla, eller ett smidigare system. Ledarens avgörande: alla, alltid, utan kryssruta. Bytet ligger därför i databasen och hänger inte på vad jobbet bär.

## 1. Innehåll

| Fil | Vad |
|---|---|
| `grund/databas/schema/068-raderingens-spel.sql` (ny) | Vyerna `person_scenes` och `person_games`, `erase_person` ersatt, spärren mot sena jobb |
| `grund/databas/schemakrav.ts`, `roller/03-rattigheter.sql`, `roller/matris.ts` | Summan, och rätten att läsa `person_games` för `studio` |
| `granser.json` | De två vyerna under `tabeller` |
| `grund/databas/LAS-MIG.md`, `grund/jobb/LAS-MIG.md` | Numret och de nya reglerna. I `grund/jobb` ändras bara meningen om jobb som bara har dealern i målet |
| `innehall/personer/lagring.ts`, `format.ts` | `lasRaderingsspel`, `lasRaderingsjobb`, och `borjaRadera` utan `spelIds` |
| `innehall/personer/samtyckestext.ts`, `LAS-MIG.md` | Texten `utkast-2`, `KONTAKTADRESS`, och regeln om grenar och ögonblicksbilder |
| `prov/klick/startat/sidan/uppladdningen.test.ts` | En rad: `spelIds` stryks |

| Lämnas | Till |
|---|---|
| Rutan, förloppet, rutterna, jobbets kod och bolagets text | 6.3-2 |
| Varningen när en scen heter som personen | 6.3-2 |
| Brevlådan bakom adressen, och ägarens godkännande av texten | Ägaren |

## 2. Det ägaren kan se

Bara samtyckets nya text. `node prov/klick/start.ts --port 4850`, logga in med Scouts konto som skrivs ut, öppna `http://localhost:4850/studio/1-input`, tryck *Ny person* med ett påhittat namn och sedan *Läs texten*.

## 3. Dörrar

```sql
-- En rad per scenversion som visar personen. Samma villkor som i 062. Ingen roll läser den.
studio.person_scenes (person_id, scene_id, scene_version)
-- En rad per person och spel på en av personens scener, i vilken version som helst, hos alla bolag, också borttagna. Bara studio läser den.
studio.person_games (person_id, operator_id, operator_name, is_house, game_id, name, shown_now)
studio.erase_person(uuid, uuid)   -- samma argument, svar och rättigheter som förut
```

```ts
// @scout/innehall-personer/format
export type Raderingsspel = {
  readonly pausas: number;                                        // spelen som visar personen nu
  readonly bolag: readonly {                                      // Scout först, sedan i namnordning
    readonly id: string; readonly namn: string; readonly eget: boolean;
    readonly spel: readonly { readonly id: string; readonly namn: string; readonly visas: boolean }[];
  }[];
};
// @scout/innehall-personer/lagring
lasRaderingsspel(db: Las, personId: string): Promise<Raderingsspel>;      // bara rollen studio
lasRaderingsjobb(db: Las, personId: string): Promise<Jobb | null>;        // det senaste jobbet radera-person
borjaRadera(tx: Tx, val: { personId: string; namn: string; kvitto: string; kontoId: string; nu: Date }): Promise<{ jobbId: string; ny: boolean }>;
// @scout/innehall-personer/samtyckestext
export const KONTAKTADRESS: string;                                       // en roll hos Scout, tills vidare en platshållare. SAMTYCKESTEXT.version är utkast-2
```

`raderingsfoljd` och `korRadering` är oförändrade.

## 4. Avgöranden

1. **Rutan och raderingen läser samma vy.** Då kan rutan aldrig nämna andra spel än de som byts. Vyn räknar varje version av en scen som har visat personen, och en scen vars utkast nämner dealern. Ett nytt spel får scenens namn som förslag, så ett spel på en senare version med en annan dealer kan ändå heta som personen. Det byter namn men pausas inte.
2. **`erase_person` utgår från `062`**, den enda fil som har skrivit den. Tre saker ändras: scenerna och spelen läses ur vyerna, villkoret om kryss och Scouts bolag försvinner, och varje bolag som har fått en av scenerna låses, också utan ett sparat spel. Utan det missas ett första spel på en stillbild som läggs ut medan raderingen avslutas. Tömningen ur `064` är en utlösare på `persons` och rörs inte, inte heller något ur `066` och `067`.
3. **Spelen står inte i kvittot.** Annars kan ett bolag som lägger ut ett spel hålla upp raderingen. Ett spel som kommer till efter trycket byts ändå.
4. **Namnen har en egen dörr**, så att `raderingsfoljd` aldrig bär dem. Databasen släpper bara in rollen `studio`. Rätten `person.radera` prövas av rutten i 6.3-2, för mappen når inte kontona.
5. **De gamla adresserna raderas men spärras inte.** De reserveras inte längre för spelet, men de blir lediga, och ett bolag kan skriva in samma adress för hand igen. Det är en avvikelse från kravet att de inte går att ta igen: en spärr hade krävt att adressen, eller ett avtryck som går att gissa, sparades.
6. **K09 rättas i databasen.** En ny utlösare på `studio.jobs` läser id:na i målet och nekar med `only_active_person` när personen raderas eller är raderad. `koa` svarar då `person_raderas`. Undantagen är `radera-person` och `red-ut-kop`: utan det sista fastnar raderingen på ett oklart köp. Namnet sorteras efter `only_active_person`, så personen låses före dealern.
7. **Ordningen.** `068` har högst nummer och körs sist, både i en ny databas och i molnet. Den behöver bara `062`. Den prövas också före `067`.
8. **Texten:** undantaget om bolagens spel stryks, och alla spel där personen syns eller har synts lovas ett nytt namn och en ny adress. Adressen att skriva till står i stycket om att ta tillbaka sitt ja. Den är en platshållare på en reserverad domän: brevlådan finns inte, och en riktig adress läggs in först när ledaren har godkänt den för det publika repot. *En tid* i äldre kopior blir *upp till ett dygn*. *Upp till en timme* på nätet står kvar.

## 5. Prov

Inga prov flyttas ur de gamla repona. Funktionen och dess prov är skrivna här.

| Provfil | Fall |
|---|---|
| `grund/databas/prov/radera-person.test.ts` (ändras) | Alla spel hos Scout, bolag A och bolag B byter namn och adress: öppet, pausat, utkast, borttaget och ett som har bytt dealer. De gamla adresserna är borta. Ett spel som bara har visat grannen i personens scen byts också, utan paus. Resten av bolagens rader och grannens spel är orörda · ett bolags spel som lades ut efter beställningen byts också · det jobbet bär ändrar inget |
| `grund/databas/prov/raderingens-spel.test.ts` (ny) | `068` sist i en databas med personer, spel och texter: inga rader ändras av filen, och raderingen tömmer sedan också texterna ur `064` · vyn nämner precis de spel som byts · sent jobb: dealer eller person i målet, raderas och raderad, de två undantagen och grannens jobb |
| `grund/databas/prov/radera-person-samtidigt.test.ts` (utökas) | Sent jobb mot trycket på Radera, åt båda hållen · ett bolags första spel på en stillbild väntas in |
| `roller-person`, `raderingslista` och `filslag` i samma mapp (ändras) | Bara `studio` läser `person_games`, och ingen roll `person_scenes` · inget namn kvar i någon kolumn, utan kryss · `068` före `067` |
| `innehall/personer/prov/spel.test.ts` (ny) | Rutans lista är de spel som sedan byts, per bolag · textens löfte prövas mot en riktig radering med tre bolag |
| `innehall/personer/prov/radering`, `roller`, `listan`, `samtycke` (ändras) | Sent jobb nekas · jobbet hittas före, under och efter · `webb`, `spelserver`, `lasning` och `dealerworker` nekas spelens namn |

## 6. Beroenden och delar

Inget nytt i `package.json`. `granser.json` får två rader: `studio.person_scenes` och `studio.person_games`, med ägaren `innehall/personer` och inga läsare.

| Del | Skriver i | Börjar |
|---|---|---|
| `databas` | `grund/databas`, `granser.json`, `grund/jobb/LAS-MIG.md` | Med vyerna, summan, rättigheten och raderna i `granser.json`, som den andra delen läser |
| `personer` | `innehall/personer`, `prov/klick/startat/sidan/uppladdningen.test.ts` | Med texten, typerna och `borjaRadera`, som inte väntar på vyerna |

## 7. Till ledaren

- `plan-6-2.md` (raden *Radera* i avsnitt 1, steg 4 och *Bolagens spelnamn* i avsnitt 4) och `dorrar-6.md` (avgörande 6) säger fortfarande att spelen kryssas.
- En fil med lägre nummer som går in efter `068`, till exempel `065`, får inte ersätta `erase_person` eller de två vyerna. Den lägger också sin rad i `SENARE_AN` i `raderingslista.test.ts`.
- **6.3-2:** rutterna till `raderingsfoljd`, `lasRaderingsspel` och `borjaRadera` kräver `person.radera`. Jobbets kod skriver svaret från `korRadering` som framsteg, så att förloppet visar vad som väntas in. Är något kvar lämnas jobbet tillbaka med `vanta`.
- **6.3-2:** kön tar det jobb som har väntat längst, och raderingen går inte före. Ett långt jobb om någon annan kan försena den i upp till en timme. Det ändrar inget i resultatet.
- Ett bolag kan för hand ge ett spel samma namn eller adress igen efteråt. Det kan ingen spärr veta utan att spara namnet. Ledaren behöver godta det.
