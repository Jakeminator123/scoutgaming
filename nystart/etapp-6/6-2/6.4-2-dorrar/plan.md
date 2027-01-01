# 6.4-2-dorrar: dörrarna till Beställ ett klipp

**Slutsats:** tre delar, skattat 1 200 rader med prov. En dealers egen rörelse sparas en gång, vägarna som ger något räknas på ett ställe, och jobbet `baka-rorelser` bakar den. Uppladdad rörelse lämnas: den är skattad till 500 rader med prov, och gränsen är 300. Ingen databasfil, inget yttre beroende och ingen ändring i `granser.json`. Köpen är avstängda före och efter.

## 1. Innehåll

| Fil | Gör | Rader |
|---|---|---:|
| `innehall/rorelser/egna.ts` (ny, intern) | Filens form, id:n ur nyckeln, `lasEgenfil` | 90 |
| `innehall/rorelser/lagring.ts` | `laggEgenfil`, `sparaEgen`, `lasEgna`, sist i filen | 130 |
| `innehall/rorelser/vagar.ts` (ny, ren) | Regeln för vägarna | 70 |
| `innehall/rorelser/rakna-fram.ts` (ny, bara servern använder den) | `rorelsenUr` (flyttad kod) och `provaFramrakning` | 150 |
| `innehall/rorelser/kontroll.ts`, `innehall/rigg/baka.ts` | En gemensam regel för saker på bordet, samma utfall som i dag | 10 |
| `innehall/dockor/prova-docka.ts`, `tjanster/dealerworker/jobb/gor-docka.ts` | Använder den flyttade koden och släpper ut samma namn som i dag | −60 |
| `tjanster/dealerworker/jobb/baka-rorelser.ts` | Bakar valda egna rörelser | 50 |
| `innehall/rorelser/package.json`, `package-lock.json` | Avsnitt 5 | 5 |
| `LAS-MIG.md` i de fyra mapparna, en kommentar i `innehall/dockor/bakjobb.ts` | Dörrarna och reglerna | 50 |
| Prov | Avsnitt 4 | 700 |

**Avgöranden**

1. **Tre steg, och ett avbrott mellan dem går att köra om.** Filens rad i en egen transaktion, filen till det privata lagret, och sist rörelsens två rader i anroparens transaktion, tillsammans med beställningen och jobbet. Utan de sista raderna går inget att välja. En fil skrivs aldrig över. En halv fil ger fel, och en ny nyckel ger en ny fil. Efter filen prövas raden igen: hann personens radering bli klar under tiden tas filen ur lagret.
2. **Rörelsens id räknas bara ur beställningens nyckel.** Samma nyckel och innehåll ger `fanns`. Samma nyckel med annat innehåll eller en annan dealer ger `inaktuell` (409).
3. **Källan ska vara paketets eller dealerns egen, annars `saknas`.** Databasens spärr jämför personer och släpper igenom två dealrar utan person, så koden prövar det.
4. **Båda dörrarna prövar personens ja med `dealerbevis`,** som låser person före dealer, delat. Ska samma transaktion sedan ha dealerns lås ensamt (`laggTillBakad`, `sparaKlippval`) tar anroparen personens och dealerns lås först. Att dealern är en docka i bruk prövar anroparen: mappen får inte läsa `studio.dealers`.
5. **Filen är `{ form: 1, rorelse }`,** `application/json`, slaget `rorelser`, privat och med personens märke. Studion lämnar redan ut den typen som `saknas`. Receptet ligger i `gjordUr`. Namnet är alltid *Egen rörelse*. `source` och `rights` ärvs av källan. Högst 16 MiB, prövat på raden före läsningen.
6. **Alla tre sätten tas emot från start:** `flyttat-kort`, `baklanges`, `justerad`. Då ändrar 6.6-2 inte dörren. Den här leveransen skapar bara de två första.
7. **En enda regel gör en filmad rad till en rörelse.** `delUr`, `franSkon`, `Nekat` och prövningen mot raden flyttas från `prova-docka.ts` och `gor-docka.ts` till `rakna-fram.ts`. `provenUr` behåller signatur, meningar och felklass.
8. **Räkna fram erbjuds bara när servern har räknat klart den.** Källorna är listans rader med samma handling, plats och ankare, den med kortast flytt först. Går spåren inte att läsa blir svaret `sparen-saknas`, aldrig ja på chans. Ett databasfel går ut som fel.
9. **Hand 3 och 4 får ingen väg:** där står dealern kvar. Ingen källa prövas.
10. **Jobbet slår upp valda id:n utanför listan med `lasEgna`.** En annan dealers, ett okänt id och en fil som är begärd bort ger samma svar, `okant`, och inget skrivs. Ett tomt val är listan, som i dag.
11. **Nyckeln i den bakade filen** räknas ur den egna filens avtryck, så två kort ur samma film får olika nycklar. Bara mätningen och proven läser den. Raden sparas på databasens id.

