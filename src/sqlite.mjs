import { openSync, closeSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const APPLICATION_ID = 0x41444231;
const SCHEMA_VERSION = 1;

export function openSqliteStore(filename) {
  if (typeof filename !== 'string' || !isAbsolute(filename)) {
    throw new TypeError('Use an absolute path to the private SQLite file');
  }

  closeSync(openSync(filename, 'a', 0o600));
  const db = new DatabaseSync(filename, { timeout: 250 });

  function transaction(write) {
    try {
      db.exec('BEGIN IMMEDIATE');
      const result = write();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  try {
    transaction(() => {
      const { application_id: applicationId } = db.prepare('PRAGMA application_id').get();
      const { user_version: version } = db.prepare('PRAGMA user_version').get();
      if (applicationId === APPLICATION_ID && version === SCHEMA_VERSION) return;

      const hasSchema = db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
      if (applicationId !== 0 || version !== 0 || hasSchema) {
        throw new Error('Unsupported database format or schema version');
      }
      db.exec(`
        CREATE TABLE base_snapshots (
          id TEXT PRIMARY KEY NOT NULL,
          revision INTEGER NOT NULL CHECK (revision > 0),
          snapshot TEXT NOT NULL
        ) STRICT;
        PRAGMA application_id = ${APPLICATION_ID};
        PRAGMA user_version = ${SCHEMA_VERSION};
      `);
    });

    const read = db.prepare('SELECT revision, snapshot FROM base_snapshots WHERE id = ?');
    const current = db.prepare('SELECT revision FROM base_snapshots WHERE id = ?');
    const save = db.prepare(`
      INSERT INTO base_snapshots (id, revision, snapshot) VALUES (?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, snapshot = excluded.snapshot
    `);

    return Object.freeze({
      load(id) {
        const row = read.get(id);
        if (!row) return null;
        const snapshot = JSON.parse(row.snapshot);
        if (snapshot?.base?.id !== id || snapshot.base.revision !== row.revision
          || !Array.isArray(snapshot.tables) || !Array.isArray(snapshot.records)) {
          throw new Error('Stored base snapshot does not match its identity or revision');
        }
        return snapshot;
      },
      commit(id, { expectedRevision, snapshot }) {
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0
          || !Number.isSafeInteger(snapshot?.base?.revision)
          || snapshot.base.revision !== expectedRevision + 1 || snapshot.base.id !== id
          || !Array.isArray(snapshot.tables) || !Array.isArray(snapshot.records)) {
          throw new TypeError('A commit must advance the matching base snapshot by one revision');
        }
        const text = JSON.stringify(snapshot);
        return transaction(() => {
          const actualRevision = current.get(id)?.revision ?? 0;
          if (actualRevision !== expectedRevision) return { committed: false, actualRevision };
          save.run(id, snapshot.base.revision, text);
          return { committed: true };
        });
      },
      close() {
        if (db.isOpen) db.close();
      },
    });
  } catch (error) {
    db.close();
    throw error;
  }
}
