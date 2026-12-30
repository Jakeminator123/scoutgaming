# Webben

Spelarens, bolagets och chefens sidor. Än finns entrén, `/`, Scouts lobby, `/lobby`, varje bolags egen lobby, `/<bolag>`, och förhandsvisningen, `/visning`. `/logga-in` saknar formulär, och `/chef` och `/spelbolag` säger bara *Kommer*. *Sidan finns inte*, *Du har inte tillgång* och *Något gick fel* ser ut som entrén. På entrén och i lobbyn är Logga in avstängd och märkt *Kommer* tills formuläret finns: ta då bort `kommer` på knappen i både `app/page.tsx` och `delar/spelarhuvud.tsx`. Klickprovet kräver att de är lika. Webben är stängd för sökmotorer (`robots` i `app/layout.tsx`) tills ägaren öppnar den.

| Mapp | Innehåll |
|---|---|
| `app/` | Sidorna. De ritar bara |
| `sidor.ts` | Enda listan över sidor: adress, sökfrågor och vem som får se dem |
| `sida.ts` | `oppenSida` och `skyddadSida`. Varje sida går genom en av dem |
| `miljo.ts` | Läser inställningarna, och bygger kopplingen till konton och databas |
| `kakor.ts` | Namnen på webbens tre kakor |
| `proxy.ts` | Körs före varje sida: säkerhetsregler, sidans adress och signering till spelservern |
| `delar/` | Det som flera sidor i webben ritar. `beskedsida.tsx` är stommen för sidor med bara ett besked, `bordsbild.tsx` är spelbordet som bild, `spelkort.tsx` ett spelbord i en lobby med sin ritade bild, `spelarhuvud.tsx` huvudet på spelarens sidor och `scenbild.tsx` en scen med dealer, bord och bakgrund. `osparat.ts` frågar innan osparat arbete går förlorat, och `sidsprak.tsx` håller `<html lang>` rätt |
| `texter/` | Orden på sidorna, en fil per sida. `spelare/` på svenska och engelska, `chef/` och `spelbolag/` bara på svenska |
| `prov/` | `texter.test.ts` läser alla textfiler och fäller tekniska ord. `byggd-css.ts` körs i bygget |

Knappar, sidhuvud, färger och typsnitt kommer från [utseendet](../../visning/utseende/LAS-MIG.md).

## Lägg till en sida

1. Lägg en rad i `SIDOR` i `sidor.ts`: adressen, sökfrågorna som sidan läser, och skyddet. En sökfråga som inte står där når aldrig sidan. `kommer: true` betyder att filen inte finns än: då svarar `finns(vag)` nej, och ingen länk dit visas. Stryk `kommer` när sidan finns, så öppnas *Spela* i lobbyn och menyn i huvudet av sig själva.
2. Skriv orden i `texter/`. En fil för spelaren har typen `Tvasprakig`, så att typkontrollen fäller ett språk som saknas.
3. Skriv `app/<adress>/page.tsx`:

```tsx
export default oppenSida('/logga-in', ({ sprak, sok }) => …);
export default skyddadSida('/chef', ({ aktor, data }) => …, (tx, aktor) => las(tx, aktor));
```

- Det tredje argumentet läser sidans uppgifter, i samma läsning som prövar behörigheten. Det hoppas över på en sida utan uppgifter.
- Utan inloggning går `skyddadSida` till `/logga-in?till=<adress>`. Utan rätt till sidan ritas `app/forbidden.tsx` med 403. Går något sönder ritas `app/error.tsx` med 500.
- `layout`, `error`, `not-found` och `forbidden` importerar aldrig `sida.ts`, `miljo.ts` eller `grund`: de ska fungera när inget annat gör det. `npm run form` fäller det.
- `error.tsx` körs i webbläsaren, visar aldrig felets egen text och läser språket ur `<html lang>`.
- `<html lang>` följer sidan: svenska under `/visning`, `/chef` och `/spelbolag`, annars webbläsarens språk. Listan heter `BARA_SVENSKA` och ligger i `texter/sprak.ts`. Layouten sätter språket när sidan laddas, och `delar/sidsprak.tsx` när en länk byter sida. Märk aldrig bara innehållet: dialogen och rullistan ritas utanför det.

## Lobbyn