**Lämnas:** rutterna, sidan och orden på skärmen (6.4-2), *Spara som egen rörelse* i Justera (6.6-2), och uppladdad rörelse, som regeln svarar `kommer-senare` på.

**Så ska en uppladdad rörelse se ut när den byggs:** en GLB med exakt en animation på dealerns egen docka, med standardens leder och samma vila. Inga adresser ut, inga glesa accessorer, bara `LINEAR` eller `STEP` med ändliga flyttal. Samma tak för längd och storlek som den bakade filen. Första och sista rutan har den ställning som ankaret har i en granne som redan är bakad på dockan. Ledernas rutor blir en `Stallning` per ruta och går in i `bakningUr` i `innehall/rigg/bakfil.ts`, efter handens prov mot filten. De går aldrig genom figurmodellens punkter. Filen saknar kortets väg och landning, så den duger bara för rörelser utan kort. Proven med fientliga filer hör till den leveransen.

## 2. Det ägaren kan se

Inget på skärmen än. Från repots rot visar `node verktyg/prov.ts innehall/rorelser` vilka vägar varje hål får, och `node verktyg/prov.ts tjanster/dealerworker` att en egen rörelse sparas, bakas och går att läsa på dockan.

## 3. Dörrar

`@scout/innehall-rorelser/lagring`, nya:

```ts
export type Egenrorelse = { readonly id: string; readonly version: 1; readonly dealerId: string; readonly filId: string; readonly rorelse: Rorelse };
export type Egenrad = Pick<Rorelse, 'id' | 'version' | 'handling' | 'plats' | 'hand' | 'kort' | 'riktning' | 'fran' | 'till' | 'bilderPerSekund' | 'handbyte'>
  & { readonly rutor: number; readonly filId: string };

/** Steg 1 och 2. Kastar ogiltigt när rörelsen inte håller kontrollen eller saknar gjordUr. rorelse.id byts mot det uträknade.
 *  Blev raden begärd bort medan filen lades upp tas filen ur lagret, och svaret är saknas. */
laggEgenfil(till: { pool: Databaspool; lager: Pick<PrivatLager, 'spara' | 'provaMetadata' | 'provaInnehall' | 'taBort'> },
  val: { nyckel: string; dealerId: string; personId: string | null; rorelse: Rorelse; nu: Date }, avbryt?: AbortSignal): Promise<Egenrorelse>;
/** Steg 3, i anroparens transaktion. */
sparaEgen(tx: Tx, egen: Egenrorelse, nu: Date): Promise<'ny' | 'fanns'>;
/** Senaste versionen av de valda som är dealerns egna. Det som inte är det är inte med. */
lasEgna(db: Las, val: { dealerId: string; ids: readonly string[] }): Promise<readonly Egenrad[]>;
/** Prövar formen och att filen är radens. Kastar Paketfel, aldrig med filens text. */
lasEgenfil(innehall: Uint8Array, rad: Egenrad): Rorelse;
```

`laggEgenfil` anropas aldrig inne i en transaktion, för då sparas filens rad inte före filen. `@scout/innehall-rorelser/vagar`, ny och ren:

