# 6.4-F6: dealerworkern öppnar molnets lager

**Slutsats:** i produktionen öppnar dealerworkern det privata och det publika lagret hos leverantören, med en nyckel per lager, och prövar båda innan den tar ett jobb. Lokalt är allt som i dag. Omkring 850 rader med prov (skattat), i två delar. Inget nytt beroende, ingen ändrad dörr, ingen databasfil och inget i molnet.

Leveransen står inte i någon förplan. Ledaren har beställt den.

## 1. Innehåll

Filer utan mapp ligger i `tjanster/dealerworker/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `lagren.ts` (ny) | `oppnaLokalaLagren`, flyttad ur `program.ts`, och `oppnaMolnlagren` med prövningen och den publika adressen | 140 | A |
| `miljo.ts` | `NODE_ENV` väljer läge. Molnets fyra variabler, och namnen som inte får vara satta | 50 | A |
| `typer.ts` | `Stadlager` får `adressenNekar`. Händelsen `lagren_provade` | 8 | A |
| `prov/pahittat-moln.ts` (ny) | Två påhittade lager på disken, bakom det riktiga paketet | 110 | A |
| `prov/lagren.test.ts` (ny), `prov/miljo.test.ts` | Proven i avsnitt 4 | 260 | A |
| `program.ts` | Väljer läge, och städar bara när lagret och databasen hör ihop | −25 | B |
| `stadning.ts` | En publik fil markeras som borta först när adressen nekar | 5 | B |
| `prov/pahittad-moln.ts` (ny) | Programmet som egen process mot de påhittade lagren | 15 | B |
| `prov/program.test.ts`, `stadning.test.ts`, `slinga.test.ts`, `far-rullas-ut.test.ts`, `jobb/radera-person.test.ts` | Proven i avsnitt 4 | 210 | B |
| `prov/avbild.ts` | Kommandot före bytet körs också med `development`, som tjänsten | 5 | B |
| `LAS-MIG.md`, och en mening i `grund/filer/LAS-MIG.md` | Vad som krävs i molnet, och att dealerworkern är inkopplad | 50 | B |

**Miljön i produktionen**

| Variabel | Bär |
|---|---|
| `DEALERWORKER_PRIVAT_NYCKEL` | Nyckeln till det privata lagret |
| `DEALERWORKER_PRIVAT_VARD` | Värden till studions privata lager, utan `https://`. Skrivs av hos studions lager, aldrig ur nyckeln |
| `DEALERWORKER_PUBLIK_NYCKEL` | Nyckeln till det publika lagret |
| `DEALERWORKER_PUBLIK_VARD` | Det publika lagrets värd, utan `https://`. Samma värde som sidornas `FILVARD` |

**Starten nekar**

| När | Kod |
|---|---|
| En av de fyra saknas eller har fel form | `miljo` |
| Nycklarna hör till samma lager (samma lager-id, alltså också samma nyckel) | `miljo` |
| En värd är inte den som nyckelns lager-id ger | `miljo` |
| `DEALERWORKER_FILMAPP` är satt | `miljo` |
| Ett namn som paketet läser själv är satt: allt som börjar på `BLOB_`, `VERCEL_BLOB_` eller `NEXT_PUBLIC_VERCEL_BLOB_`, samt `DEBUG` och `NEXT_PUBLIC_DEBUG` | `miljo` |
| Prövningen av ett lager faller, eller tar mer än 60 s | `lagring` |

**Avgöranden**

