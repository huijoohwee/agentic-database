// Runs in its own process, so a query that never ends can be stopped without stopping the host.
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { loadTables, refuse } from './table-package.mjs';
import { addStatistics, profileTable } from './table-profile.mjs';

const SQL_TYPES = { string: 'TEXT', date: 'TEXT', integer: 'INTEGER', boolean: 'INTEGER', number: 'REAL' };
const MAX_RESULT_BYTES = 40_000;
const { paths, timeoutMs } = JSON.parse(process.argv[2]);

// SQLite blocks this thread while a query runs, so another thread enforces the time limit.
const watchdog = new Worker(`const { parentPort } = require('node:worker_threads');
  let timer;
  parentPort.on('message', limit => { clearTimeout(timer); if (limit) timer = setTimeout(() => process.kill(process.pid, 'SIGKILL'), limit); });`, { eval: true });
const online = new Promise(done => watchdog.once('online', done));

const quote = name => `"${name}"`, names = columns => columns.map(quote).join(', ');
let db, tables;

async function open() {
  await online;
  db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false, allowExtension: false });
  tables = new Map();
  for (const { rows, ...table } of await loadTables(paths)) {
    const { name, fields, primaryKey, foreignKeys } = table;
    db.exec(`CREATE TABLE ${quote(name)} (${[
      ...fields.map(field => `${quote(field.name)} ${SQL_TYPES[field.type]}${primaryKey.includes(field.name) ? ' NOT NULL' : ''}`),
      ...(primaryKey.length ? [`PRIMARY KEY (${names(primaryKey)})`] : []),
      ...foreignKeys.map(key => `FOREIGN KEY (${names(key.fields)}) REFERENCES ${quote(key.table)} (${names(key.references)})`),
    ].join(', ')}) STRICT`);
    const insert = db.prepare(`INSERT INTO ${quote(name)} VALUES (${fields.map(() => '?').join(', ')})`);
    let rowCount = 0;
    db.exec('BEGIN');
    for (const row of rows) { insert.run(...row); rowCount += 1; }
    db.exec('COMMIT');
    for (const [index, key] of foreignKeys.entries()) db.exec(`CREATE INDEX ${quote(`${name}__link_${index}`)} ON ${quote(name)} (${names(key.fields)})`);
    tables.set(name, { ...table, rowCount });
  }
  const broken = db.prepare('PRAGMA foreign_key_check').get();
  if (broken) refuse('TABLE_LINK_BROKEN', `${broken.table} links to a row that ${broken.parent} does not have`);
  addStatistics(db);
  // Tools that explore a database look here first. SQLite has no such schema of its own.
  db.exec(`ATTACH ':memory:' AS information_schema;
    CREATE TABLE information_schema.tables (table_schema TEXT, table_name TEXT, table_type TEXT, table_comment TEXT);
    CREATE TABLE information_schema.columns (table_schema TEXT, table_name TEXT, column_name TEXT, ordinal_position INTEGER,
      column_default TEXT, is_nullable TEXT, data_type TEXT, column_comment TEXT);`);
  const addTable = db.prepare("INSERT INTO information_schema.tables VALUES ('main', ?, 'BASE TABLE', ?)");
  const addColumn = db.prepare("INSERT INTO information_schema.columns VALUES ('main', ?, ?, ?, NULL, ?, ?, ?)");
  for (const { name, description, fields, primaryKey } of tables.values()) {
    addTable.run(name, description);
    for (const [index, field] of fields.entries())
      addColumn.run(name, field.name, index + 1, primaryKey.includes(field.name) ? 'NO' : 'YES', SQL_TYPES[field.type], field.description);
  }
  db.exec('PRAGMA query_only = ON');
}

const dialect = () => ({ name: 'SQLite', version: db.prepare('SELECT sqlite_version() version').get().version,
  notes: 'Dates are ISO text: use date() and strftime(), not DATE_TRUNC. LIKE ignores case for plain letters; there is no ILIKE or QUALIFY. '
    + 'Booleans are 0 or 1. Added aggregates: median(x), percentile_cont(x, fraction), stddev(x), stddev_pop(x), corr(x, y).' });

const listed = (names, limit = 20) => names.slice(0, limit).join(', ') + (names.length > limit ? ` and ${names.length - limit} more` : '');
const wordsOf = text => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const mentioned = text => [...tables.values()].filter(({ name }) => new RegExp(`\\b${name}\\b`, 'i').test(text));
const allTables = () => tables.size ? `The tables are ${listed([...tables.keys()])}.` : 'The source holds no tables.';

// A refusal names what does exist, so the caller can correct the name without another call.
function closestTables(wanted) {
  const asked = new Set(wordsOf(wanted)), known = [...tables.keys()];
  const shared = name => wordsOf(name).filter(word => asked.has(word)).length, most = Math.max(0, ...known.map(shared));
  return most ? `Did you mean ${listed(known.filter(name => shared(name) === most))}?` : allTables();
}

