// Linux fixture only. Never connect to an existing database or accept a connection string.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {appendFile, mkdtemp, readFile, rm} from 'node:fs/promises';
import {promisify} from 'node:util';
import {LEGACY_EVENT} from '../netlify/functions/_community-policy.mjs';
import {ensureFoundingNumber, foundingSourceHash, isFoundingNumber} from '../netlify/functions/_founding-number.mjs';

assert.equal(process.argv.length, 2, 'This rehearsal takes no arguments');
assert.equal(process.platform, 'linux');
assert.notEqual(process.getuid(), 0);
const bin = '/usr/lib/postgresql/16/bin';
const exec = promisify(execFile);
const migration = await readFile(new URL('../docs/migrations/founding-collectible-numbers.sql', import.meta.url), 'utf8');
assert.equal(migration.match(/^COMMIT;$/gm)?.length, 1);
assert.match(migration, /^BEGIN;$/m);
assert.match(migration, /COMMIT;\s*$/);

const dir = await mkdtemp('/tmp/ewo-registry-'); // mode 0700, fresh on every run
const data = dir + '/db';
const run = async (name, ...args) => {
  const {stdout} = await exec(bin + '/' + name, args, {
    cwd: dir, timeout: 30000,
    env: {HOME: dir, PATH: bin + ':/usr/bin:/bin', LC_ALL: 'C', TZ: 'UTC'}
  });
  return stdout.trim();
};
const connect = db => ['-h', dir, '-p', '5432', '-w', '-d', db];
const query = (sql, db = 'postgres') =>
  run('psql', ...connect(db), '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', sql);
const registry = 'wildones_founding_collectible_numbers';
const role = 'wallet_fixture';
const recognition = {founding: true, eventId: LEGACY_EVENT, checkedInAt: '2026-09-07T02:00:00Z'};

// Exercise the actual allocator. It binds exactly one server-produced hex hash per statement.
function adapter(db, beforeInsert = async () => {}) {
  return async (strings, ...values) => {
    assert.equal(values.length, 1);
    assert.match(values[0], /^[a-f0-9]{64}$/);
    const statement = strings.join("'" + values[0] + "'");
    if (statement.startsWith('INSERT')) await beforeInsert();
    const number = await query('SET ROLE ' + role + '; ' + statement, db);
    if (!number) return [];
    assert.match(number, /^[1-9][0-9]*$/);
    return [{number}];
  };
}

let started = false;
try {
  await run('initdb', '-D', data, '--auth-local=peer', '--auth-host=scram-sha-256', '--no-locale', '-E', 'UTF8');
  await appendFile(data + '/postgresql.conf', [
    '', "listen_addresses = ''", "unix_socket_directories = '" + dir + "'",
    'unix_socket_permissions = 0700', 'port = 5432', "statement_timeout = '10s'", ''
  ].join('\n'));
  await run('pg_ctl', '-D', data, '-l', dir + '/server.log', '-w', '-t', '20', 'start');
  started = true;
  assert.equal(await query("SHOW data_directory"), data);
  assert.equal(await query("SELECT inet_server_addr() IS NULL AND current_setting('listen_addresses') = ''"), 't');
  assert.equal(await query("SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"), '0');
  await query(migration.replace(/^COMMIT;$/m, 'ROLLBACK;'));
  assert.equal(await query("SELECT to_regclass('public." + registry + "') IS NULL"), 't');
  await query(migration);
  await query('CREATE ROLE ' + role + ' NOLOGIN; GRANT SELECT, INSERT ON ' + registry +
    ' TO ' + role + '; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ' + role);
  console.log('PASS isolated PostgreSQL, schema rollback, exact migration and limited application role');

  // Release all callers only after every first lookup has missed, forcing competing inserts.
  const callers = 12;
  let waiting = 0, release;
  const ready = new Promise(resolve => { release = resolve; });
  const race = adapter('postgres', async () => {
    if (++waiting === callers) release();
    await ready;
  });
  const fixture = sourceId => ({sourceId, recognition});
  const same = fixture('synthetic-concurrent');
  const numbers = await Promise.all(Array.from({length: callers}, () => ensureFoundingNumber(race, same)));
  assert.equal(waiting, callers);
  assert.equal(new Set(numbers).size, 1);
  assert.ok(isFoundingNumber(numbers[0]));
  const sql = adapter('postgres');
  const different = await Promise.all(Array.from({length: 8}, (_, i) =>
    ensureFoundingNumber(sql, fixture('synthetic-distinct-' + i))));
  assert.equal(new Set([...numbers, ...different]).size, 9);
  assert.equal(await ensureFoundingNumber(sql, same), numbers[0]);
  await assert.rejects(ensureFoundingNumber(sql, {...same, recognition: null}), /Verified founding/);
  assert.equal(await query('SELECT count(*) FROM ' + registry), '9');
  console.log('PASS 12 concurrent first views, 8 distinct sources, stable replay and ineligible request');

  const snapshot = 'SELECT source_hash, collectible_number, issued_at FROM ' + registry + ' ORDER BY source_hash';
  const saved = await query(snapshot);
  const trigger = /Founding collectible registry is append-only/;
  for (const operation of ['UPDATE ' + registry + ' SET issued_at=now()', 'DELETE FROM ' + registry, 'TRUNCATE ' + registry]) {
    await assert.rejects(query('SET ROLE ' + role + '; ' + operation), /permission denied/);
    await assert.rejects(query(operation), trigger);
  }
  await assert.rejects(query("INSERT INTO " + registry + "(source_hash) VALUES ('invalid')"), /check constraint/);
  await query("BEGIN; INSERT INTO " + registry + "(source_hash) VALUES ('" + foundingSourceHash('fixture-rollback') + "'); ROLLBACK;");
  await query(migration);
  assert.equal(await query(snapshot), saved);
  console.log('PASS role restrictions, append-only triggers, rejected malformed row, transaction rollback and repeat migration');

  const dump = dir + '/fixture.dump';
  await run('pg_dump', ...connect('postgres'), '-Fc', '-f', dump);
  await query('CREATE DATABASE restored TEMPLATE template0');
  await run('pg_restore', ...connect('restored'), '--exit-on-error', dump);
  assert.equal(await query(snapshot, 'restored'), saved);
  await assert.rejects(query('TRUNCATE ' + registry, 'restored'), trigger);
  const recovered = adapter('restored');
  assert.equal(await ensureFoundingNumber(recovered, same), numbers[0]);
  const next = await ensureFoundingNumber(recovered, fixture('synthetic-recovery'));
  assert.ok(isFoundingNumber(next) && ![...numbers, ...different].includes(next));
  assert.equal(await query('SELECT count(*) FROM ' + registry, 'restored'), '10');
  console.log('PASS synthetic backup restore, preserved identity, retained immutability and new number');
} finally {
  if (started) await run('pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop');
  await rm(dir, {recursive: true, force: true});
}
