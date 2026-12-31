# 5.3 PR 6: chefens kontroll

**Slutsats:** chefen får *Pausa*, *Öppna* och *Ta bort* vid varje spel, sidan *Inställningar* med bolagets namn, *Stäng bolaget* och *Ta bort bolaget*, och *Journal*. Alla dörrar i `grund/` finns, så `grund/`, `granser.json` och paketfilerna ändras inte. Tre delar, omkring 1 450 rader med prov (skattat). Förplanens 700 räknade inte med gränsproven och handprovet.

## 1. Innehåll

Allt ligger i `ytor/webb/` om inget annat sägs. Rutterna ligger i `app/api/chef/bolag/[bolag]/`, var och en med `route.ts` och `rutt.ts`.

| Fil | Vad | Del |
|---|---|---|
| `sidor.ts` | Sist: `/chef/bolag/[bolag]/installningar` (`bolag.lasa`, `sok: ['fore']`) och `/chef/bolag/journal` (`journal.lasa`, `sok: ['fore']`) | karna |
| `spel/lage`, `spel/prova`, `spel/ta-bort`, `lage`, `prova`, `ta-bort`, `namn` | De sju rutterna i avsnitt 3 | karna, `namn` i rättningen |
| `app/api/bolagskroppar.ts`, `delar/skicka.ts` | Kropparna, och webbens två egna koder | karna |
| `app/chef/bolag/hinder.ts` | Varför ett bolag inte går att ta bort | karna |
| `app/chef/bolag/atgarder.ts` | Ren kod: knapparna i varje läge, för spel och bolag | knappar |
| `app/chef/borttagning.ts`, `app/chef/ta-bort.tsx` | Stegen kontrollera, visa, bekräfta. Samma ruta för spel och bolag | knappar |
| `app/chef/bolag/[bolag]/{page,spel}.tsx`, `lageknapp.tsx`, `bolaget.ts` | Knapparna vid spelen, länken *Inställningar*, och spelets revision till sidan | knappar |
| `app/chef/bolag/[bolag]/installningar/page.tsx` | Namnet, stäng, öppna, ta bort, och bolagets journal | knappar |
| `app/chef/bolag/[bolag]/namnbyte.tsx` | Fältet med namnet, och *Spara* | rättningen |
| `texter/chef/kontroll.ts` | Orden för knapparna, frågorna, hindren och de två koderna | knappar |
| `app/chef/bolag/journalen.ts`, `journal.tsx`, `journal/page.tsx`, `texter/chef/journal.ts` | Läsningen, listan, sidan för alla bolag och orden. Länken *Journal* står i `app/chef/bolag/page.tsx` | journal |
| `app/chef/oversikten.ts`, `app/chef/page.tsx`, `app/chef/konton/spelare.ts` | Ett borttaget bolag behåller sitt namn, utan länk | journal |

*Rättningen* är det som granskningen lade till: namnet, spelarna som hindrar, och adressen till den som saknar namn.

**Så fungerar det**

| Läge | Skärmen |
|---|---|
| Öppet spel | *Pausa*, *Ta bort* |
| Pausat, av bolaget eller Scout | *Öppna*, *Ta bort* |
| Inte öppnat, eller pausat för att dealern tas bort | *Ta bort* |
| Avstängt bolag | Inga knappar vid spelen. *Inställningar* har *Öppna bolaget* och *Ta bort bolaget* |
| Aktivt bolag | *Inställningar* har *Stäng bolaget*. Det tas bort först när det är stängt |
| Scouts eget bolag | Varken *Stäng* eller *Ta bort* |
| Frågan före *Pausa* och *Stäng* | Spelarna kommer inte in. En insats utan kort går tillbaka. En given hand avgörs av bordet, och **spelaren kan inte dra fler kort**. Saldot är kvar |
| *Ta bort* | Kontrollen körs när rutan öppnas och visar följden. Chefen skriver namnet. Har något ändrats sedan dess körs kontrollen om, och inget försöks igen av sig självt |
| Oklart svar | Knapparna låses och *Läs in igen* visas (`skapaAndring`) |
| Journalen | 25 rader, nyast först, *Visa äldre* är en vanlig länk. Tid, vem, vad, och spelets eller bolagets namn. Gick den inte att läsa står det, och den är aldrig tom då |

