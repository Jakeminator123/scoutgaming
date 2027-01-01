# 6.2-1, dörrarna: dealerns val följer med Lägg ut

**Slutsats:** Lägg ut låser i dag alltid standardlistan. Efter leveransen låses dealerns egna val, ett filmklipp går att godkänna och underkänna, och högerrutan har en läsning. Ingen databasfil, inget nytt beroende, ingen skärm. Skattning: 1 350 rader med prov.

## 1. Innehåll

**Fanns:** val, flytt, direktiv och ångra (`sparaKlippval`, `sparaDirektiv`, `PUT /api/klippval`), `frysSchema`, filmdealerns versioner, `sparaScenversion` och förkontrollen i Lägg ut.
**Nytt:** låsningen av valen, granskningen av ett filmklipp, läsningen per klipp, och nej till ett val på ett underkänt klipp.

| Fil | Vad |
|---|---|
| `innehall/rorelsescheman/urval.ts` (ny) | Ren kod: lägger valen och direktiven över en lista och säger vad som gäller. Samma funktion för kartan och för låsningen, så kartan visar det som låses |
| `innehall/rorelsescheman/format.ts` | Typerna i avsnitt 3 |
| `innehall/rorelsescheman/lagring.ts` | `frysDealernsSchema`, `lasDealernsRorelser`, och `sparaKlippval` nekar ett underkänt klipp |
| `innehall/rorelsescheman/package.json` | `./urval` i `exports` |
| `innehall/filmklipp/lagring.ts` | `granskaFilmklipp`, `frysFilmdealer`, `lasDealernsFilmklipp`, och `lasFilmuppgift` säger om klippet är underkänt |
| `innehall/scener/lagring.ts` | `sparaScenversion` tar schemat ur `frysDealernsSchema`, och svaret får `anmarkningar`. Några rader |
| `innehall/scener/kontroll.ts` | Kortens brister i ord, bredvid `iOrd` |
| `ytor/studio/lagg-ut/frys.ts` | Anmärkningarna läggs ihop med den om bordets fil |
| `ytor/studio/app/api/klippval/indata.ts` | Efter granskningen: bara spelets stämningar går att spara |
| `innehall/scener/ur-rad.ts` | Efter granskningen: slutordet går ut till spelaren som ett nummer, och en stämning utanför listan som null |
| `LAS-MIG.md` i de tre mapparna | Ett stycke var |

**Så låses valen**

- **Underlaget** är standardlistans senaste version för dockan och den senaste versionen som inte är underkänd för filmdealern. Dealerns rader läggs över. Ett förval i listan utan egen rad blir variant när dealern har ett annat förval på kortet.
- **Aldrig med:** bortvalda, underkända, vilande, tillbakadragna och raderade klipp.
- **Texterna** är klippets egna, annars kortets, annars listans. Lugn är kortets.
- **Utan egna val**, eller när valen ger samma innehåll som listan, gäller listan och inget skrivs.
- **Egna val** blir ett schema med dealerns id och neutralt namn. Finns innehållet redan i en av dealerns versioner används den, annars skrivs nästa nummer. Gamla versioner och utlagda spel rörs aldrig.
- **Valen hör till dealern, inte scenen.** Ett ändrat val når varje scen med dealern först när just den scenen läggs ut igen.

**En uppgift utan valt klipp** är en brist i ord när handlingen krävs: "Inget klipp är valt på kortet ge kort 5 till plats 2. Välj ett förval på kartan." Har uppgiften flera vägar, som vilan, räcker det att en har klipp, som på kartan. Behöver vägen hem just den som är tom säger meningen vilken: "till skon, från A1 till A2.3". **Avvikelse:** är handlingen frivillig (till exempel svep eller titta) blir samma mening en anmärkning som inte stoppar. Så gör `provaScen` och kartans hål redan, och bordet har en reserv.

