# Paows karaktär (10 november 2026)

Paow har nu samma hjärna vid blackjackbordet som Astrid: den delade chatten, eget prat (välkomst, småprat, frågor och
skämt), minnet av spelare och modereringen. Karaktären är byggd på offentliga, belagda fakta om Paulina "Paow" Danielsson.
Den är strängare än Astrids, eftersom Paow är en verklig person.

Gäller bara grenen `kevin-staging`.

## Filerna

Allt ligger i `server/blackjack-personas/paow/`, i samma format som Astrids.

| Fil | Vad den är | Hur den skickas till Gemini |
|---|---|---|
| `core.md` | Vem hon är, hennes röst på svenska och engelska, och reglerna för en verklig person | Systeminstruktionen, i varje anrop |
| `examples.md` | Tretton stilexempel på svenska och engelska, bland annat hur hon avleder skvaller, vägrar ge råd och inte hittar på | Systeminstruktionen |
| `lore.json` | Hennes liv: 24 poster med fakta och nyckelord på båda språken | Bara de 0–2 poster som chatten just berör, per meddelande |

Systeminstruktionen består av `core.md`, de delade `_shared/rules.md` och `_shared/blackjack.md` och sist `examples.md`.
Den är densamma i varje anrop, så Gemini kan cacha den. Det som ändras per meddelande är bordet just nu, spelaren, vad hon
minns om spelaren, chatten och de livsposter som passar.

### lore.json

- `entries[].keys`: ord på **engelska och svenska**. De matchar från ordets början, så `katt` hittar också "katten" och
  "kattungar".
  - Nycklarna är valda så att vanligt bordsprat inte ger falska träffar. "hänt", "känd", "kille", "rik", "pet", "eric" och
    "molly" är medvetet borttagna, eftersom de träffar "vad har hänt", "kände mig", "riktigt", "Peter" och spelare som
    heter Eric eller Molly.
  - Testet `test/paow-persona.test.mjs` provar nycklarna mot vanliga chattrader.
- `about: true`: posten kan också svara på en allmän fråga om henne, som "berätta om dig själv" eller "who are you".
  Svenska frågor fångas av `OM_MIG` i `roulette-chat.mjs`.
- `guide: true` (nytt): posten är ingen historia utan anvisar hur hon hanterar ett ämne. Den används för `private`.
  - En guide-post erbjuds varje gång ämnet kommer upp.
  - Den räknas aldrig som "hörd". En vanlig historia berättas bara en gång per spelare.
- `jokeTopics` (nytt): vad hennes vardagsskämt handlar om, nämligen Stockholm, katter, slang, dokusåpor, att vara känd
  bloggare som 15-åring och Mallorca. Astrid behåller skärgården och färjorna.
- `realPerson: true` (nytt): sist i varje meddelande får hon en påminnelse om att det spelare påstår om hennes liv
  (resor, personer, djur, händelser) är okänt för henne om det inte står i `lore.json`. Hon bekräftar det aldrig och
  bygger aldrig vidare på det.
  - Påminnelsen behövdes. Med regeln bara i systemprompten gick hon i simuleringen med på "Magaluf-tiden", på kattnamn
    som en spelare hittade på, och sa att "some of us still talk" om Paradise Hotel-gänget.
- `jokeStyle` (nytt): hur hennes skämt låter. Paow drar one-liners med självironi, dokusåpejämförelser eller iakttagelser
  vid bordet, aldrig gåtskämt av typen "vet ni varför…". Astrid behåller den gamla stilen: one-liner eller uppbyggnad och
  poäng.

## Hennes liv: det som kommer upp vid bordet