**Pengarna när något stängs** (läst i koden)

- Spelbordets klocka släpper insatser i ett öppet fönster och spelar klart en given hand. Paus, stängning och borttagning rör aldrig saldo eller bokföring. Det är prövat för ett öppet fönster (`stangt-spel-databas.test.ts`) men inte mitt i en given hand. Handprovet i avsnitt 4 täcker det.
- **Att stänga** går att ångra, så spelare med saldo är inget hinder.
- **Att ta bort** ett bolag går inte att ångra. Bolagets egna spelare kan bara spela där, så deras saldo hade blivit låst för alltid. `grund/` stoppar det inte, så rutten nekar: bolaget ska vara stängt, och varje eget spelarkonto stängt för gott. Ett sådant konto har varken reservation eller öppen hand, för det kräver plånboken. Scouts spelare vid bolagets bord hindrar inget: deras saldo hör till Scout.
- **Varför stängt först:** registreringen låser bolagets rad men inte bolagslåset. I ett aktivt bolag hade ett nytt konto kunnat komma till mellan prövningen och borttagningen. I ett stängt bolag nekar databasen nya konton.

**Journalen** skickar aldrig `detalj` till sidan: där finns orsaker och maskerad e-post. En rad om en person säger vad som hände, inte vem det gällde. Den som gjorde det visas med sitt visningsnamn, och en e-postadress där maskeras. Den som inte har ett eget namn visas med sin maskerade adress, ur personalen eller ur journalens rader om inbjudningar. En borttagen kollega får *(borttagen)* efter adressen. En okänd handling heter *Annan ändring*. Ett borttaget bolags rader går bara att läsa på sidan för alla bolag.

**Lämnas till senare**

- **Fel roll på en inbjudan går fortfarande inte att rätta.** Rad 6 ger ingen väg, och `bytMedlemsroll` tar bara en aktiv medlem. Se avsnitt 5.
- Urval och sökning i journalen, och bolagets egen journal.
- **Går det mot 1 500 rader** flyttas *Ta bort bolaget* (`prova`, `ta-bort`, `hinder.ts`) till nästa leverans. *Stäng bolaget* är kvar.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel` från repots rot. Öppna adressen som skrivs ut.

1. Logga in med `scout-prov` på `/chef`, välj *Bolag* och Provbolaget. *Pausa* Kvällsbordet: det försvinner ur `/provbolaget`. *Öppna*: det är tillbaka.
2. *Ta bort* Nattbordet: läs följden och skriv namnet. Det är borta ur listan och lobbyn, och pengarna och namnet står kvar i resultatet.
3. *Inställningar*: byt bolagets namn. *Stäng bolaget*: lobbyn går inte att nå. *Ta bort bolaget* säger vilka spelare som är kvar. *Öppna bolaget*.
4. Skapa ett nytt bolag, stäng det och ta bort det. Under *Bolag*, *Journal* står allt som gjordes, med tid och namn.

## 3. Dörrar

Alla är nya och inne i webben.

| Rutt, alla `POST` (`scout`, vy `chef`) | Rätt | Kropp | Svar |
|---|---|---|---|
| `spel/lage` | `spel.lage` | `{ spel, revision, lage }` | `{ ok: true }` |
| `spel/prova` | `spel.tabort` | `{ spel }` | `Provsvar` |
| `spel/ta-bort` | `spel.tabort` | `{ spel, namn, kvitto }` | `{ ok: true }` |
| `lage` | `bolag.lage` | `{ revision, lage }` | `{ ok: true }` |
| `namn` | `bolag.andra` | `{ namn, revision }` | `{ ok: true }` |
| `prova` | `bolag.tabort` | `{}` | `Provsvar` |
| `ta-bort` | `bolag.tabort` | `{ namn, kvitto }` | `{ ok: true }` |

```ts
// app/api/bolagskroppar.ts. Exakt de här fälten, annars 422. prova för bolaget tar en tom kropp
export const lasSpellage: (ra: unknown) => { spel: string; revision: number; lage: 'live' | 'paused' } | null;
export const lasSpelprov: (ra: unknown) => { spel: string } | null;
export const lasSpelborttag: (ra: unknown) => { spel: string; namn: string; kvitto: string } | null;
export const lasBolagslage: (ra: unknown) => { revision: number; lage: 'active' | 'suspended' } | null;
export const lasBolagsborttag: (ra: unknown) => { namn: string; kvitto: string } | null;

