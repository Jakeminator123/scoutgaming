# F16: rörelsepaketet i fillagret

**Slutsats:** omkring 1 000 rader med prov (skattat), i två delar. Efter leveransen lägger ett kommando paketets spår i det privata lagret, ett per klipp, och dealerworkern kan läsa dem därifrån med samma svar som ur mappen. **Ingen databasfil:** nummer 073 lämnas tillbaka. Inget nytt yttre beroende och ingen rad i `granser.json`. Inget laddas upp till molnet i leveransen.

## 1. Innehåll

Allt ligger i `innehall/rorelser`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `paket/las.ts` | `lasPost`: prövningen av en rad i spåret bryts ut, så att paketet och lagret prövas av samma kod | 15 | 1 |
| `paket/kalla.ts` (ny, intern) | `Sparkalla`, som säger var rutorna kommer ifrån, och räkningen av klipp och hel giv, flyttad ur `spar.ts` | 30, plus flyttat | 1 |
| `paket/spar.ts` | `lasSpar` är kvar med samma signatur och läser mappen genom `kalla.ts` | 15 | 1 |
| `paket/klippfil.ts` (ny, intern) | Spårfilens format: skriver och prövar ett klipps JSON | 80 | 1 |
| `paket/lagret.ts` (ny, dörr) | Filernas fasta id:n och poster, och `lasSparUrLagret` | 90 | 1 |
| `package.json`, låsfilen | Dörren `./paket/lagret` och utvecklingsberoendet `@scout/prov-databas` | 5 | 1 |
| `lagg-i-lagret.ts` (ny) | Kommandot | 200 | 2 |
| `LAS-MIG.md` | Den nya regeln, formatet, kommandot och ett steg i «Så tas ett nytt paket in» | 50 | 2 |
| Prov | Avsnitt 4 | 480 | 1 och 2 |

**Avgöranden**

1. **Kopplingen är registret, med ett id som räknas ut.** Spårets id är ett uuid (version 8) ur paketets avtryck, underlagets avtryck (båda ur `KVITTO`), filmens avtryck och formatets nummer. `lasFil(db, id)` ger sökväg, avtryck och storlek. Ingen gammal rad skrivs om: rörelsens rad pekar som förut på listan, och kedjan i schemat säger vilka filmer den består av. En sökväg utan registret räcker inte, för den bär avtrycket av innehållet. En ny lista med de avtrycken i Git hade krävt paketet vid varje ändring.
2. **Ett nytt paket ger nya id:n,** också för en film som är oförändrad. Klipp ur två paket blandas aldrig, och det gamla paketets spår ligger kvar.
3. **Spårfilen är JSON** (`application/json`) med en rad per ruta: bildens nummer, rutan och om kortet syns. Överst står formatets nummer, filmens avtryck, höftens punkt och numret på bilden vid skon. Bara formatets fält följer med. Bildnumren behövs för att pröva skarvarna likadant som i dag. De står bara i den privata filen, aldrig i läsningens svar eller i ett fel. Talen blir exakt desamma, också minus noll (`JSON.rawJSON`). Ändras formatet höjs numret, och då blir id:na nya.
4. **Samma gränser:** filens storlek prövas mot `SPARGRANSER.uppackat` innan den läses, och varje rad mot `SPARGRANSER.rad`. Rutornas antal ska vara listans, och avtrycket det som efterfrågades.
5. **Raden före filen.** För varje fil: `registreraFil` i en egen kort transaktion, sedan `provaMetadata`. 200: den fanns. 404: spara. 409: en halv fil efter ett avbrott på vår egen sökväg tas bort och sparas om, som startinnehållet gör. Annat: stopp. Varje fil i lagret har alltså en rad, och en bruten körning körs om med samma kommando. En fil som är begärd bort kommer inte tillbaka: kommandot stannar och säger det.
6. **Ett publikt lager nekas före första byten ur paketet.** Kommandot tar en klient och skapar själv det privata lagret. Det sparar, läser och tar bort en påhittad fil på två byte först. Går det inte är ingen rad skriven och inget ur paketet skickat.
7. **Originalen ligger bakom `--original`.** Ingen leverans läser dem än, och de är omkring 2 GB. De byggs ändå nu, för de går samma väg. Bara filmerna tas med, strömmade, med filmens avtryck i sökvägen. Avtrycket räknas på filen innan raden skrivs, annars låser en trasig film sitt id för alltid. Manifestet, skarvbilderna och det packade spåret lämnas, eftersom de bär paketets id:n och filnamn.
8. **Lagret och databasen hör ihop.** `--filer` kräver en databas på den egna datorn, och `--vard` en som inte är där. Annars pekar molnets rader på filer i en lokal mapp. `--filer` i en arbetskopia nekas, den här eller en annan. Kommandot skriver inget i cachen på disken (`cacheByte: 1`).
9. **Utskriften** är antal nya och antal som fanns. Antalen är listans. Aldrig storlek, sökväg, id eller filnamn. Ett oväntat fel ger steget och en fast kod, som i `ta-in.ts`.