`/lobby` har två steg, spelbolag och spelbord. `/<bolag>` har ett, och nämner aldrig ett annat bolag. Båda visar bara det som publiceringen svarar, och har inga egna regler om vad som hör ihop.

| Fil i `app/lobby/` | Gör |
|---|---|
| `katalog.ts` | Läser och prövar svaren, och bildar länken till spelbordet. Kastar aldrig: läget är *klar*, *saknas*, *fel* eller *stängd* |
| `lobbyval.ts` | Valet, som ligger i adressen: `/lobby?bolag=…&bord=…` och `/<bolag>?bord=…` |
| `lobbyskal.tsx` | Bilden bakom, den stora rubriken och sidfoten, och skärmarna när det inte finns något att välja |
| `steg.tsx`, `last-steg.tsx` | Stegen i Scouts lobby. Det låsta säger vad som ska väljas först, och är ingen länk |
| `bolagslista.tsx`, `spelbordslista.tsx`, `ditt-val.tsx` | Korten, och *Ditt val* längst ner när ett spelbord är valt |

- **Ett val är en vanlig länk.** Allt ritas på servern, så bakåtknappen och en delad länk fungerar, och lobbyn har ingen egen kod i webbläsaren.
- **Ett enda val är förvalt,** men startar aldrig spelet. Pekar adressen på något som inte finns väljs inget i stället.
- **Tomt, fel, trasig länk och stängd är fyra olika besked.** Går en läsning sönder visas aldrig en halv lista. Saknas en inställning är `/lobby` *inte öppen än*, och `/<bolag>` svarar *Sidan finns inte*: då kan inget bolag ha en lobby.
- **Ingen `loading.tsx` här.** Då skickas *Sidan finns inte* med 200 i stället för 404.
- `Spelkort` utan `href` är bara en bild av kortet, till bolagets förhandsvisning. Färgen på bilden räknas ur spelbordets adress i `delar/bildton.ts`. Ingen person ritas.
- En sida i `SIDOR` går alltid före ett bolag med samma namn.
- Huvudet är `delar/spelarhuvud.tsx`. `delar/spelare.ts` läser namn och saldo, och frågar aldrig databasen utan spelarens kaka. `delar/spelarmeny.ts` ger bara val vars sida finns.

## Inställningar

| Namn | Till | Om det saknas |
|---|---|---|
| `WEBB_DATABAS_URL` | Databasen, med rollen `webb` | `/lobby` är *inte öppen än*, och inget bolag har en egen lobby. En inloggad får *Något gick fel*. Resten fungerar |
| `PUBLIK_ADRESS` | Webbens egen adress | Som ovan. Hälsan säger `klar: false` |
| `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET` | Vägen till spelservern | Bara spelet saknas |

- Inget av dem behövs för att bygga eller starta. Av de öppna sidorna läser bara lobbyn dem.
- `GET /api/halsa` svarar 200 med `klar`, också utan inställningar. Namnet på det som saknas står bara i loggen.
- Hälsan svarar på varje adress, också ett förhandsbygge eller `127.0.0.1`: rutten har valet `varjeVard` i `oppen()`. Alla andra rutter, och skyddade sidor för den som har en kaka, svarar bara på webbens egen adress: `PUBLIK_ADRESS`, annars plattformens adress för produktionen, annars `localhost`. Öppna sidor prövar inte värden. Ett 200 från hälsan visar därför inte att webbens adress är rätt inställd: det visar första vanliga rutten.
- `klientadress` i `miljo.ts` tar adressen bara ur det huvud som plattformen själv sätter, aldrig ur `x-forwarded-for`. Annars är den okänd.

## Säkerhetsregler för skript

- `proxy.ts` sätter `Content-Security-Policy` på varje svar, med en ny nonce varje gång. Reglerna räknas ut i `visning/utseende/csp.ts`. Lägg aldrig en till i `next.config.ts`: där står bara de fyra andra säkerhetsrubrikerna.
- Next sätter noncen på sina egna skript, och det går bara när sidan ritas per anrop. Därför läser layouten, `oppenSida` och `skyddadSida` huvudena. Bygget ska inte märka någon sida som statisk.
- Ett eget `<script>` utan nonce stoppas. Stilar får skrivas direkt, för dialogen och rullistan gör det.
- `frame-ancestors 'self'` hindrar en annan sajt från att visa våra sidor i en ram och lura någon att trycka på knapparna.

