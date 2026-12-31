# 5.3 PR 4: ekonomin

**Slutsats:** bolaget får sin rapport och chefen sin översikt med *Väntar*, med samma tal ur samma dörr. Sidorna läser bara, så leveransen har ingen ny rutt. `/visning/chef` försvinner. Tre delar, omkring 1 230 rader med prov (skattat). `grund/`, `granser.json` och paketfilerna ändras inte. Belopp i pågående händer kan inte visas än: dörren saknas, se avsnitt 5.

## 1. Innehåll

Allt ligger i `ytor/webb/` om inget annat sägs.

| Fil | Vad | Del |
|---|---|---|
| `sidor.ts` | Rapporten förlorar `kommer`. `sok: ['dagar', 'valuta']` på `/chef`, `/chef/bolag/[bolag]` och rapporten. Raden `/visning/chef` stryks | rapport |
| `delar/veckan.ts` | `perioder`, och `veckan` ur samma räkning. Då visar listan, bolagets sida och rapporten samma tal | rapport |
| `delar/rapport.ts` | Ren kod: valet ur adressen, raderna per dag och spel, summan, perioden före | rapport |
| `delar/rapportlasning.ts` | Läser rapporten och namnen, för båda ytorna | rapport |
| `delar/{rapportvy,dagsstaplar,forandring,valutavaxel}.tsx` | Rapporten, staplarna i vanlig SVG, *upp/ner/lika*, och länkarna för dagar och valuta | rapport |
| `texter/rapport.ts` | Orden, för båda ytorna | rapport |
| `app/spelbolag/[bolag]/rapport/{page.tsx,rapporten.ts}` | Bolagets sida och dess läsning | rapport |
| `app/chef/bolag/bolaget.ts`, `[bolag]/{page,resultat}.tsx` | Samma rapport hos chefen, plus *Varav Scouts spelare* | rapport |
| `app/chef/page.tsx`, `oversikten.ts`, `texter/chef/oversikt.ts` | Fyra tal med förändring, aktiva spelare, Scouts del, och bolagen med störst insats först | oversikt |
| `app/chef/vantar.ts` | *Väntar*: det chefen kan behöva göra något åt | oversikt |
| `app/visning/chef/`, `texter/visning/chef.ts` | **Tas bort**, med två prov som bara läser den. Hänvisningarna i `texter/visning/start.ts`, `app/visning/studio/layout.tsx` (länken går till `/chef`) och tre prov ändras | oversikt |
| `prov/hand/rapporten.test.ts`, `prov/klick/startat/sidan/rapporten.ts` | Spelade händer mot planboken, och stegen i Chrome | avstamning |

**Så fungerar det**

| Läge | Skärmen |
|---|---|
| Period | 7 eller 30 hela UTC-dygn till och med i dag. *Dygnet byter klockan 01, på sommaren 02.* Dagar utan rundor syns som tomma |
| Förändring | Lika lång tid före, till samma klockslag. Pil, ord och förra talet. Utan rundor före visas ingen förändring |
| Flera valutor | En i taget, med växel. Förval: störst insats, och utan rundor bolagets valuta. En okänd valuta eller period i adressen ger förvalet. Två valutor läggs aldrig ihop |
| Inga rundor | 0 och *Inga rundor under perioden*, eftersom läsningen lyckades |
| Något gick inte att läsa | *Kunde inte läsas* i just den rutan, aldrig 0. Resten står kvar |
| Borttaget spel eller bolag | Pengarna står kvar, som *Borttaget spel* eller *Borttaget bolag* utan länk |
| Pågående hand | Räknas inte. Sidan säger *En hand räknas när den är avgjord* |
| *Väntar* | Pausade spel och vem som pausade, spel som inte är öppnade, och aktiva bolag utan spel eller scen. Varje rad leder till bolagets sida. *Inget väntar* sägs bara när allt lästs |
| Annat, okänt eller avstängt bolag | *Du har inte tillgång*, exakt samma svar |

- Summorna görs på servern i `perValuta`, av planbokens rader. Webbläsaren räknar inget. Aktiva spelare totalt kommer ur `aktivaSpelare`, aldrig som en summa av bolagen: en spelare kan ha spelat hos två.
- Pengarna läses med `lasKalla`, efter att sidans egen transaktion är stängd. Sidan prövar bolaget först, och beviset hämtas igen i den nya transaktionen.
- Scouts del läses inte till bolagets sida alls. *Allt spel är med demokrediter* står överst på båda.
- Listor i stället för breda tabeller, så att 320 punkter med dubbel text ryms.

