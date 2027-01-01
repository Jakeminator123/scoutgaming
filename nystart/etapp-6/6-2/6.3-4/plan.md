# 6.3-4: rörelseprovet på skärmen, bockarna och *Godkänn dealern*

**Slutsats:** omkring 1 700 rader med prov (skattat) i tre delar som byggs samtidigt, ovanpå dörrarna i [6.3-4-dorrar](../6.3-4-dorrar/plan.md). Steg 2 spelar provet i tre närbilder, tar emot bockarna och godkänner. Ingen databasfil, ingen ny rättighet, inget nytt beroende, ingen ny sida och inget i molnet.

## 1. Innehåll

| Fil | Gör | Del |
|---|---|---|
| `ytor/studio/dockrutter.ts`, sist i filen | Ruttens kontrakt. **Skrivs först i A** | A |
| `ytor/studio/app/api/dockor/[id]/granska/` (`route.ts`, `rutt.ts`, `indata.ts`) | Sparar en bock, ett godkännande eller ett nej | A |
| `visning/scen3d/scen.ts`, `index.ts`, `typer.ts` | `narbilder`: samma scen ritad i flera rutor, var och en med egen kamera | B |
| `2-docka/narbilder.ts` | Räknar ut kamerorna ur dockans leder, i ren kod | B |
| `2-docka/provscen.ts` | Hämtar dockan och de fem rörelserna, spelar, spelar igen och städar. Utan React | B |
| `2-docka/rorelseprovet.tsx` | Ytan, de tre rutorna och *Spela igen*. **Signaturen skrivs först i B** | B |
| `2-docka/granska.tsx`, `granskaforsok.ts` | Bockarna, de två knapparna, frågan och beskeden | C |
| `2-docka/page.tsx`, `dockan.tsx` | Läser granskningen. Provet ersätter den stilla bilden när det finns | C |
| `2-docka/lagesmarke.tsx`, och `lasDockor` med `lage` i `innehall/dockor` | Svaret på varje dockas senaste version, i listan *Dockorna* | C |
| `texter/granska.ts` (ny), `texter/studio.ts` | Orden. Raden om vad som kommer senare på steg 2 rättas | C |
| `LAS-MIG.md` i rörda mappar, och prov | Avsnitt 4 | A, B, C |

`2-docka` är `ytor/studio/app/(skapa-dealer)/2-docka`.

**Avgöranden**

1. **En scen, inte tre.** Tre uppspelare hade gett tre dockor i minnet och tre grafikytor. En yta ligger bakom de tre rutorna och är genomskinlig mellan dem.
2. **Kamerorna följer dockan:** ansiktet leden `Head`, ögonen `eye.L` och `eye.R` (annars `Head`), händerna mitten mellan dem, så att båda syns. Måtten kommer från förlagans personprov.
3. **Provet spelas en gång av sig själv,** men vid *minskad rörelse* först efter ett tryck. Det använder den lätta filen. I en gömd flik står scenen redan stilla, och den stängs när sidan lämnas, som i steg 4.
4. **En bock är låst tills dockan syns i provet.** Saknas en fil, eller hänger hämtningen, står det med *Försök igen*. En fil som kommer eller uteblir skickar aldrig något till servern.
5. **Sidan gissar aldrig.** En bock visas först när servern har den. Efter varje svar, också ett nej, läses sidan om. Kom inget svar fram står sidan kvar med en rad om det, för utan nät hade omläsningen gett webbläsarens felsida. Granskningen nycklas på versionen, så en ny version i en annan flik ger tomma bockar.
6. **En bock går inte att ta bort,** för servern tar bara emot. Det står vid bockarna.
7. ***Godkänn inte* frågar en gång till:** det går inte att ångra, en äldre godkänd version gäller vidare, och en ny fil lämnas på steg 1. Knappen finns så länge versionen väntar, också utan bakade rörelser.
8. **Inte bakat:** sidan säger det och visar jobbets rad. Saknar adressen `fil` läses dockans senaste jobb. När jobbet är klart men ögonen eller munnen inte rör sig säger sidan att dockan inte går att godkänna.
9. **Godkänd:** *Dealern är godkänd och upplåst*, med länk till steg 3. Raden under säger att resten av rörelserna står under *Rörelserna*, och att dealern inte går att välja i steg 4 än. Listan *Dockorna* visar läget för varje docka, så `lasDockor` ger det (`lage`).
10. **Inget konto och ingen person** nämns i svaret eller skickas till webbläsaren, bara tiden.

