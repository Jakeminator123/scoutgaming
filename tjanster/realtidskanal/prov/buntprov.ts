// Ingången till bunten i bunt.test.ts: öppnar en anslutning genom kanalen och skickar en ram åt varje håll.
// Den riktiga start.ts kan inte nå en låtsad spelserver, eftersom adressen måste vara https.
import { once } from 'node:events';
import { latsadSpelserver, startaKanal, taEmot, webblasare } from './hjalp.ts';

const stadning: (() => unknown)[] = [];
const t = { after: (gor: () => unknown) => void stadning.unshift(gor) };

const spel = await latsadSpelserver(t, taEmot((ws) => {
  ws.on('message', (data) => ws.send(Buffer.from(`svar på ${String(data)}`), { binary: false }, () => {}));
}));
const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
const ws = webblasare(t, port);
await once(ws, 'open');
const svar = once(ws, 'message');
ws.send(Buffer.from('hej'), { binary: false }, () => {});
console.log(String((await svar)[0]));
for (const gor of stadning) await gor();
