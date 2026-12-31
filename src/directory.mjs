import { createHash } from 'node:crypto';
import { linkSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { readPlaceRecords } from 'agentic-geo/place-records';
import { openDatabase } from './index.mjs';

const baseId = 'places', tableId = 'directory';
const properties = ['name', 'category', 'area', 'areaId', 'summary'];
const requiredCredit = ['source', 'licence', 'asOf', 'accessedOn'];
const optionalCredit = ['sourceUrl', 'licenceUrl', 'inputSha256', 'areaCredit', 'areaLicenceUrl'];
const credit = [...requiredCredit, ...optionalCredit];
const columns = names => names.map(id => ({
  id, name: id, type: ['longitude', 'latitude'].includes(id) ? 'number' :
    ['asOf', 'accessedOn'].includes(id) ? 'date' : 'text',
}));

const fields = columns([...properties, ...credit, 'datasetSha256', 'longitude', 'latitude']);
const unitFields = [
  ...columns(['name', 'unit', ...requiredCredit, 'sourceUrl', 'licenceUrl', 'inputSha256', 'datasetSha256']),
  { id: 'parent', name: 'Venue', type: 'recordLink', required: true,
    link: { targetTableId: tableId, displayFieldId: 'name', multiple: false } },
];

const stationLink = (id, required) => ({ id, name: id, type: 'recordLink', required,
  link: { targetTableId: 'stops', displayFieldId: 'name', multiple: false } });
const accessFields = [stationLink('station', false), { id: 'walkMeters', name: 'Direct metres', type: 'number' }];
const stopFields = columns(['name', 'code', 'codes', 'longitude', 'latitude', ...requiredCredit, ...optionalCredit.slice(0, 3), 'datasetSha256']);
const edgeFields = [...columns(['route', 'name', 'mode', 'kind', 'datasetSha256']),
  ...['pattern','sequence'].map(id => ({ id, name: id, type: 'number' })), stationLink('from', true), stationLink('to', true)];

function networkRecords(data, datasetSha256) {
  const network = data.transit, meta = data.attribution.transit;
  const codes = new Map(), stops = [], edges = [];
  if (network === undefined && meta === undefined) return { stops, edges, codes };
  if (!Array.isArray(network?.stops) || !network.stops.length || !Array.isArray(network.routes) || !network.routes.length ||
      !['model', 'schedule'].includes(meta?.kind) || !Number.isInteger(meta.maxWalkMeters) || meta.maxWalkMeters <= 0 ||
      !/^[a-f0-9]{64}$/.test(meta.inputSha256)) throw Error('Invalid transit attribution or network');
  const source = { datasetSha256 };
  for (const key of [...requiredCredit, 'inputSha256', 'sourceUrl', 'licenceUrl']) {
    if (['sourceUrl','licenceUrl'].includes(key) && meta[key] === undefined) continue;
    source[key] = required(meta[key], key);
  }
  for (const stop of network.stops) {
    const {id:code, coords, codes:aliases} = stop;
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(required(code, 'stop code')) || codes.has(code) ||
        !Array.isArray(coords) || coords.length !== 2 || !coords.every(Number.isFinite) ||
        Math.abs(coords[0]) > 180 || Math.abs(coords[1]) > 90 || !Array.isArray(aliases) || !aliases.includes(code))
      throw Error('Invalid or duplicate transit stop');
    const id = 'stop-' + Buffer.from(code).toString('base64url');
    codes.set(code, id);
    stops.push({ id, values: { ...source, code, name: required(stop.name, 'stop name'),
      codes: aliases.map(v => required(v,'stop alias')).join(' / '), longitude: coords[0], latitude: coords[1] } });
  }
  for (const [pattern, route] of network.routes.entries()) {
    const chain = route.stops;
    if (!Array.isArray(chain) || chain.length < 2) throw Error('Invalid transit route');
    for (let sequence = 1; sequence < chain.length; sequence++) {
      const from = codes.get(chain[sequence - 1]), to = codes.get(chain[sequence]);
      if (!from || !to || from === to) throw Error('Invalid route endpoint');
      edges.push({ id: 'edge-' + pattern + '-' + sequence, values: { datasetSha256, pattern, sequence,
        route: required(route.id, 'route'), name: required(route.name, 'route name'), mode: required(route.mode, 'mode'),
        kind: meta.kind, from: [from], to: [to] } });
    }
  }
  return { codes, stops, edges };
}

function required(text, key) {
  if (typeof text !== 'string' || !text.trim() || text.length > 600) throw Error('Invalid directory field ' + key);
  return text;
}