**Ändrat när `main` slogs in**

- Dörrarna har sin nyare form: bocken gäller provets filer, och ögon eller mun som inte rör sig ger inget prov. Frågan om en bock bär därför filernas id:n (`filer`), och rutten nekar den när de inte är provets.
- *Godkänn dealern* köar jobbet från 6.4-1, `baka-rorelser`, i samma transaktion.
- Klickfallet ligger i `dealern.test.ts`, i jobbet `klick-studion-3`.

**Lämnas:** mimiken, jämförelse med förra bygget, *bygg om ett steg* och ny handstorlek (6.7-2, 6.7-3). Resten av rörelserna (6.4-1). Pausknapp och ljud.

**Blir den mycket större** går del A in för sig, före skärmen. Den är behörigheten, och långt under 1 500 rader.

## 2. Det ägaren kan se

1. `node prov/klick/start.ts --port 4860`, logga in som `scout-prov` och öppna `/studio`.
2. Steg 1, *Ta emot en docka*: välj en egen dockfil. På den egna datorn bakas provet med påhittade rörelser, så dockan rör sig, men inte som med rörelsepaketet.
3. Steg 2: medan jobbet går står dess rad. Sedan vilar dockan, ger ett kort och går hem, i *Ansikte*, *Ögon* och *Händer*. *Spela igen* tar om det.
4. Tre bockar, och *Godkänn dealern* går att trycka. Ladda om: dealern är fortfarande upplåst.

## 3. Dörrar

```ts
// ytor/studio/dockrutter.ts   POST /studio/api/dockor/[id]/granska, [id] är dealerns
export type Granskafraga =
  | { version: number; gor: 'bocka'; del: Dockdel; filer: readonly string[] }
  | { version: number; gor: 'godkann' } | { version: number; gor: 'godkann-inte' };
export type Granskasvar = { dealer: { id: string }; version: number };
// indata.ts: precis de fälten, annars null och 422
lasGranskafraga(ra: unknown): Granskafraga | null

// @scout/visning-scen3d
/** `ruta` i CSS-punkter från ytans övre vänstra hörn. `fran` och `mot` i bordets koordinater, `synfalt` i grader på höjden. */
export type Narbild = {
  readonly ruta: { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
  readonly fran: Punkt; readonly mot: Punkt; readonly synfalt: number;
};
// Uppspelare får en rad. `las` körs före varje bild. null ger bordets kamera tillbaka
narbilder(las: (() => readonly Narbild[]) | null): void;

// 2-docka/rorelseprovet.tsx, mellan B och C
/** `under` ritas under varje närbild. `syns`: dockan har visats i provet. */
export function Rorelseprovet(p: {
  docka: string;                                           // den lätta filens id
  rorelser: NonNullable<Granskning['rorelser']>;
  under(del: Dockdel, syns: boolean): ReactNode;
}): ReactNode;
```

Rutten är `skyddad()` med `slag: 'skriv'`, `yta: 'scout'`, `vy: 'utvecklare'`, `ratt: 'innehall.skriva'`. Den skickar in `personfilerOppna()`, kör `lasOmAktor` sist i samma transaktion och skriver `dealer.approved` med `{ version }` bara när godkännandet är nytt. Den använder `sattBock`, `godkannGranskad` och `underkannDockversion`, aldrig `godkannDockversion`. Nej som i dörrarna: 422, 403, 404 och 409.

Ytan bär `data-docka` (`laddar`, `klar`, `fel`) och `data-prov` (`vilar`, `spelar`, `klar`), så att proven aldrig väntar på en tid.

## 4. Prov

**Ur de gamla repona: 0 fall.** Förlagans personprov har inga egna prov, och proven om godkännande gäller bildstegen i ett bygge.

