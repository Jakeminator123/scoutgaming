# 5.3 PR 7: driften och kortleken

**Slutsats:** chefens översikt får en rad som säger om spelet svarar. Varje utlagt spel får *Kontrollera kortleken*, hos chefen och hos bolaget. Leveransen läser bara: ingen ny rutt, ingen ny databasfil och inget nytt beroende. Tre delar, omkring 850 rader med prov (skattat). Förplanens 350 räknade inte med bolagets sida och gränsproven.

## 1. Innehåll

Allt ligger i `ytor/webb/` om inget annat sägs.

| Fil | Vad | Del |
|---|---|---|
| `ingress.ts`, `proxy.ts` | Kopplingen till spelservern flyttas ordagrant ur `proxy.ts`, så att sidorna läser samma. Proxyns svar ändras inte | lasningen |
| `delar/spelservern.ts` | De två anropen från servern: hälsan och kortlekarna. Tidsgräns, och bara den egna ytans kaka | lasningen |
| `delar/kortleken.ts` | Spelet och bordet ur databasen, `sko` ur adressen, och raderna som vyn ritar | lasningen |
| `texter/kortleken.ts` | Orden, lika för chefen och bolaget utom vem man hör av sig till | lasningen |
| `delar/kortleksvy.tsx` | Listan och svaret för den valda kortleken. Ritar bara | sidorna |
| `app/chef/bolag/[bolag]/spel/[spel]/kortleken/{page,not-found}.tsx` | Chefens sida | sidorna |
| `app/spelbolag/[bolag]/spel/[spel]/kortleken/{page.tsx,kortlekssidan.ts}` | Bolagets sida, genom `medBolag('skobevis.lasa', …)` | sidorna |
| `sidor.ts` | Två rader sist, båda med `sok: ['sko']` | sidorna |
| `app/chef/page.tsx`, `texter/chef/oversikt.ts` | Driftraden överst | sidorna |
| `app/chef/bolag/[bolag]/spel.tsx`, `app/spelbolag/bolagsspel.tsx`, `app/spelbolag/[bolag]/page.tsx` | Länken vid varje utlagt spel, också för bolagets läsare | sidorna |
| `prov/klick/startprogram/matris.ts` | En rad: en sida under `/spel/[spel]` väntas ge 404 i matrisen, där bolaget saknar spel | sidorna |
| `prov/klick/startat/sidan/{kortleken,start.test,bolagsgrans.test}.ts`, och `LAS-MIG.md` i `ytor/webb` och `prov/klick` | Proven och dokumenten | proven |

**Så fungerar det**

| Läge | Skärmen |
|---|---|
| Hälsan säger `klar: true` | *Spelet svarar. Kontrollerat 14.20* |
| `klar: false`, fel status, inget svar inom 1,5 sekunder, eller ingen koppling | *Spelet svarar inte. Kontrollerat 14.20* |
| Listan | Bordets senaste 50 kortlekar, nyast först: när den öppnades, när den tog slut och dess kontrollkod |
| En öppen kortlek | *Kortleken används just nu. Den går att kontrollera när den är slut.* Ingen knapp |
| En stängd | *Kontrollera* är en vanlig länk, `?sko=<id>`. Svaret är ett av förplanens: stämmer, inte komplett eller stämmer inte. Stämmer den inte hör chefen av sig till utvecklaren, och bolaget till Scout |
| Stämmer | Också *Hämta underlaget*, filen som går att räkna efter, och *Ett tekniskt bevis, inte en certifiering.* Gick rundorna inte att binda till kortleken säger en rad det |
| Inga kortlekar än | *Ingen har spelat än* |
| Äldre spelserver (421), 503, trasigt svar eller över 5 sekunder | *Kortlekarna går inte att läsa just nu. Försök igen om en stund.* Inget löfte om spelet: det kan vara nere. Sidan svarar 200 och konsolen är tom |
| Okänt spel, ett annat bolags spel, eller en kortlek från ett annat bord | 404, samma svar |

- **Anropet görs på servern, i `rita`,** när sidans transaktion är stängd. Från webbläsaren hade varje nej blivit ett fel i konsolen.
- **Gränsen prövas två gånger:** webben prövar bolaget i adressen och att spelet är dess eget, och spelservern prövar samma kaka mot bordets rad. Bolagets sida frågar bara `bolagsbevis`, chefens bara `skobevis`.
- **Hemligheten** följer bara med till adressen i kopplingen, och en omdirigering är ett fel. Loggen får en fast kod, aldrig ett huvud eller ett svar.
- **404 räknas som *saknas* bara med koden `saknas`.** Ett 404 från värden framför spelservern betyder att den inte svarar.
- **En kortlek i taget.** Spelserverns kö rymmer nio läsningar, så sidan frågar aldrig efter alla.
- **Filen** hämtas genom den signerade vägen som redan finns, `/api/shared-room/<bord>/…?sko=<id>`. Spelservern prövar rätten igen.

