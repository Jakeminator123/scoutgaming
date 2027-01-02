# 6.1-5-dorrar: en egen bakgrund och ett eget bord i biblioteket

**Slutsats:** databasfil `073`, dörrarna som sparar, läser och låser en egen bakgrund eller ett eget bord, och rättningen av vilken 3D-fil ett bord får. Tre delar, omkring 1 400 rader med prov (skattat; raden i förplanen säger 500 för allt). Ingen skärm, ingen rutt, inget nytt beroende och inget uppladdat.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `grund/databas/schema/073-biblioteket.sql` (ny) | Se under tabellen | 50 | databasen |
| `grund/databas/schemakrav.ts`, `roller/03-rattigheter.sql`, `roller/matris.ts`, `LAS-MIG.md` | Summan, `UPDATE (licence)` för `studio`, raden i nummertabellen och reglerna | 25 | databasen |
| `grund/databas/prov/schema-biblioteket.test.ts` (ny), `schema-baslinje.test.ts`, `schema-scenyta.test.ts` | Avsnitt 4 | 180 | databasen |
| `innehall/bakgrunder/kontroll.ts`, `lagring.ts`, `LAS-MIG.md` | En egen bakgrund: pröva, spara, sätta licensen, läsa till `redan` | 130 | bakgrund-och-bord |
| `innehall/bord/kontroll.ts`, `lagring.ts`, `LAS-MIG.md` | Ett eget bord: spara, läsa, regeln för 3D-filen och talet för dess storlek | 120 | bakgrund-och-bord |
| `innehall/bakgrunder/prov/egna.test.ts`, `innehall/bord/prov/egna.test.ts` (nya), `kontroll.test.ts` och `lagring.test.ts` i båda | Avsnitt 4 | 400 | bakgrund-och-bord |
| `tjanster/dealerworker/jobb/latt-bord.ts`, `latt-bord.test.ts`, `startinnehall/bordsfilen.ts` | Läser talet ur `innehall/bord` | 8 | bakgrund-och-bord |
| `innehall/scener/biblioteket.ts` (ny) | Läsningen av biblioteket, namnprovet och de SQL-delar som `lagring.ts` delar. `lagring.ts` släpper ut dörrarna, som för `stillbild.ts` | 110 | scenerna |
| `innehall/scener/rader.ts`, `lagring.ts`, `format.ts`, `LAS-MIG.md` | En uuid som kod i utkastet, `senasteBordsfil`, namnet vid Lägg ut | 110 | scenerna |
| `innehall/scener/prov/egna.test.ts` (ny), `version.test.ts` | Avsnitt 4 | 280 | scenerna |
| `prov/klick/startprogram/dealerbordet.ts`, `rumsscener.ts`, `startat/studion/scenrutterna.test.ts`, `LAS-MIG.md` | Ett bord till, Grafit med filen, på startinnehållets id. Rummet tar Grafit utan fil | 20 | scenerna |

**`073` gör fyra saker.** Inga rader tas bort, och filen går att köra i en databas med rader.
1. `backgrounds_rum` och `backgrounds_platt` görs om: `licence` får vara tom, `source` krävs fortfarande.
2. `append_only` på `studio.backgrounds` byts mot `ops.append_only('licence')`, och `background_licence_is_final` är `ops.set_once('licence')`. Resten är lika fast som i dag.
3. En ny rad i `studio.scene_versions` nekas när bakgrunden är ett rum eller en platt bild utan licens (`scene_background_has_licence`).
4. `created_by` på `studio.backgrounds` och `studio.table_designs`: ifylld är en rad i biblioteket, tom är startinnehållet eller en rad som Lägg ut har räknat fram.

**Mellan mergen och körningen** gäller dagens databas. Bara de nya dörrarna nämner `created_by`, och ingen ropar på dem än. `valbrister`, `sparaVal`, `sparaBakgrund`, `sparaBord` och spelarens läsningar gör det aldrig. Numret står inte i någon tjänsts startkrav.

