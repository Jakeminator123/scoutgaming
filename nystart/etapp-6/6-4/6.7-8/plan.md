# 6.7-8: studions första sida och menyn

**Slutsats:** `/studio` får två stora kort, *Skapa dealer* och *Studion*, och under dem de tre nyaste scenerna med bild och *Fortsätt*. Menyn överst visar de två avdelningarna och *Dina scener* på varje sida. En del, omkring 400 rader med prov (skattat). Ingen ny adress, ingen rutt, ingen databasfil, inget beroende.

## 1. Innehåll

| Fil i `ytor/studio/` | Gör | Rader |
|---|---|---:|
| `app/page.tsx` | Skrivs om: de två korten och *Nyaste scenerna*. Läser scenerna i samma läsning som prövar rätten | 110 |
| `senaste.ts` (ny) | Vilka scener som visas, och i vilken ordning. Ren kod | 20 |
| `delar/meny.ts` (ny) | Menyns rader och avdelningens steg, räknat ur stegets nummer. Ren kod | 40 |
| `delar/skal.tsx` | Menyn i sidhuvudet på varje sida. Stegraden visar bara den egna avdelningens steg | 20 |
| `texter/studio.ts` | En mening per avdelning, orden på första sidan. Ord som ingen läser längre stryks (`borja`, `ingress` och stegens `rad`) | 35 |
| `prov/senaste.test.ts`, `prov/meny.test.ts` (nya) | Se avsnitt 4 | 130 |
| `prov/utbud.test.ts` | `app/page.tsx` in i listan över sidor på servern som får läsa utbudet: fyra i stället för tre | 2 |
| `LAS-MIG.md` | Första sidan och menyn, och de två meningarna om länkar från första sidan | 25 |
| `prov/klick/startat/studion/studion.test.ts` | En rad: fallet *från rollvalet* trycker på kortet *Skapa dealer* i stället för *Börja med steg 1* | 1 |
| `prov/klick/LAS-MIG.md` | Raden om `/studio` i tabellen över adresser | 1 |

`steg.ts`, `stegnav.tsx` och `sidor.ts` behöver inte ändras.

**Avgöranden**

1. **Korten** ritas med `Kort` ur utseendet, med rubrik, en mening och raden *Steg 1 och 2: Input och Docka*. Hela kortet är länken till avdelningens första steg, som i `Listrad`. `Valkort` går inte: det är en enda länk och kan inte bära *Tagningsplan*.
2. **Tagningsplanen** är en knapp nederst i kortet *Studion*, ovanpå kortets länk. Namnet och platsen i sidans innehåll är desamma, så klickprovet av den ändras inte.
3. **Menyn** är `meny` i `Sidhuvud`, som chefens sidor redan har: *Skapa dealer*, *Studion* och *Dina scener*. Märket till vänster går till första sidan, som i dag. Under menyn står bara den egna avdelningens steg. Första sidan har ingen stegrad.
4. **Länkarna i menyn har inga frågor,** som i dag. Steg 4 minns själv valen och scenen i fliken.
5. **Nyaste scenerna** är de tre översta ur `lasScenposter` som inte är undanlagda. Kortet är samma som i *Dina scener*: `Bildkort`, `Utkastbild` och `scenkort`, med samma länk som *Öppna*. Ingen *Fortsätt* är fylld, för sidan vet inte vilken scen som sparades sist. Under korten står *Visa alla i Dina scener*. Utan scener står en mening där.
6. **Ingressen stryks,** för korten säger samma sak. Då syns korten direkt på telefonen.

**Avvikelser från uppdraget**

- **Ordningen är när scenen skapades, inte när den sparades.** Databasen har ingen tid för sparningen. Rubriken är därför *Nyaste scenerna*, inte *Senaste arbetet* som uppdraget säger. En äldre scen som sparas i dag kan hamna utanför de tre; raden säger att den finns i *Dina scener*. Löftet att fortsätta där man var hålls alltså först när dörren finns. Se *Till ledaren*.
- **Inga dealrar.** Ingen dörr ger dealrarna med tid eller bild: `lasFilmdealrar` har bara id och namn. De kommer med eller efter 6.7-10.

**Lämnas:** dealrarna på första sidan, ordning efter sparning, markeringen av *Dina scener* i menyn när man står där (sidan ligger i biblioteket och säger i dag steg 4, så *Studion* och steg 4 är markerade), och webbens förhandsvisning, som är kvar tills stegen är byggda.

## 2. Det ägaren kan se

`node prov/klick/start.ts --port 4870`, logga in med Scouts konto som skrivs ut, välj *Utvecklare*. Adressen är `http://localhost:4870/studio`.

1. Två stora kort. Inget arbete än: en mening säger det.
2. Tryck *Skapa dealer*: steg 1 och 2 står under menyn. Tryck *Studion* i menyn: steg 3 till 5.
3. Spara två scener i *Grå studio* och tryck på märket uppe till vänster: båda står där med bild. *Fortsätt* öppnar scenen i steg 4 med valen och namnet.
4. *Tagningsplan* i kortet *Studion*.

