export const meta = {
  name: 'nystart-sidoprov-etapp-5',
  description: 'Nystart, två sidoprov före etapp 5: en provsida för film med mask på telefon, och en återläsning av games-kopian med egna prov och en bakad docka. Allt görs lokalt, utanför repot.',
  whenToUse: 'Medan etapp 3 och 4 pågår. Sidoproven rör inte repot och inte molnet.',
  phases: [
    { title: 'Prov', detail: 'två agenter samtidigt: filmsidan och games-kopian' },
    { title: 'Kontroll', detail: 'en oberoende kontrollant per prov kör om det viktigaste' },
  ],
}

// args: { arbete, nystart, casino, games, telefonprov, ut }
//   arbete       mappen bredvid repot där arbetskopior ligger
//   games        kopian av games (bara läsning, aldrig arbete i den)
//   telefonprov  mappen med den befintliga provsidan för 3D
//   ut           mapp för rapporterna (utanför repot)
const A = args

const HUVUD = `
Du gör ett sidoprov i ombyggnaden "Nystart". Du arbetar bara lokalt, i mapparna som uppdraget ger dig.
Fasta regler:
- Ingenting laddas upp, ingenting rullas ut, inget moln rörs. Läs aldrig .env-filer.
- Du ändrar ingenting i ${A.casino} och ingenting i ${A.games}. De är källor som bara läses. Behöver du köra något ur dem: kopiera till din arbetsmapp först.
- Du skriver ingenting i något Git-repo och gör inga commits.
- Material som visar eller bygger på en verklig person lämnar aldrig datorn och kopieras inte mer än provet kräver. I rapporter skrivs inga personnamn: skriv "person A", "filmdealer 1" och liknande.
- Rapporter skrivs på svenska, kort, med slutsatsen först, tal i tabeller, och varje tal märkt som mätt, räknat eller skattat.
- Fråga inte och stanna inte. Går något inte: skriv exakt vad som föll och vad du provade.
Underlag: ${A.nystart}/MALBILD.md (avsnitt 8 och 12, etapp 5), ${A.nystart}/malbild/scenytan.md, ${A.nystart}/malbild/telefonprov.md.
`