| Avgörande | Skäl |
|---|---|
| En egen bakgrund är alltid en bild, rum eller platt | En egen färg finns redan som `farg-` och sex tecken |
| **Ett eget id är ett slumpat uuid (version 4).** Andra nekas med `ogiltigt` | Startinnehållets id:n är uträknade (version 8). Annars kunde någon spara sitt bord på ett sådant id, och då hade varje scen fått dess fil |
| Den egna filen ska ligga i det publika lagret, och bordets fil är högst `HOGSTA_BORDSFIL` byte enligt registret | En privat fil når aldrig spelaren, och ett underlag av en person är alltid privat |
| Ett namn jämförs inom sitt slag: en bakgrund mot `FASTA`, `RUMMEN`, *Egen färg* och bibliotekets bakgrunder, ett bord mot `BORDEN` och bibliotekets bord | Det är två listor på skärmen |
| Står en persons hela namn i radens namn vid Lägg ut kastas `personens_namn`, före bristerna | Bristerna nämner radens namn och hade skrivit ut personens |
| En persons hela namn nekas också bland andra ord, i namnet, källan och licensen. Scenens namn jämförs som förut | Raderingen byter namnet på scenen men når aldrig en rad i biblioteket |
| Ett bord med andra mått än `MATT` går inte att välja längre | Korten hade legat fel |

**Lämnas till nästa leverans:** skärmen, rutterna, utbudet i steg 4 och 5, läsningen av GLB-filen och bilden, lagret med städningen, journalen, behörighetsproven av rutterna och `73` i startkravet. **Lämnas helt:** att ta bort, byta namn på eller ändra en rad.

## 2. Det ägaren ser

Inget nytt på skärmen än. En scen som läggs ut på den egna datorn har kvar sitt bord med dealer, som förut. Proven visar resten, från repots rot: `node prov/databas/kor.ts innehall/scener`.

## 3. Dörrar

```ts
// @scout/innehall-bakgrunder/kontroll. provaBakgrund är orörd och kräver licens.
provaEgenBakgrund(v: unknown): readonly string[];  // källan krävs, licensen får vara null
provaLicens(v: unknown): readonly string[];
// @scout/innehall-bakgrunder/lagring. sparaBakgrund är orörd.
type EgenBakgrund = {
  readonly id: string; readonly namn: string;
  readonly visning: UtanFiler<Extract<Bakgrundsvisning, { slag: 'rum' | 'platt' }>>;
  readonly ursprung: { readonly kalla: string; readonly licens: string | null };
};
type Bildpar = { readonly bild: string; readonly telefonbild: string | null };
sparaEgenBakgrund(tx: Tx, ny: EgenBakgrund & { filer: Bildpar; skapadAv: string }): Promise<'ny' | 'fanns'>;
harEgenBakgrund(db: Las, val: EgenBakgrund & { avtryck: Bildpar; skapadAv: string }): Promise<boolean>;
sattLicens(tx: Tx, val: { id: string; licens: string }): Promise<'sparat' | 'oforandrat'>;
// Ändrad: svaret får namn och saknarLicens (sant bara för en bild). bild och telefonbild är som förut.
lasBakgrundsfiler(db: Las, id: string): Promise<{ namn: string; saknarLicens: boolean; bild: Bakgrundsfil; telefonbild: Bakgrundsfil } | null>;

// @scout/innehall-bord/kontroll
const HOGSTA_BORDSFIL = 1_500_000;  // HOGST_BYTE i latt-bord.ts tas bort
type Bordsfilsfakta = { readonly material: readonly string[]; readonly filtHarFargbild: boolean; readonly byte: number };
provaBordsfilen(fakta: Bordsfilsfakta): readonly string[];  // meningarna bär aldrig ett namn ur filen
// @scout/innehall-bord/lagring. sparaBord är orörd.
sparaEgetBord(tx: Tx, bord: Bord, val: { fil: string | null; skapadAv: string }): Promise<Sparat>;
harEgetBord(db: Las, bord: Bord, val: { avtryck: string | null; skapadAv: string }): Promise<boolean>;
/** Null: raden finns inte, eller har andra mått än MATT. */
lasSparatBord(db: Las, id: string): Promise<{ bord: Bord; fil: Fil | 'borttagen' | null } | null>;

// @scout/innehall-scener/format
type Bibliotek = {
  /** visning är null när bilden är borta. */
  readonly bakgrunder: readonly { readonly id: string; readonly namn: string; readonly visning: Bakgrundsvisning | null; readonly saknarLicens: boolean }[];
  /** egenFil är sant också när filen är borta, och då är fil null. */
  readonly bord: readonly { readonly bord: Bord; readonly egenFil: boolean; readonly fil: string | null }[];
};
// @scout/innehall-scener/lagring
lasBiblioteket(db: Las, adress: Filadress): Promise<Bibliotek>;  // bara rader med created_by, i namnens ordning
// ursprung är bakgrundens källa och licens, och null för ett bord
kravBiblioteksnamn(tx: Tx, val: { slag: 'bakgrund' | 'bord'; id: string; namn: string; ursprung: EgenBakgrund['ursprung'] | null; nu: Date }): Promise<void>;
kravUtanPerson(tx: Tx, val: { texter: readonly string[]; nu: Date }): Promise<void>;  // licensen, före sattLicens
// @scout/innehall-scener/rader. valbrister och sparaVal har samma signatur.
bordMedFil(kod: string, fil: string): string;  // fastId('bord', `${kod}/${fil}`)
```

