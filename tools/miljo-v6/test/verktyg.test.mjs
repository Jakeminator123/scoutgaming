// Sökvägarna i miljö v6 utan användarnamn: återställningsmappen är huvudcheckoutens syskonmapp, också från en worktree,
// och .env.local läses i huvudcheckouten (Jakob har två datorer, användare jakob och jakem).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENV_LOCAL, HUVUD, REC, TOOLS, huvudcheckout } from '../lib/verktyg.mjs';
import { FILER } from '../lib/recept.mjs';

test('huvudcheckouten hittas ur en worktrees .git-fil; ett vanligt repo är sin egen', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'miljo-v6-')), main = path.join(root, 'scoutgaming'), tree = path.join(main, '.worktrees', 'uppdrag');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(main, '.git', 'worktrees', 'uppdrag'), { recursive: true });
  fs.mkdirSync(tree, { recursive: true });
  fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'uppdrag')}\n`);
  assert.equal(huvudcheckout(tree), main);
  assert.equal(huvudcheckout(main), main);
});

test('återställningsmappen, .env.local och ffmpeg står inte på en viss dator', () => {
  assert.equal(REC, path.join(path.dirname(HUVUD), 'scoutgaming-recovery').split(path.sep).join('/'));
  assert.equal(ENV_LOCAL, path.join(HUVUD, '.env.local'));
  assert.equal(TOOLS.ffmpeg, process.env.FFMPEG ?? 'ffmpeg');
  for (const file of Object.values(FILER)) assert.ok(file.startsWith(`${REC}/`), file);
  for (const value of [REC, ENV_LOCAL, TOOLS.ffmpeg, TOOLS.ffprobe]) assert.doesNotMatch(value.split(path.sep).join('/'), /AppData\/Local\/Programs|CroupierTestTools/);
});
