# 6.4-F8: studion öppnar molnets lager

**Slutsats:** i produktionen öppnar studion det privata lagret hos leverantören med en nyckel ur sin egen miljö. Webbläsaren får en nyckel för en enda fil och laddar upp med samma kod som i dag. Lokalt är allt som förut. Omkring 690 rader med prov (skattat), i två delar. Inget nytt beroende, ingen ändrad rutt, ingen databasfil och inget i molnet.

Leveransen står inte i förplanen. Ledaren har beställt den. Den bygger på 6.4-F7-utfardaren.

## 1. Innehåll

Filer utan mapp ligger i `ytor/studio/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `lagerval.ts` (ny) | Läser miljön och väljer lokalt, molnet eller inget. Ren kod, så att `proxy.ts` och `lager.ts` alltid gör samma val | 50 | A |
| `lager.ts` | Molnets lager bredvid det lokala, prövningen före den första nyckeln, och kommentaren överst | 75 | A |
| `prov/pahittat-moln.ts` (ny) | En påhittad leverantör bakom det riktiga paketet: `fetch` byts ut, filerna ligger i minnet | 110 | A |
| `prov/lager.test.ts`, `prov/miljo.test.ts`, `prov/miljohjalp.ts` | Avsnitt 4 | 160 | A |
| `proxy.ts` | Säkerhetsregeln släpper fram uppladdningens adress när molnet är valt | 12 | B |
| `prov/proxy.test.ts`, `prov/molnets-rutter.test.ts` (ny) | Avsnitt 4 | 245 | B |
| `LAS-MIG.md`, och en mening i `grund/filer/LAS-MIG.md` | Lägena, den nya inställningen, namnen som inte får finnas | 40 | B |

**Valet av lager**

| Miljön | Lager |
|---|---|
| `FILLAGER` och `FILLAGER_NYCKEL` duger, `STUDIO_PRIVAT_NYCKEL` är tom | Det lokala, exakt som i dag |
| `STUDIO_PRIVAT_NYCKEL` har leverantörens form, `PUBLIK_ADRESS` är https, båda `FILLAGER`-namnen är tomma och inget av paketets egna namn finns | Molnets |
| Allt annat, också när båda lägena är ifyllda | Inget: 503 (`lagring`), som i dag |

Paketets egna namn: allt som börjar på `BLOB_`, `VERCEL_BLOB_` eller `NEXT_PUBLIC_VERCEL_BLOB_`, samt `DEBUG` och `NEXT_PUBLIC_DEBUG`. De får inte finnas ens tomma. Ledet om dealerworkerns lager har samma regel och döper sin nyckel `DEALERWORKER_PRIVAT_NYCKEL`.

**Avgöranden**

1. **`PUBLIK_ADRESS` avgör, inte `NODE_ENV`.** Också den egna datorn kör bygget som `production`. Med kravet på https når en egen dator aldrig det riktiga lagret av misstag.
2. **Prövning före den första nyckeln.** `tillstand` sparar, läser och tar bort en fil på några byte i det privata lagret, en gång per process och på högst 10 s. Annars kunde en förväxlad nyckel lägga en persons fil i det publika lagret, och `grund/filer/LAS-MIG.md` kräver provet. Faller det blir svaret `lagring`, ingen nyckel lämnas ut, och nästa försök prövar igen.
3. **Uppladdningens adress gäller alla sidor i `SIDOR`,** inte bara dem som laddar upp i dag. Flera led lägger till uppladdning just nu, och en glömd flagga hade bara synts i produktionen. Alla sidorna kräver Scout och *Utvecklare*. Rutter och okända adresser får den aldrig.
4. **Regeln får hela `UPPLADDNINGSADRESS`, med sökvägen,** alltså mindre än värden. Ingen jokerrad.
5. **Tillägget görs i `proxy.ts`.** Dörren i `visning/utseende/csp.ts` ligger utanför ledets filer. Värdet är en konstant ur `grund/filer/format`, aldrig ur miljön, så det kan inte bära en egen regel.
6. **Inget byts ut i rutterna.** `skyddad()`, `kravGrind` och `lasUtlamnad` körs före lagret och vet inte vilket läge som gäller.

**Lämnas:** uppladdning i delar, rummens bilder ur lagret (`RUMSBILDER`) och allt mot ett riktigt lager.

## 2. Det ägaren kan se

Inget nytt. `node prov/klick/start.ts --port 4870`, logga in med Scouts provkonto ur utskriften och öppna `/studio/2-docka`: uppladdningen fungerar som förut.

## 3. Dörrar

Inget ändras i något pakets `exports`. `Studiolager`, `lagret`, `signera` och `Tillstandssvar` behåller sina former. Mellan delarna gäller:

```ts
// lagerval.ts
export type Fillagerval =
  | { readonly slag: 'lokalt'; readonly adress: string; readonly nyckel: string }
  | { readonly slag: 'molnet'; readonly nyckel: string };
/** null när inget lager är valt, eller när miljön säger emot sig själv. Kastar aldrig och skriver aldrig ut ett värde. */
export function lasLagerval(miljo?: Miljo): Fillagerval | null;
/** Den enda adress utanför webben som en sida får skicka filer till. null utom när molnet är valt. */
export function uppladdningsadress(miljo?: Miljo): typeof UPPLADDNINGSADRESS | null;