1. **Prövningen vid varje start,** ett lager i taget, med en påhittad fil under ett nytt id. Privat: spara, läs hela filen hos leverantören, ta bort. Publikt: spara, se att den publika adressen ger filen (högst fem frågor, en sekund isär), ta bort. Filen tas bort också när ett steg faller. Ett avbrott mitt i kan lämna en fil på några byte utan rad.
2. **Varje lager har sin värd i en egen variabel,** fast den går att räkna ur nyckeln. Annars märks inte en nyckel till ett annat projekts lager: den klarar prövningen, varje fil ser ut att vara borta, och raderna säger det för alltid. Den privata värden kom till efter granskningen och används bara till jämförelsen.
3. **`adressenNekar` frågar den publika adressen utan nyckel,** utan att följa en omdirigering och högst 15 s. 404 och 410 är ja, 200 är nej. Allt annat är `lagring`: ett lager som är avstängt eller inte svarar bevisar inte att filen är borta.
4. **Städningen frågar också adressen.** Ger den filen än står raden kvar, räknas inte och tas nästa dygn.
5. **Lagret och databasen ska höra ihop.** Lokala filer städas bara mot en databas på den egna datorn, som i dag, och molnets lager bara mot en databas som inte ligger där. Annars `stadning_avstangd`, och `radera-person` hämtas inte.
6. **Proven byter ut nätet under det riktiga paketet,** som `blob-paketet.test.ts` i `grund/filer`, inte `Blobpaket`. Paketets fel för en fil som saknas går bara att göra med paketet självt, och det får dealerworkern inte läsa. Då behövs heller ingen väg i programmet för att byta paket, och proven ser nyckeln och värden i varje anrop. Hjälpfilen i `grund/filer/prov` går inte att läsa härifrån och har bara en nyckel.
7. **Formen på en nyckel prövas i `miljo.ts`** med eget uttryck, för lager-id:t behövs där. `grund/filer` prövar den igen före varje anrop.
8. **Kommandot före bytet** prövar miljön men öppnar inga lager. En nyckel till fel sorts lager märks därför först när tjänsten startar.

**Lämnas:** studions lager (eget led), tjänsten på Render, och ett prov mot den riktiga leverantören.

## 2. Det ägaren ser

Inget. `node prov/klick/start.ts` fungerar som förut på den egna datorn.

## 3. Dörrar

Inget ändras i `exports`. Mellan delarna gäller:

```ts
// miljo.ts
export type Filval =
  | { readonly slag: 'lokalt'; readonly filmapp: string }
  | { readonly slag: 'molnet'; readonly privatNyckel: string; readonly publikNyckel: string; readonly publikVard: string };
export function lasMiljo(miljo: NodeJS.ProcessEnv): { databas: string; mapp: string; filer: Filval };

// typer.ts
export type Stadlager = {
  readonly privat: Pick<PrivatLager, 'taBort'>;
  readonly publikt: Pick<PubliktLager, 'taBort'>;
} & Pick<Raderingslager, 'adressenNekar'>;
// HANDELSER får 'lagren_provade': bara i produktionen, före startad.

// lagren.ts
export type Lagren = { privat: Omvarld['privat']; offentligt: Offentligt; stada: Stadlager };
export const LANGSTA_PROVNING = 60_000;
export function oppnaLokalaLagren(filmapp: string, mapp: string): Promise<Lagren>;
/** Svarar först när båda lagren är prövade. Annars Startfel med koden lagring, utan nyckel, adress och orsak. */
export function oppnaMolnlagren(val: Extract<Filval, { slag: 'molnet' }>, mapp: string, langst?: number): Promise<Lagren>;

// program.ts
export const farStada: (databas: string, slag: Filval['slag']) => boolean;

// prov/pahittat-moln.ts
/** NODE_ENV=production och de fyra variablerna, med påhittade nycklar som sätts ihop av delar. */
export const MOLNMILJO: Readonly<Record<'NODE_ENV' | `DEALERWORKER_${'PRIVAT' | 'PUBLIK'}_${'NYCKEL' | 'VARD'}`, string>>;
/** Samma två lager, men nycklarna har bytt plats och värdarna följer med. */
export const FORVAXLAD: typeof MOLNMILJO;
/** Den privata nyckeln hör till ett annat projekts privata lager. */
export const ANNAT_PROJEKT: typeof MOLNMILJO;
export type Molnlager = 'privat' | 'publikt';
/** nyckel säger vilket lagers nyckel anropet bar. null: ingen. path är filens väg, hur den än skickades. */
export type Molnanrop = { metod: string; vard: string; path: string; nyckel: Molnlager | 'okand' | null };
export type PahittatMoln = {
  /** Sätts som globalThis.fetch. En okänd adress ger ett typfel och når aldrig nätet. */
  hamta: typeof fetch;
  laggUpp(lager: Molnlager, path: string, innehall: Uint8Array): Promise<void>;
  finns(lager: Molnlager, path: string): boolean;
  /** Ur en fil i rot, så att provet också ser anropen från en annan process. */
  anrop(): Molnanrop[];
};
/** felLager: vad som händer när en fil ska sparas med fel åtkomst. Leverantören nekar, eller sparar och svarar med sin egen värd. */
export function pahittatMoln(rot: string, val?: { felLager?: 'nekar' | 'svarar' }): PahittatMoln;
```

