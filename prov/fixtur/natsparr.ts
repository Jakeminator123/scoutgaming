// Fäller ett prov som ringer ut. All TCP i Node går genom Socket.connect: fetch, http, TLS, WebSocket och pg.
// Spärren gäller den här processen. En barnprocess, en worker och UDP ser den inte.
import { Socket } from 'node:net';
import type { TestContext } from 'node:test';

/** Ett set per prov som just nu är spärrat. Proven kan köras samtidigt, så originalet läggs tillbaka av det sista. */
const sparrade = new Set<Set<string>>();
let original: typeof Socket.prototype.connect | undefined;

/** Värden som ett anrop till connect() går till, eller undefined för en lokal pipe. */
function vard(argument: readonly unknown[]): string | undefined {
  // net.connect() skickar sina argument som en färdig lista i det första.
  const [forsta, andra] = Array.isArray(argument[0]) ? (argument[0] as unknown[]) : argument;
  if (typeof forsta === 'object' && forsta !== null) {
    const { path, host } = forsta as { path?: unknown; host?: unknown };
    return path ? undefined : String(host ?? 'localhost');
  }
  if (typeof forsta === 'string' && !/^\d+$/.test(forsta)) return undefined;
  return typeof andra === 'string' ? andra : 'localhost';
}

/** Fäller varje anslutning som inte går till 127.0.0.1 så länge provet kör. */
export function sparraNat(t: TestContext): void {
  const forsok = new Set<string>();
  if (!original) {
    const riktig = (original = Socket.prototype.connect);
    Socket.prototype.connect = function (this: Socket, ...argument: unknown[]) {
      const till = vard(argument);
      if (till === undefined || till === '127.0.0.1') return Reflect.apply(riktig, this, argument) as Socket;
      for (const prov of sparrade) prov.add(till);
      // Felet kommer som ett vanligt anslutningsfel, i nästa steg: TLS ställer in sin socket direkt efter connect().
      Object.assign(this, { connecting: true });
      process.nextTick(() => this.destroy(new Error(`Nätet är spärrat i provet: ${till}. Bara 127.0.0.1 går att nå.`)));
      return this;
    } as typeof riktig;
  }
  sparrade.add(forsok);
  // Koden som provas kan fånga felet. Därför faller provet också när det är slut.
  t.after(() => {
    sparrade.delete(forsok);
    if (sparrade.size === 0 && original) {
      Socket.prototype.connect = original;
      original = undefined;
    }
    if (forsok.size > 0) throw new Error(`Provet försökte nå ${[...forsok].join(', ')}. Bara 127.0.0.1 är tillåtet.`);
  });
}