**Avvikelser från förplanen**

- Sidan ligger under spelet och inte i `app/chef/spelintegritet/`: den nås från spelet, och då står bolaget i adressen också hos chefen.
- Raden säger *Spelet svarar*, inte *Allt fungerar*: bara spelservern frågas.

**Lämnas till senare**

- Realtidskanalens hälsa i driftraden.
- **Kontrollen slutar svara efter omkring 430 till 760 rundor för alla bord tillsammans.** Kedjan är gemensam för alla bord, och spelservern läser bara de första 10 000 raderna. En runda ger omkring 13 rader med en spelare och 23 med sju (mätt). När kedjan är längre blir varje riktig kortlek *inte komplett*, hos alla bolag och också de äldre, och *Hämta underlaget* försvinner. Ingen kortlek visas felaktigt som *stämmer*, och spel och saldo påverkas inte.
  - Villkoret i planen för `7-kontrakt`, att läsningen i `grund/spelbord` ska vara lättad före den här leveransen, är alltså **inte uppfyllt**. Rättningen rör `grund/spelbord` och `spel/blackjack` och blir en egen leverans direkt efter.
  - Den ska läsa den valda kortlekens del av kedjan, med ett prov där en äldre kortlek stämmer fast kedjan har fler än 10 000 rader. En lättare läsning av bara listan räcker inte.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4870` från repots rot. Öppna `http://localhost:4870`.

1. Skapa en spelare på `/logga-in/registrera?bolag=provbolaget` och spela en hand på `/provbolaget/blackjack/kvallsbordet`.
2. Logga in med `scout-prov` och öppna `/chef`: driftraden står överst.
3. Välj *Bolag*, Provbolaget och *Kontrollera kortleken* vid Kvällsbordet. Kortleken från handen används just nu.
4. Logga in med `bolag-prov@provbolaget.test`: samma lista från *Era spel*. Byt `provbolaget` i adressen mot `bolag-a`: *Du har inte tillgång*, samma sida som för ett bolag som inte finns.

**En stängd kortlek kommer inte efter en hand.** Den byts när 312 kort är delade och nästa runda börjar. Låt `node prov/klick/medspelaren.ts http://localhost:4870/provbolaget/blackjack/kvallsbordet` gå. Medspelaren stannar av sig själv efter tio minuter, när bordets anslutning förnyas: starta den då igen, så fortsätter samma kortlek. Med en medspelare tar det omkring 20 minuter (skattat), och fler i var sitt fönster går fortare. Sedan går *Kontrollera* och *Hämta underlaget* att trycka på.

## 3. Dörrar

Inga paket får nya dörrar. Inne i webben:

```ts
// ingress.ts. null: inte kopplad, eller fel kopplad
export function lasKoppling(): Ingress | null;

// delar/spelservern.ts. Kastar aldrig. delar är bara för prov
export type Anropsdelar = { hamta: typeof fetch; koppling: () => Ingress | null; ms: number };
export type Kortlekssvar = { slag: 'last'; svar: Skobevissvar } | { slag: 'saknas' } | { slag: 'olast' };
export function spelservernSvarar(delar?: Partial<Anropsdelar>): Promise<boolean>;
export function hamtaKortlekar(
  i: { yta: 'scout' | 'operator'; huvuden: Headers; bordId: string; skoId: string | null },
  delar?: Partial<Anropsdelar>,
): Promise<Kortlekssvar>;

// delar/kortleken.ts
export type Spelbordet = { spel: { namn: string; adress: string }; bordId: string | null };
/** null: bolaget har inget sådant spel. Anroparen har prövat bolaget i samma transaktion. */
export function lasSpelbordet(tx: Tx, aktor: BolagsAktor | ScoutAktor, bolagId: string, adress: string): Promise<Spelbordet | null>;
export function valdSko(sok: URLSearchParams): string | null;
export function underlagsvag(yta: 'scout' | 'operator', bordId: string, skoId: string): string;
export type Kortleksrad = { id: string; oppnad: string; stangd: string | null; kod: string; kontrollera: boolean };
export function kortleksrader(svar: Skobevissvar): readonly Kortleksrad[];
export function svarsord(yta: Kortleksyta, status: Skoredovisning['status']): string;

// app/spelbolag/[bolag]/spel/[spel]/kortleken/kortlekssidan.ts
export function lasKortlekssidan(p: Bolagslage): Promise<(Spelbordet & { bolag: Bolag; harFlera: boolean }) | null>;
```

