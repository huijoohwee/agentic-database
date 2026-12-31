import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './index.mjs';

export const refuse = (code, message) => { throw Object.assign(new Error(message), { code }); };
const NAME = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_FILE_BYTES = 200_000_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Table Schema types: how to read each from CSV text. An empty cell never reaches these.
const READ = {
  string: text => text,
  integer: text => /^-?\d{1,15}$/.test(text) ? Number(text) : undefined,
  number: text => /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) && Number.isFinite(Number(text)) ? Number(text) : undefined,
  boolean: text => text === 'true' ? 1 : text === 'false' ? 0 : undefined,
  date: text => DATE.test(text) ? text : undefined,
};

function* csvRows(text, name) {
  const cell = /(?:"([^"]*(?:""[^"]*)*)"|([^",\r\n]*))(,|\r?\n|$)/y;
  let row = [], line = 1;
  while (cell.lastIndex < text.length) {
    const match = cell.exec(text);
    if (!match) refuse('TABLE_FILE_INVALID', `${name}: cannot read row ${line}`);
    row.push(match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'));
    if (match[3] === ',' && cell.lastIndex < text.length) continue;
    if (match[3] === ',') row.push('');
    yield row;
    row = [];
    line += 1;
  }
}

function* typedRows(text, { name, fields }) {
  const rows = csvRows(text, name), header = rows.next().value ?? [];
  if (header.join('\n') !== fields.map(field => field.name).join('\n')) refuse('TABLE_FILE_INVALID', `${name}: headings do not match its description`);
  let line = 1;
  for (const row of rows) {
    line += 1;
    if (row.length !== fields.length) refuse('TABLE_FILE_INVALID', `${name}: row ${line} has ${row.length} cells, not ${fields.length}`);
    yield row.map((cell, index) => {
      if (cell === '') return null;
      const value = READ[fields[index].type](cell);
      return value === undefined ? refuse('TABLE_FILE_INVALID', `${name}: row ${line} has an invalid ${fields[index].name}`) : value;
    });
  }
}

const list = value => typeof value === 'string' ? [value] : value ?? [];

/** Reads a folder that follows the Data Package format, after checking every file against its SHA-256. */
function fromPackage(folder) {
  const { name: dataset, resources } = JSON.parse(readFileSync(join(folder, 'datapackage.json'), 'utf8'));
  if (!Array.isArray(resources) || !resources.length) refuse('TABLE_FILE_INVALID', 'datapackage.json lists no tables');
  return resources.map(resource => {
    const { name, path, hash, schema } = resource;
    if (!NAME.test(name ?? '')) refuse('TABLE_FILE_INVALID', 'A table name must use lower-case letters, digits and _');
    if (typeof path !== 'string' || basename(path) !== path || !path.endsWith('.csv')) refuse('TABLE_FILE_INVALID', `${name}: expected a CSV file in the same folder`);
    if (!/^sha256:[a-f0-9]{64}$/.test(hash ?? '')) refuse('TABLE_FILE_INVALID', `${name}: a sha256 hash is required`);
    const fields = schema?.fields;
    if (!Array.isArray(fields) || !fields.length || !fields.every(field => NAME.test(field?.name ?? '') && Object.hasOwn(READ, field.type)))
      refuse('TABLE_FILE_INVALID', `${name}: unsupported column name or type`);
    const file = join(folder, path);
    if (statSync(file).size > MAX_FILE_BYTES) refuse('TABLE_FILE_INVALID', `${name}: the file is larger than ${MAX_FILE_BYTES} bytes`);
    const bytes = readFileSync(file);
    if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== hash) refuse('TABLE_DIGEST_MISMATCH', `${name}: the file does not match its description. Export it again.`);
    const primaryKey = list(schema.primaryKey);
    const foreignKeys = list(schema.foreignKeys).map(({ fields: from, reference }) =>
      ({ fields: list(from), table: reference.resource || name, references: list(reference.fields) }));
    // These names become part of the SQL that builds the copy, and the folder may come from someone else.
    const columns = new Set(fields.map(field => field.name)), known = keys => keys.every(key => columns.has(key));
    if (!known(primaryKey) || !foreignKeys.every(key => key.fields.length && known(key.fields)
      && [key.table, ...key.references].every(item => typeof item === 'string' && NAME.test(item))))
      refuse('TABLE_FILE_INVALID', `${name}: a key names an unknown column or an invalid table`);
    const source = {};
    for (const key of ['edition', 'asOf', 'accessedOn', 'attribution']) if (resource[key]) source[key] = resource[key];
    return {
      name, title: resource.title ?? name, description: resource.description ?? '', caveat: resource.caveat ?? '',
      fields: fields.map(field => ({ name: field.name, type: field.type, description: field.description ?? '' })),
      primaryKey, foreignKeys,
      source: { dataset: resource.dataset ?? dataset, ...source,
        sources: (resource.sources ?? []).map(({ title, path: url }) => ({ title, url })),
        licences: (resource.licenses ?? []).map(({ title, name: id, path: url }) => ({ title: title ?? id, url })) },
      rows: typedRows(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { name, fields }),
    };
  });
}

// Base IDs may hold capitals, ":" and "-". SQL names may not, and SQL ignores case.
function sqlNames() {
  const used = new Set();
  return id => {
    const plain = id.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_').replace(/^(?![a-z])/, 'c').slice(0, 58);
    let name = plain;
    for (let count = 2; used.has(name); count++) name = `${plain}_${count}`;
    used.add(name);
    return name;
  };
}

const BASE_TYPES = { text: 'string', select: 'string', number: 'number', boolean: 'boolean', date: 'date', recordLink: 'string' };

/** Reads each base in a local database file through the Base contract. The file is never created or changed. */
async function fromDatabase(filename) {
  let baseIds;
  const reader = new DatabaseSync(filename, { readOnly: true, timeout: 250 });
  try { baseIds = reader.prepare('SELECT id FROM base_snapshots ORDER BY id').all().map(row => row.id); }
  catch { refuse('TABLE_FILE_INVALID', `${basename(filename)} is not an Agentic Database file`); }
  finally { reader.close(); }

  const reading = 'table-reader', tableName = sqlNames(), tables = [];
  const database = openDatabase({ filename, authorize: ({ actorId, operation }) =>
    actorId === reading && ['base.get', 'table.list', 'record.list'].includes(operation) });
  const read = async (operation, payload) => {
    const result = await database.execute(reading, { contractVersion: database.contractVersion, operation, payload });
    return result.ok ? result.data : refuse(result.error.code, result.error.message);
  };
  try {
    for (const baseId of baseIds) {
      const base = await read('base.get', { baseId }), found = await read('table.list', { baseId });
      const names = new Map(found.map(({ id }) => [id, tableName(`${baseId}_${id}`)]));
      for (const table of found) {
        const columnName = sqlNames(), rows = [], foreignKeys = [], key = columnName('record_id');
        const columns = table.fields.map(field => ({ field, name: columnName(field.id) }));
        for (const { field, name } of columns) if (field.link && !field.link.multiple)
          foreignKeys.push({ fields: [name], table: names.get(field.link.targetTableId), references: ['record_id'] });
        for (let offset = 0, limit = database.limits.maxPageSize; offset !== null;) {
          let page;
          try { page = await read('record.list', { baseId, tableId: table.id, limit, offset }); }
          catch (error) {
            // Base also limits a page by size, so long records need shorter pages.
            if (error.code !== 'LIMIT_EXCEEDED' || limit === 1) throw error;
            limit = Math.ceil(limit / 2);
            continue;
          }
          if (page.revision !== base.revision) refuse('TABLE_CHANGED', 'The database changed while it was being read. Try again.');
          for (const { id, values } of page.items) rows.push([id, ...columns.map(({ field }) => {
            const value = values[field.id] ?? null;
            if (field.link) return value?.length ? field.link.multiple ? JSON.stringify(value) : value[0] : null;
            return typeof value === 'boolean' ? Number(value) : value === '' ? null : value;
          })]);
          offset = page.nextOffset;
        }
        tables.push({
          name: names.get(table.id), title: `${base.name}: ${table.name}`, description: 'One row per saved record.', caveat: '',
          fields: [{ name: key, type: 'string', description: 'Record ID.' }, ...columns.map(({ field, name }) => ({ name, type: BASE_TYPES[field.type],
            description: field.link?.multiple ? `${field.name}. JSON list of record IDs in ${names.get(field.link.targetTableId)}.` : field.name }))],
          primaryKey: [key], foreignKeys, rows,
          source: { dataset: baseId, edition: `revision ${base.revision}`, asOf: base.updatedAt, sources: [], licences: [] },
        });
      }
    }
  } finally { database.close(); }
  return tables;
}

export async function loadTables(paths) {
  const tables = [];
  for (const path of paths) tables.push(...statSync(path).isDirectory() ? fromPackage(path) : await fromDatabase(path));
  const names = new Set();
  for (const { name } of tables) {
    if (names.has(name)) refuse('TABLE_NAME_CONFLICT', `Two sources both offer a table named ${name}`);
    names.add(name);
  }
  return tables;
}