**Lämnas:** inkopplingen i dealerworkern (6.3-4 och 6.4-1), uppladdningen till molnet (ägarens ja), en läsare av originalen (den första leverans som behöver dem) och borttagning av ett gammalt pakets filer.

## 2. Det ägaren ser

Inget på webben. Det är ett förarbete. På den egna datorn, från repots rot, visar proven hela vägen med ett påhittat paket:

```
node prov/databas/kor.ts innehall/rorelser
```

Kommandot, lokalt och senare mot molnet. Studions adress läses ur `SCOUT_STUDIO_ADRESS` och molnets nyckel ur `SCOUT_PRIVAT_NYCKEL`:

```
node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --filer <mapp utanför Git> [--original]
node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --vard <värd> --databas <namn> [--original]
```

## 3. Dörrar

```ts
// @scout/innehall-rorelser/paket/lagret (ny). Bara servern. Rollerna studio och dealerworker
export type Sparlagring = { readonly db: Las; readonly lager: Pick<PrivatLager, 'medProvadFil'> };
/** Svarar som lasSpar. klipp är filmernas avtryck, och bara de läses. Felen bär aldrig en sökväg eller ett id. */
export function lasSparUrLagret(
  fran: Sparlagring, lista: Lista, kvitto: Kvitto, val: { klipp: readonly string[]; avbryt?: AbortSignal },
): Promise<Paketspar>;   // FilFel 'saknas' när raden eller filen saknas, Paketfel när innehållet har fel form

// @scout/innehall-rorelser/paket/spar (oförändrad)
export function lasSpar(mapp: string, lista: Lista, kvitto: Kvitto): Promise<Paketspar>;

// Internt: paket/lagret.ts till kommandot
export function sparfil(kvitto: Kvitto, film: string, innehall: Uint8Array): Fil;    // rorelser/<id>/<avtryck>.json, store blob, utan person
export function originalfil(film: string, bytes: number): Fil;                       // rorelser/<id>/<filmens avtryck>.mp4
// Internt: paket/kalla.ts
export type Klippruta = { readonly bild: number; readonly ruta: Ruta; readonly synlig: boolean };
export type Sparkalla = { readonly hoft: readonly number[]; readonly skon: number | null; klipp(film: string): readonly Klippruta[] };
export function sparkallaUr(paket: Paket): Sparkalla;
export function kravSammaPaket(paket: Paket, kvitto: Kvitto): void;
export function paketsparUr(kalla: Sparkalla, lista: Lista): Paketspar;
// Internt: paket/klippfil.ts
export const SPARFORMAT = 1;
export function skrivKlippfil(film: string, kalla: Sparkalla): Uint8Array;
export function lasKlippfil(innehall: Uint8Array, rad: Rad): Pick<Sparkalla, 'hoft' | 'skon'> & { readonly rutor: readonly Klippruta[] };
// Internt: lagg-i-lagret.ts. lista och kvitto är repots om inget annat sägs, och byts i proven
export function laggILagret(val: {
  mapp: string; pool: Databaspool; klient: BlobKlient; nyckel: string; original?: boolean; lista?: Lista; kvitto?: Kvitto;
}): Promise<{ readonly rader: readonly string[]; readonly kod: 0 | 2 }>;
```

Så anropar den som bakar, en rad i schemat i taget så att minnet räcker:

```ts
const spar = await lasSparUrLagret({ db, lager: privat }, LISTA, KVITTO, { klipp: rad.kedja.map(({ avtryck }) => avtryck), avbryt });
const [prov] = provenUr([rad], LISTA, spar);
```

## 4. Prov

