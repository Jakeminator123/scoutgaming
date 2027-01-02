# 6.2-5, dörrarna: valen följer paketet

**Slutsats:** När rörelserna görs om får studion veta vilka val som har tappat sitt klipp, och kan flytta dem till de nya klippen på en gång. Ingen skärm, ingen databasfil, inget nytt beroende. Skattning: 1 000 rader med prov, mest prov.

## 1. Innehåll

| Fil | Vad |
|---|---|
| `innehall/rorelsescheman/format.ts` | `Vilandeval`, `Flyttforslag`, `Overflytt`, `Overflyttsvar` |
| `innehall/rorelsescheman/lagring.ts` | `lasVilande` och `flyttaOverValen`. Dagens lista blir ett argument, `Paketlista`, med paketets som förval. Samma film under ett nytt id: valet följer med, och ett raderat kommer inte tillbaka |
| `ytor/studio/klippvalsrutter.ts`, `app/api/klippval/indata.ts`, `route.ts` | Slaget `flytta-over` i `PUT /studio/api/klippval`, med samma skydd. Kroppen rymmer fyra hela listor, för begäran går inte att dela upp |
| `innehall/rorelsescheman/LAS-MIG.md` | Dörrarna och reglerna |
| Proven, avsnitt 3 | |

**Regler**

- **Räknas när det läses.** Inget val skrivs av att ett paket läggs in. Ett val *passar inte längre* när dagens lista saknar dess film. Kommer filmen tillbaka gäller valet igen, utan en knapp, också när det har flyttats under tiden. Undantaget är ett klipp som var bortvalt: det börjar aldrig spelas av sig självt, utan blir ett förslag.
- **Förslaget** är ett klipp ur listan på samma kort, som inte stod i den version av listan där det gamla klippet stod sist. Utan jämförelsen hade ett val kunnat hamna på ett klipp som har legat på kortet hela tiden. Ett med samma plats i listan (förval mot förval) går först. Annars duger ett annat, men en variant eller ett bortval tar aldrig kortets enda förval.
- **Flytten:** det gamla blir variant och vilande, sedan skrivs det nya. Har det nya redan ett eget val står det kvar, och det gamla vilar bara. Flera gamla på ett kort: förval före variant före bortvalt, och det senaste före det äldre.
- **Samma film, nytt id, samma kort:** valet visas och låses på det nya klippet direkt. Raden skrivs på det nya id:t vid nästa ändring.
- **Raderat eller tillbakadraget:** filmen kommer inte tillbaka under ett nytt id, på något kort.
- **Ett val som vilar fast klippet finns kvar** (6.6-2) kommer ut ur samma läsning, utan förslag.

## 2. Dörrar

```ts
// @scout/innehall-rorelsescheman/format
type Flyttforslag = { till: Visatforval; lage: 'nytt' | 'vacks' | 'valt' };
type Vilandeval = { rad: Valrad; uppgift: Klippuppgift; orsak: 'utbytt' | 'vilar'; nu: readonly Kartklipp[]; forslag: Flyttforslag | null };
type Overflytt = { klipp: Klippref; revision: number; till: Visatforval };
type Overflyttsvar = { utfall: 'sparat' | 'oforandrat'; andrade: readonly Andrad<Valrad>[]; nya: readonly Klippref[] };

// @scout/innehall-rorelsescheman/lagring. Sista argumentet är dagens lista, och bara proven ger ett annat
paketlistan(rader: readonly Schemarad[]): Paketlista;
lasVilande(db: Las, val: { dealerId; lista: { id; version } }, paket?: Paketlista): Promise<readonly Vilandeval[]>;
flyttaOverValen(tx: Tx, val: { dealerId; lista; forslag: readonly Overflytt[] }, paket?: Paketlista): Promise<Overflyttsvar>;
HOGST_FORSLAG: number; // fyra hela listor, taket i rutten

// PUT /studio/api/klippval
type Overflyttsbegaran = { slag: 'flytta-over'; dealerId: string; forslag: readonly Overflytt[] };
```

`nya` är klippen som dealern aldrig har haft ett val på, så att skärmen kan säga att de är nya. Databasen har ingen kolumn för det.

## 3. Prov

| Prov | Fall |
|---|---|
| `rorelsescheman/prov/vilande.test.ts` (ny, PGlite) | En påhittad lista i tre utgåvor: samma film behåller valet, en ny gör det vilande, utgåva tre väcker rätt val med och utan flytt, och kortet går att lägga ut utan ett tryck till. Listans val byts samtidigt som filmen. Direktiven och det låsta schemat är orörda. Raderat kommer inte tillbaka under ett nytt id. Samma film under ett nytt id följer med. Bara ett nytt klipp på samma kort föreslås. Eget val på det nya vinner. En gammal begäran nekas, samma två gånger ändrar en gång |
| `rorelsescheman/prov/flytta-over-samtidigt.test.ts` (ny, PostgreSQL) | Två anslutningar: flytten mot ett val på samma kort, mot *Lägg ut* och mot sig själv |
| `prov/klick/startat/studion/klippvalen.test.ts` | Rutten: utloggad, bolag, chef utan vyn, en annan dealer, ett fält för mycket, ett gammalt förslag, så många förslag som får plats och ett för mycket, och flytten hela vägen |

## 4. Beroenden och `granser.json`

Inga ändringar.

## 5. Lämnas

| Vad | Var |
|---|---|
| Listan *Passar inte längre*, knappen, orden och *Radera* på raden | 6.2-5 |
| *Ångra* efter *Flytta över valen*: `aterstallKlippval` tar två rader och väcker inget | Inte planerat |
| Att sätta ett val vilande | 6.6-2 |
| En kolumn för granskad rörelse | Byggs inte |