const PROV = [
  {
    id: 'film',
    bygg: `DITT UPPDRAG: bygg provsidan för film på telefon (scenytan.md avsnitt 6, etapp 5 steg 1 A).
Mappen ${A.telefonprov} har redan en provsida för en dealer i 3D (sida/, verktyg/server.mjs, startas med node verktyg/server.mjs --telefon på port 4390). Läs hur den är byggd och lägg filmprovet bredvid, utan att ändra 3D-provet.
Det som ska finnas:
1. En sida som i 20 sekunder spelar filmklipp av en dealer med genomskinlig bakgrund över en bakgrundsbild, ett bord och spelkort som ritas under filmen. Formatet är det som scenytan föreslår: en vanlig MP4 med bilden överst och masken under, sammansatt i webbläsaren. Förlagan finns i casino (studion/entre/giv.mjs och filerna den spelar). Två videoelement turas om, så att skarven mellan två klipp provas.
2. Sidan mäter och visar stora, läsbara tal på telefonen: tid till första bild, tappade bildrutor, längsta paus i skarven mellan klipp, om masken ger genomskinlighet (jämför en bildpunkt i hörnet med bakgrunden) och om play() nekades. En knapp kopierar resultatet som text.
3. Tre lägen att välja mellan: hel bild, utsnitt runt dealern (högst 8 704 makroblock med masken, se scenytan.md avsnitt 5) och stående telefon.
4. En startsida som länkar till 3D-provet och filmprovet, så att en person med en telefon kan göra båda i ett svep.
5. Prova själv i en webbläsare utan fönster (se hur de befintliga verktygen gör) i telefonstorlek, och skriv talen.
Klippen hämtas ur casino och kodas om lokalt med ffmpeg om det behövs. De kopieras till ${A.telefonprov}/film/ och ingen annanstans.
Skriv rapporten ${A.ut}/filmprov.md: vad som byggdes, hur Jakob startar det och öppnar det på telefonen (en rad), talen från din egen körning, och vad provet på en riktig iPhone och en enkel Android ska visa för att formatet ska godkännas.`,
    kontroll: `DITT UPPDRAG: kontrollera filmprovet som en utomstående. Läs ${A.ut}/filmprov.md. Starta servern i ${A.telefonprov}, öppna startsidan och filmprovet i en webbläsare utan fönster i telefonstorlek, och pröva varje påstående i rapporten: spelas filmen, är bakgrunden genomskinlig där den ska, ritas korten under filmen, mäts skarven, fungerar de tre lägena, fungerar 3D-provet fortfarande. Ta skärmbilder och titta på dem. Stoppa servern efteråt.
Rätta små fel direkt i ${A.telefonprov}. Skriv ${A.ut}/filmprov-kontroll.md: det som stämde, det som inte stämde och vad du rättade.`,
  },
  {
    id: 'games',
    bygg: `DITT UPPDRAG: återläs kopian av games och baka en docka (MALBILD.md avsnitt 12, etapp 5 punkt 1).
Kopian ligger i ${A.games} (commit ef1210e). Arbeta aldrig i den.
1. Kopiera koden till ${A.arbete}/games-ef1210e (utan node_modules, .next och byggresultat). Mappen material/ ligger utanför Git och kan vara stor: mät den först, och kopiera bara det som bakningen behöver.
2. Installera (npm ci, och Python-miljö enligt requirements.txt i en egen mapp inne i arbetsmappen om något steg kräver det) och kör games egna prov. Skriv antal gröna och röda och tiden.
3. Baka en docka med games egen väg, på den neutrala grunddockan och rörelserna i nivå 1. Använd ingen docka av en verklig person. Läs games dokumentation och AGENTS.md för att hitta vägen; gissa inte.
4. Mät resultatet: filernas storlek, antal trianglar och leder, tid per steg, och om den bakade dockan går att spela (öppna den i games egen visning eller i ett litet prov).
5. Jämför med talen i telefonprov.md: stämmer storlekarna med det som målbilden räknar med för telefon?
Skriv rapporten ${A.ut}/games-aterlasning.md: slutsatsen, exakta kommandon som en annan kan köra om, talen, och det som inte gick. Lista också vad i games som etapp 5 behöver hämta (filer och mappar) för formaten i innehall/ och visning/scen3d.`,
    kontroll: `DITT UPPDRAG: kontrollera återläsningen av games som en utomstående. Läs ${A.ut}/games-aterlasning.md. Kör om de viktigaste kommandona i ${A.arbete}/games-ef1210e: proven och sista steget i bakningen. Kontrollera att ingenting har ändrats i ${A.games} (jämför ändringstider och git status där om det är ett repo, utan att skriva). Öppna den bakade dockan och läs dess tal själv. Kontrollera att ingen docka av en verklig person har använts och att inga personnamn står i rapporten.
Skriv ${A.ut}/games-aterlasning-kontroll.md: det som stämde, det som inte stämde, och det som ledaren måste veta före etapp 5.`,
  },
]

const resultat = await pipeline(
  PROV,
  (p) => agent(`${HUVUD}\n${p.bygg}\nSvara med högst sex rader: slutsatsen och talen.`, { label: `prov:${p.id}`, phase: 'Prov', model: 'opus', effort: 'high' }),
  (svar, p) =>
    agent(`${HUVUD}\n${p.kontroll}\nSvara med högst sex rader.`, { label: `kontroll:${p.id}`, phase: 'Kontroll', model: 'opus', effort: 'high' }).then(
      (kontroll) => ({ id: p.id, svar, kontroll }),
    ),
)
// Ingen return på toppnivå: filen ska gå igenom node --check.
log(`Sidoprov klara: ${JSON.stringify(resultat).slice(0, 3000)}`)