// prov/pahittat-moln.ts
/** PUBLIK_ADRESS och STUDIO_PRIVAT_NYCKEL, påhittade. Nyckeln sätts ihop av delar. */
export const MOLNMILJO: Readonly<Record<'PUBLIK_ADRESS' | 'STUDIO_PRIVAT_NYCKEL', string>>;
export type Molnanrop = { metod: string; adress: URL; huvuden: Headers };
/** Byter ut fetch under provet. En okänd adress fäller provet och når aldrig nätet. felLager: nyckeln hör till ett publikt lager. */
export function pahittatMoln(t: TestContext, val?: { felLager?: 'nekar' | 'svarar' }): {
  filer: Map<string, { typ: string; byte: Buffer }>;
  anrop: Molnanrop[];
  /** Svarar i stället för leverantören på nästa anrop. */
  byt(svar: () => Response): void;
};
```

Den påhittade leverantören prövar webbläsarens nyckel: signaturen, sökvägen, typen, antalet byte och tiden.

## 4. Prov

Inget flyttas ur de gamla repona. Elva fall är nya, alla utan nät och databas. **S** ska ses falla en gång när skyddet tas bort.

| Var | Fall |
|---|---|
| `lager.test.ts` | **S** Varje rad i tabellen över valet, varje krav och varje namn för sig |
| | **S** Molnets tillstånd: nyckeln gäller exakt en sökväg, en typ, högst så många byte och en sluttid. Lagrets egen nyckel finns inte i svaret |
| | Webbläsarens kod (`skapaUppladdning`) laddar upp i båda lägena, och `provaUppladdning` godtar filen. Fel innehåll nekas |
| | **S** Prövningen: lämnar inget kvar, görs en gång för två samtidiga, och en nyckel till ett publikt lager ger ingen nyckel ut, på båda sätten i `felLager` |
| | **S** Ett nej, ett nätfel och ett fel med nyckeln i texten ger `lagring` utan nyckel, sökväg eller adress |
| `molnets-rutter.test.ts` | **S** En fil lämnas ut genom servern, hel och i delar, hämtad med lagrets nyckel. Svaret bär varken leverantörens adress eller nyckeln |
| | **S** Utan konto, med bolagets eller spelarens kaka, och Scouts chef: 401 eller 403 från alla tre rutterna, noll anrop till leverantören och inget sparat |
| | **S** Stängd grind: varje slag i `TILLATNA` med en person nekas, också med `1`, `true` och `Ja`, med noll anrop. Ett klart slutanrop som upprepas nekas också |
| | **S** Utan nyckel och med fel form: 503 från alla tre. När leverantören nekar: 503, och varken svaret eller loggen bär nyckeln eller sökvägen |
| `proxy.test.ts` | **S** Molnet: varje sida får adressen i `connect-src`, allt annat i regeln är som lokalt, och rutter och okända adresser är orörda |
| | **S** Lokalt och i varje ogiltigt läge: ingen adress utanför webben |

- **Rutterna i molnläget** är de riktiga filerna med `skyddad()`, genom en pool som svarar på sina frågor ur minnet. En fråga den inte känner fäller provet. Databasprovet `uppladdningen.test.ts` i `prov/klick` prövar samma konton i det lokala läget och ändras inte.
- **Ändras:** listan över filerna som proxyn läser, listan över inställningarna i `miljo.test.ts`, och `tomMiljo`, som också tömmer de nya namnen.

## 5. Beroenden och gränser

Ingen ändring i `granser.json`, `package.json` eller låsfilen: studion har redan `@scout/grund-filer`, som har `@vercel/blob`, och `grund/filer/blob.ts` får aldrig nå webbläsaren. Att Next bygger med paketet visar jobbet `bygg` i CI.

## 6. Delar

| Del | Skriver i |
|---|---|
| **A: `lagret`** | `lagerval.ts`, `lager.ts`, `prov/pahittat-moln.ts`, `prov/lager.test.ts`, `prov/miljo.test.ts`, `prov/miljohjalp.ts` |
| **B: `regeln-och-rutterna`** | `proxy.ts`, `prov/proxy.test.ts`, `prov/molnets-rutter.test.ts`, de två `LAS-MIG.md` |

A skriver `lagerval.ts` och `prov/pahittat-moln.ts` först av allt. B läser dem och kör ruttprovet när `lager.ts` är klar.

## Till ledaren

1. **Sätts på studion:** `STUDIO_PRIVAT_NYCKEL`, nyckeln till det privata lagret. `PUBLIK_ADRESS` ska vara webbens https-adress, som i dag. En ny utrullning behövs efteråt.
2. **Får inte finnas på studion:** `FILLAGER`, `FILLAGER_NYCKEL` och paketets egna namn i avsnitt 1. Koppla därför inte lagret till projektet med leverantörens färdiga variabler. `PERSONFILER_OPPNA` sätts inte förrän ägaren har sagt ja.
3. **I molnet före första uppladdningen:** ett privat lager, samma som dealerworkerns, och databasens filer till och med 072. Utan en dealerworker i drift städas inga avbrutna uppladdningar.
4. **När nyckeln är satt** visar steg 2 rutan för uppladdning för alla med *Utvecklare*.
5. **Dörr som hade varit renare,** i `Cspval` i `visning/utseende/csp.ts`: `/** Hela adressen som sidan får ladda upp filer till. Bara connect-src. */ uppladdning?: string;`. Då försvinner tillägget i `proxy.ts`.
6. **Krock att vänta:** meningen *Inget är inkopplat i någon tjänst än* i `grund/filer/LAS-MIG.md` ändras också av ledet om dealerworkerns lager. Efter båda ska den säga att dealerworkern och studion är inkopplade.

**Oprövat tills ett riktigt lager finns**

- Att leverantören godtar adressen och huvudena från en webbläsare på webbens adress (CORS), och 250 MB i ett anrop.
- Att leverantören håller villkoren i nyckeln, och att den inte kan läsa, lista eller ta bort.
- Att slutanropet hinner läsa 250 MB, och att en lång film går att lämna ut i delar, genom webbens vidareskick och inom funktionens tid och disk.
- Att prövningen går igenom mot ett riktigt privat lager och faller mot ett publikt.
