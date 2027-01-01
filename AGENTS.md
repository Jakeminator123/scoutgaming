# Regler

Reglerna gäller alla som ändrar i repot, både människor och agenter. Det som en maskin kan kontrollera fäller `npm run kontroll` eller CI.

Tills etapp 8 gäller också [protokollet](nystart/PROTOKOLL.md) och [målbilden](nystart/MALBILD.md). Säger de olika gäller målbilden.

## Innan du börjar

- Läs den här filen, `granser.json` och `LAS-MIG.md` i mappen du ska ändra i.
- Arbeta i en mapp åt gången.
- Lägg din arbetskopia utanför projektmappen, och ta bort den när PR:en är mergad eller stängd.

## Koden

- Når du en annan mapp går du genom det som dess `package.json` släpper ut i `exports`. `granser.json` säger vem som får läsa vem. Läser du ett nytt syskon behövs både ett beroende i `package.json` och en rad i `granser.json`.
- Pengar ändras bara i `grund/planbok`, och bara av spelservern. Enda undantaget är startkrediten till en ny spelare.
- Varje rutt, och varje kommando i spelserverns kanal, är `skyddad()` eller `oppen()`. I en rutt är det en rad per metod: `export const GET = skyddad(...)`.
- Ett ändrat kontrakt går in före koden som använder det.
- Ett nytt beroende går in i en egen PR.
- Ledaren, den som delar ut arbetet, delar också ut numren på databasens migreringar, så att två PR:er aldrig tar samma nummer.
- Ny kod är TypeScript som Node kör direkt: importer med filslutet `.ts` och ingen `enum`.
- Dokument och kod skrivs på svenska där det går, kort och konkret. Fil- och mappnamn skrivs utan å, ä och ö.

## Det som aldrig ligger i Git

- Repot är publikt. Skriv inga personnamn och inga id:n för andras molnresurser.
- Inga dockor, spår eller medier. De ligger i Blob.
- Hemligheter finns bara lokalt och i molntjänsternas inställningar, aldrig i Git, i en logg eller i ett svar.
- Läs inte `.env`-filer.

## Leverans

- En PR går mot `main` från en gren `jakob/*`.
- Varje PR får en granskning. Den automatiska granskaren räknas när den har granskat PR:ens senaste commit och inga fynd är olösta. Efter en ny push ber du om en ny med kommentaren `@codex review`.
- En PR mergas när checkarna `CI` och `Foreign branch guard` är gröna, med `gh pr merge <nr> --merge --match-head-commit <sha>`. Då mergas exakt den commit som provades.
- `node verktyg/merga.ts <nr> <sha>` gör det åt dig: den väntar på checkarna och granskningen, mergar exakt den commiten och stannar vid en röd check eller ett olöst fynd.
- En agent går aldrig förbi en check: aldrig `--admin`, aldrig `--no-verify` och ingen tvingad push. GitHub stoppar inte ägarens konto, så regeln måste följas av den som kör.
- I nuläget tas bara PR:er emot som är öppnade och pushade från ägarens konto.
- En merge till `main` rullar ut webben och realtidskanalen av sig själv.
- En ny databasfil som ligger på `main` kör ledaren i produktens databas utan att fråga, och säger till efteråt. En fil som tar bort data kräver ägarens ja.
- Det som hör till arbetet gör ledaren i molnet utan att fråga, och säger till efteråt: inställningar, utrullningar av det som ligger på `main`, och prov mot det som är utrullat.
- Ägarens ja krävs för radering i molnet, för köp, för riktiga utgående mejl, för filer med en verklig person och för en ny resurs som kostar pengar.

## Code Review Rules

Rubriken är på engelska för att den automatiska granskaren ska hitta den. Reglerna gäller alla som granskar en PR.

- Rapportera fel som ändrar vad koden gör, med fil och rad, en kort väg att återskapa felet och det prov som skulle fånga det. Stil, namn och det som `npm run kontroll` redan fäller rapporteras inte.
- Högst allvar har fel i pengar, spelutfall, behörighet och det som kan förstöra eller blanda ihop bolagens data.
- **Pengar:** saldo ändras bara i `grund/planbok`, och bara av spelservern. Samma händelse får aldrig ge två ändringar: pröva omförsök, dubbla tryck och ett avbrott mitt i en runda.
- **Spelutfall:** servern avgör utfallet. En film, en rörelse eller en bild som saknas eller kommer sent får aldrig ändra utfall eller saldo.
- **Behörighet:** varje rutt och sida prövar kontot på servern, och ett bolag når aldrig ett annat bolags data. Pröva svaret för ett konto som saknar rätten.
- **Utlagda versioner:** det som är utlagt eller låst ändras aldrig i efterhand. En ändring blir en ny version, och en fil som något pekar på går inte att radera.
- **Databasen:** en databasfil som redan är körd ändras aldrig. En ändring blir en ny fil, med ett nummer som ledaren har delat ut. Numren går i serier med luckor, så en ny fil behöver inte ha det högsta numret.
- **Scenen:** följ film, kort och hand tillsammans. Pröva en utebliven första bild, en hämtning som hänger och en exakt skarvruta.
- **Publikt repo:** inga hemligheter, personnamn, lokala sökvägar eller id:n för molnresurser, inte heller i prov, loggar och felmeddelanden.
- Filerna under `nystart/` är planer och kvitton. Granska dem bara där de säger emot koden.