**Lämnas till senare:** belopp i pågående händer och aktiva spelare i bolagets egen rapport (dörrarna i avsnitt 5), konton (PR 5), öppna och pausa från *Väntar* (PR 6; till dess säger raden under rubriken bara vad som står i listan, inte att det finns något att göra), raden om att spelet fungerar (PR 7), längre perioder och export. **Går det mot 1 500 rader** flyttas `dagsstaplar.tsx` till PR 7. Talen per dag blir då en lista.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel` från repots rot. Öppna adressen som skrivs ut.

1. Skapa ett spelarkonto på `/logga-in/registrera?bolag=provbolaget` och spela en hand på `/provbolaget/blackjack/kvallsbordet`. Logga ut.
2. Logga in med `bolag-prov@provbolaget.test`, välj Provbolaget och *Rapport*: en runda på *Kvällsbordet* med handens insats, utbetalning och resultat. Vann spelaren är bolagets resultat minus. Byt till 30 dagar. Logga ut.
3. Logga in med `scout-prov` och välj *Chef*: samma tal i översikten, och bolagen under *Väntar*. Tryck på Provbolaget: samma rapport, med Scouts del.
4. Skriv `/spelbolag/bolag-a/rapport` som Provbolaget: *Du har inte tillgång*.

## 3. Dörrar

Nya, alla inne i webben. Bara `lasVeckan` i `bolaget.ts` försvinner.

```ts
// delar/veckan.ts
export type Dagar = 7 | 30;
export function perioder(nu: Date, dagar: Dagar): { nu: Period; fore: Period };   // hela UTC-dygn. fore är båda gränserna minus dagar
export function veckan(nu: Date): Period;                                         // perioder(nu, 7).nu

// delar/rapport.ts, ren kod
export type Rapportval = { dagar: Dagar; valuta: string | null };
export function lasVal(sok: URLSearchParams): Rapportval;
export function valjValuta(rader: readonly Ekonomirad[], onskad: string | null, hemvaluta: string): { valuta: string; valutor: readonly string[] };
export type Rapport = {
  dagar: Dagar; valuta: string; valutor: readonly string[]; summa: Ekonomirad; fore: Ekonomirad | null; scout: Scoutdel | null;   // scout: bara chefen
  perDag: readonly { dag: string; rundor: number; insats: Oren; netto: Oren }[];
  spelen: readonly (Ekonomirad & { spelId: string; namn: string })[];                                                             // störst insats först
};
export function byggRapport(p: {
  rader: readonly Bolagsrad[]; fore: readonly Bolagsrad[]; namn: ReadonlyMap<string, string>;
  val: Rapportval; hemvaluta: string; nu: Date; medScout: boolean;
}): Rapport;

// delar/rapportlasning.ts och delar/*.tsx
export function lasRapport(tx: Tx, bevis: Lasbevis, i: { val: Rapportval; hemvaluta: string; nu: Date; medScout: boolean }): Promise<Rapport>;
export function Rapportvy(p: { rapport: Rapport | null; vag: string }): ReactElement;                            // null: Kunde inte läsas
export function Forandring(p: { nu: number; fore: number | null; valuta: string | null }): ReactElement | null;  // valuta null: ett antal
export function Valvaxel(p: { vag: string; dagar: Dagar; valuta: string; valutor: readonly string[] }): ReactElement;

// app/spelbolag/[bolag]/rapport/rapporten.ts och app/chef/bolag/bolaget.ts
export function lasEgenRapport(tx: Tx, aktor: BolagsAktor, slug: string, i: { val: Rapportval; nu: Date }): Promise<Rapport>;
export function lasBolagetsRapport(tx: Tx, aktor: ScoutAktor, bolag: Bolag, i: { val: Rapportval; nu: Date }): Promise<Rapport>;