```ts
export type Vag = 'gor-klar' | 'rakna-fram' | 'ladda-upp-rorelse' | 'ladda-upp-film';
export type Skal = 'gar-inte-att-gora' | 'star-kvar' | 'ingen-kalla' | 'nar-inte' | 'sparen-saknas' | 'saker-pa-bordet' | 'kommer-senare';
export type Kalla = { readonly id: string; readonly version: number };
export type Framrakning = { readonly lage: 'gar'; readonly ur: Kalla } | { readonly lage: 'gar-inte'; readonly skal: Skal };

vagarna(hal: {
  slag: 'docka' | 'film'; hand: number | null; kanGoras: boolean;
  rorelse: (Kalla & { bakad: boolean }) | null; framrakning: Framrakning | null;
}): { vagar: readonly { vag: Vag; ur: Kalla | null }[]; stangda: readonly { vag: Vag; skal: Skal }[] };
```

| Hålet | Vägar | Stängda |
|---|---|---|
| Filmdealer | `ladda-upp-film` | Inga |
| Dockan kan inte göras | Inga | Alla dockans, `gar-inte-att-gora` |
| Hand 3 eller 4 | Inga | Alla dockans, `star-kvar` |
| Rörelsen finns men är inte bakad | `gor-klar` | Inga |
| Rörelsen är bakad | Inga: det är inget hål | Inga |
| Rörelsen saknas | `rakna-fram` när `framrakning` går | `ladda-upp-rorelse`, `kommer-senare`, och `rakna-fram` med sitt skäl |

`@scout/innehall-rorelser/rakna-fram`, ny:

```ts
/** Schemats rad, i den form som mappen får känna till. En Schemarad passar. */
export type Filmrad = { handling: string; mal: { plats?: number; hand?: number; kort?: number; riktning?: 'ut' | 'in' }; fran: Ankare; till: Ankare; kedja: readonly { avtryck: string }[]; rutor: number };
rorelsenUr(rad: Filmrad, lista: Lista, paket: Paketspar, namn: string): { avtryck: string; rorelse: Rorelse }; // kastar Nekat eller Paketfel
provaFramrakning(val: {
  kort: Omit<Filmrad, 'kedja' | 'rutor'>; kallor: readonly (Kalla & { rad: Filmrad })[]; lista: Lista;
  spar: (klipp: readonly string[]) => Promise<Paketspar>;
}): Promise<{ lage: 'gar'; ur: Kalla; rorelse: Rorelse } | { lage: 'gar-inte'; skal: Skal }>;
```

`harSaker(spar: Spar): boolean` läggs i `./kontroll`. `lasBakjobb`, `bakmal`, `laggTillBakad`, `lasRorelselage` och `provenUr` är oförändrade.

## 4. Prov

Ur de gamla repona: 0 fall, för de har ingen sådan lagring. **S** ska ses falla en gång, genom att skyddet tas bort för hand.

- **`innehall/rorelser/prov/egna.test.ts` (PGlite):** samma nyckel två gånger ger en fil och en rörelse. **S** Annat innehåll och annan dealer på samma nyckel ger `inaktuell`. **S** En annan dealers rörelse som källa ger `saknas`, också när båda saknar person. **S** `lasEgna` ger aldrig en annan dealers. Avbrott efter raden och efter filen: nästa försök blir klart, och inget går att välja emellan. Ett ja som tas tillbaka mellan stegen: inget sparas. **S** Raden borta medan filen läggs upp: ingen fil ligger kvar. Filen: fel form, för stor, en annan rads, och felet bär ingen text ur den. De tre sätten ger rätt `derived_by`.
- **`innehall/rorelser/prov/egna-samtidigt.test.ts` (riktig PostgreSQL):** två samtidiga med samma nyckel ger en rörelse. Den första ångrad: den andra blir `ny`.
- **`innehall/rorelser/prov/vagar.test.ts`:** tabellen ovan, rad för rad. Ingen väg står både som öppen och stängd.
- **`innehall/rorelser/prov/rakna-fram.test.ts`:** kortaste flytten väljs, nästa prövas när den första inte når, baklänges ur en påhittad rad med riktning, ingen källa, saker på bordet. **S** Ett klipp som saknas ger aldrig `gar`. Databasfel går ut.
- **`tjanster/dealerworker/jobb/egna-rorelser.test.ts`:** en vald egen bakas och listans valda följer med. **S** En annan dealers och ett okänt id ger `okant` utan fil och rad. Två kort ur samma film får var sin nyckel. Trasig fil räknas som en som inte gick. Ett ja som tas tillbaka mitt i stoppar. Personens radering tar både den egna filen och den bakade. **S** Blir raderingen klar medan filen läggs upp ligger ingen fil kvar.
- **Körs också, oförändrade:** `baka-rorelser.test.ts`, `gor-docka.test.ts` och proven av mottagningen i `tjanster/dealerworker/jobb`, `prova-docka.test.ts` i `innehall/dockor/prov`, `baka.test.ts` i `innehall/rigg/prov` och `prov/klick/provpaket.test.ts`.