// app/chef/bolag/hinder.ts. Orden är också felkoderna (409) från ta-bort, och raderna i delar/skicka.ts
export type Bolagshinder = 'bolaget_oppet' | 'har_spelare';
export function bolagshinder(bolag: Pick<Bolag, 'lage'>, spelarna: Lista<Pick<Spelarrad, 'status'>>): Bolagshinder | null; // fler: har_spelare
export type Kvar = { antal: number; fler: boolean; spelare: readonly { id: string; namn: string | null }[] };                // de tio nyaste
export function lasBolagshinder(tx: Tx, aktor: ScoutAktor, bolag: Bolag): Promise<{ hinder: Bolagshinder | null; kvar: Kvar | null }>; // under bolagets lås

// app/chef/borttagning.ts, ren kod. spelen är namnen som följer med ett bolag
export type Provsvar = { namn: string; oppet: boolean; spelen: readonly string[]; hinder: Bolagshinder | null; kvar: Kvar | null; kvitto: string };
export function lasProvsvar(ra: unknown): Provsvar | null;
export type Steg = { slag: 'provar' } | { slag: 'fraga'; svar: Provsvar } | { slag: 'fel'; kod: Felkod };
export function farTaBort(steg: Steg, skrivet: string): boolean;        // namnet stämmer och inget hinder
export function efterNej(kod: Felkod): 'prova-om' | 'visa';             // inaktuell: prova-om

// app/chef/bolag/atgarder.ts, ren kod
export type Spelknapp = 'pausa' | 'oppna' | 'ta-bort';
export function spelknappar(bolag: Bolag['lage'], spel: Pick<Spel, 'lage' | 'pausadAv'>): readonly Spelknapp[];
export function bolagsknappar(bolag: Pick<Bolag, 'lage' | 'hus'>): readonly ('stang' | 'oppna' | 'ta-bort')[];