Sidorna: `/chef/bolag/[bolag]/spel/[spel]/kortleken` med `{ yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' }`, och `/spelbolag/[bolag]/spel/[spel]/kortleken` med `{ yta: 'operator' }`.

## 4. Prov

Ur det gamla `admin-ny-sidor.test.mjs` skrivs ett fall om, rad 150: en öppen sko visar inget bevis, och ett svar om en annan sko visas inte. Resten är nytt.

| Fil | Fall |
|---|---|
| `delar/prov/spelservern.test.ts` | Exakt adress per yta, bara ytans kaka och signaturen. Ingen koppling ger inget anrop. 421, 503, 404 med och utan kod, trasig text, en annan sko än den valda och ett svar som aldrig kommer. Hälsan i varje läge. Loggen har varken kaka eller hemlighet |
| `delar/prov/kortleken.test.ts` | De fyra svaren. Bolaget hänvisas till Scout, aldrig till utvecklaren. Raden när inget går att läsa lovar inget om spelet. En öppen kortlek har varken *Kontrollera* eller fil. Trasigt `sko` är ingen vald |
| `prov/proxy.test.ts` | Listan över det som proxyn läser får `ingress.ts`. Resten är oförändrat och grönt efter flytten |
| `app/spelbolag/prov/spelen.test.ts`, `app/chef/bolag/prov/chef-bolag.test.ts` | Länken finns för läsaren och i ett stängt bolag, men inte för ett spel som aldrig har lagts ut |
| `bolagsgrans.test.ts` (databas, ett fall) | Administratör och läsare når det egna bordet. Ett annat bolag och ett okänt ger samma nej. Ett annat bolags spel under den egna adressen ger samma `null` som ett okänt, också hos chefen. Scout, spelare och utloggad kommer aldrig till läsningen |
| `start.test.ts` (ett fall, under tio sekunder) | Driftraden, chefens lista med en öppen och en stängd kortlek, *Kontrollera*, samma lista hos bolaget, 403 för ett annat bolag, 390 och 1280 punkter, och tom konsol |

- Klickfallet lägger in två skor direkt i provets databas, den stängda med ett trasigt bevis. Svaret ska bli *Kortleken stämmer inte*, från den riktiga spelservern. Att ett riktigt bevis håller prövas redan i `spel/blackjack` och `tjanster/spelserver`. Det ligger före `provaKontrollen`, som tar bort Nattbordet.
- Ingen skrivande rutt tillkommer, så dubbla tryck och en läsare som skriver har inget nytt att pröva.

## 5. Beroenden och gränser

Inget ändras i `granser.json`, `package.json` eller låsfilen: webben har redan `grund-ingress`, `grund-spelbord` och `spel-blackjack`.

**Till ledaren**

1. **Hela klickprovet i CI är redan gjort.** Stegen i förplanens avsnitt 1 prövas av fallen i `start.test.ts`, `handen.ts` och `prov/hand/rapporten.test.ts`, i jobben `klick-sidan-1` till `4` och databasjobben. `ci.yml` behöver ingen ändring.
2. **Ordning i molnet:** läsrätten från 7-kontrakt och spelservern rullas ut efter ägarens ord. Till dess säger sidan *Kortlekarna går inte att läsa just nu*.
3. **Kedjans tak** i *Lämnas till senare* ska rättas innan sidan visas för ett bolag som spelar på riktigt.
4. **Delade filer:** `sidor.ts` (två rader sist) och `matris.ts` (en rad).

## 6. Delar

| Del | Skriver i | Rader (skattat) |
|---|---|---:|
| `lasningen` | `ingress.ts`, `proxy.ts`, `delar/{spelservern,kortleken}.ts` med prov, `texter/kortleken.ts` | 380 |
| `sidorna` | Vyn, de två sidorna, länkarna med prov, driftraden, `sidor.ts`, `matris.ts` | 290 |
| `proven` | Klickfallet, gränsfallet och de två `LAS-MIG.md` | 180 |

`lasningen` skriver signaturerna i avsnitt 3 och texterna först av allt. De andra två läser dem. `proven` skriver gränsfallet och stegen mot signaturerna, och kör klickfallet när `sidorna` är klar.