| Var | Nya fall | Antal | Del |
|---|---|---:|---|
| `ytor/studio/prov/granskningen.test.ts` (ny) | Kroppens form: de tre frågorna, och varje fält som saknas, är för mycket eller fel | 2 | A |
| `prov/klick/startat/studion/uppladdningen.test.ts`, stegen i `granskningen.ts` (ny) | Mot databasen: konton utan rätten får nej och inget skrivs. Samma bock två gånger ger en rad. Två bockar räcker inte. Två godkännanden ger en rad i journalen, utan namn. Äldre version, stängd grind och återkallat ja | 3 | A |
| `visning/scen3d/prov/narbilder.test.ts` (ny) | Varje ruta ritas med sin kamera, `null` ger bordets kamera tillbaka, och inget ritas efter `stang()` | 2 | B |
| `2-docka/prov/narbilder.test.ts`, `provscen.test.ts` (nya) | Kamerorna med påhittade leder, också utan ögonleder. De fem i rätt följd, *Spela igen*, en fil som saknas eller hänger, och stängning mitt i hämtningen | 6 | B |
| `2-docka/prov/sidan.test.ts`, `granska.test.ts` (ny) | Genom `rita.ts`: inte bakat, inga bockar, två, tre, godkänd, inte godkänd. Dubbelt tryck ger en fråga, ett tappat svar läser om utan att något står som sparat, och utan nät läses inget om. Läget i listan | 10 | C |
| `prov/klick/startat/studion/dealern.test.ts`, stegen i `rorelseprovet.ts` (ny) | **Ett klickfall:** med tangentbordet till de tre bockarna, dubbelt Enter på *Godkänn dealern* ger en fråga, omladdning, 390 punkter utan rullning i sidled | 1 | C |

**Klickfallets plats:** jobbet `klick-studion-3`, på *Provdocka B* som ett tidigare fall i samma fil redan har tagit emot, efter fallet för kortet *Rörelserna*. Fallet får ta högst 12 s, mål 10. Det går med minskad rörelse och trycker *Spela provet* själv, för spelningen utan grafikkort tog halva tiden. Den uppmätta tiden skrivs i tabellen i `prov/klick/LAS-MIG.md`. Tar det mer kortas fallet, aldrig taket.

Skärmbilder i 1280 och 390: provet, två bockar, godkänd och läget före bakningen. De läggs inte i Git.

## 5. Beroenden och gränser

Inget nytt beroende. `granser.json`, `package.json`, låsfilen och `sidor.ts` är orörda: studion får redan läsa allt den behöver.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: rutten** (behörighet, omkring 450 rader) | `dockrutter.ts`, `app/api/dockor/[id]/granska/`, `ytor/studio/prov/granskningen.test.ts`, `uppladdningen.test.ts` och `granskningen.ts` i `prov/klick/startat/studion` | Inget. Kontraktet först |
| **B: närbilderna** (omkring 550 rader) | `visning/scen3d`, och `narbilder.ts`, `provscen.ts`, `rorelseprovet.tsx` med prov i `2-docka` | Inget. Signaturen först |
| **C: sidan** (omkring 700 rader) | Resten av `2-docka`, `texter/granska.ts`, `texter/studio.ts`, `ytor/studio/LAS-MIG.md`, `gra-studion.test.ts`, `rorelseprovet.ts` och `LAS-MIG.md` i `prov/klick` | A:s kontrakt och B:s signatur. Klickfallet sist, när A och B är klara |

## 7. Till ledaren

1. **Journalen saknar ett ord för *Godkänn inte*.** I `grund/bolag/typer.ts`: `| 'dealer.rejected'`. I `grund/bolag/journal.ts`: `'dealer.rejected': scouts('version'),`. Och dess text i `ytor/webb/texter/chef/journal.ts`. Tills dess står beslutet bara på versionens rad, med konto och tid.
2. **Studions tre klickjobb** har den luft som står i `prov/klick/LAS-MIG.md`. Har `main` fått fler fall i `klick-studion-3` ska summan räknas om före merge.
3. **Delade filer:** i `innehall/dockor/lagring.ts` är bara `lasDockor` ändrad, och `Mottagen` i `format.ts` har fått fältet `lage`. `visning/scen3d/index.ts` och `typer.ts` får bara tillägg. I `dockrutter.ts` och `texter/studio.ts` är ändringen så liten som möjligt.
4. **De bakade filerna hämtas genom studions filrutt** med slaget `rorelser`. En regel i `filregler.ts` som nekar rörelsepaketets egna filer får inte träffa dem, för då går provet inte att se.
5. **Dockor mottagna före dörrarna får inget prov,** för `POST /api/dockor` svarar med det gamla jobbet. Det löses i den rutten eller i 6.4-1.
6. **En godkänd docka syns inte i steg 4** förrän `utbud.ts` läser dockorna.
7. **Före utrullning** gäller punkt 3 i dörrarnas plan: utan rörelsepaketets spår i molnets lager får ingen docka något prov.
