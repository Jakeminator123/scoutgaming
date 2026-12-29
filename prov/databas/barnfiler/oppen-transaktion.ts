// Barnet i kluster.test.ts: ändrar en rad och håller transaktionen öppen tills det dödas.
import process from 'node:process';
import { skapaPool } from '@scout/grund-databas';

const pool = skapaPool({ adress: process.env.ADRESS ?? '', ca: process.env.CA ?? '' });
const klient = await pool.connect();
await klient.query('BEGIN');
const { rows } = await klient.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
await klient.query('UPDATE public.prov SET tal = 2');
console.log(`ändrat i anslutning ${rows[0]?.pid}`);
setInterval(() => {}, 1_000);