Inga prov flyttas ur de gamla repona: 0 fall. Alla använder minipaketet, det lokala lagret i en tillfällig mapp och databasen i processen. Inget behöver ägarens paket eller nätet.

| Fil | Nya fall | Visar |
|---|---:|---|
| `prov/paketspar.test.ts` | 0 | Oförändrad och grön: flytten till `kalla.ts` ändrade inget svar |
| `prov/klippfil.test.ts` | 4 | Skriven och läst är varje film lika med mappens, också minus noll och dolda rutor. Format 1 ger exakt samma byte som förut. Fel nummer, film, rutantal eller tal, och en för lång rad, nekas. Varken paketets extra fält, ett filnamn eller ett id står i filen |
| `prov/lagret.test.ts` | 5 | Som `dealerworker` ger lagret samma `klipp` och `helGiv` som mappen för varje film, också dealerns kort som kapas vid skon, och samma nej. Ett annat kvitto, en rad utan fil, en borttagen fil och en ändrad fil nekas. Rollen `webb` nekas. Varken svar eller fel bär sökväg, id eller adress |
| `prov/lagg-i-lagret.test.ts` | 8 | Två körningar ger samma rader och filer. Avbrott före, mitt i och efter en sparad fil: varje fil har en rad, och nästa körning gör klart. Ett publikt lager och fel nyckel nekas utan rad och utan en byte ur paketet. Fel mapp nekas först. Originalen bara med flaggan, och en ändrad film nekas. Utskriften bär inget ur paketet. Flaggorna som inte hör ihop nekas |

Finns paketet på datorn körs `laggILagret` en gång mot ett tillfälligt lager och en provdatabas. Kvittot säger bara ja eller nej och tiden.

## 5. Beroenden och gränser

- **`granser.json` ändras inte.** `innehall` får läsa `grund`, och `grund/filer/index.ts` når redan aldrig webbläsaren, så inte heller `paket/lagret.ts`.
- **Delade filer:** `package-lock.json`, en rad under `innehall/rorelser`.
- **Följd av `@scout/prov-databas`:** mappens alla prov körs av databasjobben i stället för jobbet `kod`, som för `innehall/bord` och fem andra. Ingen ändring i CI.

**Till ledaren**

1. **Före uppladdningen till molnet:** studions rutt `api/fil/[id]` släpper ut varje privat fil av slaget `rorelser` till ett inloggat Scoutkonto, och paketets id:n går att räkna ut ur repot. En rad i `lasUtlamnad` (`ytor/studio/app/api/filregler.ts`), med `TILLATNA` ur `ytor/studio/filrutter.ts` och ett prov: `if (fil.slag === 'rorelser' && !TILLATNA.rorelser.typer.includes(fil.contentType)) throw new FilFel('saknas');`
2. **Uppladdningen, efter ägarens ja:** det andra kommandot i avsnitt 2, utan `--original`. Det behöver `SCOUT_STUDIO_ADRESS` och `SCOUT_PRIVAT_NYCKEL`. Spåren tar omkring 0,1 GB (skattat ur listans rutor och minipaketets rutstorlek), originalen omkring 2 GB till.
3. **Ett nytt paket:** kör kommandot från PR:ens gren innan den nya listan går in. Annars svarar läsningen `saknas` tills det är gjort.
4. **Kommentaren i `tjanster/dealerworker/jobb/startinnehall/dockan.ts`** säger att inget spår lämnar datorn. Det stämmer inte längre.
5. `idUr` finns redan i `innehall/scener/rader.ts`, som `innehall/rorelser` inte får läsa. Den skrivs här en gång till (fem rader). Den hör hemma i `grund/filer`.

## 6. Delarna

| Del | Skriver i | Börjar med |
|---|---|---|
| 1 `lasningen` | `paket/`, `package.json`, låsfilen, `prov/klippfil.test.ts`, `prov/lagret.test.ts`, `prov/lagret-hjalp.ts` | Signaturerna i avsnitt 3, `package.json` med låsfilen, och hjälpfilen som öppnar minipaket, databas och lager |
| 2 `kommandot` | `lagg-i-lagret.ts`, `prov/lagg-i-lagret.test.ts`, `LAS-MIG.md` | Läser del 1:s signaturer och hjälpfil. Flaggorna, målet och utskriften väntar inte på dem |

En commit. Hela leveransen ryms under riktmärket, så inget flyttas.