**Lämnas:** skärmarna, rutten för granskning och steg 4 (nästa leverans), direktivets fält (6.2-2), dra (6.2-3), ta bort (6.2-4), vilande (6.2-5), bakning (6.4-1) och en filmad dealer i en utlagd scen (5.2 PR 7).

## 2. Det ägaren ser

Ingen ny skärm. Ett val som sparas genom `PUT /api/klippval` följer med nästa *Lägg ut*, och ett tömt kort står som brist i steg 5 före trycket. Egen dator, från repots rot: `node prov/klick/start.ts --port 4850 --med-spel`, sedan steg 5.

## 3. Dörrar

```ts
// @scout/innehall-rorelsescheman/format
type Granskning = 'ny' | 'godkand' | 'underkand';
type Kartklipp = {
  klipp: Klippref; uppgift: Klippuppgift; kort: Klippkort | null; granskning: Granskning;
  val: Klippval;              // det som gäller nu
  listans: Klippval | null;   // null: klippet står inte i listan
  rad: Valrad | null;         // dealerns egen rad, med revisionen till PUT
  foljerMed: boolean;         // låses vid nästa Lägg ut
};
type Kortbrist = { slag: 'utan-klipp' | 'utan-forval' | 'gar-inte-hem' | 'for-langt'; uppgift: Uppgift; vag?: { fran: string; till: string } };
type Schemasvar =
  | { utfall: 'klar'; schema: { id: string; version: number }; tomma: readonly Uppgift[] } // tomma: frivilliga kort
  | { utfall: 'brister'; brister: readonly Kortbrist[] };

// @scout/innehall-rorelsescheman/lagring
type LasFilm = (db, { id, dealerId }) => Promise<{ uppgift: Klippuppgift; avtryck: string; underkant: boolean } | null>; // ändrad
frysDealernsSchema(tx: Tx, val: { dealerId: string; lista: { id: string; version: number } }): Promise<Schemasvar>;
lasDealernsRorelser(db: Las, val: { dealerId: string; lista: { id: string; version: number } }): Promise<readonly Kartklipp[]>;

// @scout/innehall-filmklipp/lagring
granskaFilmklipp(tx: Tx, val: { dealerId: string; klippId: string; sag: Granskning; svar: 'godkand' | 'underkand'; av: string }):
  Promise<{ utfall: 'sparat' | 'oforandrat'; granskning: Granskning }>;
frysFilmdealer(tx: Tx, val: { dealerId: string; av: string }):
  Promise<{ utfall: 'ny' | 'oforandrad'; version: number; tomma: readonly Uppgift[] }
    | { utfall: 'brister'; brister: readonly (Kortbrist | { slag: 'ogranskat'; uppgift: Uppgift })[] }>;
lasDealernsFilmklipp(db: Las, dealerId: string): Promise<readonly Kartklipp[]>;

// @scout/innehall-scener/lagring: Versionssvar får anmarkningar: readonly string[] vid 'ny' och 'oforandrad'
lasDockansLista(db: Las): Promise<{ dealerId: string; lista: { id: string; version: number } } | null>; // samma lista som Lägg ut låser
```

- **`granskaFilmklipp`:** `av` är kontot ur sessionen och tiden är databasens. Klippet hör till dealern, annars `saknas`. `sag` är det skärmen visade; stämmer det inte blir svaret `inaktuell`. Samma svar igen ändrar varken vem eller när. Godkänt och underkänt går att byta, men inget går tillbaka till nytt. En person som raderas nekas.
- **`sparaKlippval`:** förval och variant på ett underkänt klipp ger `inaktuell` (409). Bortvald går alltid.
- **`frysFilmdealer`:** ett valt klipp som varken är godkänt eller står i en godkänd version är en brist. Annars godkänner den som lägger ut versionen i samma transaktion.
- **Lås:** alla skrivande dörrar tar eller kräver dealerns lås ensamt, efter personens. Behörigheten (`innehall.skriva`) prövar rutten.

## 4. Prov

0 flyttas: det enda fallet ur casino om klippval flyttades i 6.2-F2. Nya, 45:

