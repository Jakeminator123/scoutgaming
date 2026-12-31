// Bara det realtidskanalen använder av ws. Paketet har inga egna typer.
declare module 'ws' {
  import type { EventEmitter } from 'node:events';
  import type { ClientRequest, IncomingMessage } from 'node:http';
  import type { Duplex } from 'node:stream';

  export class WebSocket extends EventEmitter {
    static readonly CONNECTING: 0;
    static readonly OPEN: 1;
    static readonly CLOSING: 2;
    static readonly CLOSED: 3;
    constructor(adress: string, underprotokoll: readonly string[], val: {
      headers: Readonly<Record<string, string>>; followRedirects: boolean; perMessageDeflate: boolean;
      handshakeTimeout: number; maxPayload: number;
    });
    readonly readyState: 0 | 1 | 2 | 3;
    readonly bufferedAmount: number;
    send(data: Buffer, val: { binary: boolean }, klar: (fel?: Error) => void): void;
    ping(): void;
    pong(data: Buffer): void;
    close(kod?: number, skal?: string): void;
    terminate(): void;
    on(slag: 'message', gor: (data: Buffer, binar: boolean) => void): this;
    on(slag: 'close', gor: (kod: number, skal: Buffer) => void): this;
    on(slag: 'error', gor: (fel: Error) => void): this;
    on(slag: 'ping', gor: (data: Buffer) => void): this;
    on(slag: 'pong', gor: (data: Buffer) => void): this;
    once(slag: 'open', gor: () => void): this;
    once(slag: 'close', gor: (kod: number, skal: Buffer) => void): this;
    once(slag: 'error', gor: (fel: Error) => void): this;
    once(slag: 'upgrade', gor: (svar: IncomingMessage) => void): this;
    once(slag: 'unexpected-response', gor: (fraga: ClientRequest, svar: IncomingMessage) => void): this;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(val: { noServer: true; perMessageDeflate: boolean; maxPayload: number;
      handleProtocols: () => string | false; allowSynchronousEvents?: boolean; autoPong?: boolean });
    handleUpgrade(fraga: IncomingMessage, uttag: Duplex, borjan: Buffer, klar: (ws: WebSocket) => void): void;
    on(slag: 'headers', gor: (rader: string[], fraga: IncomingMessage) => void): this;
  }
}
