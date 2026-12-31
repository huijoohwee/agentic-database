import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openDatabase } from '../src/index.mjs';
import { openTableSource } from '../src/table-source.mjs';

const field = (name, type, description = `About ${name}.`) => ({ name, type, description });
const SHOPS = {
  name: 'shops', title: 'Shops', description: 'One row per shop.', caveat: 'Sample data.', asOf: '2026-12-01', edition: '1',
  sources: [{ title: 'Sample council', path: 'https://example.test/shops' }], licenses: [{ title: 'Sample licence', path: 'https://example.test/licence' }],
  schema: { primaryKey: ['id'], fields: [field('id', 'string'), field('name', 'string'), field('stalls', 'integer'), field('open', 'boolean'), field('since', 'date')] },
  csv: 'id,name,stalls,open,since\na,"Tan, ""Best"" Noodles",1,true,2020-01-01\nb,"Two\nlines",2,false,\nc, Padded ,3,true,2024-05-06\nd,,10,,2021-02-03\n',
};
const VISITS = {
  name: 'visits', schema: { primaryKey: ['shop', 'day'], fields: [field('shop', 'string'), field('day', 'date'), field('spend', 'number')],
    foreignKeys: [{ fields: ['shop'], reference: { resource: 'shops', fields: ['id'] } }] },
  csv: 'shop,day,spend\r\na,2026-01-01,1.5\r\na,2026-01-02,-2\r\nb,2026-01-01,4e1\r\n',
};

function writePackage(folder, tables = [SHOPS, VISITS]) {
  mkdirSync(folder, { recursive: true });
  const resources = tables.map(({ csv, ...resource }) => {
    writeFileSync(join(folder, `${resource.name}.csv`), csv);
    return { ...resource, path: `${resource.name}.csv`, hash: 'sha256:' + createHash('sha256').update(csv).digest('hex') };
  });
  writeFileSync(join(folder, 'datapackage.json'), JSON.stringify({ name: 'sample', resources }));
  return folder;
}

