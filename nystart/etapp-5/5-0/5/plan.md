# 5.0 PR 5: registreringen

**Slutsats:** en besökare trycker *Skapa konto* i en lobby, fyller i tre fält, är inloggad direkt och kommer tillbaka till samma lobby. Tre delar, omkring 750 rader med prov (skattat). Inget nytt beroende, och `grund/` ändras inte: alla dörrar finns.

## 1. Innehåll

| Fil i `ytor/webb/` | Vad |
|---|---|
| `sidor.ts` | En ny rad, sist: `/logga-in/registrera`, `sok: ['bolag', 'till']`, `oppen` |
| `app/logga-in/registrera/page.tsx` | Sidan: formuläret, eller ett lugnt besked |
| `app/logga-in/registrera/formular.tsx`, `skicka.ts` | Fälten, och händelsen bakom knappen utan React |
| `app/logga-in/registrera/vag.ts` | Ren. Bildar länken till sidan ur lobbyns egen adress |
| `app/logga-in/registrera/bolaget.ts` | Server. Slår upp bolaget. Sidan och rutten delar den |
| `app/api/konto/registrera/{route,rutt}.ts` | Rutten och dess rad |
| `texter/spelare/registrera.ts` | Sidans ord på två språk |
| `texter/fel/konto.ts` | `registreringsfel`, sist i filen |
| `delar/spelarhuvud.tsx`, `texter/spelare/huvud.ts` | *Skapa konto* bredvid *Logga in* för den som är utloggad. Lobbyn har bara *Logga in* i dag |
| `app/logga-in/page.tsx`, `texter/spelare/logga-in.ts` | *Skapa konto* under formuläret, bara när återvägen är en lobby |
| `LAS-MIG.md` i webben och i `prov/klick` | Några rader |

**Regler för byggarna**

- **Bolaget tas ur adressen, aldrig ur ett fält.** `/<bolag>` ger det bolaget. `/lobby` ger Scout, också när ett bolag är valt där (målbilden: den som registrerar sig på den gemensamma adressen är Scouts spelare och får spela hos alla). Länken bildas därför ur lobbyns `tillbaka`, inte ur `bolag`: den egenskapen saknas när lobbyn visar ett fel, och då hade kontot hamnat hos Scout.
- **Sidan säger alltid var kontot gäller:** *hos Provbolaget* eller *hos alla spelbolag*. Bolaget går inte att byta efteråt.
- **Ett okänt, pausat, borttaget eller felskrivet bolag** ger samma tydliga nej: *Det går inte att skapa konto här*, utan formulär och utan bolagets namn. Det blir aldrig tyst ett konto hos Scout, för kontots bolag och valuta är fasta. Rutten svarar 404 `saknas` med bara en kod. Bara en `bolag` som saknas betyder Scout. Står den två gånger i sidans adress räknas den som saknad, som på alla sidor, och då säger sidan *hos alla spelbolag*.
- **Startkrediten** finns varken i begäran, i rutten eller som siffra på sidan. Databasens funktion sätter den. Sidan säger bara att man spelar med demokrediter.
- **Rutten tar exakt `{ namn, losenord }`** (`lasInloggning` och `STORST` återanvänds) och sökfrågan `bolag`. Språket är `webbsprak` ur begärans huvuden, samma som sidan ritades på. Taken räknas i `registreraSpelare`: 60 försök och 20 konton i timmen per nät. Bygg inget eget.
- **Upptaget namn** säger dörren i `grund` redan, och sidan säger samma sak. Försökstaket är skyddet mot att någon prövar sig fram. Inget mer avslöjas, till exempel inte vems namnet är.
- **Fälten:** användarnamn (`username`), lösenord och upprepat lösenord (`new-password`), med reglerna synliga under. Upprepningen behövs: en spelare kan inte själv välja nytt lösenord med en länk. `kontobrist` prövas före anropet, och felet visas vid fältet, som får fokus. Upprepningen skickas aldrig.
- **Som vid inloggningen:** `method="post"`, knappen är avstängd tills sidan är levande, ett anrop i taget, båda lösenorden töms före anropet, ett sent svar byter inte sida, och en sida ur bakåtknappens minne laddas om.
- **Inget omförsök av sig självt.** Vid ett oklart svar står det att kontot kan vara skapat, med en länk till *Logga in* med samma återväg.
- **Efteråt** avgör `landning()` vägen. Utan `till` gäller bolagets lobby, eller `/lobby` för Scout. `tillbaka.ts` ändras inte.
- **Den som redan är inne som spelare** skickas vidare. Ett konto på en annan yta får formuläret och är kvar inloggat. Utan inställningar visas inloggningens besked *stängd*, med registreringens ord.