// Accept the exact reviewed point export. The producing host owns geometry and field review.
function records(bytes, datasetSha256) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length >= 500_000)
    throw Error('Expected a directory export below 500 kB');
  const input = Buffer.from(bytes);
  if (createHash('sha256').update(input).digest('hex') !== datasetSha256) throw Error('Directory digest mismatch');
  const data = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(input));
  // Agentic Geo owns the place format: IDs, names, areas, geometry and source credit. It asks which input the file came
  // from, and this import lets a file leave that out.
  const given = data?.attribution;
  const { places } = readPlaceRecords(given && given.inputSha256 === undefined
    ? { ...data, attribution: { inputNote: 'Not stated.', ...given } } : data);
  const info = { datasetSha256 };
  for (const key of credit) {
    if (optionalCredit.includes(key) && data.attribution?.[key] === undefined) continue;
    info[key] = required(data.attribution?.[key], key);
  }
  const { codes, stops, edges } = networkRecords(data, datasetSha256);
  const ids = new Set();
  const units = [];
  const unitInfo = data.attribution.units;
  const source = { datasetSha256 };
  if (unitInfo !== undefined) {
    for (const key of [...requiredCredit, 'sourceUrl', 'licenceUrl', 'inputSha256'])
      source[key] = required(unitInfo?.[key], key);
    if (!/^[a-f0-9]{64}$/.test(source.inputSha256)) throw Error('Invalid unit source digest');
  }
  const rows = places.map((place, index) => {
    const { id, geometry } = place, feature = data.features[index];
    if (geometry.type !== 'Point') throw Error('Expected a reviewed point');
    if (ids.has(id)) throw Error('Duplicate directory ID');
    ids.add(id);
    const values = { ...info, longitude: geometry.coordinates[0], latitude: geometry.coordinates[1] };
    for (const key of properties) values[key] = required(place[key], key);
    const access = feature.properties.access;
    if (codes.size && access !== null) {
      if (!codes.has(access?.id) || !Number.isInteger(access.meters) || access.meters < 0 ||
          access.meters > data.attribution.transit.maxWalkMeters) throw Error('Invalid transit access');
      values.station = [codes.get(access.id)];
      values.walkMeters = access.meters;
    } else if (!codes.size && access !== undefined) throw Error('Missing transit attribution');
    const children = feature.properties.units;
    if (children !== undefined) {
      if (!unitInfo || !Array.isArray(children)) throw Error('Invalid unit collection or missing attribution');
      const seen = new Set();
      for (const item of children) {
        if (item?.parentId !== id) throw Error('Unit parent does not match its venue');
        const childId = required(item.id, 'unit ID');
        const unit = required(item.unit, 'unit');
        if (ids.has(childId) || seen.has(unit)) throw Error('Duplicate site or venue unit');
        ids.add(childId);
        seen.add(unit);
        units.push({ id: childId, values: { ...source, name: required(item.name, 'unit name'), unit, parent: [id] } });
      }
    }
    return { id, values };
  });
  if (unitInfo && !units.length) throw Error('Missing linked units');
  return { rows, units, stops, edges };
}

// Every row repeats its attribution, so a batch can reach Base's request size before its row count.
const requestOverhead = 1_024;
function* batches(records, { maxBatchChanges, maxOperationBytes }) {
  let batch = [], bytes = requestOverhead;
  for (const record of records) {
    const change = { operation: 'create', ...record }, size = Buffer.byteLength(JSON.stringify(change)) + 1;
    if (batch.length === maxBatchChanges || (batch.length && bytes + size > maxOperationBytes)) {
      yield batch;
      batch = [];
      bytes = requestOverhead;
    }
    batch.push(change);
    bytes += size;
  }
  if (batch.length) yield batch;
}

// Local operator only. Never open an existing target or expose a partially written database.
export async function importDirectory(bytes, expectedSha256, filename) {
  if (!isAbsolute(filename)) throw Error('Use an absolute private destination');
  const { rows, units, stops, edges } = records(bytes, expectedSha256);
  const stage = mkdtempSync(join(dirname(filename), '.directory-'));
  const staged = join(stage, 'review.sqlite');
  try {
    const actor = 'directory-import';
    const db = openDatabase({ filename: staged, authorize: request =>
      request.actorId === actor && request.baseId === baseId &&
      (['base.create', 'table.create', 'record.batch', 'record.create', 'record.list'].includes(request.operation) ||
       (request.operation === 'record.get' && [tableId, 'stops'].includes(request.tableId))) });
    const execute = async (operation, payload) => {
      const result = await db.execute(actor, { contractVersion: db.contractVersion, operation, payload });
      if (!result.ok) throw Error(result.error.code + ': ' + result.error.message);
      return result.data;
    };
    let revision;
    try {
      if (rows.length + units.length + stops.length + edges.length > db.limits.maxRecordsPerBase) throw Error('Too many directory records');
      const base = await execute('base.create', { id: baseId, name: 'Local review' });
      revision = base.revision;
      async function populate(id, name, columns, records) {
        const table = await execute('table.create', { baseId, id, name, expectedRevision: revision, fields: columns });
        revision = table.revision;
        for (const changes of batches(records, db.limits)) {
          const saved = await execute('record.batch', { baseId, tableId: id, expectedRevision: revision, changes });
          revision = saved.revision;
        }
        const check = await execute('record.list', { baseId, tableId: id, limit: 1 });
        if (check.total !== records.length || check.revision !== revision) throw Error('Directory readback mismatch');
      }
      if (stops.length) {
        await populate('stops', 'Transit stops', stopFields, stops);
        await populate('connections', 'Route segments', edgeFields, edges);
      }
      await populate(tableId, 'Directory', stops.length ? [...fields, ...accessFields] : fields, rows);
      if (units.length) await populate('units', 'Venue units', unitFields, units);
    } finally { db.close(); }
    linkSync(staged, filename);
    return { baseId, tableId, revision, count: rows.length, ...(units.length ? { unitTable: 'units', unitCount: units.length } : {}),
      ...(stops.length ? { stopCount: stops.length, connectionCount: edges.length, linkedVenues: rows.filter(r => r.values.station).length } : {}),
      datasetSha256: expectedSha256 };
  } finally { rmSync(stage, { recursive: true, force: true }); }
}