- **Spara:** samma rad en gång till ger `fanns`. Andra fält, en annan fil eller ett annat konto på samma id ger `inaktuell` (409). En brist ger `ogiltigt` (422) före första frågan, och en fil som är borta eller begärd bort ger `saknas` (404).
- **`har…`:** sant bara för kontots egen rad med samma fält och samma avtryck (`sha256`). Filernas id:n jämförs aldrig, för de är nya vid varje anrop.
- **`sattLicens`:** samma licens igen ger `oforandrat`, en annan `inaktuell`, en okänd rad `saknas`, och en färg eller studion `ogiltigt`.
- **`kravBiblioteksnamn`:** `ogiltigt` när namnet inte är rensat med `renatNamn`, `personens_namn` (409) när en persons hela namn står i namnet, källan eller licensen, med ordgränserna ur `person_names` i `071`, och `namnet_finns` (409). Raden med samma id räknas inte. Felet bär aldrig namnet.
- **Koden i utkastet är radens uuid.** `valbrister` säger *Bakgrunden går inte att välja längre.*, *Bilden till bakgrunden X är borta.*, *Bakgrunden X saknar licens. Lägg till den i biblioteket.*, *Bordet går inte att välja längre.* eller *Filen till bordet X är borta.*
- **`sparaVal`:** bakgrundens rad och ett bord med egen fil används som de är. Ett bord utan fil får den gemensamma filen på en framräknad rad, `bordMedFil(<uuid>, <fil>)`, sparad med `sparaBord`. Finns ingen gemensam fil används raden själv.
- **`senasteBordsfil` räknar bara startinnehållets bord:** raden vars id är `bordMedFil(<kod i BORDEN>, <filens id>)`, räknat i koden. I dag tar den filen ur vilket bord som helst.

## 4. Prov

**Flyttas:** inga (0 fall). De gamla repona har inget bibliotek med egna rader.

**Ändras:** `schema-scenyta.test.ts` (licensen får finnas men krävs inte, `created_by` är tom på de gamla raderna), `schema-baslinje.test.ts` (`licence` får ändras; `backgrounds_created_by_fkey` och `table_designs_created_by_fkey` i `UTAN_INDEX`), de två `lagring.test.ts` som jämför hela raden, och `version.test.ts` och `scenrutterna.test.ts`, där bordet med fil får startinnehållets id. Sök efter fler som räknar med den gamla regeln.