Med `--med-spel` finns fem scener från början, och då visas de tre nyaste. Skärmbilder i 1280 och 390 punkter: utan arbete, med två scener, och menyn i båda avdelningarna.

## 3. Dörrar

Inget paket får en ny eller ändrad dörr. Inom studion:

```ts
// senaste.ts
export const ANTAL_SENASTE = 3;
/** De nyaste scenerna som inte är undanlagda, i dörrens ordning. */
export function senasteArbetet(poster: readonly Scenpost[], utbud: Utbud): readonly Scenkort[];

// delar/meny.ts. Avdelningen heter Stegavdelning här; Menyval och Avdelning är typer ur visning/utseende
export type Studiomeny = { readonly rader: readonly Menyval[]; readonly steg: Stegavdelning | null };
export type Menylage = number | 'scener';
/** Utan läge är det första sidan: ingen rad är aktuell. Steg visas bara för den som står i ett. */
export function menyFor(aktuellt?: Menylage): Studiomeny;
```

`Skal` tar också `'scener'`. Ingen annan sida måste ändras.

**Behörighet:** sidan är `skyddadSida('/')` med samma skydd som i dag. Scenerna läses i dess tredje argument, i prövningens egen läsning, och ritas bara efter ett ja. En raderad scen lämnas aldrig ut av `lasScenposter`.

## 4. Prov

Inga prov flyttas: förlagan i visningen har inga egna. Nya, utan webbläsare:

| Prov | Fall | Faller när |
|---|---:|---|
| `senaste.test.ts` | 4 | en undanlagd scen visas eller tar en plats av de tre, ordningen ändras, en tom lista ger ett kort, orden lovar det senast sparade, eller *Fortsätt* inte är samma länk som *Öppna* (id och sparning med, namnet aldrig) |
| `meny.test.ts` | 2 | ett av de fem stegen saknar en avdelning eller *Dina scener*, fel avdelning är markerad, den andras steg visas, eller en länk inte står i `sidor.ts` |

- **Finns redan:** vem som släpps in på `/studio` prövas mot sju slags konton i `start.test.ts` (bolaget och utloggad till inloggningen, chefen 403). Det körs av CI, inte lokalt.
- **Prövas en gång för hand med en sparad scen, i en tillfällig fil utanför repot:** svaret till ett bolagskonto, ett Scoutkonto utan vyn Utvecklare och en utloggad har varken scenens namn, id eller bild.
- **Klick:** `studion.test.ts` körs lokalt en gång, eftersom ett fall ändras. Det täcker bredden i 1280 och 390, dubbel textstorlek i 320, och tagningsplanen från första sidan.
- **Att se upp med:** `tabbaTill` ger upp efter 80 tryck. Menyn ger tre stopp till men stegraden två eller tre färre, så skillnaden är högst ett.

## 5. Beroenden och gränser

Inga ändringar i `granser.json`, `package.json` eller låsfilen. `@scout/innehall-scener` och `@scout/innehall-dockor` är redan beroenden.

**Till ledaren**

1. **Dörr som saknas i `innehall/scener`:** `readonly sparad: string;` i `Scenpost` (ISO-tid för den senaste sparningen). Den kräver en databasfil med `studio.scenes.saved_at timestamptz`, rätt för rollen `studio` att ändra kolumnen, att `skapaUtkast` och `sparaUtkast` skriver `nu` i den, och att den faller tillbaka på `created_at`. Sedan är det en sortering i `senaste.ts`.
2. **Dörr som saknas i `innehall/dockor`:** `lasDealerposter(db: Las): Promise<readonly { id: string; namn: string; slag: 'docka' | 'film'; andrad: string; bild: string | null }[]>`, utan dem som är tagna ur listan eller vars person raderas. Hör ihop med 6.7-10.
3. **Databasfil 071 bör vara inne först.** I 068 töms inte utkastet i en scen som har bytt till en annan dealer. Väntar ett nytt namn där visas det i stället för *Raderad scen*, redan i dag i *Dina scener*. Första sidan läser samma dörr och rättas samtidigt.
4. **En rad i `bibliotek/scener/page.tsx`**, som ligger utanför den här delen: `<Skal aktor={aktor} aktuellt={4}>` blir `<Skal aktor={aktor} aktuellt="scener">`. Menyn är klar för det och prövad. Tills dess markeras *Studion* och steg 4 när man står i *Dina scener*.
5. **Krockar att vänta:** `texter/studio.ts`, där andra led ändrar stegens ord medan fältet `rad` stryks här, och `prov/utbud.test.ts`.

## 6. Delarna

En del, `forsta-sidan`. Kortens ord, menyn och sidan delar `texter/studio.ts`, och två byggare hade väntat på varandra för 400 rader. Ordning: `meny.ts` och `senaste.ts` med prov, sedan skalet, sidan och skärmbilderna.
