-- Bordets dragningar i ordning. Bokföringskontrollen (grund/planbok/bocker.ts) frågar efter bordets senaste insats för
-- varje runda som saknar avräkning, och hittar den här med en enda rad. Utan indexet läser den ledgern bakifrån tills
-- den når en rad vid bordet: alla nyare rader, när bordet har stått stilla.
--
-- Bara dragningarna är med. De känns igen på tecknet, som i kontrollen, så ett nytt slag kommer med av sig självt.
--
-- Installationen kör filen i en transaktion, så indexet går inte att bygga med CONCURRENTLY. Medan det byggs går ledgern
-- att läsa men inte att skriva i. Spelservern väntar som förval fem sekunder på ett lås. Filen ger därför upp efter tre
-- om ledgern är upptagen, i stället för att stå först i kön och hålla dem som skriver bakom sig. Då är inget sparat, och
-- installationen körs igen.
SET LOCAL lock_timeout = '3s';
CREATE INDEX ledger_table_debits ON play.ledger (table_id, id) WHERE amount_minor < 0;