// app/chef/bolag/journalen.ts och journal.tsx. bolagId null: alla bolag
export type Handelse = { nr: number; vid: Date; vem: string | null; vad: string; om: string | null; bolag: string | null };
export function lasFore(sok: URLSearchParams): number | undefined;      // ett trasigt värde ger första sidan
export function lasHandelser(tx: Tx, aktor: ScoutAktor, i: { bolagId: string | null; fore?: number }): Promise<{ rader: readonly Handelse[]; nasta: number | null }>;
export function Journal(p: { las: Awaited<ReturnType<typeof lasHandelser>> | null; vag: string }): ReactElement;  // null: gick inte att läsa
```

Varje rutt går genom `medBolagHosChefen` och `formSist`. `requestId` är begärans nummer. Rutterna anropar bara `sattLage`, `provaBorttagning`, `taBortSpel`, `sattBolagslage`, `andraBolag`, `provaBolagsborttagning` och `taBortBolagMedSpel`.

## 4. Prov

S ska ses falla en gång.

| Prov | Fall | Prövar |
|---|---:|---|
| `app/chef/bolag/prov/journalen.test.ts`, ur `partner-journal-loader` 3 av 3 | 4 | 25 rader åt gången, en sida som inte gick att läsa blir inte en tom, och ett annat bolags rader nekas. **S** Ett märkord i `detalj` finns inte i svaret |
| `app/chef/prov/borttagning.test.ts` och `bolag/prov/atgarder.test.ts` | 5 | Knapparna i varje läge, Scouts eget bolag, fel namn, hinder, och att en ändring sedan kontrollen kräver en ny |
| `bolagsskrivning.test.ts` (finns) | 5 | **S** De sju rutterna nekar bolagets konton, spelare, utvecklaren, en främmande sida och den utloggade, och inget sparat ändras. **S** Två samtidiga tryck på *Pausa*, *Stäng* och *Ta bort* ger en ändring och en journalrad var. **S** Fel kvitto, fel namn och ett ändrat spel ger nej. **S** Bolaget går inte att ta bort när det är öppet eller har ett spelarkonto som inte är stängt. Efteråt finns raderna, saldona och namnen kvar. Kontrollen säger vilka spelare som är kvar. Två tryck på *Spara* ger ett namnbyte |
| `bolagsgrans.test.ts` (finns) | 3 | **S** Journalen för bolag A bär inget om B, och ingen utom chefen når den. Ett borttaget bolag har sitt namn i översikten, hos spelaren och i journalen för alla. **S** Den utan eget namn står med samma maskerade adress före och efter att kollegan togs bort, också när inbjudan ligger flera läsningar bak |
| `prov/hand/stangningen.test.ts` (nytt) | 2 | **S** Pausat spel, och stängt bolag som sedan öppnas, mitt i en given hand: nästa drag nekas, handen avgörs en gång, saldot är lika med `play.ledger`, ingen reservation är kvar, och det går att satsa efter *Öppna*. **S** En av Scouts spelare vid bolagets bord när spelet tas bort: samma sak, och hela saldot är tillgängligt |
| `start.test.ts`, stegen i `kontrollen.ts` (nytt) | 1 | I Chrome, under tio sekunder: avsnitt 2 steg 1 till 3 med namnbytet, och journalens rader |
| `bolagskroppar`, `chef-bolag`, `oversikten`, `spelare`, `bolagen.ts` (finns) | 0 | Nya och ändrade rader. `provaChefensBolag` räknar upp sidans knappar och måste få de nya |

- `chef-prov`, en chef utan administratörens roll, **har** rätten till alla sju (`roller.ts`). Den som saknar den är utvecklaren, och provet säger det.
- I Chrome tas bara ett spel bort. Bolagets borttagning prövas mot databasen. Fallet ligger sist i sin del, för det ändrar Provbolaget. Provet öppnar det igen.
- `start.test.ts` körs i CI, inte lokalt. Upprepas inte: ordningen mellan pauserna och bolagets nekade *Öppna* (`grund/publicering/prov`), och öppet fönster.

## 5. Beroenden och gränser

Inga nya. `npm run granser` avgör.

**Till ledaren**

1. **Samma regel i `grund/`:** `provaBolagsborttagning` bör ge `kraver: ['stangt', 'inga-spelare']` och `taBortBolagMedSpel` neka. Till dess står regeln bara i webbens rutt. `grund/publicering` får inte läsa plånboken, så spelarna får komma som ett argument eller prövas i databasen.
2. **Fel roll på en inbjudan:** låt `bytMedlemsroll` också ta en medlem med läget `invited`. Då räcker det med en knapp i teamet.
3. **Avvikelse från förplanen:** där tas ett bolag bort direkt. Här ska det stängas först, och ett bolag med spelare kan bara stängas. Skälet står i avsnitt 1.
4. **Adressen `journal`** blir upptagen för nya bolag, som `nytt`. `adress.ts` räknar ut det ur `sidor.ts`. Finns ett bolag med den adressen i produktionen når chefen inte dess sida.
5. **Vem i journalen:** webben letar efter den maskerade adressen, högst tusen rader bakåt. En dörr i `grund/bolag` som slår upp adressen på kontots id tar bort gränsen: `lasInbjudnasAdresser(tx: Tx, bevis: Lasbevis, kontoIds: readonly string[]): Promise<ReadonlyMap<string, string>>`, med rätten `journal.lasa`.
6. **Krockar med ledet för 3b** väntas i `bolagskroppar.ts` och `bolagsskrivning.test.ts` (antagande, dess plan är inte läst). Våra rader läggs sist.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `karna` | Rutterna, kropparna, hindret, `bolagsskrivning.test.ts` och handprovet. **Skriver först av allt** `sidor.ts`, kropparna, koderna och `hinder.ts` | 570 |
| `knappar` | Knapparna, rutan *Ta bort*, *Inställningar* och klickprovet. **Skriver först** typerna i `borttagning.ts` | 530 |
| `journal` | Journalen, namnen efter borttagning och `bolagsgrans.test.ts`. **Skriver först** signaturerna i `journalen.ts` och `journal.tsx` | 350 |

Delarna läser varandras dörrar i avsnitt 3 och väntar inte på koden bakom dem. `prov/sidor.test.ts` är rött tills båda sidorna finns. Startprogrammet och skärmbilderna körs en gång, i hopsättningen.