**Nya:**
- **Databasen:** filen går in där det finns rader, och inget annat ändras. Licensen sätts en gång och töms aldrig, och varje annan kolumn nekas. En låst version med ett rum eller en platt bild utan licens nekas, går med licens, och en färg går alltid. Bara `studio` sätter licensen, och `webb` och `dealerworker` varken lägger till eller ändrar.
- **Bakgrund och bord, var för sig:** med och utan licens eller fil. Två gånger ger en rad. Ett fält, en fil eller ett konto i taget ger `inaktuell`. `har…` för ett annat konto, avtryck och fält. Ett uträknat id, en privat fil och en för stor fil nekas. Två anslutningar: samma sparning samtidigt ger en rad, två licenser samtidigt ger en, och en fil som begärs bort i samma stund ger `saknas`. Regeln för 3D-filen, en brist i taget.
- **Scenerna:** en bild utan licens går att välja, nekas av `sparaScenversion` med meningen och utan att något är skrivet, och nekas av databasen när koden hoppas över. Med licens låses samma scen.
- **Fällan:** ett eget bord med fil sparas, en scen med Grafit läggs ut igen, och filen och versionen är desamma.
- Ett eget bord med fil, och ett utan som får den gemensamma. En låst version är lika före och efter nya rader. Bolaget ser bakgrunden först när en tilldelad, låst scen har den, och ett annat bolag ser den aldrig.
- Ett namn som en person har nekas vid sparningen och vid Lägg ut, också bland andra ord, och i källan och licensen vid sparningen. Källan, licenstexten och kontot finns aldrig i `lasBiblioteket`, och `webb` nekas av databasen.
- Dagens Lägg ut och spelarens läsning går i en databas där `created_by` saknas.

Körs: `node prov/databas/kor.ts` för `innehall/bakgrunder`, `innehall/bord` och `innehall/scener`. En fil i taget med `node verktyg/prov.ts <fil>`: de tre i `grund/databas`, `roller-matris`, `roller-nekas`, `schemakrav` och `schema-sparad-scen` där, `latt-bord`, `startdocka` och `scenrutterna`. CI kör resten.

## 5. Beroenden och gränser

Inget nytt beroende. `granser.json`, `package.json` och låsfilen rörs inte: `innehall/scener` läser redan de två tabellerna och mapparna.

**Till ledaren:**
1. Kör `073` och rättigheterna i molnets databas efter mergen, före nästa PR.
2. **Nästa leverans använder**, i `redan`: `harEgenBakgrund` och `harEgetBord`. I `gor`, i ordning: `kravBiblioteksnamn`, `registreraFil`, `sparaEgenBakgrund` eller `sparaEgetBord`. Licensen: `kravUtanPerson` och sedan `sattLicens`, i samma transaktion. Listorna: `lasBiblioteket`. Före lagret: `provaEgenBakgrund`, `provaBord` och `provaBordsfilen`. Namnet rensas med `renatNamn` där kroppen läses. Förlorar ett anrop mot ett samtidigt blir svaret `inaktuell`, så att dess fil städas, och ett nytt försök hittar raden i `redan`.
3. Texten för `personens_namn` i `ytor/studio/texter/lagg-ut.ts` säger att scenen ska byta namn. Den ska också gälla bakgrunden och bordet.
4. Ändrade filer i `innehall/bord`, där *Prova eget bord* kan skriva samtidigt: `kontroll.ts`, `lagring.ts`, `LAS-MIG.md` och proven. Nya rader läggs sist.
5. `BORDSPUNKTER` och `provaBordsmatt` finns inte i basen. Måtten på ett eget bords 3D-fil prövas därför först i nästa leverans.
6. Två som sparar olika rader med samma namn i samma stund får båda in den. Det ger bara två lika namn i listan.
7. **Löst med databasfil `074`:** en rad som sparades innan personen lades till bar kvar namnet efter en full radering. `studio.erase_person` byter nu namnet och tar bort det ur källan och licensen på bibliotekets rader i `studio.backgrounds` och `studio.table_designs`, också på bordsraden som Lägg ut räknade fram. Spärrarna `append_only` och `background_licence_is_final` släpper just den ändringen och ingen annan. Kör `074` och rättigheterna i molnets databas efter mergen. Reglerna står i `grund/databas/LAS-MIG.md`, och provet genom dörrarna i `innehall/scener/prov/raderingen-biblioteket.test.ts`.

## 6. Delar

| Del | Skriver bara i | Först av allt |
|---|---|---|
| `databasen` | `grund/databas` | SQL-filen, summan och rättigheterna |
| `bakgrund-och-bord` | `innehall/bakgrunder`, `innehall/bord`, tre filer i `tjanster/dealerworker/jobb` | Typerna och signaturerna i avsnitt 3 |
| `scenerna` | `innehall/scener`, fyra filer i `prov/klick` | `bordMedFil`, `senasteBordsfil` och startprogrammets bord, som inte behöver de andra |
