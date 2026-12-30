// Dealerworkern: hämtar studions jobb ur kön och gör filerna. Miljön och reglerna står i LAS-MIG.md.
import process from 'node:process';
import { JOBBKODER } from './jobb/index.ts';
import { korDealerworker } from './program.ts';

process.exit(await korDealerworker({ jobbkoder: JOBBKODER, miljo: process.env }));
