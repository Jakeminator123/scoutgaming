// Loggar varje försök att ansluta utanför den egna datorn (stoppar inget). Laddas med --import i varv 2.
import net from 'node:net';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const logg = fileURLToPath(new URL('./utfall/natlogg.txt', import.meta.url)), forut = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  const o = Array.isArray(a[0]) ? a[0][0] : a[0], vard = typeof o === 'object' && o ? o.path ? null : o.host ?? 'localhost' : typeof o === 'number' ? (typeof a[1] === 'string' ? a[1] : 'localhost') : null;
  if (vard && !/^(localhost|127\.\d+\.\d+\.\d+|::1|\[::1\]|::ffff:127\..*|0\.0\.0\.0|.*\.localhost)$/i.test(vard)) try { appendFileSync(logg, `${process.argv[1]}\t${vard}\n`); } catch {}
  return forut.apply(this, a);
};