Varje del kör `npm run typer`, `npm run lint` (till en fil), `npm run granser`, `npm run form`, `node verktyg/repo.ts` och `node verktyg/prov.ts` för sina mappar. Databasproven körs en fil i taget.

## 5. Beroenden och `granser.json`

- `innehall/rorelser/package.json` får `@scout/innehall-personer`, `@scout/prov-fixtur` för proven, och två rader i `exports`: `./vagar` och `./rakna-fram`. Låsfilen får samma beroenden.
- `granser.json` är orörd. Den tillåter redan läsningen, och `innehall/personer` läser ingen i `innehall`, så det blir ingen ring.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `lagringen` | `innehall/rorelser`: `package.json`, `egna.ts`, `lagring.ts`, `LAS-MIG.md`, `prov/egna*.test.ts`. `package-lock.json` | Inget. Skriver `exports`, typerna och signaturerna **först av allt** |
| `vagarna` | `innehall/rorelser`: `vagar.ts`, `rakna-fram.ts`, `kontroll.ts` och deras prov. `innehall/rigg/baka.ts` och `LAS-MIG.md`. `innehall/dockor/prova-docka.ts`. `tjanster/dealerworker/jobb/gor-docka.ts` | Raderna i `exports`. Skriver sina typer först |
| `jobbet` | `tjanster/dealerworker/jobb/baka-rorelser.ts`, `egna-rorelser.test.ts`, `tjanster/dealerworker/LAS-MIG.md`. `innehall/dockor/bakjobb.ts` (kommentar) och `LAS-MIG.md` | Signaturerna för `lasEgna` och `lasEgenfil` |

## Till ledaren

1. **Uppladdad rörelse måste bli en egen leverans direkt efter 6.4-2.** Den är uppskjuten, inte struken. Formen står i avsnitt 1.
2. **Två beställningar på samma docka samtidigt:** den andra får `pagar_redan`, för jobbets mål är dealern och versionen. Vill vi ha dem samtidigt räcker en ändring i `bakmal`.
3. **Beställningens recept ska bära dockans version,** och ett omförsök ska använda den. Annars kan samma beställning ge två jobb.
4. **Ordningen i rutten (6.4-2):** `provaFramrakning`, `laggEgenfil`, och sedan en transaktion med `sparaEgen`, beställningen och jobbet. Nyckeln är beställningens.
5. **Ett avbrutet försök kan lämna en fil utan rörelse.** Personens radering tar den. Hos en dealer utan person ligger den kvar, osynlig, tills någon städar. **En lucka är kvar:** dör processen precis när filen är uppe, och blev personens radering klar under uppladdningen, ligger filen kvar för alltid. Ett uppladdningstillstånd i samma transaktion som filens rad stänger den, för raderingen väntar redan på sådana. Då behöver `grund/filer` en dörr som ger ett tillstånd för ett id som anroparen har räknat ut.
6. **Baklänges har ingen källa i dag:** ingen rad i listan har en riktning. Får listan en sådan rad blir svaret ändå `saker-pa-bordet` tills bakningen kan visa saker på bordet.
7. **Inget saknas i databasen.**