## 4. Prov

Inget flyttas ur de gamla repona. Alla 16 fall är nya.

| Var | Vad | Fall |
|---|---|---:|
| `prov/miljo.test.ts` | Hel molnmiljö. Varje rad med `miljo` i tabellen ovan, var för sig, också samma lager-id med stora och små bokstäver. Lokalt läses molnets variabler aldrig. Inget fel bär ett värde | 7 |
| `prov/lagren.test.ts` | Prövningen går med rätt nyckel i vart lager och lämnar inget kvar. Förväxlade nycklar nekas på båda sätten i `felLager`, och filerna i lagren är orörda. Ett lager som hänger eller en adress utan filen nekas. En privat fil som sparas, läses och tas bort når bara det privata lagret med dess nyckel. `adressenNekar`: 404, 410, 200, 302, 403, 500 och nätfel, utan nyckel | 5 |
| `prov/program.test.ts` | Som egen process i produktionen: `lagren_provade` före `startad`, en begärd fil i vart lager försvinner, och `radera-person` hämtas. Förväxlade nycklar, och en nyckel till ett annat projekts privata lager: slutkod 1, filer, rader och kö orörda. Raden om den lokala klienten i produktionen byter kod till `miljo`, och `farStada` prövas i alla fyra fallen | 2 |
| `jobb/radera-person.test.ts` | Hela vägen med molnets klienter: den privata och den publika filen borta, adressen nekar, raderna markerade, grannens filer kvar, och varje anrop med rätt nyckel | 1 |
| `prov/stadning.test.ts` | En adress som ger filen än: raden står kvar och tas nästa dygn | 1 |

`prov/far-rullas-ut.test.ts` får två rader i fall som finns: en hel molnmiljö ger ja, och en nyckel som saknas ger 1. Containerprovet går bara i CI, för det kräver Docker.

## 5. Beroenden och gränser

Ingen ändring i `granser.json`, `package.json`, låsfilen eller `Dockerfile`: `grund/filer` är redan ett beroende och har `@vercel/blob`. `lagren.ts` läser `@scout/grund-filer/blob` med en vanlig import, så jobbet `dealerworker` i CI visar att paketet finns i avbilden.

## 6. Delar

| Del | Skriver i |
|---|---|
| **A: lagren** | `lagren.ts`, `miljo.ts`, `typer.ts`, `prov/pahittat-moln.ts`, `prov/lagren.test.ts`, `prov/miljo.test.ts` |
| **B: programmet** | Resten av tabellen i avsnitt 1 |

A skriver typerna och signaturerna i avsnitt 3 först av allt. B bygger mot dem och kör sina prov när A är klar.

## 7. Till ledaren

1. **På tjänsten sätts:** `DEALERWORKER_DATABAS_URL`, `DEALERWORKER_MAPP` (på disken, till exempel `/data/arbete`) och de fyra nya. `NODE_ENV=production` står i avbilden. `DEALERWORKER_FILMAPP` och namnen som börjar på `BLOB_` eller `VERCEL_BLOB_` får inte finnas där. Koppla därför inte lagren till tjänsten med leverantörens färdiga variabler.
2. **I molnet före första starten:** ett privat lager, det publika lager som sidorna redan läser, en nyckel till vart och ett, databasens filer till och med 071 och en disk på `/data`.
3. **I loggen:** `lagren_provade` och sedan `startad`, utan `stadning_avstangd`. Annars `start_nekad` med koden `miljo` eller `lagring`, och en mening om varför.
4. **Från första starten tas filer bort på riktigt,** en gång per dygn och vid varje radering av en person.
5. **Hör både den privata nyckeln och den privata värden till fel projekt märks det inte.** Jämför därför `DEALERWORKER_PRIVAT_VARD` med studions privata lager före den första starten och före varje byte av värden. Städningen går från den första starten. När studion får molnets lager bör den pröva sin nyckel mot samma värd. En prövning mot filer som registret redan känner kräver en ny läsande dörr i `grund/filer`, som ledaren får ordagrant i kvittot.
6. **Listan över paketets variabler i `grund/filer/LAS-MIG.md` är inte hel** för version 3.0.1. Där finns också namn för version, omväg och längd, och `NEXT_PUBLIC_DEBUG`. Därför prövar starten början på namnet.