## Osparat arbete

En sida där man kan ändra något frågar en gång innan man lämnar den. `delar/osparat.ts` håller reda på när, och sidan ritar frågan med `Bekrafta`:

```tsx
const { fragar, lamna, stanna } = useOsparat(andrat);
<Bekrafta oppen={fragar} onJa={lamna} onAvbryt={stanna} … />
```

- Länkar fångas av sig själva, också Nexts egna och menyns länk till sidan man står på. Ett hopp till en plats på sidan (`#`) ger ingen fråga. Stängs fliken eller laddas sidan om frågar webbläsaren med sin egen ruta.
- En knapp som lämnar sidan, till exempel *Logga ut*, frågar själv: `if (provaLamna(loggaUt)) loggaUt();`
- Byter sidan själv adress efter att ha sparat: anropa `slapp()` först.
- Ligger sidan kvar efter *Lämna* eller `slapp()`, till exempel för att utloggningen misslyckades: anropa `aterstall()`. Annars är vakten avstängd.
- Webbläsarens bakåtknapp fångas bara när den laddar om sidan.

`app/visning/nytt-spel/formular.tsx` är förlagan.

## Förhandsvisningen

`/visning` visar hur sidorna ska se ut, innan de finns på riktigt: rollvalet, chefens översikt, bolagets *Nytt spel* och studions fem steg. Allt är påhittat och ligger i `texter/visning/exempel.ts`, och studions uppgifter i `app/visning/studio/pahittat.ts`. Bandet i `app/visning/layout.tsx` säger det på varje sida.

- **En regel:** en scen är dealer, bord och bakgrund ihop, med namn och bild. Delarna väljs bara i studions *Grå studio*. Bolaget väljer en färdig scen, och har bara fyra val: scen, namn, språk och gräns. Scenen och bolaget följer med i adressen från steg 4 till *Nytt spel* (`app/visning/scen.ts`).
- Visningen läser aldrig `grund`, anropar inte nätet och sparar inget. `app/visning/prov/visning.test.ts` fäller det.
- **Den PR som bygger en riktig sida stryker sitt exempel här**, med text och prov. Med den sista går också `app/visning/`, `texter/visning/` och länken på entrén.

## Kommandon

| Kommando i den här mappen | Gör |
|---|---|
| `npm run dev` | Startar sidan lokalt |
| `node prov/klick/start.ts`, i roten | Bygger och startar webben med en egen databas och två provkonton, se [prov/klick](../../prov/klick/LAS-MIG.md) |
| `npm run typer` | Typkontroll; behöver inget bygge först |
| `npm run bygg` | Bygger sidan med Turbopack och prövar att utseendets klasser kom med |

- Tailwind slås på i `postcss.config.json`. Stilfilen ligger i utseendet och läses i `app/layout.tsx`. `@tailwindcss/postcss` här och `tailwindcss` där ska ha samma version.
- `next build` kan skriva i `tsconfig.json` om något som Next kräver saknas. Checka in ändringen i så fall.

## Vercel

[vercel.json](../../vercel.json) i roten har två tjänster: webben och [realtidskanalen](../../tjanster/realtidskanal/LAS-MIG.md). Bara `main` byggs. Först väljs `/shared-room/`, och allt annat går till webben.

Vercel kör installationen i tjänstens mapp, medan låsfilen ligger i roten. npm letar sig upp till roten. Webben behöver också rotens TypeScript, därav `--include-workspace-root`.

**Båda tjänsterna har samma `installCommand`, med båda paketens namn efter `--workspace`.** Tjänsterna byggs efter varandra i samma kopia och delar `node_modules` i roten, och `npm ci` tömmer den mappen. Installerar den sista tjänsten bara sitt eget försvinner den förstas paket innan Vercel packar den. Felet kommer efter bygget och ser ut så här: `ENOENT ... node_modules/@scout/grund-ingress`. En ny tjänst läggs till i kommandot på alla tjänster. `npm run form` fäller ett kommando som avviker.

**Reservväg.** Hittar installationen inte låsfilen, sätt `cd ../.. &&` först i båda tjänsternas `installCommand` och behåll resten. Då körs samma installation från roten:

```text
cd ../.. && npm ci --ignore-scripts --include-workspace-root --workspace @scout/ytor-webb --workspace @scout/tjanster-realtidskanal
```
