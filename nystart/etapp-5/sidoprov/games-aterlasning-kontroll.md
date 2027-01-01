# Kontroll av återläsningen av games (`ef1210e`)

**Slutsats: talen håller.** Omkörd bakning gav exakt samma filer, och säkerhetskopian har kvar sitt innehåll. Ingen persons docka har använts och rapporten har inga personnamn. Men **raden "Inget personmaterial kopierades" stämmer inte fullt ut**: rörelserna och grunddockans mått kommer till stor del från två filmade dealers, här kallade filmdealer 1 och 2. Ledaren behöver ta ställning till det före etapp 5.

## 1. Det som stämde

| Kontroll | Utfall | Hur |
|---|---|---|
| Tre bakade GLB-filer, omkörda | byte för byte lika | mätt |
| Återläsningen (`matning.json`) och lätta formatet, 81 och 114 leder | byte för byte lika | mätt |
| 51 givspår i nivå 1, omräknade | alla lika kopians. Övriga 21 räknades inte om, men är lika säkerhetskopians filer | mätt |
| Python | 111 prov: 108 gröna, 0 röda, 3 överhoppade | mätt |
| Node | 150 prov: 136 gröna, 1 rött, 13 överhoppade. Rapporten har 137/1/12; filmer har städats bort sedan dess, vilket troligen förklarar skillnaden | mätt |
| Det röda provet | faller på en saknad film. Alla 215 filmer och 616 bilder finns i säkerhetskopian | mätt; provet är inte kört med dem |
| Telefonprovets klipp | 4 av 7 lika. Handleden skiljer högst 70,8 mm i de andra tre, och **pekfingret 107 mm** | mätt |
| `bakaDealer` drar in 64 filer, 14 ur `studio/` och 15 ur `spel/` | stämmer | mätt |

### Den bakade dockan, läst med ett eget skript utan three.js och games kod

| Mått | Första given | 72 klipp |
|---|---:|---:|
| Byte | 4 978 784 | 10 453 664 |
| Med brotli | 1 093 407 | 2 212 653 |
| Trianglar / hörn | 28 772 / 15 817 | samma |
| Leder / ansiktsformer / bilder | 81 / 52 / 0 | samma |
| Rutor / sekunder | 515 / 17,1 | 3 630 / 118,6 |
| Ogiltiga tal | 0 | 0 |
| Handled mot källspåret: median / 95:e percentilen / högst | inte räknat | 0,0 / 6,0 / 7,2 mm |

Allt är mätt. Ingen nod för kortet finns i filen, som rapporten säger. Filen har också en extra animation, `sta_vila`, som följer med från källan.

### Säkerhetskopian

| Kontroll | Utfall (mätt) |
|---|---|
| Antal filer mot `komplett.json` | 36 366 av 36 366, inga saknas och inga är nya |
| Ändringstider, 41 021 filer och mappar | bara `.git/index` (17.59) och mappen `.git` (20.16.51) är nyare än kopian |
| SHA-256 på 2 030 filer (kod, Git, `bas/`, `bank/`, grunddockan) | alla lika utom `.git/index` |
| `git status`, kört utan att skriva | rent, på `ef1210e` |

- Resten av `material/` är kontrollerad på antal och tid, inte på innehåll.
- Mappen `.git` fick ny tid när det första provet kördes. Det beror troligen på dess `git status`. Inget innehåll ändrades då.

## 2. Det som inte stämde

| Rapporten säger | Kontrollen visar |
|---|---|
| "Inget personmaterial kopierades" | Ingen persons docka eller bild är kopierad. Men enligt `rorelser/kallor.json` är **148 av 215 spår** lyfta från filmdealer 1, direkt eller omriktade. Ytterligare 11 är bearbetade efter hen, och 56 är egna. Enligt kommentaren i `doll.ts` är grunddockans kropp medelvärdet av de två filmdealrarnas uppmätta kroppar |
| Granska `persondockor.ts` och `doll.ts` för namn | `persondockor.ts` är ren. Namn finns i **fyra** av figurmodellens filer: `doll.ts`, `figure-model.ts`, `korttumboj.ts` och `table-live.ts`. I `table-live.ts` är namnen **fält i koden**, med båda filmdealrarnas kroppsmått, och `doll.ts` räknar på dem |
| (nämns inte) | **8 av 72 klipp har ett personnamn i sitt id.** Namnen följer med in i den bakade GLB-filen och i båda filerna i lätt format |
| Hela nivå 1 med 114 leder: 1,24 MB, "mätt" | Filen är mätt, men **33 av lederna är påhittade**: nästan lika kopior av en underarm, som packar bättre än riktiga leder. Räkna med upp till **ca 1,4 MB** (räknat i proportion till 81 leder). Telefonprovet gjorde likadant |
| "Handkontakten behövs": 2 403 av 7 260 lägen rättades | Gränsen är 0,8 mm **över** filten. Bara **88** lägen låg under filten, som djupast 0,4 mm (mätt) |
| Hur mycket som är kvar är inte mätt | Nu mätt: 0 under filten i rutorna. Mitt emellan rutorna 1 av 7 116: höger hand, **8,9 mm under**, i `DC1` mellan ruta 5 och 6. Telefonprovet fann samma fel |
| Typkontrollen är grön | Games egen kod är grön. Men `npm run typecheck` i arbetsmappen **faller nu** med två fel i `sidoprov/baka-docka.ts`, så steg 3 i "Kör om" går inte som det står |

## 3. Det ledaren måste veta före etapp 5

1. **Avgör om rörelser och mått från de två filmdealrarna får användas** i en publik produkt. Provet svarar inte på vilken rätt som finns. "Neutral docka" betyder här att ingen går att känna igen, inte att underlaget saknar personer.
2. **Byt namn vid intaget på fler ställen än rapporten säger:** klippens id, spårfilernas namn och id, animationsnamnen i GLB-filen, fältet `kalla` i lätta formatet och fälten i `table-live.ts`. Kör namnprovet även på **bakade filer**, inte bara på koden.
3. **Arbetskopian är okrypterad.** Materialfilerna i säkerhetskopian som prövades är krypterade av Windows (5 av 5). Alla 723 materialfiler i arbetskopian `games-ef1210e` saknade kryptering när kontrollen gjordes. Ledaren krypterade mappen samma kväll, och den raderas när etapp 5 har hämtat sitt.
4. **Rätta `DC1` ruta 5 till 6** i intaget, och låt bakningen pröva mellan rutorna. Ett ringfinger vrids 39 grader på en ruta just där (mätt), det största steget i hela nivå 1.
5. **De bakade GLB-filerna saknar handkontakt.** Rättningen finns bara i det lätta formatet. Använd inte GLB-filen som facit för händerna mot filten.
6. **Bakningen är upprepbar** på den här datorn: samma indata gav samma SHA-256. Det kan bli ett prov i etapp 5. Linux är oprövat.

## 4. Vad kontrollen inte täcker

- `npm run pipeline`, games studio och webbläsarens bildtider kördes inte om.
- Ingen riktig telefon och ingen persondocka är prövad.
- Uppgifterna om filmdealrarna kommer ur games egna filer. Originalfilmerna är inte öppnade.

Skripten ligger i `games-ef1210e/sidoprov-kontroll/`. Pythonmiljöerna och mina omkörda utdata är borttagna. Den första rapporten är inte ändrad.
