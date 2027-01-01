// Durable history and queue for Agentic Gateway file sync, in one private SQLite file on this computer.
// It implements the gateway's FileSyncLedgerStore and FileSyncOutboxStore. File contents and credentials are never stored here.
import {chmodSync, closeSync, existsSync, openSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const APPLICATION_ID = 0x46535953, SCHEMA_VERSION = 1;
const failure = (code, cause) => Object.assign(new Error(code, {cause}), {code});
const parse = row => row ? JSON.parse(row.record) : null;

const SCHEMA = `
  CREATE TABLE ledger (workspace_id TEXT NOT NULL, provider_id TEXT NOT NULL, file_key TEXT NOT NULL, record TEXT NOT NULL,
    PRIMARY KEY (workspace_id, provider_id, file_key)) STRICT, WITHOUT ROWID;
  CREATE TABLE outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, workspace_id TEXT NOT NULL, state TEXT NOT NULL,
    record TEXT NOT NULL, claim_token TEXT, claim_expires_at INTEGER) STRICT;
  CREATE INDEX outbox_next ON outbox (workspace_id, seq) WHERE state <> 'failed';
  PRAGMA application_id = ${APPLICATION_ID};
  PRAGMA user_version = ${SCHEMA_VERSION};`;

function prepareFile(db, filename) {
  // Several processes may sync at once, so a writer waits its turn. The queue's claims decide who does the work.
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA journal_mode = TRUNCATE; PRAGMA synchronous = FULL');
  for (const path of [filename, filename + '-journal']) if (existsSync(path)) chmodSync(path, 0o600);
  db.exec('BEGIN IMMEDIATE');
  try {
    const {application_id: application} = db.prepare('PRAGMA application_id').get();
    const {user_version: version} = db.prepare('PRAGMA user_version').get();
    const fresh = application === 0 && version === 0 && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
    if (fresh) db.exec(SCHEMA);
    else if (application !== APPLICATION_ID || version !== SCHEMA_VERSION) throw failure('file-sync-store-unsupported');
    db.exec('COMMIT');
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
}

/** Opens or creates the store. Keep the file outside the folder being synced. Throws a named error and changes nothing if it cannot. */
export function openFileSyncStore(filename) {
  if (typeof filename !== 'string' || !isAbsolute(filename)) throw new TypeError('file-sync-store-needs-absolute-path');
  closeSync(openSync(filename, 'a', 0o600));
  const db = new DatabaseSync(filename, {timeout: 5_000});
  try { prepareFile(db, filename); } catch (error) {
    db.close();
    const code = {5: 'file-sync-store-busy', 11: 'file-sync-store-damaged', 26: 'file-sync-store-unsupported'}[error.errcode & 255];
    throw code ? failure(code, error) : error;
  }
  const statements = new Map();
  const sql = text => { if (!statements.has(text)) statements.set(text, db.prepare(text)); return statements.get(text); };
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  }
  const rowOf = id => sql('SELECT seq, record, claim_token FROM outbox WHERE id = ?').get(id);
  const save = (record, sequence) => sql('UPDATE outbox SET state = ?, record = ? WHERE id = ?').run(record.state, JSON.stringify({...record, sequence}), record.id);

  return Object.freeze({
    ledger: Object.freeze({
      async get(workspaceId, providerId, fileKey) {
        return parse(sql('SELECT record FROM ledger WHERE workspace_id = ? AND provider_id = ? AND file_key = ?').get(workspaceId, providerId, fileKey));
      },
      async put(record) {
        sql(`INSERT INTO ledger (workspace_id, provider_id, file_key, record) VALUES (?, ?, ?, ?)
          ON CONFLICT (workspace_id, provider_id, file_key) DO UPDATE SET record = excluded.record`)
          .run(record.workspaceId, record.providerId, record.fileKey, JSON.stringify(record));
      },
    }),
    outbox: Object.freeze({
      async enqueue(record, capacity) {
        return transaction(() => {
          const known = rowOf(record.id);
          if (known) return parse(known);
          if (sql('SELECT count(*) AS n FROM outbox').get().n >= capacity) return null;
          const {lastInsertRowid} = sql('INSERT INTO outbox (id, workspace_id, state, record) VALUES (?, ?, ?, ?)')
            .run(record.id, record.workspaceId, record.state, '{}');
          const stored = {...record, sequence: Number(lastInsertRowid)};
          save(stored, stored.sequence);
          return stored;
        });
      },
      async list() { return sql('SELECT record FROM outbox ORDER BY seq').all().map(parse); },
      async update(record) { transaction(() => { const known = rowOf(record.id); if (known) save(record, known.seq); }); },
      async remove(id) { sql('DELETE FROM outbox WHERE id = ?').run(id); },
      async claimNext({workspaceId, claimToken, nowMs, leaseMs}) {
        return transaction(() => {
          // Strictly in order: while the oldest transfer is being done, nobody takes the next one.
          const next = sql("SELECT id, record, claim_token, claim_expires_at FROM outbox WHERE workspace_id = ? AND state <> 'failed' ORDER BY seq LIMIT 1").get(workspaceId);
          if (!next || next.claim_token && next.claim_expires_at > nowMs) return null;
          sql('UPDATE outbox SET claim_token = ?, claim_expires_at = ? WHERE id = ?').run(claimToken, nowMs + leaseMs, next.id);
          return {record: parse(next), claimToken};
        });
      },
      async updateClaimed(record, claimToken, releaseClaim = false) {
        return transaction(() => {
          const known = rowOf(record.id);
          if (!known || known.claim_token !== claimToken) return false;
          save(record, known.seq);
          if (releaseClaim) sql('UPDATE outbox SET claim_token = NULL, claim_expires_at = NULL WHERE id = ?').run(record.id);
          return true;
        });
      },
      async removeClaimed(id, claimToken) { return sql('DELETE FROM outbox WHERE id = ? AND claim_token = ?').run(id, claimToken).changes > 0; },
    }),
    close() { if (db.isOpen) db.close(); },
  });
}
