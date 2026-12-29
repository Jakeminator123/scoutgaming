// Plockar ut grenvaktens skript och miljö ur arbetsflödet och kör skriptet som GitHub gör: node <fil utan filslut>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const FLODE = readFileSync(join(import.meta.dirname, '../.github/workflows/foreign-branch-guard.yml'), 'utf8').replaceAll('\r\n', '\n');
const [, miljo = '', skript = ''] = /\n {8}env:\n((?: {10}.+\n)+) {8}shell: node \{0\}\n {8}run: \|\n((?: {10}.*\n|\n)+)$/.exec(FLODE) ?? [];

const mapp = mkdtempSync(join(tmpdir(), 'grenvakt-'));
after(() => rmSync(mapp, { recursive: true, force: true, maxRetries: 5 }));
const fil = join(mapp, 'skript');
writeFileSync(fil, skript.replace(/^ {10}/gm, ''));

const RATT = {
  'github.repository': 'agaren/repot',
  'github.repository_owner': 'agaren',
  'github.event.pull_request.head.repo.full_name': 'agaren/repot',
  'github.event.pull_request.user.login': 'agaren',
  'github.event.pull_request.head.ref': 'jakob/uppdrag',
  'github.event.sender.login': 'agaren',
};

/** Kör vakten med värdena som GitHub skulle ha satt in i flödets env. Ett okänt uttryck blir tomt, som hos GitHub. */
function vakta(andrat: Partial<typeof RATT> = {}): { kod: number | null; ut: string } {
  const varden: Record<string, string> = { ...RATT, ...andrat };
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [, namn = '', uttryck = ''] of miljo.matchAll(/^ {10}(\w+): \$\{\{ (\S+) \}\}$/gm)) env[namn] = varden[uttryck] ?? '';
  const { status, stdout, stderr } = spawnSync(process.execPath, [fil], { env, encoding: 'utf8' });
  assert.equal(stderr, '');
  return { kod: status, ut: stdout };
}

function nekas(andrat: Partial<typeof RATT>, skal: RegExp): void {
  const { kod, ut } = vakta(andrat);
  assert.equal(kod, 1, JSON.stringify(andrat));
  assert.match(ut, skal);
}

test('ägarens PR från en gren jakob/ godkänns', () => {
  assert.notEqual(skript, '', 'Skriptet hittades inte i flödet.');
  assert.deepEqual(vakta(), { kod: 0, ut: 'Godkänd.\n' });
});

test('fel gren nekas', () => {
  for (const gren of ['nagon-annan/uppdrag', 'main', 'jakob', 'jakobs/uppdrag', 'Jakob/uppdrag', 'x/jakob/uppdrag', '$(jakob/)', '']) {
    nekas({ 'github.event.pull_request.head.ref': gren }, /::error::Grenen/);
  }
});

test('fel konto nekas', () => {
  for (const konto of ['nagon-annan', 'agaren2', '']) nekas({ 'github.event.pull_request.user.login': konto }, /::error::PR:en är inte öppnad/);
});

test('en push från ett annat konto till ägarens PR nekas', () => {
  for (const konto of ['nagon-annan', '']) nekas({ 'github.event.sender.login': konto }, /::error::Den senaste ändringen/);
});

test('en PR från en kopia av repot nekas, också när kopian är raderad', () => {
  for (const repo of ['nagon-annan/repot', '']) nekas({ 'github.event.pull_request.head.repo.full_name': repo }, /::error::PR:en kommer från en kopia/);
});

test('saknade uppgifter om repot nekas', () => {
  nekas({ 'github.repository': '', 'github.event.pull_request.head.repo.full_name': '' }, /::error::Repots namn/);
  nekas({ 'github.repository_owner': '', 'github.event.pull_request.user.login': '' }, /::error::Repots namn/);
});