function sqlHint(message, text) {
  const [, kind, name] = /^no such (table|column): (.+)$/.exec(message) ?? [], used = kind === 'column' ? mentioned(text) : [];
  if (kind === 'table') return closestTables(name);
  if (used.length) return used.map(table => `${table.name} has ${listed(table.fields.map(field => field.name), 40)}.`).join(' ');
  return "Send one SELECT or WITH query in SQLite's dialect.";
}

const tableNamed = name => tables.get(name) ?? refuse('UNKNOWN_TABLE', `There is no table named ${name}. ${closestTables(name)}`);
const origin = ({ name, title, caveat, source }) => ({ table: name, title, ...(caveat ? { caveat } : {}), ...source });

// Large integers do not fit a JavaScript number, and JSON has no infinity or binary value.
const plain = value => typeof value === 'bigint' ? Number.isSafeInteger(Number(value)) ? Number(value) : String(value)
  : value instanceof Uint8Array ? `(${value.length} bytes)` : typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;

// A sample shows what the values look like, so long text is shortened instead of refused.
function sampleRows(name) {
  const statement = db.prepare(`SELECT * FROM ${quote(name)} LIMIT 3`);
  statement.setReturnArrays(true);
  return statement.all().map(row => row.map(value => typeof value === 'string' && value.length > 80 ? value.slice(0, 80) + '…' : value));
}

const methods = {
  list: ({ search }) => {
    const words = search?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    const found = [...tables.values()].filter(table => {
      const text = JSON.stringify([table.name, table.title, table.description, table.fields, table.source]).toLowerCase();
      return words.every(word => text.includes(word));
    });
    return { dialect: dialect(), count: found.length, totalCount: tables.size,
      ...(words.length && !found.length ? { note: `No table matches every word. ${allTables()}` } : {}), tables: found.map(({ name, title, description, rowCount, fields, source }) =>
      ({ name, title, description, rowCount, columnCount: fields.length, edition: source.edition, asOf: source.asOf })) };
  },

  describe: ({ table: name }) => {
    const table = tableNamed(name), { description, rowCount, primaryKey, foreignKeys, fields } = table;
    const referencedBy = [...tables.values()].flatMap(other => other.foreignKeys.filter(key => key.table === name)
      .map(key => ({ table: other.name, fields: key.fields, references: key.references })));
    return { dialect: dialect(), description, rowCount, primaryKey, foreignKeys, referencedBy, columns: fields,
      sample: sampleRows(name), source: origin(table) };
  },

  profile: ({ table: name, columns }) => {
    const table = tableNamed(name);
    const unknown = columns?.find(column => !table.fields.some(field => field.name === column));
    if (unknown) refuse('UNKNOWN_COLUMN', `${name} has no column named ${unknown}. It has ${listed(table.fields.map(field => field.name), 40)}.`);
    return { rowCount: table.rowCount, primaryKey: table.primaryKey, columns: profileTable(db, table, columns), source: origin(table) };
  },

  query,
};

function query({ sql, maxRows = 100 }) {
  const text = sql.trim().replace(/;\s*$/, '');
  let statement;
  // As a subquery the text can only read: SQLite has no way to write, attach a file or start a second statement there.
  try { statement = db.prepare(`SELECT * FROM (\n${text}\n) LIMIT ${maxRows + 1}`); }
  catch (error) { refuse('SQL_REFUSED', `${error.message}. ${sqlHint(error.message, text)}`); }
  statement.setReadBigInts(true);
  statement.setReturnArrays(true);
  const rows = [];
  let bytes = 0, truncated = false;
  try {
    for (const values of statement.iterate()) {
      const row = values.map(plain);
      bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
      if (rows.length === maxRows || bytes > MAX_RESULT_BYTES) { truncated = true; break; }
      rows.push(row);
    }
  } catch (error) { refuse('SQL_FAILED', error.message); }
  if (truncated && !rows.length) refuse('RESULT_TOO_LARGE', 'One row is larger than the result limit. Choose fewer columns.');
  // Other databases call their schema public. Here that filter finds nothing, which reads as "there are no tables".
  const otherSchema = /\btable_schema\s*(=|in\b|like\b)/i.test(text) && !/'main'/i.test(text);
  return { columns: statement.columns().map(column => column.name), rows, returnedRows: rows.length, truncated,
    ...(truncated ? { note: 'More rows exist. Count, group or filter in SQL instead of reading them all.' } : {}),
    ...(otherSchema ? { note: "The only schema is main. Filter on table_schema = 'main', or leave that filter out." } : {}),
    sources: mentioned(text).map(origin) };
}

const opened = open().then(() => null, error => error);
process.on('disconnect', () => process.exit());
process.on('message', async ({ id, method, args }) => {
  let reply;
  const failed = await opened;
  try {
    if (failed) throw failed;
    watchdog.postMessage(timeoutMs);
    reply = { result: methods[method](args) };
  } catch (error) {
    // A file-system message names the folder, which the caller has no need to see.
    const own = /^[A-Z_]+$/.test(error.code ?? '') && !error.syscall;
    reply = { loadFailed: failed !== null, error: { code: own ? error.code : 'TABLE_SOURCE_FAILED', message: error.syscall ? `A table source could not be read (${error.code})` : error.message } };
  }
  watchdog.postMessage(0);
  process.send({ id, ...reply });
});