| Var | Fall |
|---|---|
| `rorelsescheman/prov/urval.test.ts`, 11 | Tomt lager ger listan; listans förval blir variant och kommer tillbaka; bortvalt, underkänt och vilande är aldrig med; texternas ordning; lugn; flyttat klipp; tömd uppgift och tömd väg |
| `rorelsescheman/prov/dealerschema.test.ts`, 10 | Ändrat val ger ny version och den gamla är orörd; oförändrat ger ingen; A, B, A återanvänder A; tillbaka till listan; krävt och frivilligt tömt kort; utan förval; en annan dealers val är aldrig med; läsningen visar det som låses |
| `filmklipp/prov/granska.test.ts`, 13 | Två gånger samma svar; krock på `sag`; en annan dealers klipp; val på ett klipp som just underkändes; två samtidiga val på samma kort; ogranskat klipp låses inte; ny och oförändrad version; raderad person |
| `scener/prov/valen.test.ts`, 8 | Ändrat val ger nästa scenversion, och den förras rad och spelarens läsning är lika; oförändrat ger `oforandrad`; brist och anmärkning i ord utan id; en scen utan utkast är orörd; rollen webb nekas; ett flyttat klipp; dockans lista är den som låses |
| `prov/klick/startat/studion/scenrutterna.test.ts`, 1 | Genom studions rutter: ett tömt kort stoppar förkontrollen och trycket utan att något skrivs, och ett ändrat kort når spelet först med nästa *Lägg ut* |
| `rorelsescheman/prov/klippval-lagring.test.ts`, 1, och `spel/blackjack/prov/standard-1.test.ts`, 1 | Ett underkänt klipp går bara att välja bort; stämningarna är kontraktets |

Läsarna som körs om: klippvalen och scenrutterna i `prov/klick/startat/studion`, `version.test.ts` i scener och jobben rörelser, dockscener och filmdealern i dealerworker.

## 5. Beroenden och gränser

Inget nytt paket, inget nytt syskon och ingen ändring i `granser.json` eller i databasens roller. `innehall/scener` står inte bland ledets filer, men en låst scen kan inte få ett annat schema utan den. Varje ändrad rad där står i kvittot.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `schemat` | `innehall/rorelsescheman` | Skriver typerna och signaturerna först av allt |
| `filmen` | `innehall/filmklipp` | Typerna och `urval.ts` |
| `lagg-ut` | `innehall/scener`, `ytor/studio/lagg-ut/frys.ts` | `frysDealernsSchema` |

## Till ledaren

1. **Saknas i databasen:** `studio.motion_versions` har inte `review`, `reviewed_by` och `reviewed_at`, och `studio.clip_choices` har inte vem och när. Därför sparas inte vem som godkände en dockas rörelse. Ingen fil är byggd.
2. **5.2 PR 7** ändrar också `innehall/scener/lagring.ts`. Den ska anropa `frysFilmdealer(tx, { dealerId, av })` före scenens version, och aldrig filtrera en låst version på klippets granskning: då ändras en utlagd scen när ett klipp underkänns.
3. **Skärmen använder:** `lasDockansLista` och sedan `lasDealernsRorelser` för dockans läge, `lasDealernsFilmklipp` för en filmdealers, `PUT /api/klippval` för val och ångra, `nyttVal` för att visa följden före svaret, och `granskaFilmklipp` bakom en ny rutt med `innehall.skriva`.
   - Ångra direkt: skicka varje `andrade[].fore` ur svaret, i ordning, med revisionen ur `efter`. Är `fore` null, eller ångras det senare, skickas `val: null`: listans val, och bortvalt för ett klipp som listan saknar. För ett filmklipp ger `val: null` alltid bortvalt. Där skickas i stället valet i `listans` när det inte är null.
   - En dockas rörelse: Godkänn är förval på ett kort utan förval, annars variant. Underkänn är bortvald.
4. **Bara de 74 första raderna** av listans 783 finns som rörelser i databasen. De andra rutorna på kartan går inte att välja än.