function setup(t, tables) {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-tables-')), folder = writePackage(join(dir, 'package'), tables), opened = [];
  const open = options => { const source = openTableSource({ paths: [folder], ...options }); opened.push(source); return source; };
  t.after(() => { for (const source of opened) source.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, folder, open };
}
const refusal = code => error => { assert.equal(error.code, code, error.message); return true; };

test('a described folder can be listed, described and joined, and every answer names its source', async t => {
  const source = setup(t).open();
  const list = await source.list();
  assert.equal(list.dialect.name, 'SQLite');
  assert.deepEqual(list.tables.map(({ name, rowCount, columnCount }) => [name, rowCount, columnCount]), [['shops', 4, 5], ['visits', 3, 3]]);
  assert.deepEqual((await source.list({ search: 'council SHOP' })).tables.map(table => table.name), ['shops']);

  const shops = await source.describe({ table: 'shops' });
  assert.deepEqual(shops.columns[2], { name: 'stalls', type: 'integer', description: 'About stalls.' });
  assert.deepEqual(shops.referencedBy, [{ table: 'visits', fields: ['shop'], references: ['id'] }]);
  assert.deepEqual(shops.sample[0], ['a', 'Tan, "Best" Noodles', 1, 1, '2020-01-01']);
  assert.equal(shops.sample[1][1], 'Two\nlines');
  assert.equal(shops.source.caveat, 'Sample data.');

  const joined = await source.query({ sql: 'SELECT s.id, sum(v.spend) spend FROM shops s LEFT JOIN visits v ON v.shop = s.id GROUP BY 1 ORDER BY 1; ' });
  assert.deepEqual(joined.columns, ['id', 'spend']);
  assert.deepEqual(joined.rows, [['a', -0.5], ['b', 40], ['c', null], ['d', null]]);
  assert.deepEqual([joined.returnedRows, joined.truncated], [4, false]);
  assert.deepEqual(joined.sources.map(item => item.table), ['shops', 'visits']);
  assert.deepEqual(joined.sources[0].licences, [{ title: 'Sample licence', url: 'https://example.test/licence' }]);

  const columns = await source.query({ sql: "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'visits' ORDER BY ordinal_position" });
  assert.deepEqual(columns.rows, [['shop', 'TEXT', 'NO'], ['day', 'TEXT', 'NO'], ['spend', 'REAL', 'YES']]);
  await assert.rejects(source.describe({ table: 'missing' }), refusal('UNKNOWN_TABLE'));
});

test('a profile counts every row and its statistics match a hand calculation', async t => {
  const source = setup(t).open(), { columns } = await source.profile({ table: 'shops' });
  const by = Object.fromEntries(columns.map(column => [column.name, column]));
  assert.deepEqual(by.id, { name: 'id', type: 'string', empty: 0, emptyPct: 0, distinct: 4, unique: true, minLength: 1, maxLength: 1, avgLength: 1, padded: 0, caseVariants: 0 });
  assert.deepEqual([by.name.empty, by.name.emptyPct, by.name.padded], [1, 25, 1]);
  // 1, 2, 3, 10: mean 4, median 2.5, squared differences 9 + 4 + 1 + 36 = 50.
  const { min, p25, median, p75, max, mean, stddev } = by.stalls;
  assert.deepEqual([min, p25, median, p75, max, mean], [1, 1.75, 2.5, 4.75, 10, 4]);
  assert.ok(Math.abs(stddev - Math.sqrt(50 / 3)) < 1e-9);
  assert.deepEqual(by.open.top, [{ value: 1, count: 2 }, { value: 0, count: 1 }]);
  assert.deepEqual([by.since.min, by.since.max, by.since.future], ['2020-01-01', '2024-05-06', 0]);
  await assert.rejects(source.profile({ table: 'shops', columns: ['nope'] }), refusal('UNKNOWN_COLUMN'));

  const sql = 'SELECT median(stalls), percentile_cont(stalls, 0.25), stddev_pop(stalls), corr(stalls, stalls * -2), median(NULL) FROM shops';
  const [row] = (await source.query({ sql })).rows;
  assert.deepEqual([row[0], row[1], row[4]], [2.5, 1.75, null]);
  assert.ok(Math.abs(row[2] - Math.sqrt(50 / 4)) < 1e-9 && Math.abs(row[3] + 1) < 1e-9);
  await assert.rejects(source.query({ sql: 'SELECT median(name) FROM shops' }), refusal('SQL_FAILED'));
  await assert.rejects(source.query({ sql: 'SELECT percentile_cont(stalls, 50) FROM shops' }), refusal('SQL_FAILED'));
});

test('a profile shows rare categories and future dates, and leaves rare values out where they say nothing', async t => {
  // Kinds: a 4, b 3, c 3, d 2, e 2, f 2 and Aa 1. Of 1,001 names one repeats, and so do two of ten codes.
  const kinds = [...'aaaabbbcccddeeff', 'Aa'], days = ['2020-01-01', '9999-12-31', '9999-12-30'];
  const table = { name: 'items', schema: { primaryKey: ['id'], fields: [field('id', 'integer'), field('kind', 'string'), field('name', 'string'), field('code', 'string'), field('day', 'date')] },
    csv: 'id,kind,name,code,day\n' + Array.from({ length: 1002 }, (_, id) => `${id},${kinds[id] ?? ''},n${id % 1001},${id < 12 ? id % 10 : ''},${days[id] ?? ''}\n`).join('') };
  const by = Object.fromEntries((await setup(t, [table]).open().profile({ table: 'items' })).columns.map(column => [column.name, column]));
  assert.deepEqual(by.kind.top.map(item => [item.value, item.count]), [['a', 4], ['b', 3], ['c', 3], ['d', 2], ['e', 2]]);
  assert.deepEqual(by.kind.rare, [{ value: 'Aa', count: 1 }, { value: 'd', count: 2 }]);
  assert.equal(by.kind.avgLength, 1.1);
  assert.deepEqual([by.name.distinct, by.name.top.length, by.name.rare], [1001, 5, undefined]);
  assert.deepEqual([by.code.distinct, by.code.rare], [10, undefined]);
  assert.equal(by.day.future, 2);

  const linked = { ...VISITS, schema: { ...VISITS.schema, primaryKey: ['day'] }, csv: 'shop,day,spend\n' + Array.from({ length: 28 }, (_, day) => `s${day % 7},2026-01-${String(day + 1).padStart(2, '0')},1\n`).join('') };
  const shops = { ...SHOPS, csv: 'id,name,stalls,open,since\n' + Array.from({ length: 7 }, (_, id) => `s${id},,,,\n`).join('') };
  const [shop] = (await setup(t, [shops, linked]).open().profile({ table: 'visits', columns: ['shop'] })).columns;
  assert.deepEqual([shop.distinct, shop.top.length, shop.rare], [7, 5, undefined]);
});

test('a wrong table, column, schema or search word is answered with what exists', async t => {
  const source = setup(t).open(), says = (code, text) => error => { assert.equal(error.code, code); assert.match(error.message, text); return true; };
  await assert.rejects(source.describe({ table: 'public.shops' }), says('UNKNOWN_TABLE', /Did you mean shops\?$/));
  await assert.rejects(source.profile({ table: 'orders' }), says('UNKNOWN_TABLE', /The tables are shops, visits\.$/));
  await assert.rejects(source.query({ sql: 'SELECT * FROM coffee_shops' }), says('SQL_REFUSED', /no such table: coffee_shops\. Did you mean shops\?$/));
  await assert.rejects(source.query({ sql: 'SELECT s.seats FROM shops s' }), says('SQL_REFUSED', /shops has id, name, stalls, open, since\.$/));
  await assert.rejects(source.profile({ table: 'shops', columns: ['seats'] }), says('UNKNOWN_COLUMN', /It has id, name, stalls, open, since\.$/));
  await assert.rejects(source.query({ sql: "SELECT id FROM shops WHERE name ILIKE 'a%'" }), says('SQL_REFUSED', /SQLite's dialect\.$/));

  const nothing = await source.list({ search: 'train station' });
  assert.deepEqual([nothing.count, nothing.tables, nothing.note], [0, [], 'No table matches every word. The tables are shops, visits.']);
  assert.equal((await source.list({ search: 'shop' })).note, undefined);

  const ask = where => source.query({ sql: `SELECT table_name FROM information_schema.tables ${where}` });
  const missed = await ask("WHERE table_schema = 'public'");
  assert.equal(missed.returnedRows, 0);
  assert.match(missed.note, /only schema is main/);
  for (const where of ['', "WHERE table_schema = 'main'", "WHERE table_schema NOT IN ('pg_catalog', 'information_schema')"]) {
    const found = await ask(where);
    assert.deepEqual([found.returnedRows, found.note], [2, undefined], where);
  }
});

test('queries cannot write, attach a file or run a second statement', async t => {
  const { dir, folder, open } = setup(t), source = open(), before = readdirSync(folder).map(file => readFileSync(join(folder, file), 'utf8'));
  const outside = join(dir, 'outside.sqlite');
  for (const sql of [
    'DELETE FROM shops', "INSERT INTO shops VALUES ('z', NULL, NULL, NULL, NULL)", 'DROP TABLE shops', 'WITH gone AS (SELECT 1) DELETE FROM shops',
    `ATTACH '${outside}' AS other`, `VACUUM INTO '${outside}'`, 'PRAGMA query_only = OFF', 'SELECT 1; SELECT 2', "SELECT load_extension('x')", '', '-- nothing',
  ]) await assert.rejects(source.query({ sql }), error => { assert.match(error.code, /^SQL_(REFUSED|FAILED)$/, sql); return true; });
  // Closing the wrapper early leaves later statements unread.
  await source.query({ sql: `SELECT 1) LIMIT 1; ATTACH '${outside}' AS other; --` });
  await source.query({ sql: 'SELECT 1) LIMIT 1; DELETE FROM shops; --' });
  assert.equal(existsSync(outside), false);
  assert.deepEqual((await source.query({ sql: 'SELECT count(*) FROM shops' })).rows, [[4]]);
  assert.deepEqual(readdirSync(folder).map(file => readFileSync(join(folder, file), 'utf8')), before);
});

test('a query that never ends is stopped, and the next one works', async t => {
  const { open } = setup(t), endless = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c';
  const source = open({ timeoutMs: 300 });
  const stopped = assert.rejects(source.query({ sql: endless }), refusal('QUERY_STOPPED'));
  assert.deepEqual((await source.query({ sql: 'SELECT 1' })).rows, [[1]], 'a waiting query runs after it');
  await stopped;

  const patient = open(), controller = new AbortController();
  await patient.list();
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(patient.query({ sql: endless }, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal((await patient.list()).count, 2);
});

test('long results are cut by rows and by size, and say so', async t => {
  const source = setup(t).open(), numbers = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 5000)';
  const rows = await source.query({ sql: `${numbers} SELECT x FROM c`, maxRows: 2 });
  assert.deepEqual([rows.rows, rows.returnedRows, rows.truncated], [[[1], [2]], 2, true]);
  assert.match(rows.note, /More rows exist/);
  const wide = await source.query({ sql: `${numbers} SELECT x, printf('%.500c', 'é') FROM c`, maxRows: 1000 });
  assert.ok(wide.truncated && wide.returnedRows < 1000 && Buffer.byteLength(JSON.stringify(wide.rows)) <= 40_100);
  await assert.rejects(source.query({ sql: "SELECT printf('%.90000c', 'x')" }), refusal('RESULT_TOO_LARGE'));
  assert.deepEqual((await source.query({ sql: "SELECT 9007199254740993, 1e999, x'0102'" })).rows, [['9007199254740993', 'Infinity', '(2 bytes)']]);
});

test('a changed file is refused until it is exported again, and a new export is picked up', async t => {
  const { folder, open } = setup(t), source = open();
  assert.equal((await source.list()).tables[0].rowCount, 4);
  writePackage(folder, [{ ...SHOPS, csv: SHOPS.csv + 'e,New,5,true,\n' }, VISITS]);
  assert.equal((await source.list()).tables[0].rowCount, 5);

  const other = open();
  writeFileSync(join(folder, 'shops.csv'), SHOPS.csv);
  await assert.rejects(other.list(), refusal('TABLE_DIGEST_MISMATCH'));
  writePackage(folder);
  assert.equal((await other.list()).tables[0].rowCount, 4);
  for (const [tables, code] of [
    [[{ ...SHOPS, csv: SHOPS.csv.replace(',3,', ',three,') }], 'TABLE_FILE_INVALID'],
    [[{ ...SHOPS, csv: SHOPS.csv.replace('stalls', 'stall') }], 'TABLE_FILE_INVALID'],
    [[SHOPS, { ...VISITS, csv: VISITS.csv + 'zz,2026-01-01,1\n' }], 'TABLE_LINK_BROKEN'],
    [[{ ...SHOPS, name: 'Shops; DROP' }], 'TABLE_FILE_INVALID'],
  ]) {
    writePackage(folder, tables);
    await assert.rejects(other.list(), refusal(code));
  }
  rmSync(folder, { recursive: true });
  await assert.rejects(other.list(), refusal('TABLE_SOURCE_MISSING'));
});

test('a database file is read through the Base contract, follows new saves and is never changed or created', async t => {
  const { dir, folder, open } = setup(t), filename = join(dir, 'shared.sqlite');
  const database = openDatabase({ filename, authorize: () => true });
  t.after(() => database.close());
  let revision;
  const write = async (operation, payload) => {
    const result = await database.execute('owner', { contractVersion: database.contractVersion, operation, payload: { ...payload, ...(revision ? { expectedRevision: revision } : {}) } });
    assert.ok(result.ok, result.error?.message);
    revision = result.data.revision ?? revision + 1;
    return result.data;
  };
  await write('base.create', { id: 'Places-1', name: 'Places' });
  await write('table.create', { baseId: 'Places-1', id: 'areas', name: 'Areas', fields: [{ id: 'name', name: 'Area name', type: 'text' }] });
  const link = (id, multiple) => ({ id, name: id, type: 'recordLink', link: { targetTableId: 'areas', displayFieldId: 'name', multiple } });
  await write('table.create', { baseId: 'Places-1', id: 'shops', name: 'Shops', fields: [{ id: 'Seats', name: 'Seats', type: 'number' },
    { id: 'open', name: 'Open', type: 'boolean' }, link('home', false), link('served', true)] });
  await write('record.batch', { baseId: 'Places-1', tableId: 'areas', changes: [{ operation: 'create', id: 'x', values: { name: 'East' } }, { operation: 'create', id: 'y', values: { name: 'West' } }] });
  await write('record.batch', { baseId: 'Places-1', tableId: 'shops', changes: Array.from({ length: 250 }, (_, index) => ({ operation: 'create', id: `s${index}`,
    values: { Seats: index, open: index % 2 === 0, home: ['x'], served: ['x', 'y'] } })) });
  await write('record.batch', { baseId: 'Places-1', tableId: 'shops', changes: [{ operation: 'create', id: 'last', values: { Seats: 250 } }] });

  const before = readFileSync(filename), source = open({ paths: [filename, folder] });
  assert.deepEqual((await source.list()).tables.map(({ name, rowCount }) => [name, rowCount]), [['places_1_areas', 2], ['places_1_shops', 251], ['shops', 4], ['visits', 3]]);
  const shops = await source.describe({ table: 'places_1_shops' });
  assert.deepEqual(shops.columns.map(({ name, type }) => [name, type]), [['record_id', 'string'], ['seats', 'number'], ['open', 'boolean'], ['home', 'string'], ['served', 'string']]);
  assert.deepEqual(shops.foreignKeys, [{ fields: ['home'], table: 'places_1_areas', references: ['record_id'] }]);
  const answer = await source.query({ sql: `SELECT a.name, count(*), sum(s.open), sum(s.seats) FROM places_1_shops s
    JOIN places_1_areas a ON a.record_id = s.home GROUP BY 1` });
  assert.deepEqual(answer.rows, [['East', 250, 125, 31125]]);
  assert.equal(answer.sources[0].edition, `revision ${revision}`);
  assert.deepEqual((await source.query({ sql: "SELECT value FROM places_1_shops, json_each(served) WHERE record_id = 's0'" })).rows, [['x'], ['y']]);
  assert.deepEqual(readFileSync(filename), before);

  await write('record.create', { baseId: 'Places-1', tableId: 'areas', id: 'z', values: { name: 'North' } });
  assert.deepEqual((await source.query({ sql: 'SELECT count(*) FROM places_1_areas' })).rows, [[3]]);

  const missing = join(dir, 'missing.sqlite'), empty = join(dir, 'empty.sqlite'), foreign = join(dir, 'foreign.sqlite');
  assert.throws(() => open({ paths: [missing] }), refusal('TABLE_SOURCE_MISSING'));
  assert.equal(existsSync(missing), false);
  writeFileSync(empty, '');
  const other = new DatabaseSync(foreign);
  other.exec('CREATE TABLE secrets (value TEXT)');
  other.close();
  for (const path of [empty, foreign]) await assert.rejects(open({ paths: [path] }).list(), refusal('TABLE_FILE_INVALID'));
  assert.equal(readFileSync(empty).length, 0);
  await assert.rejects(open({ paths: [folder, writePackage(join(dir, 'copy'))] }).list(), refusal('TABLE_NAME_CONFLICT'));
});

test('key and link names in a package description cannot carry SQL', async t => {
  const { dir, folder, open } = setup(t), outside = join(dir, 'outside.sqlite');
  const attack = `id")) STRICT; ATTACH '${outside}' AS z; CREATE TABLE z.t(a); --`;
  const [foreignKey] = VISITS.schema.foreignKeys, link = change => ({ ...VISITS, schema: { ...VISITS.schema, foreignKeys: [{ ...foreignKey, ...change }] } });
  for (const tables of [
    [{ ...SHOPS, schema: { ...SHOPS.schema, primaryKey: [attack] } }],
    [{ ...SHOPS, schema: { ...SHOPS.schema, primaryKey: ['missing'] } }],
    [SHOPS, link({ fields: [attack] })],
    [SHOPS, link({ reference: { resource: 'shops', fields: [attack] } })],
    [SHOPS, link({ reference: { resource: `shops" (id)) STRICT; ATTACH '${outside}' AS z; CREATE TABLE z.t(a); --`, fields: ['id'] } })],
  ]) {
    writePackage(folder, tables);
    await assert.rejects(open().list(), refusal('TABLE_FILE_INVALID'));
    assert.equal(existsSync(outside), false);
  }
});

test('large records load, and a sample shortens long text', async t => {
  const { dir, open } = setup(t), filename = join(dir, 'large.sqlite'), database = openDatabase({ filename, authorize: () => true });
  t.after(() => database.close());
  const write = async (operation, payload) => {
    const result = await database.execute('owner', { contractVersion: database.contractVersion, operation, payload });
    assert.ok(result.ok, result.error?.message);
  };
  await write('base.create', { id: 'notes', name: 'Notes' });
  await write('table.create', { baseId: 'notes', id: 'all', name: 'All', expectedRevision: 1, fields: [{ id: 'body', name: 'Body', type: 'text' }] });
  await write('record.create', { baseId: 'notes', tableId: 'all', id: 'first', expectedRevision: 2, values: { body: 'a'.repeat(60_000) } });
  for (const [batch, revision] of [[0, 3], [1, 4], [2, 5]]) await write('record.batch', { baseId: 'notes', tableId: 'all', expectedRevision: revision,
    changes: Array.from({ length: 100 }, (_, index) => ({ operation: 'create', id: `n${batch}-${index}`, values: { body: 'b'.repeat(3_000) } })) });
  const source = open({ paths: [filename] });
  assert.deepEqual((await source.query({ sql: 'SELECT count(*), count(DISTINCT record_id), max(length(body)) FROM notes_all' })).rows, [[301, 301, 60_000]]);
  const { columns, sample } = await source.describe({ table: 'notes_all' });
  assert.equal(columns.length, 2);
  assert.equal(sample.length, 3);
  assert.ok(sample.every(row => row[1].length <= 81 && row[1].endsWith('…')));
});

test('a database that was locked while loading can be read once the lock is gone', async t => {
  const { dir, open } = setup(t), filename = join(dir, 'busy.sqlite');
  openDatabase({ filename, authorize: () => true }).close();
  const holder = new DatabaseSync(filename);
  t.after(() => holder.close());
  holder.exec('BEGIN IMMEDIATE');
  const source = open({ paths: [filename] });
  await assert.rejects(source.list());
  holder.exec('ROLLBACK');
  assert.equal((await source.list()).count, 0);
});

test('the paths come from AGENTIC_TABLES, and an idle source lets its host finish quietly', t => {
  const { folder } = setup(t), module = new URL('../src/table-source.mjs', import.meta.url).href;
  const script = `import { openTableSource } from ${JSON.stringify(module)}; console.log((await openTableSource().list()).count);`;
  const run = env => execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, ...env }, encoding: 'utf8', stdio: 'pipe', timeout: 20_000 });
  assert.equal(run({ AGENTIC_TABLES: folder }), '2\n');
  assert.throws(() => run({ AGENTIC_TABLES: '' }), /TABLE_SOURCE_REQUIRED/);
});
