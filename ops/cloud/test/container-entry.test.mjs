import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareContainerUser, startFailureReason } from '../container-entry.mjs';
import { RETIRED_STORAGE_KEYS } from '../retired-storage.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

// Inert, per-run fixture credentials (test/fixtures/database-url.mjs), never a static password in Git.
const gameDatabaseUrl = fixtureDatabaseUrl('postgresql://game.neon.tech/game?sslmode=require', 'game');

// Pure configuration fixtures: no database client, network or provider token is used.
function fixtureGameDatabaseUrl(address, username = 'fixture-user') {
  const url = new URL(address);
  url.username = username;
  url.password = 'fixture-password';
  return url.href;
}

test('the one product shape drops all supplementary groups and root before startup', async () => {
  const calls=[];let uid=0,gid=0;
  const proc={getuid:()=>uid,getgid:()=>gid,setgroups:value=>calls.push(['groups',value]),
    setgid:value=>{gid=value;calls.push(['gid',value]);},setuid:value=>{uid=value;calls.push(['uid',value]);}};
  const env={
    BLOB_READ_WRITE_TOKEN:'fixture-blob-token',
    CROUPIER_GAME_DATABASE_URL:fixtureGameDatabaseUrl("postgresql://game.neon.tech/game?sslmode=verify-full&channel_binding=require")};
  await prepareContainerUser(env,{proc});
  assert.deepEqual(calls,[['groups',[]],['gid',1000],['uid',1000]]);
  calls.length=0;await prepareContainerUser(env,{proc});assert.deepEqual(calls,[]);
  for(const mode of ['require','verify-ca']) {
    await prepareContainerUser({...env,CROUPIER_GAME_DATABASE_URL:env.CROUPIER_GAME_DATABASE_URL.replace('verify-full',mode)},{proc});
    assert.deepEqual(calls,[]);
  }
  await assert.rejects(prepareContainerUser(env,{proc:{...proc,getuid:()=>1001}}),/node account/);
});

test('retired disk, QA-mount, video-archive and maintenance settings stop the container', async () => {
  const proc={getuid:()=>1000,getgid:()=>1000,setgroups:()=>assert.fail(),setgid:()=>assert.fail(),setuid:()=>assert.fail()};
  const env={BLOB_READ_WRITE_TOKEN:'fixture-blob-token',
    CROUPIER_GAME_DATABASE_URL:fixtureGameDatabaseUrl("postgresql://game.neon.tech/game?sslmode=require")};
  assert.ok(RETIRED_STORAGE_KEYS.includes('CROUPIER_CLOUD_DATA_ROOT') && RETIRED_STORAGE_KEYS.includes('LAB_VIDEO_ARCHIVE')
    && RETIRED_STORAGE_KEYS.includes('CROUPIER_STORAGE_MAINTENANCE'));
  for(const name of RETIRED_STORAGE_KEYS) for(const value of ['/var/data','/var/data/native-studio-qa/abc92154cb15','studio-export',''])
    await assert.rejects(prepareContainerUser({...env,[name]:value},{proc}),/no disk or maintenance/,name);
  for(const change of [{BLOB_READ_WRITE_TOKEN:''},{BLOB_READ_WRITE_TOKEN:undefined},{CROUPIER_GAME_DATABASE_URL:undefined},
    {CROUPIER_GAME_DATABASE_URL:fixtureGameDatabaseUrl("postgresql://other.example/game?sslmode=require")},
    {CROUPIER_GAME_DATABASE_URL:fixtureGameDatabaseUrl("postgresql://game.neon.tech/game?sslmode=disable")},
    {CROUPIER_GAME_DATABASE_URL:fixtureGameDatabaseUrl("postgresql://game.neon.tech/game?sslmode=prefer")}]) {
    await assert.rejects(prepareContainerUser({...env,...change},{proc}));
  }
});

test('start failure reason is one bounded line with codes preferred and every URL masked', () => {
  assert.equal(startFailureReason(Object.assign(new Error('listen EADDRINUSE 0.0.0.0:10000'), { code: 'EADDRINUSE' })), 'EADDRINUSE');
  assert.equal(startFailureReason(Object.assign(new Error('password authentication failed for user "game"'), { code: '28P01' })), '28P01');
  assert.equal(startFailureReason(new Error('Invalid or missing CROUPIER_PUBLIC_ORIGIN.')), 'Invalid or missing CROUPIER_PUBLIC_ORIGIN.');
  assert.equal(startFailureReason(new Error('A cloud child exited before readiness.')), 'A cloud child exited before readiness.');
  const leaked = startFailureReason(new Error('cannot reach ' + gameDatabaseUrl + '\nor https://example.vercel.app/x'));
  assert.equal(leaked, 'cannot reach [url] or [url]');
  assert.doesNotMatch(leaked, /secret|neon\.tech|vercel/);
  assert.equal(leaked.includes(new URL(gameDatabaseUrl).password), false, 'the fixture password is masked with its URL');
  // An unsafe code (spaces/URL) never wins over the redacted message.
  assert.equal(startFailureReason(Object.assign(new Error('bad https://x.test'), { code: 'see https://x.test' })), 'bad [url]');
  const long = startFailureReason(new Error('x'.repeat(500) + ' https://secret.example.test'));
  assert.equal(long.length, 200); assert.doesNotMatch(long, /secret|\[url/);
  assert.doesNotMatch(startFailureReason(new Error('y'.repeat(195) + ' https://secret.example.test')), /secret/);
  for (const value of [undefined, null, '', new Error('')]) assert.equal(startFailureReason(value), 'unknown');
});