// app/chef/oversikten.ts och app/chef/vantar.ts
export type Oversikt = Omit<Rapport, 'perDag' | 'spelen' | 'scout'> & {
  scout: Scoutdel; aktiva: number; aktivaFore: number | null;
  bolagen: readonly (Ekonomirad & { bolagId: string; aktiva: number; namn: string | null; slug: string | null })[];              // null: borttaget
};
export function lasOversikten(tx: Tx, aktor: ScoutAktor, i: { val: Rapportval; nu: Date }): Promise<Oversikt>;
export type Vantarad = { nyckel: string; slag: 'pausat' | 'inte_oppnat' | 'utan_spel' | 'utan_scen'; namn: string; rad: string; slug: string };
export function lasVantar(tx: Tx, aktor: ScoutAktor): Promise<readonly Vantarad[]>;
```

## 4. Prov

| Prov | Ur | Fall | Prövar |
|---|---|---:|---|
| `prov/hand/rapporten.test.ts` | nytt | 3 | **Spelade händer genom kanalen och spelservern, lästa som rollen `webb`.** Se nedan |
| `prov/klick/startat/sidan/bolagsgrans.test.ts` | finns | 3 | **S** Rapporten: A mot B, okänt och avstängt bolag ger samma svar, och Scoutkonto, spelare och utloggad når den inte. **S** `/chef` nekar bolagets konto och en utvecklare. **S** Utan läsrätt på `play.settlements` blir rapporten och talen null, och *Väntar* står kvar |
| `delar/prov/rapport.test.ts` | `partner-workspace-visual`, 3 av 16 (rad 137, 164, 191) | 6 | Tomma dagar, 7 och 30 dagar, förändring bara mot en period med rundor, förvald och okänd valuta, borttaget spel, och ett oläsbart tal som stoppar summan |
| `app/chef/prov/vantar.test.ts` | `admin-ny-sidor`, 3 av 17 (rad 23, 40, 62) | 3 | Vad som väntar, *Inget väntar* bara när allt lästs, och aldrig en nolla för ett oläst värde |
| `app/chef/prov/oversikten.test.ts` | nytt | 2 | Störst insats först, borttaget bolag, och två valutor var för sig |
| `spelaren.test.ts`, med stegen i `rapporten.ts` | nytt | 1 | I Chrome, under tio sekunder: händerna som filen redan spelat syns i Provbolagets rapport och i chefens översikt, med samma tal som `play.settlements`. 390 och 1280 punkter |
| `veckan`, `meny`, `tillbaka`, `sprak`, `visning`, `start.test.ts` | finns | 0 | Ändrade rader: hela dygn, Rapport är öppen, `/visning/chef` är borta, och `/chef` har inga streck |

**`rapporten.test.ts`** har en vunnen, en förlorad och en lika hand hos Bolag A (SEK) och en hand hos Bolag B (EUR):

1. **S** Insats, utbetalning, resultat, rundor och aktiva spelare per bolag och valuta är lika med `play.settlements` och med spelarnas rader i `play.ledger`. Förväntade tal står också utskrivna i provet.
2. **S** Bolagets rapport, chefens rapport för bolaget och översiktens rad ger samma tal. A:s rapport har inget av B.
3. **S** En hand som pågår ändrar inget tal. När den är avgjord är den med, en gång.

S ska ses falla en gång. `start.test.ts` körs inte lokalt utan i CI. Kontomatrisen där prövar rapporten mot sju konton av sig själv.

## 5. Beroenden och gränser

Inga nya. Webben läser redan `grund/planbok`, `grund/publicering` och `grund/bolag`. `npm run granser` avgör.

**Till ledaren**

- **Två dörrar saknas i `grund/planbok/rapport`.** Den första kräver också läsrätt för `webb` på `play.wallet_reservations` (en ny databasfil och `matris.ts`) och en väg till bordets bolag, som `granser.json` i dag inte ger planboken.

```ts
/** Insatser i rundor som inte är avgjorda, per spelets bolag och valuta. Räknas aldrig in i en Ekonomirad. rapport.lasa ger bolagets, rapport.lasa_alla allas. */
export type Vantanderad = { bolagId: string; valuta: Valuta; reserverat: Oren };
export async function vantandeInsatser(tx: Tx, bevis: Lasbevis): Promise<Vantanderad[]>;
/** Tar också ett bevis för ett bolag (rapport.lasa), och räknar då bara bolagets spel. */
export async function aktivaSpelare(tx: Tx, bevis: Lasbevis, i: { period: Period }): Promise<{ valuta: Valuta; aktiva: number }[]>;
```

- **Avvikelser från förplanen:** förändringen visas som förra periodens tal med pil och ord, inte i procent, och Scouts del som belopp, inte andel. Då räknar webben inget eget. Veckan i chefens lista går över till hela dygn.
- **Delade filer, varje ändrad rad i kvittot:** `sidor.ts`, `delar/prov/meny.test.ts`, `prov/sprak.test.ts`, `tillbaka.test.ts`, `visning.test.ts`, `spelaren.test.ts`, `start.test.ts`, `bolagsgrans.test.ts` och tre `LAS-MIG.md`. PR 3a rör några av dem samtidigt.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `rapport` | Rapporten i båda ytorna. **Skriver först av allt** `sidor.ts`, `texter/rapport.ts` och typerna och signaturerna i `delar/` | 520 |
| `oversikt` | Översikten, *Väntar* och borttagningen av `/visning/chef` | 330 |
| `avstamning` | Handprovet, bolagsgränsen och klickprovet | 380 |

De andra två läser dörrarna i avsnitt 3 och väntar inte på koden bakom dem. `prov/sidor.test.ts` är rött tills sidorna finns och `/visning/chef` är borta. Startprogrammet och skärmbilderna körs en gång, i hopsättningen.