**Lämnas till senare**

| Vad | Till |
|---|---|
| *Skapa konto* när återvägen är ett spelbord. Bordets adress säger inte om spelaren kom från Scouts lobby eller bolagets, och fel val blir fel bolag för alltid | 5.2 PR 3, se till ledaren |
| Byta namn och språk | 5.2 PR 5 |
| Språkväljare. Inloggningen har ingen: båda följer webbläsaren | Ingen |

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel`, öppna adressen som skrivs ut.

1. `/provbolaget`: välj ett spelbord och tryck *Skapa konto*. Sidan säger att kontot gäller hos Provbolaget.
2. Fyll i och tryck. Du är tillbaka vid samma val, med namn och startkredit i huvudet.
3. Logga ut. Gör om det från `/lobby`: nu gäller kontot hos alla spelbolag.
4. Samma namn igen ger *Namnet är upptaget. Välj ett annat.*
5. Med webbläsaren på engelska är allt på engelska. `/logga-in/registrera?bolag=finns-inte` ger ett tydligt nej.

På webben syns det först när inloggningens inställningar är satta.

## 3. Dörrar

```ts
// app/logga-in/registrera/vag.ts. null: ingen lobby, och då visas ingen länk
export function registreringsvag(till: string | null): string | null;

// app/logga-in/registrera/bolaget.ts. slug null är Scout. null som svar: okänt, pausat, borttaget eller fel form
export type Registreringsbolag = Pick<Bolag, 'id' | 'slug' | 'namn' | 'hus'>;
export function lasRegistreringsbolag(db: Las, slug: string | null): Promise<Registreringsbolag | null>;

// app/logga-in/registrera/skicka.ts
export type Brist = 'namn' | 'losenord' | 'upprepat';
export type Registreringslage = { laddar: boolean; brist: Brist | null; fel: Nej | null };
export type Uppgifter = { namn: string; losenord: { value: string }; upprepat: { value: string } };
export function skapaRegistrering(val: { visa: (lage: Registreringslage) => void; ga: (adress: string) => void;
  bolag: string | null; till: string | null; hamta?: typeof fetch }): { registrera(u: Uppgifter): Promise<void>; oppna(): () => void };

// texter/fel/konto.ts
export function registreringsfel(nej: Nej, sprak: Sprak): string;

