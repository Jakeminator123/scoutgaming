// Realtidskanalens server: hälsofrågan, bordets väg och 404 för allt annat.
import http from 'node:http';
import { bordUrVag, IngressFel, lasIngress, lasLokalIngress, type Ingress } from '@scout/grund-ingress';
import { skapaHandslag } from './handslag.ts';

const HALSA = '/shared-room/halsa';

/** Utan inställning, eller med en trasig, stängs bordets väg men inte hälsofrågan. Loggen säger alltid varför, men aldrig ett värde. */
function ingressUr(miljo: Readonly<Record<string, string | undefined>>): Ingress | null {
  try {
    // Den egna datorn godtas bara när miljön uttryckligen säger det. Läget gissas aldrig ur adresserna.
    const ingress = miljo['INGRESS_LAGE'] === 'lokalt' ? lasLokalIngress(miljo) : lasIngress(miljo);
    if (!ingress) console.error('Bordets väg är stängd: ingen inställning.');
    return ingress;
  } catch (fel) {
    if (!(fel instanceof IngressFel)) throw fel;
    console.error(`Bordets väg är stängd: ${fel.kod}, ${fel.variabel}.`);
    return null;
  }
}

/** Läser miljön en gång och lyssnar inte själv. server.close() tömmer öppna bryggor. */
export function skapaRealtidskanal(beroenden: {
  miljo: Readonly<Record<string, string | undefined>>;
  commit: string | null;
  WebSocket?: typeof import('ws').WebSocket;
  brygga?: { closeTimeoutMs?: number };
}): http.Server {
  const { miljo, commit, ...val } = beroenden;
  const ingress = ingressUr(miljo);
  const handslag = skapaHandslag({ ingress, ...val });
  let stanger = false;

  const svaret = ({ method, url }: http.IncomingMessage): [status: number, innehall: object] => {
    if (url?.split('?')[0] === HALSA && (method === 'GET' || method === 'HEAD')) return [200, { lever: true, commit }];
    if (bordUrVag(url) === null) return [404, { fel: 'Adressen finns inte.' }];
    if (!ingress || stanger) return [503, { fel: 'Bordet går inte att nå just nu.' }];
    return [426, { fel: 'Adressen tar bara emot en WebSocket.' }];
  };
  const server = http.createServer((fraga, svar) => {
    const [status, innehall] = svaret(fraga);
    svar.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'CDN-Cache-Control': 'no-store',
    });
    svar.end(JSON.stringify(innehall));
  });
  server.on('upgrade', handslag.ta);

  const stang = server.close.bind(server);
  server.close = (klar) => {
    stanger = true;
    handslag.stang();
    return stang(klar);
  };
  return server;
}
