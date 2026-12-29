// Barnet i kluster.test.ts: startar ett kluster och avslutar sig utan att stänga det, eller väntar på att dödas.
import process from 'node:process';
import { startaKluster } from '../kluster.ts';

const { mapp } = await startaKluster({ fsync: false });
console.log(`kluster ${mapp}`);
if (process.env.AVSLUTA === 'ja') process.exit(0);
setInterval(() => {}, 1_000);