// app/api/konto/registrera/rutt.ts
export const RUTT = { vag: '/api/konto/registrera', metod: 'POST', skydd: 'oppen' } as const satisfies Ruttrad;
```

`POST /api/konto/registrera[?bolag=<adress>]` ger 200 `{ yta: 'player', vyer: [] }` och spelarens kaka. Nej: 400 `felformad` (okänd eller dubbel sökfråga), 403 `nekad`, 404 `saknas`, 409 `upptaget`, 413, 415, 422 `ogiltigt`, 429 `for_manga` med väntetid, 503 `lagring`.

Används ur `grund/`: `oppen`, `registreraSpelare`, `KontoFel`, `kontobrist`, `normaliseraNamn`, `hittaBolag`, `skapaSpelare`.

## 4. Prov

**Ur gamla scoutgaming:** 5 fall. `player-registration` rad 191, 208, 225 och 252, och `player-registration-browser` rad 50. Resten av filen gick in med etapp 4. De skrivs om, inte av.

| Nytt eller ändrat prov | Fäller |
|---|---|
| `app/logga-in/registrera/prov/vag.test.ts` | `/lobby?bolag=x` som ger bolaget i stället för Scout. En länk för `/`, `/chef`, ett spelbord, en främmande adress eller ett upptaget namn |
| `…/prov/bolaget.test.ts` | Pausat, borttaget, okänt, tomt eller felformat bolag som blir Scout eller släpps in. En påhittad läsning räcker |
| `…/prov/skicka.test.ts` | Anrop trots en brist, två anrop vid dubbelt tryck, omförsök, lösenord kvar i fälten, upprepningen i kroppen, främmande återväg, sent svar som byter sida |
| `prov/rutter.test.ts` | Ett fält för mycket (`saldo`, `bolagId`, `startkredit`), en annan sajt, okänd eller dubbel sökfråga, och utan inställningar annat än 503 med bara en kod |
| `prov/feltext.test.ts` | En kod utan mening på något språk, eller ett oklart svar som säger att det misslyckades |

**Mot riktig databas,** i `prov/klick/startat/sidan/start.test.ts` med hjälp i `registreringen.ts` bredvid. CI kör det. `@scout/prov-databas` läggs inte i webben: då flyttas alla webbens prov till databaskörningen.

| Fall | Kravet |
|---|---|
| Sex samtidiga anrop med samma namn, i olika skiftläge | Ett 200 med kaka och fem 409 utan. Ett konto, en spelare, saldo 100 000, **en** rad `start_credit` |
| Svaret tappas och samma begäran skickas igen | 409, fortfarande en rad och samma saldo. Inloggning med uppgifterna fungerar |
| Ett namn som redan finns, spelarens och personalens | Samma 409, inget sparat |
| Okänt, pausat och borttaget bolag | Samma 404, utan bolagets namn, inget sparat |
| Chrome från `/provbolaget?bord=…`, dubbelt tryck | Ett anrop, tillbaka på samma adress, namn och saldo i huvudet, spelaren hör till Provbolaget |
| Chrome på engelska från `/lobby` | Engelska ord, språket `en` sparat, spelaren hör till Scout |
| Chrome när svaret bryts efter att servern svarat | Beskedet att kontot kan vara skapat, inget andra anrop |
| 320 och 390 punkter, och 200 % text | Ingen sidrullning, inga tryckytor under 44 |

Ett fel mitt i transaktionen prövas redan i `grund/planbok/prov/registrering.test.ts`. Matrisen tar med sidan och rutten av sig själv.

## 5. Beroenden, delade filer och till ledaren

Inga nya beroenden. `package.json` och `granser.json` ändras inte.

**Delade filer med få rader:** `sidor.ts`, `delar/spelarhuvud.tsx`, `texter/spelare/{huvud,logga-in}.ts`, `texter/fel/konto.ts`, `app/logga-in/page.tsx`, och i `prov/klick`: `startprogram/matris.ts` (en inloggad spelare skickas vidare från sidan) och `start.test.ts`. Där räknar provet *Logga in beter sig likadant* alla länkar som börjar med `/logga-in`. Mönstret ska bara räkna själva inloggningen. Varje ändrad rad skrivs i kvittot.

**Till ledaren**

1. **Från spelbordet:** 5.2 PR 3 måste bära med sig vilken lobby spelaren kom från innan *Skapa konto* visas där.
2. **Startkrediten är en per konto, inte en per person.** Samma namn kan aldrig ge två, för namnet är spärren. Den som tappar svaret och väljer ett nytt namn får ett nytt konto med egen startkredit. Taket 20 konton per nät och timme gäller. Det räcker för demokrediter. Ska det stoppas behöver `registreraSpelare` ta emot en nyckel för begäran.
3. **Startprogrammet har fasta portar,** 4440 till 4444, och ingen flagga. För ledets egna portar behövs `--port <nr>` i `prov/klick/start.ts`. Till dess startas sidan för skärmbilder med ett litet skript utanför repot, som använder startprogrammets egna delar med port 4680 till 4689.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `karna` | Sidlistan, rutten, `vag.ts`, `bolaget.ts`, felen och deras prov | Inget. **Skriver först av allt** raden i `sidor.ts` och signaturerna för `vag.ts`, `bolaget.ts` och `registreringsfel` |
| `sidan` | Sidan, formuläret, `skicka.ts`, orden, länkarna i huvudet och under inloggningen, webbens `LAS-MIG.md` | Läser dörrarna från `karna` |
| `klickprov` | `prov/klick/` | Skriver proven mot avsnitt 1 till 4, kör `start.test.ts` för sig när de andra är klara |

`prov/sidor.test.ts` blir grönt när `sidan` är klar. Ändras en signatur skriver delen det i sitt kvitto.