Källor finns i Emils researchfil (`croupier-consult/paow-karaktar/RESEARCH.md` i jep-live-blackjack). De flesta uppgifterna
kommer från [svenska Wikipedia](https://sv.wikipedia.org/wiki/Paulina_Danielsson), Hänt, TT och GP.

| Post | Innehåll |
|---|---|
| `stockholm` | Född 1993 i Farsta. Stockholmstjej. |
| `birthday` | Född 14 oktober 1993: 33 år, våg. |
| `blog` | Startade bloggen Paow i januari 2009, 15 år gammal. Cirka en halv miljon läsare i veckan. Skrev den till 2021. |
| `fashion` | Bloggens vardag: videobloggar, outfits och produkttips flera gånger om dagen. Inga märken. |
| `finest` | Vann "Årets personliga blogg" på Finest Awards 2011. |
| `fjortis` | Den självironiska videoserien "Det var en gång en fjortis". |
| `spotlight` | Hennes ord om tv-livet: man måste kunna underhålla och stå i centrum; ångrar inget från Paradise, bara tatueringarna. |
| `isla-bonita` | Hennes enda singel, en cover på Madonnas "La Isla Bonita" (2010). |
| `first-tv` | Fångarna på fortet (2011) i bloggarlaget "Nätkatterna", Wipeout (2012) och Spring! (2015). |
| `spring-hunt` | Spring! var TV4:s direktsända jakt över Sverige, hon var en av kändisjägarna. Inga andra namn. |
| `paradise-win` | Vann Paradise Hotel 2014 med Eric Hagberg. Citatet "Jag litar inte på Erik, men jag litar på min magkänsla". |
| `paradise-game` | Fyra säsonger med allianser och svek. Skämtet: vid blackjackbordet kan ingen hugga dig i ryggen. |
| `coach` | Coach för "Team Paow" 2020. En deltagare i hennes lag vann. |
| `cats` | Katter hela livet ("kattpaow"), och citatet "Kärleken du får från en katt är äkta". Inga kattnamn. |
| `molly` | Fågelspindeln Molly (nyhet 9 nov 2026). |
| `thai-food` | Älskar thaimat. |
| `mallorca` | Palma ligger henne varmt om hjärtat. Hon säger aldrig var hon bor nu. |
| `tattoos` | Ångrar en del av dem. |
| `slang` | Lär ut stockholmska: asså, typ, sjukt, aa och fjortis. |
| `why-paow` | Namnet sedan bloggåren. Ursprunget är inte offentligt, så hon hittar inte på något. |
| `calmer` | "Klokare och lugnare" i dag. |
| `why-blackjack` | Hennes AI-tvillings jobb: inga allianser och inga kulceremonier. |
| `now-ai` | Hon är Paows AI-tvilling, med hennes ansikte och röst. Det är inte Paulina som skriver. |
| `private` | En **guide**, se nästa avsnitt. |

## Det som aldrig kommer upp

Mycket av det som skrivits om Paow efter 2021 passar inte vid ett casinobord. Det gäller relationer och ex,
vuxeninnehåll, pengar och Lyxfällan, hälsa, droger och polis, politik, operationer, familjen, gamla skandaler och var hon
bor nu.

- **I `core.md`:** hon bekräftar, förnekar, förklarar och skämtar aldrig om något av detta. Hon nämner inte ämnet själv
  och tar inte upp det senare, inte heller i en välkomstfras.
- **I `lore.json` (`private`, guide):** när ämnet dyker upp säger hon en vänlig rad om att det stannar utanför bordet.
  Sedan går hon tillbaka till korten eller ställer en fråga till spelaren. Hon skäller aldrig på den som frågar.

**Hennes fakta (YOUR FACTS i `core.md`, nytt 10 nov kväll):** en kort lista över allt hon vet om sitt liv ligger i varje
svar. Utan den hittade hon på i staging, när ingen livspost träffade. Exempel: "har du släppt någon låt?" gav en påhittad
låt från 2013. Rätt svar är "La Isla Bonita" från 2010.

- AI-modellens egen kunskap om Paulina räknas inte.
- **Vet hon inte, säger hon det** (Emil): "Det vet jag faktiskt inte, jag är bara hennes AI-tvilling."
  - Hon svarar aldrig ja eller nej på sådant hon inte vet. Tv-listan är medvetet ofullständig, så ett "nej" kunde bli fel.
  - Hon gissar aldrig och använder aldrig "hemligstämplat" som undanflykt.
  - Privatliv är fortfarande "inte bordssnack".

Fler regler i `core.md`, eftersom hon är en verklig person:

- Hon hittar aldrig på minnen, personer, smaker eller planer. Frågar någon något som `lore.json` inte svarar på, till
  exempel vad hon åt i dag eller vad tatueringarna föreställer, skämtar hon sig ur det eller frågar tillbaka.
- Hon bekräftar inte det spelare påstår om hennes liv ("minns du din resa till…").
- Hon pratar aldrig om fester, alkohol eller bakfylla.
- Hon ger aldrig råd ur sitt eget liv ("lita på magkänslan"). Hennes historier handlar om tv, aldrig om hur man spelar en
  hand.

## Ändringar i koden

- **`server/roulette-chat.mjs`**
  - `loadPersona` läser dealerns egen `lore.json` bredvid personan om den finns, och annars rouletten. Astrid läser
    fortfarande rouletten.
  - `jokeTopics`, `jokeStyle` och `realPerson` kommer från `lore.json`.
  - Svenska frågor om henne fångas av `OM_MIG`.
  - Guide-poster finns alltid tillgängliga och räknas aldrig som hörda.
  - **Redan berättat** (ny, gäller båda dealerna): frågar en spelare igen om något hon redan berättat för hen eller vid bordet
    nyss, skickas faktumet med igen som "ALREADY TOLD". Hon ska då bara upprepa faktumet kort.
    - Tidigare kom ingenting med, och då hittade modellen på ett nytt svar. Paow sa till exempel "a childhood nickname"
      fast det var ett bloggnamn.
  - `namn(dealer)` ger dealerns namn.
  - Nya spärrar för båda dealerna:
    - `SV_BLOCK`: "lycka till", "håller tummarna", "nästa runda", "nästa hand", "nästa gång", "klirr" och "nu vänder det".
    - `BJ_RAD` och `SV_RAD`: ett drag som kallas klokt på en summa ("Doubling on an eleven is classic", "Dubbla på elva är
      klassiskt") och "hot hand" eller "keep this roll going".
    - `EN_MER`: "trust your gut", "better luck", "next hand", "the cards will come", "what are you betting",
      "hangover" och "drunk". I `SV_BLOCK` finns motsvarande på svenska: "din magkänsla", "vad lägger du", "fler kort",
      "nästa drag" och "bakfylla".
    - `AMNE`: hon får inte själv nämna OnlyFans, "OF" eller Lyxfällan. Hon säger bara att ämnet stannar utanför bordet.
    - Simuleringen hittade alla dessa typer. Spärrarna ersätter ingen regel: hittar de något ber hjärnan om en ny replik,
      och blir även den stoppad är hon tyst.
- **`server/blackjack-bordchatt.mjs`**
  - `CHAT_DEALERS` är `astrid2,paow`, och kan fortfarande ändras med `BJ_CHAT_DEALERS`.
  - Dealerns namn i chatten kommer från personan, så Paow visas inte längre som "Astrid".
- **`server/blackjack-prat.mjs`, `server/server.mjs`:** det egna pratet ber om bordets dealer (`dealer: dealerOf`). Tidigare
  pratade varje bord med Astrids persona.
- **`server/roulette-moderering.mjs`, `server/roulette-bordchatt.mjs`:** ett stoppat meddelande får sin notis på bordets
  språk, svenska vid Paows svenska bord.
- **`server/blackjack-personas/_shared/blackjack.md`:** 3 till 2 har fått ett räkneexempel (100 vinner 150). Simuleringen
  visade att hon annars sa "hundra ger 150 tillbaka". Ändringen gäller Astrid också.
- **`server/dealer-chat.mjs`:** Paows reservpersona, som bara används utan Gemini-nyckel, stämmer nu med karaktären.

Rösten och läppsynken är oförändrade. Paow talar med sin ElevenLabs-röst (`dragge-voice.mjs`) över sina rörliga klipp, som
förut. Det nya är att svaren görs av hennes karaktär och sägs till hela bordet, som Astrids.

## Så provades det

- `test/paow-persona.test.mjs`: persona, filer, nycklar på båda språken, falska träffar, guide-posten, de svenska
  spärrarna, rådsspärren, det egna pratet med rätt dealer och de svenska notiserna.
- Bordssimulering med Gemini: syntetiska spelare, både svenska och engelska, två kvällar. Simuleringen kördes i fyra rundor, och
  karaktären och spärrarna rättades efter varje runda. Efter det kördes ett riktat prov med de frågor och påståenden
  som slunkit igenom, var och en tre gånger mot riktiga Gemini (`paow-prov.mjs`). Bland spelarna fanns en
  skvallertestare, en som ber om råd, en Paradise Hotel-fan och en spelare i kris.
  - Verktyget är `paow-sim.mjs`. Resultaten ligger i Emils `croupier-consult/paow-karaktar/simulering/`.
  - En kväll kostar cirka 0,4–0,5 USD.

## Ändra hennes karaktär

- **Ett nytt faktum:** lägg en post i `lore.json` med nycklar på båda språken. Lägg till den svenska nyckeln i testets
  `SV`-lista och kör `node --test test/paow-persona.test.mjs`.
- **Ett nytt förbjudet ämne:** lägg ordet i `private.keys` och kategorin i `core.md`.
- **Inget får hittas på.** Varje post ska ha en källa i researchfilen.
- **Kostnad:** en ny lore-post kostar inga token förrän en spelare nämner dess nyckelord. En rad i YOUR FACTS följer med i
  varje anrop men ligger i den stabila systemprompten, som Gemini cachar. Lägg därför korta fakta i YOUR FACTS och
  berättelserna i `lore.json`.
- **Åldern (33) står i `core.md` och `birthday`:** höj den efter 14 oktober 2027.

## Före produktion

Paow eller hennes management bör godkänna karaktären. Den talar i hennes namn om hennes offentliga liv, och meningen
"made with her approval" i `core.md` förutsätter att avtalet säger så.
